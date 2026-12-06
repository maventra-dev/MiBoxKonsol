// src-tauri/src/adb_engine.rs — Modular Async Native Rust ADB Engine & Unit-Tested Parsers
use crate::config_store::ConfigStore;
use crate::debloat_db::lookup_package_meta;
use crate::models::{
    AdbDeviceEntry, BackgroundAppEntry, BluetoothCecState, BluetoothDeviceItem, ConnectionState,
    DeviceOverview, ExecResult, InstallOpts, LauncherEntry, PackageInfo, PackageInspectDetail,
    PingDiagnostics, PowerSleepState, RamSweepResult, RemoteFileEntry, RemoteFilePreview,
    RemoteMacro, RunningProcessEntry,
};
use crate::paths::{backup_dir, ensure_storage_dirs, resolve_bundled_adb_candidates, screenshot_dir};
use crate::sanitize::{is_valid_host_or_target, is_valid_package_name};
use base64::Engine;
use chrono::Utc;
use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::env;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::process::Command;
use tokio::time::timeout;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const STOCK_TV_LAUNCHERS: &[&str] = &[
    "com.google.android.tvlauncher",
    "com.google.android.apps.tv.launcherx",
    "com.mitv.tvhome",
    "com.xiaomi.mitv.tvhome",
];

pub fn known_custom_launcher_name(pkg: &str) -> Option<&'static str> {
    match pkg {
        "com.spocky.projengmenu" => Some("Projectivy Launcher"),
        "me.efdev.flauncher" => Some("FLauncher"),
        "ca.dstudio.atvlauncher.pro" => Some("ATV Launcher Pro"),
        "ca.dstudio.atvlauncher.free" => Some("ATV Launcher"),
        "com.wolf.google.lm" | "com.sweenwolf.wolf" => Some("Wolf Launcher"),
        _ => None,
    }
}

pub fn sh_quote(arg: &str) -> String {
    format!("'{}'", arg.replace('\'', "'\\''"))
}

// ---------- Pure Output Parsers (Unit-Tested) ----------

pub fn parse_adb_devices(raw: &str) -> Vec<AdbDeviceEntry> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("List of devices")
            || trimmed.starts_with('*')
        {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 2 {
            continue;
        }
        let serial = parts[0].to_string();
        let state = parts[1].to_string();
        let mut model = None;
        let mut product = None;
        let mut transport_id = None;
        for tok in &parts[2..] {
            if let Some((k, v)) = tok.split_once(':') {
                match k {
                    "model" => model = Some(v.replace('_', " ")),
                    "product" => product = Some(v.to_string()),
                    "transport_id" => transport_id = Some(v.to_string()),
                    _ => {}
                }
            }
        }
        out.push(AdbDeviceEntry {
            serial,
            state,
            model,
            product,
            transport_id,
        });
    }
    out
}

pub fn parse_getprop_map(raw: &str) -> HashMap<String, String> {
    static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\[([^\]]+)\]:\s*\[([^\]]*)\]$").unwrap());
    let mut map = HashMap::new();
    for line in raw.lines() {
        if let Some(caps) = RE.captures(line.trim()) {
            map.insert(caps[1].trim().to_string(), caps[2].trim().to_string());
        }
    }
    map
}

pub fn parse_mem_info(raw: &str) -> (u64, u64, u64, u64) {
    static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^([A-Za-z_()]+):\s+(\d+)\s*kB").unwrap());
    let mut total_kb = 0u64;
    let mut avail_kb = 0u64;
    let mut free_kb = 0u64;
    let mut cached_kb = 0u64;

    for line in raw.lines() {
        if let Some(caps) = RE.captures(line.trim()) {
            let val: u64 = caps[2].parse().unwrap_or(0);
            match &caps[1] {
                "MemTotal" => total_kb = val,
                "MemAvailable" => avail_kb = val,
                "MemFree" => free_kb = val,
                "Cached" => cached_kb = val,
                _ => {}
            }
        }
    }
    if total_kb == 0 {
        return (0, 0, 0, 0);
    }
    if avail_kb == 0 {
        avail_kb = free_kb + cached_kb;
    }
    let used_kb = total_kb.saturating_sub(avail_kb);
    let total_mb = (total_kb as f64 / 1024.0).round() as u64;
    let used_mb = (used_kb as f64 / 1024.0).round() as u64;
    let avail_mb = (avail_kb as f64 / 1024.0).round() as u64;
    let pct = (((used_kb as f64 / total_kb as f64) * 100.0).round() as u64).min(100);
    (total_mb, used_mb, avail_mb, pct)
}

pub fn parse_df_data(raw: &str) -> (f64, f64, f64, u64) {
    static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\b(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%").unwrap());
    let lines: Vec<&str> = raw.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    for line in lines.into_iter().rev() {
        if line.starts_with("Filesystem") || line.starts_with("df:") {
            continue;
        }
        if let Some(caps) = RE.captures(line) {
            let total_kb: f64 = caps[1].parse().unwrap_or(0.0);
            let used_kb: f64 = caps[2].parse().unwrap_or(0.0);
            let avail_kb: f64 = caps[3].parse().unwrap_or(0.0);
            if total_kb > 0.0 {
                let round2 = |v: f64| ((v / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
                let pct = (((used_kb / total_kb) * 100.0).round() as u64).min(100);
                return (round2(total_kb), round2(used_kb), round2(avail_kb), pct);
            }
        }
    }
    (0.0, 0.0, 0.0, 0)
}

pub fn parse_ls_la(raw: &str, parent_dir: &str) -> Vec<RemoteFileEntry> {
    static RE: Lazy<Regex> = Lazy::new(|| {
        Regex::new(r"^([dlcbps-][rwxstST-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$").unwrap()
    });
    let base = parent_dir.trim_end_matches('/');
    let mut entries = Vec::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("total ") {
            continue;
        }
        let Some(caps) = RE.captures(trimmed) else {
            continue;
        };
        let perms = caps[1].to_string();
        let size_bytes: u64 = caps[2].parse().unwrap_or(0);
        let modified = caps[3].to_string();
        let mut name_part = caps[4].trim().to_string();
        let is_link = perms.starts_with('l');
        let mut link_target = String::new();
        if is_link {
            if let Some((nm, tgt)) = name_part.split_once(" -> ") {
                link_target = tgt.trim().to_string();
                name_part = nm.trim().to_string();
            }
        }
        if name_part == "." || name_part == ".." {
            continue;
        }
        let is_dir = perms.starts_with('d')
            || (is_link && !name_part.contains('.') && !link_target.contains('.'));
        let full_path = format!("{}/{}", base, name_part).replace("//", "/");
        entries.push(RemoteFileEntry {
            name: name_part,
            path: full_path,
            is_dir,
            is_link,
            size_bytes,
            permissions: perms,
            modified,
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    entries
}

pub fn parse_display_info(wm_size: &str, wm_density: &str, dumpsys_display: &str) -> (String, String, String, String, String) {
    static PHYS_SZ: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)Physical size:\s*([0-9]+x[0-9]+)").unwrap());
    static OVER_SZ: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)Override size:\s*([0-9]+x[0-9]+)").unwrap());
    static PHYS_DPI: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)Physical density:\s*([0-9]+)").unwrap());
    static OVER_DPI: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)Override density:\s*([0-9]+)").unwrap());
    static FPS_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(?:fps|refreshRate)=([0-9]+(?:\.[0-9]+)?)").unwrap());

    let physical_res = PHYS_SZ
        .captures(wm_size)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| "Bilinmiyor".into());
    let active_res = OVER_SZ
        .captures(wm_size)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| physical_res.clone());
    let physical_dpi = PHYS_DPI
        .captures(wm_density)
        .map(|c| format!("{} dpi", &c[1]))
        .unwrap_or_else(|| "Bilinmiyor".into());
    let active_dpi = OVER_DPI
        .captures(wm_density)
        .map(|c| format!("{} dpi", &c[1]))
        .unwrap_or_else(|| physical_dpi.clone());
    let fps = FPS_RE
        .captures(dumpsys_display)
        .and_then(|c| c[1].parse::<f64>().ok())
        .map(|v| format!("{} Hz", v.round() as u64))
        .unwrap_or_else(|| "60 Hz".into());

    (physical_res, active_res, physical_dpi, active_dpi, fps)
}

pub fn parse_top_processes(raw_ps: &str) -> Vec<(u32, String, u64, String)> {
    static PS_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^(\d+)\s+(\S+)\s+(\d+)\s+(\S+)$").unwrap());
    let mut out = Vec::new();
    for line in raw_ps.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.to_uppercase().starts_with("PID") {
            continue;
        }
        let Some(caps) = PS_RE.captures(trimmed) else {
            continue;
        };
        let pid: u32 = caps[1].parse().unwrap_or(0);
        let user = caps[2].to_string();
        let rss_kb: u64 = caps[3].parse().unwrap_or(0);
        let proc_name = &caps[4];
        if rss_kb == 0 || proc_name.starts_with('[') || proc_name.starts_with('/') {
            continue;
        }
        let base_pkg = proc_name.split(':').next().unwrap_or(proc_name);
        if !is_valid_package_name(base_pkg) {
            continue;
        }
        out.push((pid, user, rss_kb, base_pkg.to_string()));
    }
    out.sort_by(|a, b| b.2.cmp(&a.2));
    out
}

pub fn can_safely_disable_stock_launcher(launchers: &[LauncherEntry]) -> bool {
    launchers.iter().any(|l| !l.is_stock && l.enabled)
}

