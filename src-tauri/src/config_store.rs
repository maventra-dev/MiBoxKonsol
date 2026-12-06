// src-tauri/src/config_store.rs — Atomic Persistent Config & Undoable Audit History
use crate::models::{AppConfig, HistoryRecord, MacroStep, RemoteMacro};
use crate::paths::{ensure_storage_dirs, DATA_ROOT};
use crate::sanitize::is_valid_package_name;
use chrono::Utc;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use uuid::Uuid;

const MAX_HISTORY: usize = 300;
const MAX_RECENT_TARGETS: usize = 12;

pub fn default_protected_packages() -> Vec<String> {
    vec![
        "com.android.shell",
        "com.android.settings",
        "com.android.systemui",
        "com.android.bluetooth",
        "com.dolby.android.audio.service",
        "com.droidlogic",
        "com.google.android.gms",
        "com.android.vending",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

pub fn default_macros() -> Vec<RemoteMacro> {
    vec![
        RemoteMacro {
            id: "cinema_night".into(),
            name: "Gece Sinema Modu".into(),
            steps: vec![
                MacroStep { kind: "anim0".into(), value: "0".into() },
                MacroStep { kind: "ramsweep".into(), value: "sweep".into() },
                MacroStep { kind: "volume".into(), value: "5".into() },
                MacroStep { kind: "launch".into(), value: "org.smarttube.stable".into() },
            ],
        },
        RemoteMacro {
            id: "home_turbo".into(),
            name: "Ana Ekran + RAM Temizle".into(),
            steps: vec![
                MacroStep { kind: "key".into(), value: "3".into() },
                MacroStep { kind: "ramsweep".into(), value: "sweep".into() },
            ],
        },
    ]
}

pub fn default_config() -> AppConfig {
    AppConfig {
        dark_mode: true,
        log_to_file: true,
        keyboard_remote_nav: true,
        install_grant_permissions: false,
        last_target: String::new(),
        recent_targets: Vec::new(),
        protected_packages: default_protected_packages(),
        custom_labels: HashMap::new(),
        scrcpy_profile: "smooth".into(),
        macros: default_macros(),
    }
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, val: &T) {
    ensure_storage_dirs();
    if let Ok(json) = serde_json::to_string_pretty(val) {
        let tmp = path.with_extension(format!("tmp.{}", Uuid::new_v4()));
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

pub struct ConfigStore {
    config: Mutex<AppConfig>,
    history: Mutex<Vec<HistoryRecord>>,
}

impl ConfigStore {
    pub fn new() -> Self {
        ensure_storage_dirs();
        let cfg_file = DATA_ROOT.join("config.json");
        let hist_file = DATA_ROOT.join("history.json");

        let mut cfg = fs::read_to_string(&cfg_file)
            .ok()
            .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
            .unwrap_or_else(default_config);

        let mut prot_set: HashSet<String> = default_protected_packages().into_iter().collect();
        for p in &cfg.protected_packages {
            if is_valid_package_name(p) {
                prot_set.insert(p.clone());
            }
        }
        cfg.protected_packages = prot_set.into_iter().collect();
        cfg.protected_packages.sort();

        let hist = fs::read_to_string(&hist_file)
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<HistoryRecord>>(&s).ok())
            .unwrap_or_default();

        Self {
            config: Mutex::new(cfg),
            history: Mutex::new(hist),
        }
    }

    pub fn get(&self) -> AppConfig {
        self.config.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn update_patch(&self, patch: serde_json::Value) -> AppConfig {
        let mut cfg = self.config.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(obj) = patch.as_object() {
            if let Some(v) = obj.get("darkMode").and_then(|x| x.as_bool()) {
                cfg.dark_mode = v;
            }
            if let Some(v) = obj.get("logToFile").and_then(|x| x.as_bool()) {
                cfg.log_to_file = v;
            }
            if let Some(v) = obj.get("keyboardRemoteNav").and_then(|x| x.as_bool()) {
                cfg.keyboard_remote_nav = v;
            }
            if let Some(v) = obj.get("installGrantPermissions").and_then(|x| x.as_bool()) {
                cfg.install_grant_permissions = v;
            }
            if let Some(v) = obj.get("lastTarget").and_then(|x| x.as_str()) {
                cfg.last_target = v.trim().to_string();
            }
            if let Some(v) = obj.get("scrcpyProfile").and_then(|x| x.as_str()) {
                if matches!(v, "smooth" | "weak_wifi" | "quality") {
                    cfg.scrcpy_profile = v.to_string();
                }
            }
            if let Some(arr) = obj.get("protectedPackages").and_then(|x| x.as_array()) {
                let mut set: HashSet<String> = default_protected_packages().into_iter().collect();
                for item in arr {
                    if let Some(s) = item.as_str() {
                        if is_valid_package_name(s) {
                            set.insert(s.to_string());
                        }
                    }
                }
                let mut vec: Vec<String> = set.into_iter().collect();
                vec.sort();
                cfg.protected_packages = vec;
            }
            if let Some(map_val) = obj.get("customLabels").and_then(|x| x.as_object()) {
                let mut next = HashMap::new();
                for (k, v) in map_val {
                    if is_valid_package_name(k) {
                        if let Some(s) = v.as_str() {
                            let t = s.trim();
                            if !t.is_empty() {
                                next.insert(k.clone(), t.chars().take(80).collect());
                            }
                        }
                    }
                }
                cfg.custom_labels = next;
            }
            if let Some(m_val) = obj.get("macros") {
                if let Ok(parsed) = serde_json::from_value::<Vec<RemoteMacro>>(m_val.clone()) {
                    cfg.macros = parsed.into_iter().take(24).collect();
                }
            }
        }
        write_json_atomic(&DATA_ROOT.join("config.json"), &*cfg);
        cfg.clone()
    }

    pub fn remember_target(&self, target: &str) {
        let clean = target.trim().to_string();
        if clean.is_empty() {
            return;
        }
        let mut cfg = self.config.lock().unwrap_or_else(|e| e.into_inner());
        cfg.last_target = clean.clone();
        cfg.recent_targets.retain(|x| x != &clean);
        cfg.recent_targets.insert(0, clean);
        cfg.recent_targets.truncate(MAX_RECENT_TARGETS);
        write_json_atomic(&DATA_ROOT.join("config.json"), &*cfg);
    }

    pub fn is_protected(&self, pkg: &str) -> bool {
        self.config
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .protected_packages
            .iter()
            .any(|p| p == pkg)
    }

    pub fn get_history(&self) -> Vec<HistoryRecord> {
        self.history.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn add_history(
        &self,
        target: &str,
        action: &str,
        pkg: Option<String>,
        detail: &str,
        ok: bool,
        undo_action: Option<String>,
    ) {
        let rec = HistoryRecord {
            id: Uuid::new_v4().to_string(),
            ts: Utc::now().to_rfc3339(),
            target: target.to_string(),
            action: action.to_string(),
            pkg,
            detail: detail.to_string(),
            ok,
            undo_action,
        };
        let mut hist = self.history.lock().unwrap_or_else(|e| e.into_inner());
        hist.insert(0, rec);
        hist.truncate(MAX_HISTORY);
        write_json_atomic(&DATA_ROOT.join("history.json"), &*hist);
    }

    pub fn clear_history(&self) {
        let mut hist = self.history.lock().unwrap_or_else(|e| e.into_inner());
        hist.clear();
        write_json_atomic(&DATA_ROOT.join("history.json"), &*hist);
    }
}
