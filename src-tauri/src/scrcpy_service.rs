// src-tauri/src/scrcpy_service.rs — Official Scrcpy Detector, Auto-Installer & Launcher
use crate::catalog_service::download_https_verified;
use crate::models::DownloadProgressEvent;
use crate::paths::{ensure_storage_dirs, tools_dir};
use std::env;
use std::fs::{self, File};
use std::io;
use std::path::PathBuf;
use std::process::Command;
use uuid::Uuid;
use zip::ZipArchive;

const SCRCPY_VERSION: &str = "v3.2";

pub fn find_scrcpy_executable() -> Option<PathBuf> {
    let mut candidates = vec![tools_dir().join("scrcpy").join("scrcpy.exe")];
    if let Ok(cwd) = env::current_dir() {
        candidates.push(cwd.join("scrcpy").join("scrcpy.exe"));
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("scrcpy").join("scrcpy.exe"));
        }
    }
    if let Ok(entries) = fs::read_dir(tools_dir()) {
        for e in entries.flatten() {
            if e.file_name().to_string_lossy().to_lowercase().starts_with("scrcpy") {
                candidates.push(e.path().join("scrcpy.exe"));
            }
        }
    }
    for c in candidates {
        if c.exists() {
            return Some(c);
        }
    }
    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            let p = dir.join("scrcpy.exe");
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

pub async fn ensure_scrcpy_installed<F>(on_progress: F) -> Result<PathBuf, String>
where
    F: Fn(DownloadProgressEvent),
{
    if let Some(existing) = find_scrcpy_executable() {
        return Ok(existing);
    }
    ensure_storage_dirs();
    let url = format!(
        "https://github.com/Genymobile/scrcpy/releases/download/{0}/scrcpy-win64-{0}.zip",
        SCRCPY_VERSION
    );
    let zip_path = tools_dir().join(format!("scrcpy-{}.zip", Uuid::new_v4()));

    let res = async {
        download_https_verified(&url, &zip_path, "scrcpy", "Scrcpy Kurulum Paketi", on_progress).await?;
        let target_dir = tools_dir().join("scrcpy");
        let _ = fs::remove_dir_all(&target_dir);
        fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;

        let f = File::open(&zip_path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(f).map_err(|e| e.to_string())?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            if entry.is_dir() {
                continue;
            }
            let parts: Vec<&str> = entry.name().split('/').filter(|s| !s.is_empty()).collect();
            let rel = if parts.len() > 1 {
                parts[1..].join(std::path::MAIN_SEPARATOR_STR)
            } else {
                parts[0].to_string()
            };
            let out_file = target_dir.join(rel);
            if let Some(parent) = out_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let mut out = File::create(&out_file).map_err(|e| e.to_string())?;
            io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        }

        let exe = target_dir.join("scrcpy.exe");
        if !exe.exists() {
            return Err("İndirilen Scrcpy arşivinde scrcpy.exe bulunamadı.".into());
        }
        Ok(exe)
    }
    .await;

    let _ = fs::remove_file(&zip_path);
    res
}

pub async fn launch_scrcpy<F>(
    target: &str,
    adb_path: &str,
    profile: &str,
    on_progress: F,
) -> Result<(), String>
where
    F: Fn(DownloadProgressEvent),
{
    if target.trim().is_empty() {
        return Err("Scrcpy başlatmak için önce TV'ye bağlanın.".into());
    }
    let scrcpy_exe = ensure_scrcpy_installed(on_progress).await?;
    let mut args: Vec<String> = vec![
        "-s".into(),
        target.to_string(),
        "--window-title".into(),
        format!("MiBox Konsol · {}", target),
    ];

    match profile {
        "weak_wifi" => args.extend(["--max-size=1024", "--max-fps=30", "--video-bit-rate=2M", "--no-audio"].map(String::from)),
        "quality" => args.extend(["--max-fps=60", "--video-bit-rate=8M"].map(String::from)),
        _ => args.extend(["--max-size=1280", "--max-fps=30", "--video-bit-rate=4M", "--no-audio"].map(String::from)),
    }

    let mut cmd = Command::new(&scrcpy_exe);
    cmd.args(&args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    if let Some(parent) = scrcpy_exe.parent() {
        cmd.current_dir(parent);
    }
    if !adb_path.is_empty() && PathBuf::from(adb_path).exists() {
        cmd.env("ADB", adb_path);
    }
    cmd.spawn().map_err(|e| format!("Scrcpy başlatılamadı: {}", e))?;
    Ok(())
}