pub fn parse_dumpsys_package(
    pkg: &str,
    name: &str,
    raw_dumpsys: &str,
    raw_paths: &str,
    raw_stat_bytes: &str,
) -> PackageInspectDetail {
    static VN_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"versionName=([^\s\r\n]+)").unwrap());
    static VC_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"versionCode=(\d+)").unwrap());
    static MIN_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"minSdk=(\d+)").unwrap());
    static TGT_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"targetSdk=(\d+)").unwrap());
    static INST_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"installerPackageName=([^\s\r\n]+)").unwrap());
    static FIRST_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"firstInstallTime=([^\r\n]+)").unwrap());
    static LAST_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"lastUpdateTime=([^\r\n]+)").unwrap());
    static PERM_RE: Lazy<Regex> =
        Lazy::new(|| Regex::new(r"([a-zA-Z0-9_.]+\.permission\.[A-Z0-9_]+):\s*granted=(true|false)").unwrap());

    let ver_name = VN_RE.captures(raw_dumpsys).map(|c| c[1].to_string()).unwrap_or_else(|| "-".into());
    let ver_code = VC_RE.captures(raw_dumpsys).map(|c| c[1].to_string()).unwrap_or_else(|| "-".into());
    let min_sdk = MIN_RE.captures(raw_dumpsys).map(|c| c[1].to_string()).unwrap_or_else(|| "-".into());
    let target_sdk = TGT_RE.captures(raw_dumpsys).map(|c| c[1].to_string()).unwrap_or_else(|| "-".into());
    let inst_raw = INST_RE
        .captures(raw_dumpsys)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| "ADB / Sideload".into());
    let installer = if inst_raw == "null" { "ADB / Sideload".into() } else { inst_raw };
    let first_install_time = FIRST_RE
        .captures(raw_dumpsys)
        .map(|c| c[1].trim().to_string())
        .unwrap_or_else(|| "-".into());
    let last_update_time = LAST_RE
        .captures(raw_dumpsys)
        .map(|c| c[1].trim().to_string())
        .unwrap_or_else(|| "-".into());

    let apk_paths: Vec<String> = raw_paths
        .lines()
        .map(str::trim)
        .filter_map(|l| l.strip_prefix("package:"))
        .map(|s| s.trim().to_string())
        .collect();

    let total_bytes: u64 = raw_stat_bytes
        .split_whitespace()
        .filter_map(|tok| tok.parse::<u64>().ok())
        .sum();
    let apk_size_mb = if total_bytes > 0 {
        Some(((total_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0)
    } else {
        None
    };

    let mut granted = HashSet::new();
    let mut denied = HashSet::new();
    for caps in PERM_RE.captures_iter(raw_dumpsys) {
        if &caps[2] == "true" {
            granted.insert(caps[1].to_string());
        } else {
            denied.insert(caps[1].to_string());
        }
    }
    let mut granted_vec: Vec<String> = granted.into_iter().collect();
    let mut denied_vec: Vec<String> = denied.into_iter().collect();
    granted_vec.sort();
    denied_vec.sort();

    PackageInspectDetail {
        pkg: pkg.to_string(),
        name: name.to_string(),
        version_name: ver_name,
        version_code: ver_code,
        target_sdk,
        min_sdk,
        installer,
        first_install_time,
        last_update_time,
        apk_paths,
        apk_size_mb,
        granted_permissions: granted_vec,
        denied_permissions: denied_vec,
    }
}

pub fn parse_bluetooth_devices(raw_bt: &str) -> (bool, Vec<BluetoothDeviceItem>) {
    static MAC_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)([0-9A-F]{2}(?::[0-9A-F]{2}){5})").unwrap());
    static BRACKET_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\[[^\]]*\]\s*").unwrap());
    static PAREN_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\([^)]*\)\s*").unwrap());
    static NOISE_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\b(connected|bonded|true|false)\b").unwrap());

    let lower = raw_bt.to_lowercase();
    let enabled = lower.contains("enabled: true")
        || lower.contains("state: on")
        || lower.contains("menableexternal: true");

    let mut order = Vec::new();
    let mut map: HashMap<String, BluetoothDeviceItem> = HashMap::new();

    for line in raw_bt.lines() {
        let Some(m) = MAC_RE.find(line) else {
            continue;
        };
        let ll = line.to_lowercase();
        if ll.contains("address:") && !ll.contains("device") && !ll.contains("bonded") && !ll.contains("connected") {
            continue;
        }
        let mac = m.as_str().to_uppercase();
        let rest = line[m.end()..].trim();
        let s1 = BRACKET_RE.replace(rest, "");
        let s2 = PAREN_RE.replace(&s1, "");
        let s3 = NOISE_RE.replace_all(&s2, "");
        let cleaned: String = s3
            .chars()
            .map(|c| if matches!(c, '-' | ':' | '(' | ')' | ',') { ' ' } else { c })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");

        let is_conn = ll.contains("connected") && !ll.contains("disconnected");
        let entry = map.entry(mac.clone()).or_insert_with(|| {
            order.push(mac.clone());
            BluetoothDeviceItem {
                mac: mac.clone(),
                name: "Bluetooth Aygıtı".into(),
                connected: false,
            }
        });
        if !cleaned.is_empty() {
            entry.name = cleaned;
        }
        if is_conn {
            entry.connected = true;
        }
    }

    let devices = order.into_iter().filter_map(|k| map.remove(&k)).collect();
    (enabled, devices)
}

// ---------- ADB Engine Service ----------

#[derive(Default, Clone)]
struct DeviceMetaCache {
    model: Option<String>,
    brand: Option<String>,
    android_version: Option<String>,
    sdk: Option<String>,
}

struct EngineInner {
    adb_path: String,
    adb_version: String,
    target: String,
    connected: bool,
    meta: DeviceMetaCache,
}

pub struct AdbEngine {
    inner: Mutex<EngineInner>,
    config_store: Arc<ConfigStore>,
    logger: Arc<dyn Fn(&str, &str) + Send + Sync>,
}

impl AdbEngine {
    pub fn new(
        config_store: Arc<ConfigStore>,
        logger: Arc<dyn Fn(&str, &str) + Send + Sync>,
    ) -> Self {
        let adb_path = Self::detect_adb_sync();
        Self {
            inner: Mutex::new(EngineInner {
                adb_path,
                adb_version: String::new(),
                target: String::new(),
                connected: false,
                meta: DeviceMetaCache::default(),
            }),
            config_store,
            logger,
        }
    }

    fn detect_adb_sync() -> String {
        for cand in resolve_bundled_adb_candidates() {
            if cand.exists() {
                return cand.to_string_lossy().to_string();
            }
        }
        let bin = if cfg!(windows) { "adb.exe" } else { "adb" };
        if let Ok(path_var) = env::var("PATH") {
            for dir in env::split_paths(&path_var) {
                let p = dir.join(bin);
                if p.exists() {
                    return p.to_string_lossy().to_string();
                }
            }
        }
        String::new()
    }

    pub fn get_adb_path(&self) -> String {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.adb_path.is_empty() || !Path::new(&guard.adb_path).exists() {
            guard.adb_path = Self::detect_adb_sync();
        }
        guard.adb_path.clone()
    }

    pub fn get_target(&self) -> String {
        self.inner.lock().unwrap_or_else(|e| e.into_inner()).target.clone()
    }

    pub fn is_connected(&self) -> bool {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.connected && !g.target.is_empty()
    }

    pub async fn run_adb(&self, args: &[&str], timeout_ms: u64, log_cmd: bool) -> Result<ExecResult, String> {
        let bin = self.get_adb_path();
        if bin.is_empty() {
            return Err("ADB aracı bulunamadı. Lütfen platform-tools (adb.exe) kurulu olduğundan emin olun.".into());
        }
        if log_cmd {
            (self.logger)("ADB", &format!("adb {}", args.join(" ")));
        }

        let mut cmd = Command::new(bin);
        cmd.args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let out = timeout(Duration::from_millis(timeout_ms), cmd.output())
            .await
            .map_err(|_| format!("ADB komutu zaman aşımına uğradı ({} sn).", timeout_ms / 1000))?
            .map_err(|e| format!("ADB çalıştırılamadı: {}", e))?;

        Ok(ExecResult {
            code: out.status.code().unwrap_or(1),
            stdout: String::from_utf8_lossy(&out.stdout).to_string(),
            stderr: String::from_utf8_lossy(&out.stderr).to_string(),
        })
    }

    pub async fn run_target_adb(&self, args: &[&str], timeout_ms: u64, log_cmd: bool) -> Result<ExecResult, String> {
        let target = self.get_target();
        if target.is_empty() {
            return Err("Önce bir Android TV / Mi Box cihazına bağlanın.".into());
        }
        let mut full = Vec::with_capacity(args.len() + 2);
        full.push("-s");
        full.push(target.as_str());
        full.extend_from_slice(args);
        self.run_adb(&full, timeout_ms, log_cmd).await
    }

    pub async fn run_shell(&self, command: &str, timeout_ms: u64, log_cmd: bool) -> Result<ExecResult, String> {
        self.run_target_adb(&["shell", command], timeout_ms, log_cmd).await
    }

    pub async fn get_connection_state(&self) -> ConnectionState {
        let bin = self.get_adb_path();
        let need_ver = { self.inner.lock().unwrap().adb_version.is_empty() && !bin.is_empty() };
        if need_ver {
            if let Ok(res) = self.run_adb(&["version"], 5000, false).await {
                let first = res.stdout.lines().next().unwrap_or("");
                let ver = first.replace("Android Debug Bridge version ", "ADB ").trim().to_string();
                self.inner.lock().unwrap().adb_version = ver;
            }
        }
        let g = self.inner.lock().unwrap();
        ConnectionState {
            connected: g.connected,
            target: g.target.clone(),
            adb_available: !bin.is_empty(),
            adb_path: bin,
            adb_version: g.adb_version.clone(),
            model: g.meta.model.clone(),
            brand: g.meta.brand.clone(),
            android_version: g.meta.android_version.clone(),
            sdk: g.meta.sdk.clone(),
        }
    }

