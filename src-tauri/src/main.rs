// src-tauri/src/main.rs — Native Tauri v2 + Rust Entry Point, CLI Flags & IPC Router
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adb_engine;
mod catalog_service;
mod config_store;
mod debloat_db;
mod models;
mod network_service;
mod paths;
mod sanitize;
mod scrcpy_service;
mod snapshot_service;
mod stream_service;

use adb_engine::AdbEngine;
use catalog_service::{download_catalog_apk, download_custom_url_package, tv_catalog, tv_categories};
use chrono::Local;
use config_store::ConfigStore;
use debloat_db::{
    add_user_favorite, debloat_profiles, load_user_favorites, remove_user_favorite,
    validate_profile_safety, DOKUNMA_LIST, GUVENLI_LIST, OPSIYONEL_LIST, RISKLI_LIST,
};
use models::*;
use network_service::{detect_local_subnet_prefix, scan_lan_adb_hosts};
use paths::*;
use sanitize::sanitize_text;
use scrcpy_service::{find_scrcpy_executable, launch_scrcpy};
use serde_json::json;
use snapshot_service::{
    apply_snapshot, capture_snapshot, delete_snapshot, list_snapshots, preview_snapshot_diff,
};
use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use stream_service::StreamService;
use tauri::{AppHandle, Emitter, Manager, State};

const APP_VERSION: &str = "3.0.2";
const MAX_LOGS: usize = 1500;

struct AppState {
    config_store: Arc<ConfigStore>,
    adb: Arc<AdbEngine>,
    stream: Arc<StreamService>,
    logs: Arc<Mutex<Vec<LogEntry>>>,
    app_handle: Arc<Mutex<Option<AppHandle>>>,
    is_selftest: bool,
}

fn push_log_entry(
    level: &str,
    raw_msg: &str,
    target_hint: &str,
    cfg: &ConfigStore,
    logs: &Mutex<Vec<LogEntry>>,
    app_slot: &Mutex<Option<AppHandle>>,
    seq: &AtomicU64,
) {
    let extras = if target_hint.is_empty() {
        Vec::new()
    } else {
        vec![target_hint.to_string()]
    };
    let safe_msg = sanitize_text(raw_msg, &extras);
    let now = Local::now();
    let ts = now.format("%H:%M:%S.%3f").to_string();
    let entry = LogEntry {
        id: seq.fetch_add(1, Ordering::Relaxed),
        ts: ts.clone(),
        level: level.to_string(),
        message: safe_msg.clone(),
    };

    {
        let mut buf = logs.lock().unwrap_or_else(|e| e.into_inner());
        buf.push(entry.clone());
        if buf.len() > MAX_LOGS {
            buf.remove(0);
        }
    }

    if cfg.get().log_to_file {
        let day = now.format("%Y-%m-%d").to_string();
        let lf = log_dir().join(format!("mibox-{}.log", day));
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(lf) {
            let _ = writeln!(f, "[{}] [{}] {}", ts, level, safe_msg);
        }
    }

    if let Some(app) = app_slot.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = app.emit("event:logEntry", &entry);
    }
}

async fn broadcast_connection(state: &AppState) {
    let st = state.adb.get_connection_state().await;
    if let Some(app) = state.app_handle.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        let _ = app.emit("event:connectionChanged", &st);
    }
}

// ---------- Dialog & OS Shell Commands ----------

#[derive(serde::Deserialize)]
struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

