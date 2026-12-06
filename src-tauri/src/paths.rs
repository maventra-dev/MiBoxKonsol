// src-tauri/src/paths.rs — Portable-Aware Storage Directories & Bundled ADB Lookup
use once_cell::sync::Lazy;
use std::env;
use std::fs;
use std::path::PathBuf;

pub static DATA_ROOT: Lazy<PathBuf> = Lazy::new(|| {
    if let Ok(override_dir) = env::var("MIBOX_DATA_DIR") {
        if !override_dir.trim().is_empty() {
            return PathBuf::from(override_dir);
        }
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            if exe_dir.join("portable.flag").exists() {
                return exe_dir.join("mibox-data");
            }
        }
    }
    if let Ok(appdata) = env::var("APPDATA") {
        return PathBuf::from(appdata).join("MiBoxKonsol");
    }
    let home = env::var("USERPROFILE")
        .or_else(|_| env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".mibox-konsol")
});

pub fn log_dir() -> PathBuf {
    DATA_ROOT.join("logs")
}
pub fn backup_dir() -> PathBuf {
    DATA_ROOT.join("backups")
}
pub fn snapshot_dir() -> PathBuf {
    DATA_ROOT.join("snapshots")
}
pub fn screenshot_dir() -> PathBuf {
    DATA_ROOT.join("screenshots")
}
pub fn download_dir() -> PathBuf {
    DATA_ROOT.join("downloads")
}
pub fn tools_dir() -> PathBuf {
    DATA_ROOT.join("tools")
}

pub fn ensure_storage_dirs() {
    for d in [
        DATA_ROOT.clone(),
        log_dir(),
        backup_dir(),
        snapshot_dir(),
        screenshot_dir(),
        download_dir(),
        tools_dir(),
    ] {
        let _ = fs::create_dir_all(d);
    }
}

pub fn resolve_bundled_adb_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let bin = if cfg!(windows) { "adb.exe" } else { "adb" };
    if let Ok(exe) = env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            out.push(exe_dir.join("resources").join("platform-tools").join(bin));
            out.push(exe_dir.join("platform-tools").join(bin));
            out.push(exe_dir.join(bin));
        }
    }
    if let Ok(cwd) = env::current_dir() {
        out.push(cwd.join("platform-tools").join(bin));
        out.push(cwd.join("resources").join("platform-tools").join(bin));
    }
    out.push(tools_dir().join("platform-tools").join(bin));
    out
}