    pub async fn list_devices(&self) -> Result<Vec<AdbDeviceEntry>, String> {
        if self.get_adb_path().is_empty() {
            return Ok(Vec::new());
        }
        let res = self.run_adb(&["devices", "-l"], 8000, false).await?;
        Ok(parse_adb_devices(&res.stdout))
    }

    pub async fn connect(&self, raw_host: &str, raw_port: Option<&str>) -> Result<ConnectionState, String> {
        let clean_host = raw_host.trim();
        if !is_valid_host_or_target(clean_host) {
            return Err("Geçerli bir IP adresi, cihaz adı veya seri numarası girin.".into());
        }
        let is_net = clean_host.contains('.');
        let port = raw_port.unwrap_or("5555").trim();
        let full_target = if clean_host.contains(':') {
            clean_host.to_string()
        } else if is_net {
            format!("{}:{}", clean_host, if port.is_empty() { "5555" } else { port })
        } else {
            clean_host.to_string()
        };

        if full_target.contains(':') {
            let res = self.run_adb(&["connect", &full_target], 10000, true).await?;
            let combined = format!("{}\n{}", res.stdout, res.stderr).to_lowercase();
            if combined.contains("cannot connect")
                || combined.contains("failed to connect")
                || combined.contains("refused")
            {
                self.inner.lock().unwrap().connected = false;
                return Err(format!(
                    "Bağlantı reddedildi ({}). TV'de ADB hata ayıklamanın açık olduğundan ve izin ekranını onayladığınızdan emin olun.",
                    full_target
                ));
            }
        }

        let devices = self.list_devices().await?;
        let Some(found) = devices.into_iter().find(|d| d.serial == full_target || d.serial == clean_host) else {
            self.inner.lock().unwrap().connected = false;
            return Err(format!("Cihaz listesinde {} bulunamadı.", full_target));
        };
        if found.state == "unauthorized" {
            self.inner.lock().unwrap().connected = false;
            return Err("TV ekranında beliren 'USB Hata Ayıklamaya İzin Ver' onay kutusunu kumandayla onaylayın.".into());
        }
        if found.state != "device" {
            self.inner.lock().unwrap().connected = false;
            return Err(format!("Cihaz hazır değil (durum: {}).", found.state));
        }

        {
            let mut g = self.inner.lock().unwrap();
            g.target = found.serial.clone();
            g.connected = true;
        }
        self.config_store.remember_target(&found.serial);

        let meta = if let Ok(prop_res) = self
            .run_shell(
                "getprop ro.product.model; getprop ro.product.brand; getprop ro.build.version.release; getprop ro.build.version.sdk",
                6000,
                false,
            )
            .await
        {
            let lines: Vec<&str> = prop_res.stdout.lines().map(str::trim).collect();
            DeviceMetaCache {
                model: lines.first().filter(|s| !s.is_empty()).map(|s| s.to_string()).or(found.model),
                brand: lines.get(1).filter(|s| !s.is_empty()).map(|s| s.to_string()),
                android_version: lines.get(2).filter(|s| !s.is_empty()).map(|s| s.to_string()),
                sdk: lines.get(3).filter(|s| !s.is_empty()).map(|s| s.to_string()),
            }
        } else {
            DeviceMetaCache {
                model: found.model.or_else(|| Some("Android TV".into())),
                ..Default::default()
            }
        };

        let model_lbl = meta.model.clone().unwrap_or_else(|| "Android TV".into());
        self.inner.lock().unwrap().meta = meta;
        (self.logger)("INFO", &format!("Cihaza bağlanıldı: {} ({})", model_lbl, found.serial));
        Ok(self.get_connection_state().await)
    }

    pub async fn disconnect(&self) -> ConnectionState {
        let prev = self.get_target();
        if prev.contains(':') {
            let _ = self.run_adb(&["disconnect", &prev], 6000, true).await;
        }
        {
            let mut g = self.inner.lock().unwrap();
            g.connected = false;
            g.target.clear();
            g.meta = DeviceMetaCache::default();
        }
        (self.logger)("INFO", "Cihaz bağlantısı kesildi.");
        self.get_connection_state().await
    }

    pub async fn pair_device(&self, host_port: &str, code: &str) -> Result<String, String> {
        let c = code.trim();
        if !is_valid_host_or_target(host_port) || c.len() != 6 || !c.chars().all(|ch| ch.is_ascii_digit()) {
            return Err("Geçerli bir IP:Port ve 6 haneli eşleştirme kodu girin.".into());
        }
        let res = self.run_adb(&["pair", host_port.trim(), c], 15000, true).await?;
        let out = format!("{}\n{}", res.stdout, res.stderr).trim().to_string();
        if res.code != 0 || out.to_lowercase().contains("failed") {
            return Err(if out.is_empty() { "Kablosuz eşleştirme başarısız oldu.".into() } else { out });
        }
        (self.logger)("INFO", &format!("Kablosuz eşleştirme başarılı: {}", host_port));
        Ok(out)
    }

    pub async fn enable_tcpip(&self, port: Option<u16>) -> Result<String, String> {
        let p = port.unwrap_or(5555).to_string();
        let res = self.run_target_adb(&["tcpip", &p], 10000, true).await?;
        Ok(format!("{}\n{}", res.stdout, res.stderr).trim().to_string())
    }

    pub async fn check_heartbeat(&self) -> bool {
        if !self.is_connected() {
            return false;
        }
        let target = self.get_target();
        if let Ok(devs) = self.list_devices().await {
            if devs.iter().any(|d| d.serial == target && d.state == "device") {
                return true;
            }
        }
        self.inner.lock().unwrap().connected = false;
        false
    }