#[tauri::command]
async fn dialog_pick_file(filters: Option<Vec<DialogFilter>>) -> Option<String> {
    tokio::task::spawn_blocking(move || {
        let mut dlg = rfd::FileDialog::new();
        if let Some(flist) = filters {
            for f in flist {
                let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
                dlg = dlg.add_filter(&f.name, &exts);
            }
        }
        dlg.pick_file().map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn dialog_pick_multi_files(filters: Option<Vec<DialogFilter>>) -> Vec<String> {
    tokio::task::spawn_blocking(move || {
        let mut dlg = rfd::FileDialog::new();
        if let Some(flist) = filters {
            for f in flist {
                let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
                dlg = dlg.add_filter(&f.name, &exts);
            }
        }
        dlg.pick_files()
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn dialog_save_file(default_name: String) -> Option<String> {
    tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_file_name(&default_name)
            .save_file()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
fn frontend_ready(app: AppHandle, state: State<'_, AppState>) {
    if state.is_selftest {
        let marker = env::current_dir()
            .unwrap_or_else(|_| std::path::PathBuf::from("."))
            .join("mibox-selftest-ok.txt");
        let _ = fs::write(marker, "SELFTEST_OK\n");
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            app.exit(0);
        });
    }
}

#[tauri::command]
async fn window_open_external(url: String) -> Result<(), String> {
    let lower = url.trim().to_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        open::that(url.trim()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn window_open_folder(kind: String) -> Result<(), String> {
    ensure_storage_dirs();
    let dir = match kind.as_str() {
        "backups" => backup_dir(),
        "snapshots" => snapshot_dir(),
        "screenshots" => screenshot_dir(),
        "downloads" => download_dir(),
        "logs" => log_dir(),
        _ => DATA_ROOT.clone(),
    };
    open::that(dir).map_err(|e| e.to_string())
}

// ---------- Connection & Device ----------

#[tauri::command]
async fn adb_get_state(state: State<'_, AppState>) -> Result<ConnectionState, String> {
    Ok(state.adb.get_connection_state().await)
}

#[tauri::command]
async fn adb_list_devices(state: State<'_, AppState>) -> Result<Vec<AdbDeviceEntry>, String> {
    state.adb.list_devices().await
}

#[tauri::command]
async fn adb_connect(state: State<'_, AppState>, host: String, port: Option<String>) -> Result<ConnectionState, String> {
    let st = state.adb.connect(&host, port.as_deref()).await?;
    broadcast_connection(&state).await;
    Ok(st)
}

#[tauri::command]
async fn adb_disconnect(state: State<'_, AppState>) -> Result<ConnectionState, String> {
    state.stream.dispose_all();
    let st = state.adb.disconnect().await;
    broadcast_connection(&state).await;
    Ok(st)
}

#[tauri::command]
async fn adb_pair(state: State<'_, AppState>, host_port: String, code: String) -> Result<String, String> {
    state.adb.pair_device(&host_port, &code).await
}

#[tauri::command]
async fn adb_enable_tcpip(state: State<'_, AppState>, port: Option<u16>) -> Result<String, String> {
    state.adb.enable_tcpip(port).await
}

#[tauri::command]
async fn adb_get_overview(state: State<'_, AppState>) -> Result<DeviceOverview, String> {
    state.adb.get_overview().await
}

#[tauri::command]
async fn adb_reboot(state: State<'_, AppState>, mode: String) -> Result<(), String> {
    state.adb.reboot_device(&mode).await?;
    broadcast_connection(&state).await;
    Ok(())
}

// ---------- Packages, Debloat & X-Ray ----------

#[tauri::command]
async fn pkg_list(state: State<'_, AppState>) -> Result<Vec<PackageInfo>, String> {
    state.adb.list_packages().await
}

#[tauri::command]
async fn pkg_launch(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.launch_app(&pkg).await
}

#[tauri::command]
async fn pkg_force_stop(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.force_stop_app(&pkg).await
}

#[tauri::command]
async fn pkg_set_enabled(state: State<'_, AppState>, pkg: String, enable: bool) -> Result<(), String> {
    state.adb.set_package_enabled(&pkg, enable).await
}

#[tauri::command]
async fn pkg_uninstall(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.uninstall_user0(&pkg).await
}

#[tauri::command]
async fn pkg_restore(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.restore_package(&pkg).await
}

#[tauri::command]
async fn pkg_clear_data(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.clear_app_data(&pkg).await
}

#[tauri::command]
async fn pkg_backup_apk(state: State<'_, AppState>, pkg: String) -> Result<String, String> {
    state.adb.backup_apk(&pkg).await
}

#[tauri::command]
async fn pkg_inspect(state: State<'_, AppState>, pkg: String) -> Result<PackageInspectDetail, String> {
    state.adb.inspect_package(&pkg).await
}

#[tauri::command]
async fn pkg_open_tv_settings(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.open_tv_app_settings(&pkg).await
}

#[tauri::command]
async fn pkg_install_file(state: State<'_, AppState>, file_path: String, opts: Option<InstallOpts>) -> Result<String, String> {
    state.adb.install_apk_or_bundle(&file_path, opts).await
}

#[tauri::command]
async fn debloat_meta() -> serde_json::Value {
    json!({
        "profiles": debloat_profiles(),
        "dbCounts": {
            "guvenli": GUVENLI_LIST.len(),
            "opsiyonel": OPSIYONEL_LIST.len(),
            "riskli": RISKLI_LIST.len(),
            "dokunma": DOKUNMA_LIST.len(),
            "favoriler": load_user_favorites().len()
        }
    })
}

#[tauri::command]
async fn debloat_add_favorite(pkg: String, name: String, desc: String) -> Result<bool, String> {
    add_user_favorite(&pkg, &name, &desc)
}

#[tauri::command]
async fn debloat_remove_favorite(pkg: String) -> bool {
    remove_user_favorite(&pkg)
}

#[tauri::command]
async fn debloat_run_profile(state: State<'_, AppState>, profile_key: String) -> Result<serde_json::Value, String> {
    let Some(prof) = debloat_profiles().into_iter().find(|p| p.key == profile_key) else {
        return Err("Profil bulunamadı.".into());
    };
    let (valid, _) = validate_profile_safety(&profile_key);
    let live = state.adb.list_packages().await?;
    let active_set: std::collections::HashSet<String> = live
        .into_iter()
        .filter(|x| x.installed_user0 && x.enabled)
        .map(|x| x.pkg)
        .collect();

    let mut applied = 0usize;
    let mut skipped = 0usize;
    let mut failed: Vec<String> = Vec::new();

    for pkg in valid {
        if !active_set.contains(&pkg) || state.config_store.is_protected(&pkg) {
            skipped += 1;
            continue;
        }
        let res = if prof.method == "disable" {
            state.adb.set_package_enabled(&pkg, false).await
        } else {
            state.adb.uninstall_user0(&pkg).await
        };
        match res {
            Ok(_) => applied += 1,
            Err(e) => failed.push(format!("{}: {}", pkg, e)),
        }
    }
    Ok(json!({ "applied": applied, "skipped": skipped, "failed": failed }))
}

// ---------- Store, URL Sideloader & Scrcpy ----------

#[tauri::command]
async fn store_get_catalog() -> serde_json::Value {
    json!({
        "categories": tv_categories(),
        "items": tv_catalog()
    })
}

#[tauri::command]
async fn store_install_app(app: AppHandle, state: State<'_, AppState>, item_id: String) -> Result<String, String> {
    let Some(item) = tv_catalog().into_iter().find(|x| x.id == item_id) else {
        return Err("Katalog öğesi bulunamadı.".into());
    };
    if item.item_type == "store" {
        if let Some(u) = &item.store_url {
            state.adb.open_url_on_tv(u).await?;
            return Ok("Play Store sayfası TV ekranında açıldı.".into());
        }
    }
    let app_clone = app.clone();
    let apk_path = download_catalog_apk(&item, move |ev| {
        let _ = app_clone.emit("event:downloadProgress", &ev);
    })
    .await?;

    let grant = state.config_store.get().install_grant_permissions;
    state
        .adb
        .install_apk_or_bundle(
            &apk_path.to_string_lossy(),
            Some(InstallOpts {
                replace: Some(true),
                downgrade: Some(false),
                grant: Some(grant),
            }),
        )
        .await
}

#[tauri::command]
async fn store_install_url(app: AppHandle, state: State<'_, AppState>, raw_url: String) -> Result<String, String> {
    let app_clone = app.clone();
    let pkg_path = download_custom_url_package(&raw_url, move |ev| {
        let _ = app_clone.emit("event:downloadProgress", &ev);
    })
    .await?;

    let grant = state.config_store.get().install_grant_permissions;
    state
        .adb
        .install_apk_or_bundle(
            &pkg_path.to_string_lossy(),
            Some(InstallOpts {
                replace: Some(true),
                downgrade: Some(false),
                grant: Some(grant),
            }),
        )
        .await
}

#[tauri::command]
async fn scrcpy_status() -> serde_json::Value {
    let p = find_scrcpy_executable();
    json!({
        "installed": p.is_some(),
        "path": p.map(|x| x.to_string_lossy().to_string())
    })
}

#[tauri::command]
async fn scrcpy_launch(app: AppHandle, state: State<'_, AppState>, profile: String) -> Result<(), String> {
    launch_scrcpy(
        &state.adb.get_target(),
        &state.adb.get_adb_path(),
        &profile,
        move |ev| {
            let _ = app.emit("event:downloadProgress", &ev);
        },
    )
    .await
}

// ---------- Snapshots ----------

#[tauri::command]
async fn snap_list() -> Vec<SnapshotSummary> {
    list_snapshots()
}

#[tauri::command]
async fn snap_capture(state: State<'_, AppState>, label: String) -> Result<SnapshotSummary, String> {
    capture_snapshot(&state.adb, &label).await
}

#[tauri::command]
async fn snap_diff(state: State<'_, AppState>, file_name: String) -> Result<Vec<SnapshotDiffItem>, String> {
    preview_snapshot_diff(&state.adb, &file_name).await
}

#[tauri::command]
async fn snap_apply(state: State<'_, AppState>, file_name: String) -> Result<serde_json::Value, String> {
    let (applied, failed) = apply_snapshot(&state.adb, &file_name).await?;
    Ok(json!({ "applied": applied, "failed": failed }))
}

#[tauri::command]
async fn snap_delete(file_name: String) -> Result<(), String> {
    delete_snapshot(&file_name)
}

// ---------- Remote & Live Screen ----------

#[tauri::command]
async fn remote_key(state: State<'_, AppState>, key_code: serde_json::Value) -> Result<(), String> {
    let s = match key_code {
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::String(st) => st,
        _ => return Err("Geçersiz tuş kodu.".into()),
    };
    state.adb.send_key(&s).await
}

#[tauri::command]
async fn remote_tap(state: State<'_, AppState>, x: f64, y: f64) -> Result<(), String> {
    state.adb.send_tap(x, y).await
}

#[tauri::command]
async fn remote_swipe(state: State<'_, AppState>, x1: f64, y1: f64, x2: f64, y2: f64, duration_ms: Option<u64>) -> Result<(), String> {
    state.adb.send_swipe(x1, y1, x2, y2, duration_ms).await
}

#[tauri::command]
async fn remote_text(state: State<'_, AppState>, text: String) -> Result<(), String> {
    state.adb.send_text(&text).await
}

#[tauri::command]
async fn remote_open_url(state: State<'_, AppState>, url: String) -> Result<(), String> {
    state.adb.open_url_on_tv(&url).await
}

#[tauri::command]
async fn remote_get_volume(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let (current, max) = state.adb.get_volume().await?;
    Ok(json!({ "current": current, "max": max }))
}

#[tauri::command]
async fn remote_set_volume(state: State<'_, AppState>, level: u64) -> Result<(), String> {
    state.adb.set_volume(level).await
}

#[tauri::command]
async fn remote_screenshot(state: State<'_, AppState>) -> Result<String, String> {
    use base64::Engine;
    let buf = state.adb.capture_screenshot_png().await?;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&buf)
    ))
}

#[tauri::command]
async fn remote_save_screenshot(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let (file_path, data_url) = state.adb.save_screenshot_to_disk().await?;
    Ok(json!({ "filePath": file_path, "dataUrl": data_url }))
}

#[tauri::command]
async fn remote_start_record(state: State<'_, AppState>, seconds: Option<u32>) -> Result<(), String> {
    state.stream.start_screen_record(&state.adb, seconds)
}

#[tauri::command]
async fn remote_stop_record(state: State<'_, AppState>) -> Result<String, String> {
    state.stream.stop_and_pull_screen_record(&state.adb).await
}

// ---------- Performance, Display, RAM Sweep, Launcher & Power ----------

#[tauri::command]
async fn perf_trim_caches(state: State<'_, AppState>) -> Result<String, String> {
    state.adb.trim_caches().await
}

#[tauri::command]
async fn perf_set_anim_scale(state: State<'_, AppState>, scale: String) -> Result<(), String> {
    state.adb.set_animation_scale(&scale).await
}

#[tauri::command]
async fn perf_set_size(state: State<'_, AppState>, size_or_reset: String) -> Result<(), String> {
    state.adb.set_display_size(&size_or_reset).await
}

#[tauri::command]
async fn perf_set_density(state: State<'_, AppState>, dpi_or_reset: String) -> Result<(), String> {
    state.adb.set_display_density(&dpi_or_reset).await
}

#[tauri::command]
async fn perf_set_overscan(state: State<'_, AppState>, l: i32, t: i32, r: i32, b: i32) -> Result<(), String> {
    state.adb.set_overscan(l, t, r, b).await
}

#[tauri::command]
async fn perf_list_bg_apps(state: State<'_, AppState>) -> Result<Vec<BackgroundAppEntry>, String> {
    state.adb.list_background_permissions().await
}

#[tauri::command]
async fn perf_set_bg_app(state: State<'_, AppState>, pkg: String, allow: bool) -> Result<(), String> {
    state.adb.set_background_permission(&pkg, allow).await
}

#[tauri::command]
async fn perf_list_processes(state: State<'_, AppState>) -> Result<Vec<RunningProcessEntry>, String> {
    state.adb.list_running_processes().await
}

#[tauri::command]
async fn perf_ram_sweep(state: State<'_, AppState>) -> Result<RamSweepResult, String> {
    state.adb.sweep_background_ram().await
}

#[tauri::command]
async fn launcher_list(state: State<'_, AppState>) -> Result<Vec<LauncherEntry>, String> {
    state.adb.get_launcher_state().await
}

#[tauri::command]
async fn launcher_activate_custom(state: State<'_, AppState>, pkg: String) -> Result<(), String> {
    state.adb.activate_custom_launcher(&pkg).await
}

#[tauri::command]
async fn launcher_restore_stock(state: State<'_, AppState>) -> Result<(), String> {
    state.adb.restore_stock_launcher().await
}

#[tauri::command]
async fn power_get_sleep(state: State<'_, AppState>) -> Result<PowerSleepState, String> {
    state.adb.get_power_sleep_state().await
}

#[tauri::command]
async fn power_set_sleep(state: State<'_, AppState>, stay_awake: bool, timeout_ms: u64) -> Result<(), String> {
    state.adb.set_power_sleep_state(stay_awake, timeout_ms).await
}

// ---------- Network, Bluetooth/CEC, File Bridge & Macros ----------

#[tauri::command]
async fn net_default_subnet() -> String {
    detect_local_subnet_prefix()
}

#[tauri::command]
async fn net_scan_lan(prefix: String, from_host: i32, to_host: i32, port: i32) -> Result<Vec<LanHostResult>, String> {
    let f = from_host.clamp(1, 254) as u8;
    let t = to_host.clamp(1, 254) as u8;
    let p = port.clamp(1, 65535) as u16;
    scan_lan_adb_hosts(&prefix, f, t, p).await
}

#[tauri::command]
async fn net_set_dns(state: State<'_, AppState>, mode: String, hostname: Option<String>) -> Result<(), String> {
    state.adb.set_private_dns(&mode, hostname.as_deref()).await
}

#[tauri::command]
async fn net_ping_tv(state: State<'_, AppState>) -> Result<PingDiagnostics, String> {
    Ok(state.adb.measure_link_quality().await)
}

#[tauri::command]
async fn bt_get_state(state: State<'_, AppState>) -> Result<BluetoothCecState, String> {
    state.adb.get_bluetooth_and_cec_state().await
}

#[tauri::command]
async fn bt_set_enabled(state: State<'_, AppState>, enable: bool) -> Result<(), String> {
    state.adb.set_bluetooth_enabled(enable).await
}

#[tauri::command]
async fn cec_set_enabled(state: State<'_, AppState>, enable: bool) -> Result<(), String> {
    state.adb.set_hdmi_cec_enabled(enable).await
}

#[tauri::command]
async fn bt_open_settings(state: State<'_, AppState>) -> Result<(), String> {
    state.adb.open_tv_bluetooth_settings().await
}

#[tauri::command]
async fn fs_list(state: State<'_, AppState>, remote_path: String) -> Result<Vec<RemoteFileEntry>, String> {
    state.adb.list_remote_dir(&remote_path).await
}

#[tauri::command]
async fn fs_push(state: State<'_, AppState>, local_path: String, remote_dir: String) -> Result<(), String> {
    state.adb.push_file(&local_path, &remote_dir).await
}

#[tauri::command]
async fn fs_pull(state: State<'_, AppState>, remote_path: String, local_dest: String) -> Result<(), String> {
    state.adb.pull_file(&remote_path, &local_dest).await
}

#[tauri::command]
async fn fs_mkdir(state: State<'_, AppState>, remote_path: String) -> Result<(), String> {
    state.adb.mkdir_remote(&remote_path).await
}

#[tauri::command]
async fn fs_delete(state: State<'_, AppState>, remote_path: String) -> Result<(), String> {
    state.adb.delete_remote(&remote_path).await
}

#[tauri::command]
async fn fs_rename(state: State<'_, AppState>, old_path: String, new_path: String) -> Result<(), String> {
    state.adb.rename_remote(&old_path, &new_path).await
}

#[tauri::command]
async fn fs_preview(state: State<'_, AppState>, remote_path: String, size_bytes: Option<u64>) -> Result<RemoteFilePreview, String> {
    state.adb.preview_remote_file(&remote_path, size_bytes).await
}

#[tauri::command]
async fn macro_run(state: State<'_, AppState>, macro_def: RemoteMacro) -> Result<(), String> {
    state.adb.run_macro(&macro_def).await
}

// ---------- Developer, Logs, Config & Diagnostics ----------

#[tauri::command]
async fn dev_shell(state: State<'_, AppState>, cmd: String) -> Result<ExecResult, String> {
    state.adb.execute_user_shell(&cmd).await
}

#[tauri::command]
async fn logcat_start(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.stream.start_logcat(&state.adb, move |lines| {
        let _ = app.emit("event:logcatLines", &lines);
    })
}

#[tauri::command]
async fn logcat_stop(state: State<'_, AppState>) -> Result<(), String> {
    state.stream.stop_logcat();
    Ok(())
}

#[tauri::command]
async fn logcat_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.stream.clear_logcat(&state.adb).await
}

#[tauri::command]
async fn logs_get_all(state: State<'_, AppState>) -> Result<Vec<LogEntry>, String> {
    Ok(state.logs.lock().unwrap_or_else(|e| e.into_inner()).clone())
}

#[tauri::command]
async fn logs_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.logs.lock().unwrap_or_else(|e| e.into_inner()).clear();
    Ok(())
}

#[tauri::command]
async fn config_get(state: State<'_, AppState>) -> Result<AppConfig, String> {
    Ok(state.config_store.get())
}

#[tauri::command]
async fn config_update(state: State<'_, AppState>, patch: serde_json::Value) -> Result<AppConfig, String> {
    Ok(state.config_store.update_patch(patch))
}

#[tauri::command]
async fn history_get(state: State<'_, AppState>) -> Result<Vec<HistoryRecord>, String> {
    Ok(state.config_store.get_history())
}

#[tauri::command]
async fn history_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.config_store.clear_history();
    Ok(())
}

#[tauri::command]
async fn diag_summary(state: State<'_, AppState>, sanitized: bool) -> Result<String, String> {
    let st = state.adb.get_connection_state().await;
    let scrcpy = find_scrcpy_executable();
    let lines = vec![
        format!("Uygulama: MiBox Konsol v{} (Tauri v2 + Rust Native)", APP_VERSION),
        format!("Platform: {} ({})", env::consts::OS, env::consts::ARCH),
        format!(
            "ADB Durumu: {}",
            if st.adb_available {
                if st.adb_version.is_empty() { "Hazır" } else { &st.adb_version }
            } else {
                "Bulunamadı"
            }
        ),
        format!(
            "ADB Yolu: {}",
            if sanitized {
                if st.adb_available { "<adb-hazir>" } else { "-" }
            } else if st.adb_path.is_empty() {
                "-"
            } else {
                &st.adb_path
            }
        ),
        format!(
            "Scrcpy: {}",
            match scrcpy {
                Some(p) => if sanitized { "Kurulu".into() } else { p.to_string_lossy().to_string() },
                None => "Kurulu değil".into(),
            }
        ),
        format!(
            "Bağlantı: {}",
            if st.connected {
                format!(
                    "Bağlı ({}) · {}",
                    if sanitized { "<cihaz>" } else { &st.target },
                    st.model.unwrap_or_default()
                )
            } else {
                "Çevrimdışı".into()
            }
        ),
        format!(
            "Veri Dizini: {}",
            if sanitized {
                "<yerel-veri-dizini>".into()
            } else {
                DATA_ROOT.to_string_lossy().to_string()
            }
        ),
    ];
    Ok(lines.join("\n"))
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.iter().any(|a| a == "--version") {
        let ver_line = format!("MiBox Konsol v{}\n", APP_VERSION);
        if let Some(idx) = args.iter().position(|a| a == "--report-file") {
            if let Some(rf) = args.get(idx + 1) {
                let _ = fs::write(rf, &ver_line);
            }
        }
        print!("{}", ver_line);
        std::process::exit(0);
    }

    let is_selftest = args.iter().any(|a| a == "--selftest");
    ensure_storage_dirs();

    let config_store = Arc::new(ConfigStore::new());
    let logs = Arc::new(Mutex::new(Vec::<LogEntry>::new()));
    let app_handle_slot = Arc::new(Mutex::new(None::<AppHandle>));
    let log_seq = Arc::new(AtomicU64::new(1));

    let cfg_for_log = config_store.clone();
    let logs_for_log = logs.clone();
    let app_for_log = app_handle_slot.clone();
    let seq_for_log = log_seq.clone();

    let logger = Arc::new(move |level: &str, msg: &str| {
        push_log_entry(level, msg, "", &cfg_for_log, &logs_for_log, &app_for_log, &seq_for_log);
    });

    let adb = Arc::new(AdbEngine::new(config_store.clone(), logger.clone()));
    let stream = Arc::new(StreamService::new());

    let state = AppState {
        config_store,
        adb,
        stream,
        logs,
        app_handle: app_handle_slot.clone(),
        is_selftest,
    };

    tauri::Builder::default()
        .manage(state)
        .setup(move |app| {
            *app_handle_slot.lock().unwrap() = Some(app.handle().clone());
            logger("INFO", &format!("MiBox Konsol v{} (Tauri Native) başlatıldı.", APP_VERSION));

            if is_selftest {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    // Fail if WebView2 + React fails to boot and invoke `frontend_ready` within 15s
                    tokio::time::sleep(Duration::from_secs(15)).await;
                    handle.exit(1);
                });
            } else {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let mut interval = tokio::time::interval(Duration::from_secs(15));
                    loop {
                        interval.tick().await;
                        let st = handle.state::<AppState>();
                        if !st.adb.is_connected() {
                            continue;
                        }
                        if !st.adb.check_heartbeat().await {
                            let conn = st.adb.get_connection_state().await;
                            let _ = handle.emit("event:connectionChanged", &conn);
                        }
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            frontend_ready,
            dialog_pick_file,
            dialog_pick_multi_files,
            dialog_save_file,
            window_open_external,
            window_open_folder,
            adb_get_state,
            adb_list_devices,
            adb_connect,
            adb_disconnect,
            adb_pair,
            adb_enable_tcpip,
            adb_get_overview,
            adb_reboot,
            pkg_list,
            pkg_launch,
            pkg_force_stop,
            pkg_set_enabled,
            pkg_uninstall,
            pkg_restore,
            pkg_clear_data,
            pkg_backup_apk,
            pkg_inspect,
            pkg_open_tv_settings,
            pkg_install_file,
            debloat_meta,
            debloat_add_favorite,
            debloat_remove_favorite,
            debloat_run_profile,
            store_get_catalog,
            store_install_app,
            store_install_url,
            scrcpy_status,
            scrcpy_launch,
            snap_list,
            snap_capture,
            snap_diff,
            snap_apply,
            snap_delete,
            remote_key,
            remote_tap,
            remote_swipe,
            remote_text,
            remote_open_url,
            remote_get_volume,
            remote_set_volume,
            remote_screenshot,
            remote_save_screenshot,
            remote_start_record,
            remote_stop_record,
            perf_trim_caches,
            perf_set_anim_scale,
            perf_set_size,
            perf_set_density,
            perf_set_overscan,
            perf_list_bg_apps,
            perf_set_bg_app,
            perf_list_processes,
            perf_ram_sweep,
            launcher_list,
            launcher_activate_custom,
            launcher_restore_stock,
            power_get_sleep,
            power_set_sleep,
            net_default_subnet,
            net_scan_lan,
            net_set_dns,
            net_ping_tv,
            bt_get_state,
            bt_set_enabled,
            cec_set_enabled,
            bt_open_settings,
            fs_list,
            fs_push,
            fs_pull,
            fs_mkdir,
            fs_delete,
            fs_rename,
            fs_preview,
            macro_run,
            dev_shell,
            logcat_start,
            logcat_stop,
            logcat_clear,
            logs_get_all,
            logs_clear,
            config_get,
            config_update,
            history_get,
            history_clear,
            diag_summary
        ])
        .run(tauri::generate_context!())
        .expect("MiBox Konsol başlatılamadı");
}