    pub async fn get_overview(&self) -> Result<DeviceOverview, String> {
        let script = [
            "echo '===PROPS==='; getprop",
            "echo '===MEM==='; cat /proc/meminfo",
            "echo '===DF==='; df -k /data 2>/dev/null || df /data 2>/dev/null",
            "echo '===UPTIME==='; uptime -p 2>/dev/null || uptime",
            "echo '===WMSIZE==='; wm size 2>/dev/null",
            "echo '===WMDENSITY==='; wm density 2>/dev/null",
            "echo '===CPU==='; grep -E 'Hardware|model name|processor' /proc/cpuinfo 2>/dev/null",
            "echo '===TEMP==='; cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null",
            "echo '===SETTINGS==='; settings get global window_animation_scale; settings get global transition_animation_scale; settings get global animator_duration_scale; settings get global private_dns_mode; settings get global private_dns_specifier",
            "echo '===NET==='; ip -4 addr show wlan0 2>/dev/null || ip -4 addr show eth0 2>/dev/null; dumpsys wifi 2>/dev/null | grep -m 1 'SSID:'",
            "echo '===DISPLAY==='; dumpsys display 2>/dev/null | grep -E 'fps=|refreshRate=' | head -n 3",
        ]
        .join("; ");

        let res = self.run_shell(&script, 15000, false).await?;
        let mut sections: HashMap<String, String> = HashMap::new();
        let mut cur = String::new();
        for line in res.stdout.lines() {
            let t = line.trim();
            if t.starts_with("===") && t.ends_with("===") && t.len() > 6 {
                cur = t[3..t.len() - 3].to_string();
                sections.insert(cur.clone(), String::new());
            } else if !cur.is_empty() {
                if let Some(buf) = sections.get_mut(&cur) {
                    buf.push_str(line);
                    buf.push('\n');
                }
            }
        }

        let props = parse_getprop_map(sections.get("PROPS").map_or("", String::as_str));
        let (ram_total_mb, ram_used_mb, ram_avail_mb, ram_percent) =
            parse_mem_info(sections.get("MEM").map_or("", String::as_str));
        let (storage_total_gb, storage_used_gb, storage_free_gb, storage_percent) =
            parse_df_data(sections.get("DF").map_or("", String::as_str));
        let (physical_resolution, resolution, physical_density, density, refresh_rate) =
            parse_display_info(
                sections.get("WMSIZE").map_or("", String::as_str),
                sections.get("WMDENSITY").map_or("", String::as_str),
                sections.get("DISPLAY").map_or("", String::as_str),
            );

        let cpu_sec = sections.get("CPU").map_or("", String::as_str);
        let cores = cpu_sec
            .lines()
            .filter(|l| l.trim().to_lowercase().starts_with("processor"))
            .count()
            .max(4);
        let cpu_hardware = cpu_sec
            .lines()
            .find(|l| {
                let ll = l.trim().to_lowercase();
                ll.starts_with("hardware") || ll.starts_with("model name")
            })
            .and_then(|l| l.split_once(':').map(|(_, v)| v.trim().to_string()))
            .or_else(|| props.get("ro.board.platform").cloned())
            .unwrap_or_else(|| "ARM SoC".into());

        let temperature_c = sections
            .get("TEMP")
            .and_then(|s| s.trim().parse::<f64>().ok())
            .filter(|&v| v > 0.0)
            .map(|v| {
                let c = if v > 200.0 { v / 1000.0 } else { v };
                (c * 10.0).round() / 10.0
            });

        let set_lines: Vec<&str> = sections
            .get("SETTINGS")
            .map_or("", String::as_str)
            .lines()
            .map(str::trim)
            .collect();
        let norm_scale = |idx: usize| -> String {
            match set_lines.get(idx).copied() {
                Some(v) if !v.is_empty() && v != "null" => v.to_string(),
                _ => "1.0".into(),
            }
        };

        let net_sec = sections.get("NET").map_or("", String::as_str);
        static IP_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"inet\s+(\d+\.\d+\.\d+\.\d+)").unwrap());
        static SSID_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r#"SSID:\s*"?([^",\r\n]+)"?"#).unwrap());
        let target = self.get_target();
        let ip_address = IP_RE
            .captures(net_sec)
            .map(|c| c[1].to_string())
            .or_else(|| target.split_once(':').map(|(ip, _)| ip.to_string()))
            .unwrap_or_else(|| "-".into());
        let wifi_ssid = SSID_RE
            .captures(net_sec)
            .map(|c| c[1].trim().to_string())
            .unwrap_or_else(|| "Kablolu / Bilinmiyor".into());

        Ok(DeviceOverview {
            model: props.get("ro.product.model").cloned().unwrap_or_else(|| "Android TV".into()),
            brand: props.get("ro.product.brand").cloned().unwrap_or_else(|| "Android".into()),
            device: props.get("ro.product.device").cloned().unwrap_or_else(|| "-".into()),
            android_version: props.get("ro.build.version.release").cloned().unwrap_or_else(|| "-".into()),
            sdk: props.get("ro.build.version.sdk").cloned().unwrap_or_else(|| "-".into()),
            build_id: props
                .get("ro.build.display.id")
                .or_else(|| props.get("ro.build.id"))
                .cloned()
                .unwrap_or_else(|| "-".into()),
            abi: props.get("ro.product.cpu.abi").cloned().unwrap_or_else(|| "-".into()),
            serial: target,
            uptime: sections.get("UPTIME").map(|s| s.trim().to_string()).unwrap_or_else(|| "-".into()),
            resolution,
            physical_resolution,
            density,
            physical_density,
            refresh_rate,
            cpu_hardware,
            cpu_cores: cores,
            temperature_c,
            ram_total_mb,
            ram_used_mb,
            ram_avail_mb,
            ram_percent,
            storage_total_gb,
            storage_used_gb,
            storage_free_gb,
            storage_percent,
            wifi_ssid,
            ip_address,
            private_dns_mode: set_lines
                .get(3)
                .copied()
                .filter(|s| !s.is_empty() && *s != "null")
                .unwrap_or("opportunistic")
                .to_string(),
            private_dns_host: set_lines
                .get(4)
                .copied()
                .filter(|s| !s.is_empty() && *s != "null")
                .unwrap_or("")
                .to_string(),
            window_scale: norm_scale(0),
            transition_scale: norm_scale(1),
            animator_scale: norm_scale(2),
        })
    }

    fn assert_safe_package(&self, pkg: &str, allow_protected: bool) -> Result<(), String> {
        if !is_valid_package_name(pkg) {
            return Err(format!("Geçersiz paket adı: {}", pkg));
        }
        if !allow_protected {
            let meta = lookup_package_meta(pkg);
            if meta.category.as_deref() == Some("dokunma") {
                return Err(format!(
                    "{} kritik sistem paketidir ve güvenlik kilidi nedeniyle değiştirilemez.",
                    pkg
                ));
            }
            if self.config_store.is_protected(pkg) {
                return Err(format!(
                    "{} koruma listesinde yer alıyor. İşlem yapmak için önce kilit listesinden çıkarın.",
                    pkg
                ));
            }
        }
        Ok(())
    }

    pub async fn list_packages(&self) -> Result<Vec<PackageInfo>, String> {
        let script = [
            "echo '===ALL_U0==='; pm list packages --user 0",
            "echo '===SYS==='; pm list packages -s --user 0",
            "echo '===DIS==='; pm list packages -d --user 0",
            "echo '===UNINST==='; pm list packages -u --user 0",
        ]
        .join("; ");

        let res = self.run_shell(&script, 20000, false).await?;
        let mut buckets: HashMap<String, HashSet<String>> = HashMap::new();
        let mut cur = String::new();
        for line in res.stdout.lines() {
            let t = line.trim();
            if t.starts_with("===") && t.ends_with("===") {
                cur = t[3..t.len() - 3].to_string();
                buckets.entry(cur.clone()).or_default();
            } else if !cur.is_empty() {
                if let Some(pkg) = t.strip_prefix("package:") {
                    let p = pkg.trim();
                    if is_valid_package_name(p) {
                        buckets.entry(cur.clone()).or_default().insert(p.to_string());
                    }
                }
            }
        }

        let empty = HashSet::new();
        let all_u0 = buckets.get("ALL_U0").unwrap_or(&empty);
        let sys = buckets.get("SYS").unwrap_or(&empty);
        let dis = buckets.get("DIS").unwrap_or(&empty);
        let uninst = buckets.get("UNINST").unwrap_or(&empty);

        let cfg = self.config_store.get();
        let all_known: HashSet<&String> = uninst.union(all_u0).collect();
        let mut items = Vec::with_capacity(all_known.len());

        for pkg in all_known {
            let installed_user0 = all_u0.contains(pkg);
            let enabled = installed_user0 && !dis.contains(pkg);
            let is_system = sys.contains(pkg) || !installed_user0;
            let meta = lookup_package_meta(pkg);
            let display_name = cfg.custom_labels.get(pkg).cloned().unwrap_or(meta.name);
            let is_protected = cfg.protected_packages.contains(pkg)
                || meta.category.as_deref() == Some("dokunma");

            items.push(PackageInfo {
                pkg: pkg.clone(),
                name: display_name,
                description: meta.desc,
                is_system,
                enabled,
                installed_user0,
                is_protected,
                category: meta.category,
                uad_removal: meta.uad_removal,
                uad_list: meta.uad_list,
                needed_by: meta.needed_by,
            });
        }

        items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(items)
    }

    pub async fn launch_app(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, true)?;
        let q = sh_quote(pkg);
        let cmd = format!(
            "monkey -p {0} -c android.intent.category.LEANBACK_LAUNCHER 1 2>/dev/null || monkey -p {0} -c android.intent.category.LAUNCHER 1",
            q
        );
        self.run_shell(&cmd, 10000, true).await?;
        Ok(())
    }

    pub async fn force_stop_app(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, false)?;
        self.run_shell(&format!("am force-stop {}", sh_quote(pkg)), 8000, true).await?;
        Ok(())
    }

    pub async fn set_package_enabled(&self, pkg: &str, enable: bool) -> Result<(), String> {
        self.assert_safe_package(pkg, enable)?;
        let sub = if enable { "enable" } else { "disable-user --user 0" };
        let res = self.run_shell(&format!("pm {} {}", sub, sh_quote(pkg)), 12000, true).await?;
        let ok = res.code == 0;
        let detail = format!("{} {}", res.stdout, res.stderr).trim().to_string();
        self.config_store.add_history(
            &self.get_target(),
            if enable { "Paketi Etkinleştir" } else { "Paketi Devre Dışı Bırak" },
            Some(pkg.to_string()),
            &detail,
            ok,
            Some(if enable { "disable".into() } else { "enable".into() }),
        );
        if !ok {
            return Err(if detail.is_empty() { "Paket durumu değiştirilemedi.".into() } else { detail });
        }
        Ok(())
    }

    pub async fn uninstall_user0(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, false)?;
        let res = self
            .run_shell(&format!("pm uninstall -k --user 0 {}", sh_quote(pkg)), 15000, true)
            .await?;
        let combined = format!("{}\n{}", res.stdout, res.stderr).trim().to_string();
        let ok = combined.to_lowercase().contains("success");
        self.config_store.add_history(
            &self.get_target(),
            "Kullanıcı İçin Kaldır (User 0)",
            Some(pkg.to_string()),
            &combined,
            ok,
            Some("restore".into()),
        );
        if !ok {
            let fallback = self
                .run_shell(&format!("pm disable-user --user 0 {}", sh_quote(pkg)), 10000, true)
                .await?;
            if fallback.code != 0 {
                return Err(if combined.is_empty() { "Paket kaldırılamadı.".into() } else { combined });
            }
        }
        Ok(())
    }

    pub async fn restore_package(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, true)?;
        let q = sh_quote(pkg);
        let res = self
            .run_shell(
                &format!("cmd package install-existing --user 0 {0} && pm enable {0}", q),
                15000,
                true,
            )
            .await?;
        let combined = format!("{}\n{}", res.stdout, res.stderr).trim().to_string();
        self.config_store.add_history(
            &self.get_target(),
            "Sistem Paketini Geri Yükle",
            Some(pkg.to_string()),
            &combined,
            res.code == 0,
            None,
        );
        if res.code != 0 {
            return Err(if combined.is_empty() { "Paket geri yüklenemedi.".into() } else { combined });
        }
        Ok(())
    }

    pub async fn clear_app_data(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, false)?;
        let res = self.run_shell(&format!("pm clear {}", sh_quote(pkg)), 12000, true).await?;
        if !res.stdout.to_lowercase().contains("success") {
            return Err(format!("{}\n{}", res.stdout, res.stderr).trim().to_string());
        }
        Ok(())
    }

    pub async fn backup_apk(&self, pkg: &str) -> Result<String, String> {
        self.assert_safe_package(pkg, true)?;
        ensure_storage_dirs();
        let path_res = self.run_shell(&format!("pm path {}", sh_quote(pkg)), 8000, true).await?;
        let apk_lines: Vec<String> = path_res
            .stdout
            .lines()
            .filter_map(|l| l.trim().strip_prefix("package:"))
            .map(|s| s.trim().to_string())
            .collect();
        if apk_lines.is_empty() {
            return Err("Cihazda bu paketin APK yolu bulunamadı.".into());
        }

        let stamp = Utc::now().format("%Y-%m-%dT%H-%M-%S").to_string();
        if apk_lines.len() == 1 {
            let dest = backup_dir().join(format!("{}-{}.apk", pkg, stamp));
            let dest_str = dest.to_string_lossy().to_string();
            let pull_res = self.run_target_adb(&["pull", &apk_lines[0], &dest_str], 60000, true).await?;
            if pull_res.code != 0 || !dest.exists() {
                return Err("APK çekilemedi.".into());
            }
            return Ok(dest_str);
        }

        let tmp_dir = env::temp_dir().join(format!("mibox-bak-{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
        let bundle_dest = backup_dir().join(format!("{}-{}.apks", pkg, stamp));

        let res = async {
            let zip_file = File::create(&bundle_dest).map_err(|e| e.to_string())?;
            let mut zip = ZipWriter::new(zip_file);
            for (idx, remote_apk) in apk_lines.iter().enumerate() {
                let base = remote_apk.rsplit('/').next().unwrap_or("split.apk");
                let local_split = tmp_dir.join(format!("split_{}_{}", idx, base));
                let local_str = local_split.to_string_lossy().to_string();
                let r = self.run_target_adb(&["pull", remote_apk, &local_str], 60000, true).await?;
                if r.code == 0 && local_split.exists() {
                    zip.start_file(format!("split_{}_{}", idx, base), SimpleFileOptions::default())
                        .map_err(|e| e.to_string())?;
                    let bytes = fs::read(&local_split).map_err(|e| e.to_string())?;
                    zip.write_all(&bytes).map_err(|e| e.to_string())?;
                }
            }
            zip.finish().map_err(|e| e.to_string())?;
            Ok(bundle_dest.to_string_lossy().to_string())
        }
        .await;

        let _ = fs::remove_dir_all(&tmp_dir);
        res
    }

    pub async fn install_apk_or_bundle(&self, file_path: &str, opts: Option<InstallOpts>) -> Result<String, String> {
        let p = Path::new(file_path);
        if !p.exists() {
            return Err("Kurulacak paket dosyası bulunamadı.".into());
        }
        let o = opts.unwrap_or_default();
        let mut flags: Vec<&str> = Vec::new();
        if o.replace.unwrap_or(true) {
            flags.push("-r");
        }
        if o.downgrade.unwrap_or(false) {
            flags.push("-d");
        }
        if o.grant.unwrap_or(false) {
            flags.push("-g");
        }

        let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
        let base_name = p.file_name().and_then(|s| s.to_str()).unwrap_or(file_path);

        if ext == "apk" {
            let mut args = vec!["install"];
            args.extend_from_slice(&flags);
            args.push(file_path);
            let res = self.run_target_adb(&args, 180000, true).await?;
            let out = format!("{}\n{}", res.stdout, res.stderr).trim().to_string();
            let ok = out.to_lowercase().contains("success");
            self.config_store.add_history(
                &self.get_target(),
                "APK Kurulumu",
                None,
                &format!("{} → {}", base_name, out),
                ok,
                None,
            );
            if !ok {
                return Err(if out.is_empty() { "APK kurulumu başarısız.".into() } else { out });
            }
            return Ok(out);
        }

        let tmp_dir = env::temp_dir().join(format!("mibox-splits-{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

        let res = async {
            let f = File::open(p).map_err(|e| e.to_string())?;
            let mut archive = ZipArchive::new(f).map_err(|_| "Arşiv açılamadı.".to_string())?;
            let mut apk_files: Vec<String> = Vec::new();

            for i in 0..archive.len() {
                let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
                if entry.is_dir() || !entry.name().to_lowercase().ends_with(".apk") {
                    continue;
                }
                let out_apk = tmp_dir.join(format!("part_{}.apk", apk_files.len()));
                let mut out_f = File::create(&out_apk).map_err(|e| e.to_string())?;
                io::copy(&mut entry, &mut out_f).map_err(|e| e.to_string())?;
                apk_files.push(out_apk.to_string_lossy().to_string());
            }

            if apk_files.is_empty() {
                return Err("Arşiv içinde kurulabilir .apk parçası bulunamadı.".into());
            }

            let mut args: Vec<&str> = vec!["install-multiple"];
            args.extend_from_slice(&flags);
            for f_str in &apk_files {
                args.push(f_str.as_str());
            }
            let r = self.run_target_adb(&args, 240000, true).await?;
            let out = format!("{}\n{}", r.stdout, r.stderr).trim().to_string();
            let ok = out.to_lowercase().contains("success");
            self.config_store.add_history(
                &self.get_target(),
                "Split APK Kurulumu",
                None,
                &format!("{} ({} parça) → {}", base_name, apk_files.len(), out),
                ok,
                None,
            );
            if !ok {
                return Err(if out.is_empty() { "Bölünmüş APK kurulumu başarısız.".into() } else { out });
            }
            Ok(out)
        }
        .await;

        let _ = fs::remove_dir_all(&tmp_dir);
        res
    }

    // ---------- Remote Control, Screen & Media ----------

    pub async fn send_key(&self, key_code: &str) -> Result<(), String> {
        let clean: String = key_code
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect();
        self.run_shell(&format!("input keyevent {}", clean), 5000, true).await?;
        Ok(())
    }

    pub async fn send_tap(&self, x: f64, y: f64) -> Result<(), String> {
        self.run_shell(&format!("input tap {} {}", x.round() as i64, y.round() as i64), 5000, true).await?;
        Ok(())
    }

    pub async fn send_swipe(&self, x1: f64, y1: f64, x2: f64, y2: f64, dur_ms: Option<u64>) -> Result<(), String> {
        self.run_shell(
            &format!(
                "input swipe {} {} {} {} {}",
                x1.round() as i64,
                y1.round() as i64,
                x2.round() as i64,
                y2.round() as i64,
                dur_ms.unwrap_or(260)
            ),
            6000,
            true,
        )
        .await?;
        Ok(())
    }

    pub async fn send_text(&self, text: &str) -> Result<(), String> {
        if text.is_empty() {
            return Ok(());
        }
        let mut encoded = String::new();
        for ch in text.chars() {
            if ch == ' ' {
                encoded.push_str("%s");
            } else if "&|;<>()$`\\\"'*?[]#~=".contains(ch) {
                encoded.push('\\');
                encoded.push(ch);
            } else {
                encoded.push(ch);
            }
        }
        self.run_shell(&format!("input text \"{}\"", encoded), 8000, true).await?;
        Ok(())
    }

    pub async fn open_url_on_tv(&self, url: &str) -> Result<(), String> {
        let t = url.trim();
        let tl = t.to_lowercase();
        if !tl.starts_with("http://") && !tl.starts_with("https://") && !tl.starts_with("market://") {
            return Err("Geçerli bir http:// veya https:// bağlantısı girin.".into());
        }
        self.run_shell(
            &format!("am start -a android.intent.action.VIEW -d {}", sh_quote(t)),
            8000,
            true,
        )
        .await?;
        Ok(())
    }

    pub async fn get_volume(&self) -> Result<(u64, u64), String> {
        static VOL_RE: Lazy<Regex> =
            Lazy::new(|| Regex::new(r"(?i)volume is\s*(\d+)\s*in range\s*\[\d+\.\.(\d+)\]").unwrap());
        let res = self
            .run_shell(
                "cmd media_session volume --stream 3 --get 2>/dev/null || dumpsys audio | grep -A 5 'STREAM_MUSIC'",
                6000,
                false,
            )
            .await?;
        if let Some(caps) = VOL_RE.captures(&res.stdout) {
            let cur: u64 = caps[1].parse().unwrap_or(8);
            let max: u64 = caps[2].parse().unwrap_or(15).max(1);
            return Ok((cur, max));
        }
        Ok((8, 15))
    }

    pub async fn set_volume(&self, level: u64) -> Result<(), String> {
        let v = level.min(25);
        self.run_shell(
            &format!(
                "cmd media_session volume --stream 3 --set {0} 2>/dev/null || media volume --stream 3 --set {0}",
                v
            ),
            6000,
            true,
        )
        .await?;
        Ok(())
    }

    pub async fn capture_screenshot_png(&self) -> Result<Vec<u8>, String> {
        let bin = self.get_adb_path();
        let target = self.get_target();
        if bin.is_empty() || target.is_empty() {
            return Err("Cihaz bağlı değil.".into());
        }

        let mut cmd = Command::new(bin);
        cmd.args(["-s", &target, "exec-out", "screencap", "-p"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let out = timeout(Duration::from_secs(12), cmd.output())
            .await
            .map_err(|_| "Ekran görüntüsü alma zaman aşımına uğradı.".to_string())?
            .map_err(|e| e.to_string())?;

        if !out.status.success() || out.stdout.len() < 64 || out.stdout[0] != 0x89 || out.stdout[1] != 0x50 {
            let err_msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if err_msg.is_empty() {
                "TV ekran görüntüsü alınamadı (DRM korumalı içerik açık olabilir).".into()
            } else {
                err_msg
            });
        }
        Ok(out.stdout)
    }

    pub async fn save_screenshot_to_disk(&self) -> Result<(String, String), String> {
        ensure_storage_dirs();
        let buf = self.capture_screenshot_png().await?;
        let stamp = Utc::now().format("%Y-%m-%dT%H-%M-%S").to_string();
        let path = screenshot_dir().join(format!("mibox-ekran-{}.png", stamp));
        fs::write(&path, &buf).map_err(|e| e.to_string())?;
        let data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&buf)
        );
        Ok((path.to_string_lossy().to_string(), data_url))
    }

    // ---------- Performance, Display, RAM Sweep & Launcher Guard ----------

    pub async fn trim_caches(&self) -> Result<String, String> {
        let res = self.run_shell("pm trim-caches 999999999999999", 15000, true).await?;
        self.config_store.add_history(
            &self.get_target(),
            "Önbellek Temizleme (trim-caches)",
            None,
            "Uygulama önbellekleri temizlendi",
            res.code == 0,
            None,
        );
        Ok("Tüm geçici uygulama önbellekleri temizlendi.".into())
    }

    pub async fn set_animation_scale(&self, scale: &str) -> Result<(), String> {
        if !matches!(scale, "0" | "0.5" | "1") {
            return Err("Geçersiz animasyon ölçeği.".into());
        }
        let cmd = format!(
            "settings put global window_animation_scale {0}; settings put global transition_animation_scale {0}; settings put global animator_duration_scale {0}",
            scale
        );
        self.run_shell(&cmd, 8000, true).await?;
        self.config_store.add_history(
            &self.get_target(),
            "Animasyon Hızı Ayarı",
            None,
            &format!("Ölçek: {}x", scale),
            true,
            None,
        );
        Ok(())
    }

    pub async fn set_display_size(&self, size_or_reset: &str) -> Result<(), String> {
        static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\d{3,5}x\d{3,5}$").unwrap());
        let s = size_or_reset.trim();
        if s == "reset" {
            self.run_shell("wm size reset", 6000, true).await?;
        } else if RE.is_match(s) {
            self.run_shell(&format!("wm size {}", s), 6000, true).await?;
        } else {
            return Err("Geçerli bir çözünürlük girin (örn. 1920x1080).".into());
        }
        Ok(())
    }

    pub async fn set_display_density(&self, dpi_or_reset: &str) -> Result<(), String> {
        static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\d{2,4}$").unwrap());
        let s = dpi_or_reset.trim();
        if s == "reset" {
            self.run_shell("wm density reset", 6000, true).await?;
        } else if RE.is_match(s) {
            self.run_shell(&format!("wm density {}", s), 6000, true).await?;
        } else {
            return Err("Geçerli bir DPI değeri girin (örn. 320).".into());
        }
        Ok(())
    }

    pub async fn set_overscan(&self, l: i32, t: i32, r: i32, b: i32) -> Result<(), String> {
        if l == 0 && t == 0 && r == 0 && b == 0 {
            self.run_shell("wm overscan reset", 6000, true).await?;
        } else {
            self.run_shell(&format!("wm overscan {},{},{},{}", l, t, r, b), 6000, true).await?;
        }
        Ok(())
    }

    pub async fn list_background_permissions(&self) -> Result<Vec<BackgroundAppEntry>, String> {
        let script = "for p in $(pm list packages -3 --user 0 2>/dev/null | cut -d: -f2 | head -n 60); do echo \"===BGPKG:$p===\"; cmd appops get \"$p\" RUN_IN_BACKGROUND 2>/dev/null; done";
        let res = self.run_shell(script, 12000, false).await?;

        let cfg = self.config_store.get();
        let mut out = Vec::new();
        let mut cur_pkg = String::new();
        let mut cur_buf = String::new();

        let flush_pkg = |pkg: &str, buf: &str, out_vec: &mut Vec<BackgroundAppEntry>| {
            if !is_valid_package_name(pkg) {
                return;
            }
            let lower = buf.to_lowercase();
            let state = if lower.contains("ignore") {
                "ignore"
            } else if lower.contains("allow") {
                "allow"
            } else {
                "default"
            };
            let meta = lookup_package_meta(pkg);
            out_vec.push(BackgroundAppEntry {
                name: cfg.custom_labels.get(pkg).cloned().unwrap_or(meta.name),
                pkg: pkg.to_string(),
                run_in_background: state.into(),
            });
        };

        for line in res.stdout.lines() {
            let t = line.trim();
            if let Some(rest) = t.strip_prefix("===BGPKG:") {
                if let Some(p) = rest.strip_suffix("===") {
                    if !cur_pkg.is_empty() {
                        flush_pkg(&cur_pkg, &cur_buf, &mut out);
                    }
                    cur_pkg = p.trim().to_string();
                    cur_buf.clear();
                    continue;
                }
            }
            if !cur_pkg.is_empty() {
                cur_buf.push_str(t);
                cur_buf.push('\n');
            }
        }
        if !cur_pkg.is_empty() {
            flush_pkg(&cur_pkg, &cur_buf, &mut out);
        }

        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(out)
    }

    pub async fn set_background_permission(&self, pkg: &str, allow: bool) -> Result<(), String> {
        self.assert_safe_package(pkg, true)?;
        let mode = if allow { "allow" } else { "ignore" };
        self.run_shell(&format!("cmd appops set {} RUN_IN_BACKGROUND {}", sh_quote(pkg), mode), 6000, true).await?;
        Ok(())
    }

    pub async fn list_running_processes(&self) -> Result<Vec<RunningProcessEntry>, String> {
        let script = [
            "echo '===PS==='; ps -A -o PID,USER,RSS,NAME 2>/dev/null || ps -o PID,USER,RSS,NAME 2>/dev/null",
            "echo '===SYS==='; pm list packages -s --user 0 2>/dev/null",
        ]
        .join("; ");

        let res = self.run_shell(&script, 12000, false).await?;
        let (ps_part, sys_part) = res.stdout.split_once("===SYS===").unwrap_or((&res.stdout, ""));
        let sys_set: HashSet<String> = sys_part
            .lines()
            .filter_map(|l| l.trim().strip_prefix("package:"))
            .map(|s| s.trim().to_string())
            .collect();

        let cfg = self.config_store.get();
        let parsed = parse_top_processes(&ps_part.replace("===PS===", ""));
        Ok(parsed
            .into_iter()
            .take(60)
            .map(|(pid, user, rss_kb, pkg)| {
                let meta = lookup_package_meta(&pkg);
                let is_system = sys_set.contains(&pkg);
                let is_protected = cfg.protected_packages.contains(&pkg)
                    || meta.category.as_deref() == Some("dokunma");
                RunningProcessEntry {
                    pid,
                    user,
                    rss_mb: ((rss_kb as f64 / 1024.0).round() as u64).max(1),
                    name: cfg.custom_labels.get(&pkg).cloned().unwrap_or(meta.name),
                    pkg,
                    is_system,
                    is_protected,
                }
            })
            .collect())
    }

    pub async fn sweep_background_ram(&self) -> Result<RamSweepResult, String> {
        let before_res = self.run_shell("cat /proc/meminfo", 6000, false).await?;
        let (_, before_used, _, _) = parse_mem_info(&before_res.stdout);

        let procs = self.list_running_processes().await?;
        let launchers = self.get_launcher_state().await.unwrap_or_default();
        let active_ln: HashSet<String> = launchers.into_iter().filter(|l| l.enabled).map(|l| l.pkg).collect();

        let mut kill_set = Vec::new();
        for p in procs {
            if !p.is_system && !p.is_protected && !active_ln.contains(&p.pkg) && !kill_set.contains(&p.pkg) {
                kill_set.push(p.pkg);
            }
        }

        for pkg in &kill_set {
            let _ = self.run_shell(&format!("am force-stop {}", sh_quote(pkg)), 5000, false).await;
        }
        let _ = self.run_shell("am kill-all 2>/dev/null", 6000, false).await;

        let after_res = self.run_shell("cat /proc/meminfo", 6000, false).await?;
        let (_, after_used, _, _) = parse_mem_info(&after_res.stdout);
        let freed_mb = before_used.saturating_sub(after_used);

        self.config_store.add_history(
            &self.get_target(),
            "RAM Turbo Süpürme",
            None,
            &format!("{} arka plan uygulaması durduruldu (+{} MB boşaltıldı)", kill_set.len(), freed_mb),
            true,
            None,
        );

        Ok(RamSweepResult {
            stopped_count: kill_set.len(),
            freed_mb,
            before_used_mb: before_used,
            after_used_mb: after_used,
        })
    }

    pub async fn get_launcher_state(&self) -> Result<Vec<LauncherEntry>, String> {
        let script = [
            "echo '===ALL==='; pm list packages --user 0",
            "echo '===DIS==='; pm list packages -d --user 0",
            "echo '===HOME==='; cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null",
            "echo '===QUERY==='; cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null",
        ]
        .join("; ");

        let res = self.run_shell(&script, 12000, false).await?;
        let mut sections: HashMap<String, String> = HashMap::new();
        let mut cur = String::new();
        for line in res.stdout.lines() {
            let t = line.trim();
            if t.starts_with("===") && t.ends_with("===") {
                cur = t[3..t.len() - 3].to_string();
                sections.insert(cur.clone(), String::new());
            } else if !cur.is_empty() {
                if let Some(b) = sections.get_mut(&cur) {
                    b.push_str(t);
                    b.push('\n');
                }
            }
        }

        let extract_pkgs = |key: &str| -> HashSet<String> {
            sections
                .get(key)
                .map_or("", String::as_str)
                .lines()
                .filter_map(|l| l.trim().strip_prefix("package:"))
                .map(|s| s.trim().to_string())
                .collect()
        };

        let all_set = extract_pkgs("ALL");
        let dis_set = extract_pkgs("DIS");
        let mut candidates = HashSet::new();

        for &st in STOCK_TV_LAUNCHERS {
            if all_set.contains(st) || dis_set.contains(st) {
                candidates.insert(st.to_string());
            }
        }
        for cu in [
            "com.spocky.projengmenu",
            "me.efdev.flauncher",
            "ca.dstudio.atvlauncher.pro",
            "ca.dstudio.atvlauncher.free",
            "com.wolf.google.lm",
            "com.sweenwolf.wolf",
        ] {
            if all_set.contains(cu) || dis_set.contains(cu) {
                candidates.insert(cu.to_string());
            }
        }
        for line in sections.get("QUERY").map_or("", String::as_str).lines() {
            if let Some((pkg, _)) = line.trim().split_once('/') {
                if is_valid_package_name(pkg) && !pkg.contains("settings") {
                    candidates.insert(pkg.to_string());
                }
            }
        }

        let mut current_home = String::new();
        for line in sections.get("HOME").map_or("", String::as_str).lines() {
            if let Some((pkg, _)) = line.trim().split_once('/') {
                if is_valid_package_name(pkg) {
                    current_home = pkg.to_string();
                }
            }
        }

        let mut out = Vec::new();
        for pkg in candidates {
            let is_stock = STOCK_TV_LAUNCHERS.contains(&pkg.as_str());
            let enabled = all_set.contains(&pkg) && !dis_set.contains(&pkg);
            let meta = lookup_package_meta(&pkg);
            let name = known_custom_launcher_name(&pkg)
                .map(String::from)
                .unwrap_or(meta.name);
            let is_default = pkg == current_home || (current_home.is_empty() && enabled && !is_stock);
            out.push(LauncherEntry {
                pkg,
                name,
                is_stock,
                enabled,
                is_default,
            });
        }
        out.sort_by_key(|x| x.is_stock);
        Ok(out)
    }

    pub async fn activate_custom_launcher(&self, target_pkg: &str) -> Result<(), String> {
        if !is_valid_package_name(target_pkg) {
            return Err("Geçersiz başlatıcı paketi.".into());
        }
        self.run_shell(&format!("pm enable {}", sh_quote(target_pkg)), 8000, true).await?;
        let current = self.get_launcher_state().await?;
        if !can_safely_disable_stock_launcher(&current) {
            return Err(
                "Güvenlik Kilidi: Cihazda etkin bir alternatif başlatıcı doğrulanamadığı için stok başlatıcı devre dışı bırakılmadı.".into(),
            );
        }
        for &stock_pkg in STOCK_TV_LAUNCHERS {
            if stock_pkg == target_pkg {
                continue;
            }
            if current.iter().any(|x| x.pkg == stock_pkg && x.enabled) {
                let _ = self
                    .run_shell(&format!("pm disable-user --user 0 {}", sh_quote(stock_pkg)), 8000, true)
                    .await;
            }
        }
        let _ = self.send_key("3").await;
        self.config_store.add_history(
            &self.get_target(),
            "Özel Başlatıcı Etkinleştirildi",
            Some(target_pkg.to_string()),
            &format!("{} varsayılan ana ekran yapıldı", target_pkg),
            true,
            None,
        );
        Ok(())
    }

    pub async fn restore_stock_launcher(&self) -> Result<(), String> {
        for &stock_pkg in STOCK_TV_LAUNCHERS {
            let q = sh_quote(stock_pkg);
            let _ = self
                .run_shell(
                    &format!("cmd package install-existing --user 0 {0} 2>/dev/null; pm enable {0} 2>/dev/null", q),
                    8000,
                    false,
                )
                .await;
        }
        let _ = self.send_key("3").await;
        self.config_store.add_history(
            &self.get_target(),
            "Stok Google TV Başlatıcı Geri Yüklendi",
            None,
            "Orijinal TV ana ekran başlatıcısı yeniden etkinleştirildi",
            true,
            None,
        );
        Ok(())
    }

    pub async fn get_power_sleep_state(&self) -> Result<PowerSleepState, String> {
        let res = self
            .run_shell(
                "settings get global stay_on_while_plugged_in; settings get system screen_off_timeout",
                6000,
                false,
            )
            .await?;
        let lines: Vec<&str> = res.stdout.lines().map(str::trim).collect();
        let stay_val: u64 = lines.first().and_then(|s| s.parse().ok()).unwrap_or(0);
        let timeout_val: u64 = lines
            .get(1)
            .and_then(|s| s.parse().ok())
            .filter(|&v| v > 0)
            .unwrap_or(1_800_000);
        Ok(PowerSleepState {
            stay_awake: stay_val > 0,
            screen_off_timeout_ms: timeout_val,
        })
    }

    pub async fn set_power_sleep_state(&self, stay_awake: bool, timeout_ms: u64) -> Result<(), String> {
        let clean = timeout_ms.clamp(60_000, 86_400_000);
        let stay_cmd = if stay_awake { "svc power stayon true" } else { "svc power stayon false" };
        self.run_shell(&format!("{}; settings put system screen_off_timeout {}", stay_cmd, clean), 8000, true).await?;
        self.config_store.add_history(
            &self.get_target(),
            "Uyku & Uyanık Kalma Ayarı",
            None,
            &format!("Uyanık Tut: {} · Zaman Aşımı: {} dk", if stay_awake { "Açık" } else { "Kapalı" }, clean / 60_000),
            true,
            None,
        );
        Ok(())
    }

    pub async fn measure_link_quality(&self) -> PingDiagnostics {
        if !self.is_connected() {
            return PingDiagnostics {
                host: "-".into(),
                reachable: false,
                adb_rtt_ms: None,
            };
        }
        let target = self.get_target();
        let t0 = Instant::now();
        if let Ok(res) = self.run_shell("echo mibox_pong", 5000, false).await {
            let ok = res.code == 0 && res.stdout.contains("mibox_pong");
            return PingDiagnostics {
                host: target,
                reachable: ok,
                adb_rtt_ms: if ok { Some(t0.elapsed().as_millis().max(1) as u64) } else { None },
            };
        }
        PingDiagnostics {
            host: target,
            reachable: false,
            adb_rtt_ms: None,
        }
    }

    // ---------- Network, Private DNS, Bluetooth/HDMI-CEC & /sdcard Explorer ----------

    pub async fn set_private_dns(&self, mode: &str, hostname: Option<&str>) -> Result<(), String> {
        static HOST_DNS_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$").unwrap());
        if mode == "hostname" {
            let h = hostname.unwrap_or("").trim();
            if !HOST_DNS_RE.is_match(h) {
                return Err("Geçerli bir Private DNS sunucu adresi girin (örn. dns.adguard-dns.com).".into());
            }
            self.run_shell(
                &format!(
                    "settings put global private_dns_mode hostname; settings put global private_dns_specifier {}",
                    sh_quote(h)
                ),
                8000,
                true,
            )
            .await?;
        } else if matches!(mode, "off" | "opportunistic") {
            self.run_shell(&format!("settings put global private_dns_mode {}", mode), 8000, true).await?;
        }
        Ok(())
    }

    pub async fn inspect_package(&self, pkg: &str) -> Result<PackageInspectDetail, String> {
        self.assert_safe_package(pkg, true)?;
        let q = sh_quote(pkg);
        let script = format!(
            "echo '===PATHS==='; pm path {0}; echo '===STAT==='; for p in $(pm path {0} | cut -d: -f2); do stat -c %s \"$p\" 2>/dev/null || wc -c < \"$p\" 2>/dev/null; done; echo '===DUMP==='; dumpsys package {0}",
            q
        );
        let res = self.run_shell(&script, 15000, false).await?;
        let (before_stat, after_stat) = res.stdout.split_once("===STAT===").unwrap_or((&res.stdout, ""));
        let (stat_part, dump_part) = after_stat.split_once("===DUMP===").unwrap_or((after_stat, ""));

        let cfg = self.config_store.get();
        let meta = lookup_package_meta(pkg);
        let name = cfg.custom_labels.get(pkg).cloned().unwrap_or(meta.name);
        Ok(parse_dumpsys_package(
            pkg,
            &name,
            dump_part,
            &before_stat.replace("===PATHS===", ""),
            stat_part,
        ))
    }

    pub async fn open_tv_app_settings(&self, pkg: &str) -> Result<(), String> {
        self.assert_safe_package(pkg, true)?;
        self.run_shell(
            &format!(
                "am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d {}",
                sh_quote(&format!("package:{}", pkg))
            ),
            8000,
            true,
        )
        .await?;
        Ok(())
    }

    pub async fn get_bluetooth_and_cec_state(&self) -> Result<BluetoothCecState, String> {
        let script = [
            "echo '===CEC==='; settings get global hdmi_control_enabled",
            "echo '===BTSET==='; settings get global bluetooth_on",
            "echo '===BTDUMP==='; dumpsys bluetooth_manager 2>/dev/null | head -n 220",
        ]
        .join("; ");
        let res = self.run_shell(&script, 10000, false).await?;
        let (before_dump, dump_txt) = res.stdout.split_once("===BTDUMP===").unwrap_or((&res.stdout, ""));
        let (cec_part, bt_set_part) = before_dump.split_once("===BTSET===").unwrap_or((before_dump, ""));
        let cec_flag = cec_part.replace("===CEC===", "").trim().to_string();
        let bt_flag = bt_set_part.trim().to_string();

        let (parsed_en, devices) = parse_bluetooth_devices(dump_txt);
        Ok(BluetoothCecState {
            bt_enabled: bt_flag == "1" || parsed_en,
            hdmi_cec_enabled: cec_flag != "0",
            devices,
        })
    }

    pub async fn set_bluetooth_enabled(&self, enable: bool) -> Result<(), String> {
        self.run_shell(&format!("svc bluetooth {}", if enable { "enable" } else { "disable" }), 8000, true).await?;
        Ok(())
    }

    pub async fn set_hdmi_cec_enabled(&self, enable: bool) -> Result<(), String> {
        self.run_shell(
            &format!("settings put global hdmi_control_enabled {}", if enable { "1" } else { "0" }),
            8000,
            true,
        )
        .await?;
        Ok(())
    }

    pub async fn open_tv_bluetooth_settings(&self) -> Result<(), String> {
        self.run_shell("am start -a android.settings.BLUETOOTH_SETTINGS", 8000, true).await?;
        Ok(())
    }

    pub async fn list_remote_dir(&self, remote_path: &str) -> Result<Vec<RemoteFileEntry>, String> {
        let clean = if remote_path.trim().is_empty() { "/sdcard" } else { remote_path.trim() };
        let res = self.run_shell(&format!("ls -la {}", sh_quote(&format!("{}/", clean))), 10000, false).await?;
        Ok(parse_ls_la(&res.stdout, clean))
    }

    pub async fn push_file(&self, local_path: &str, remote_dir: &str) -> Result<(), String> {
        let base = Path::new(local_path)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("dosya");
        let target_path = format!("{}/{}", remote_dir.trim_end_matches('/'), base);
        let res = self.run_target_adb(&["push", local_path, &target_path], 180000, true).await?;
        if res.code != 0 {
            return Err(format!("{}\n{}", res.stdout, res.stderr).trim().to_string());
        }
        Ok(())
    }

    pub async fn pull_file(&self, remote_path: &str, local_dest: &str) -> Result<(), String> {
        let res = self.run_target_adb(&["pull", remote_path, local_dest], 180000, true).await?;
        if res.code != 0 {
            return Err(format!("{}\n{}", res.stdout, res.stderr).trim().to_string());
        }
        Ok(())
    }

    pub async fn mkdir_remote(&self, remote_path: &str) -> Result<(), String> {
        let res = self.run_shell(&format!("mkdir -p {}", sh_quote(remote_path)), 8000, true).await?;
        if res.code != 0 {
            return Err("Klasör oluşturulamadı.".into());
        }
        Ok(())
    }

    pub async fn delete_remote(&self, remote_path: &str) -> Result<(), String> {
        let t = remote_path.trim();
        if t.is_empty() || matches!(t, "/" | "/sdcard" | "/storage" | "/system") {
            return Err("Kök dizinler silinemez.".into());
        }
        let res = self.run_shell(&format!("rm -rf {}", sh_quote(t)), 12000, true).await?;
        if res.code != 0 {
            return Err("Öğe silinemedi.".into());
        }
        Ok(())
    }

    pub async fn rename_remote(&self, old_path: &str, new_path: &str) -> Result<(), String> {
        let res = self
            .run_shell(&format!("mv {} {}", sh_quote(old_path), sh_quote(new_path)), 8000, true)
            .await?;
        if res.code != 0 {
            return Err("Yeniden adlandırılamadı.".into());
        }
        Ok(())
    }

    pub async fn preview_remote_file(&self, remote_path: &str, size_bytes: Option<u64>) -> Result<RemoteFilePreview, String> {
        if size_bytes.unwrap_or(0) > 4 * 1024 * 1024 {
            return Err("Önizleme yalnızca 4 MB altındaki metin ve görsel dosyalar için desteklenir.".into());
        }
        let ext = Path::new(remote_path)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let mime = match ext.as_str() {
            "png" => Some("image/png"),
            "jpg" | "jpeg" => Some("image/jpeg"),
            "webp" => Some("image/webp"),
            "gif" => Some("image/gif"),
            _ => None,
        };

        let tmp = env::temp_dir().join(format!("mibox-prev-{}.{}", Uuid::new_v4(), ext));
        let tmp_str = tmp.to_string_lossy().to_string();
        let res = async {
            let pull_res = self.run_target_adb(&["pull", remote_path, &tmp_str], 20000, false).await?;
            if pull_res.code != 0 || !tmp.exists() {
                return Err("Dosya önizleme için okunamadı.".into());
            }
            let buf = fs::read(&tmp).map_err(|e| e.to_string())?;
            let name = remote_path.rsplit('/').next().unwrap_or(remote_path).to_string();
            if let Some(m) = mime {
                Ok(RemoteFilePreview {
                    name,
                    path: remote_path.to_string(),
                    kind: "image".into(),
                    content: format!("data:{};base64,{}", m, base64::engine::general_purpose::STANDARD.encode(&buf)),
                    size_bytes: buf.len(),
                })
            } else {
                let slice = &buf[..buf.len().min(65536)];
                Ok(RemoteFilePreview {
                    name,
                    path: remote_path.to_string(),
                    kind: "text".into(),
                    content: String::from_utf8_lossy(slice).to_string(),
                    size_bytes: buf.len(),
                })
            }
        }
        .await;

        let _ = fs::remove_file(&tmp);
        res
    }

    pub async fn run_macro(&self, macro_def: &RemoteMacro) -> Result<(), String> {
        for step in &macro_def.steps {
            match step.kind.as_str() {
                "key" => {
                    let _ = self.send_key(&step.value).await;
                }
                "launch" => {
                    let _ = self.launch_app(&step.value).await;
                }
                "ramsweep" => {
                    let _ = self.sweep_background_ram().await;
                }
                "anim0" => {
                    let _ = self.set_animation_scale("0").await;
                }
                "volume" => {
                    let _ = self.set_volume(step.value.parse().unwrap_or(5)).await;
                }
                _ => {}
            }
            tokio::time::sleep(Duration::from_millis(320)).await;
        }
        self.config_store.add_history(
            &self.get_target(),
            &format!("Makro Çalıştırıldı: {}", macro_def.name),
            None,
            &format!("{} adım tamamlandı", macro_def.steps.len()),
            true,
            None,
        );
        Ok(())
    }

    pub async fn execute_user_shell(&self, command: &str) -> Result<ExecResult, String> {
        if command.trim().is_empty() {
            return Ok(ExecResult {
                code: 0,
                stdout: String::new(),
                stderr: String::new(),
            });
        }
        self.run_shell(command.trim(), 20000, true).await
    }

    pub async fn reboot_device(&self, mode: &str) -> Result<(), String> {
        match mode {
            "recovery" | "bootloader" => {
                self.run_target_adb(&["reboot", mode], 10000, true).await?;
            }
            _ => {
                self.run_target_adb(&["reboot"], 10000, true).await?;
            }
        }
        self.inner.lock().unwrap().connected = false;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::debloat_db::{debloat_profiles, lookup_package_meta, validate_profile_safety};
    use crate::sanitize::{is_valid_host_or_target, is_valid_package_name, sanitize_text};

    #[test]
    fn parses_adb_devices_list() {
        let raw = "List of devices attached\n192.168.1.45:5555      device product:oneday model:MIBOX4 device:oneday transport_id:3\nemulator-5554          unauthorized";
        let list = parse_adb_devices(raw);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].serial, "192.168.1.45:5555");
        assert_eq!(list[0].model.as_deref(), Some("MIBOX4"));
        assert_eq!(list[1].state, "unauthorized");
    }

    #[test]
    fn parses_meminfo_df_and_getprop() {
        let props = parse_getprop_map("[ro.product.model]: [Mi Box S]\n[ro.build.version.release]: [12]");
        assert_eq!(props.get("ro.product.model").map(String::as_str), Some("Mi Box S"));

        let (tot, used, avail, pct) =
            parse_mem_info("MemTotal:        2048000 kB\nMemFree:          200000 kB\nMemAvailable:     921600 kB\n");
        assert_eq!((tot, used, avail, pct), (2000, 1100, 900, 55));

        let (dtot, dused, _, dpct) = parse_df_data(
            "Filesystem     1K-blocks    Used Available Use% Mounted on\n/dev/block/dm-2  5767168 2883584   2883584  50% /data",
        );
        assert_eq!(dtot, 5.5);
        assert_eq!(dused, 2.75);
        assert_eq!(dpct, 50);
    }

    #[test]
    fn parses_ls_display_processes_and_launcher_guard() {
        let ls = "total 24\n-rw-rw----  1 root sdcard_rw 1048576 2026-10-02 15:30 test.apk\ndrwxrwx--x  4 root sdcard_rw    4096 2026-10-02 14:10 Download";
        let entries = parse_ls_la(ls, "/sdcard");
        assert_eq!(entries.len(), 2);
        assert!(entries[0].is_dir);
        assert_eq!(entries[0].name, "Download");

        let (phys, act, _, dpi, hz) = parse_display_info(
            "Physical size: 3840x2160\nOverride size: 1920x1080",
            "Physical density: 320",
            "fps=59.94",
        );
        assert_eq!(phys, "3840x2160");
        assert_eq!(act, "1920x1080");
        assert_eq!(dpi, "320 dpi");
        assert_eq!(hz, "60 Hz");

        let procs = parse_top_processes(
            "PID USER RSS NAME\n2 root 0 [kthreadd]\n2811 u0_a84 245760 org.xbmc.kodi:service",
        );
        assert_eq!(procs.len(), 1);
        assert_eq!(procs[0].3, "org.xbmc.kodi");

        assert!(!can_safely_disable_stock_launcher(&[LauncherEntry {
            pkg: "com.google.android.tvlauncher".into(),
            name: "Stock".into(),
            is_stock: true,
            enabled: true,
            is_default: true,
        }]));
    }

    #[test]
    fn parses_xray_bluetooth_and_validates_debloat_profiles() {
        let dump = "Package [org.smarttube.stable]:\n versionCode=795 minSdk=21 targetSdk=34\n versionName=25.40\n installerPackageName=null\n android.permission.RECORD_AUDIO: granted=true";
        let xr = parse_dumpsys_package(
            "org.smarttube.stable",
            "SmartTube",
            dump,
            "package:/data/app/base.apk",
            "26214400",
        );
        assert_eq!(xr.version_name, "25.40");
        assert_eq!(xr.apk_size_mb, Some(25.0));
        assert!(xr.granted_permissions.contains(&"android.permission.RECORD_AUDIO".to_string()));

        let (bt_on, bt_devs) = parse_bluetooth_devices(
            "enabled: true\n  AA:11:22:33:44:55 [BR/EDR] Xiaomi Remote (connected)",
        );
        assert!(bt_on);
        assert_eq!(bt_devs.len(), 1);
        assert!(bt_devs[0].connected);

        for prof in debloat_profiles() {
            let (valid, rejected) = validate_profile_safety(&prof.key);
            assert!(!valid.is_empty());
            assert!(rejected.is_empty());
        }
        assert_eq!(lookup_package_meta("com.android.shell").category.as_deref(), Some("dokunma"));
        assert!(is_valid_package_name("org.smarttube.stable"));
        assert!(!is_valid_host_or_target("bad;host"));
        assert!(sanitize_text("IP 192.168.1.50:5555", &[]).contains("<yerel-ip>:<port>"));
    }
}
