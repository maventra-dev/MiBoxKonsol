// src-tauri/src/snapshot_service.rs — Atomic Package State Snapshot & Diff Engine
use crate::adb_engine::AdbEngine;
use crate::debloat_db::lookup_package_meta;
use crate::models::{PackageInfo, SnapshotDiffItem, SnapshotSummary};
use crate::paths::{ensure_storage_dirs, snapshot_dir};
use crate::sanitize::is_valid_package_name;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

const PREFIX: &str = "mibox-snapshot-";
const SUFFIX: &str = ".json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotPackageState {
    pub enabled: bool,
    pub installed_user0: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotDocument {
    pub label: String,
    pub created: String,
    pub target: String,
    pub packages: HashMap<String, SnapshotPackageState>,
}

pub fn sanitize_snapshot_label(raw: &str) -> String {
    let mut s: String = raw
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '-' })
        .collect();
    while s.contains("--") {
        s = s.replace("--", "-");
    }
    let clean = s.trim_matches('-').chars().take(40).collect::<String>();
    if clean.is_empty() { "yedek".into() } else { clean }
}

pub fn compute_snapshot_diff(doc: &SnapshotDocument, live: &[PackageInfo]) -> Vec<SnapshotDiffItem> {
    let mut live_map = HashMap::new();
    for p in live {
        live_map.insert(p.pkg.as_str(), p);
    }

    let mut diffs = Vec::new();
    for (pkg, desired) in &doc.packages {
        if !is_valid_package_name(pkg) {
            continue;
        }
        let meta = lookup_package_meta(pkg);
        if meta.category.as_deref() == Some("dokunma") {
            continue;
        }
        let Some(current) = live_map.get(pkg.as_str()) else {
            continue;
        };

        let cur_state = if !current.installed_user0 {
            "Kaldırılmış"
        } else if current.enabled {
            "Etkin"
        } else {
            "Devre Dışı"
        };
        let des_state = if !desired.installed_user0 {
            "Kaldırılmış"
        } else if desired.enabled {
            "Etkin"
        } else {
            "Devre Dışı"
        };
        if cur_state == des_state {
            continue;
        }

        let action = if !desired.installed_user0 {
            "uninstall"
        } else if !current.installed_user0 {
            "restore"
        } else if desired.enabled {
            "enable"
        } else {
            "disable"
        };

        diffs.push(SnapshotDiffItem {
            pkg: pkg.clone(),
            name: current.name.clone(),
            from_state: cur_state.into(),
            to_state: des_state.into(),
            action: action.into(),
        });
    }
    diffs.sort_by(|a, b| a.name.cmp(&b.name));
    diffs
}

fn resolve_safe_path(file_name: &str) -> Result<PathBuf, String> {
    if file_name.contains('/')
        || file_name.contains('\\')
        || !file_name.starts_with(PREFIX)
        || !file_name.ends_with(SUFFIX)
    {
        return Err("Geçersiz durum yedeği (snapshot) dosya adı.".into());
    }
    Ok(snapshot_dir().join(file_name))
}

pub fn list_snapshots() -> Vec<SnapshotSummary> {
    ensure_storage_dirs();
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(snapshot_dir()) {
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with(PREFIX) && fname.ends_with(SUFFIX) {
                if let Ok(txt) = fs::read_to_string(entry.path()) {
                    if let Ok(doc) = serde_json::from_str::<SnapshotDocument>(&txt) {
                        out.push(SnapshotSummary {
                            file_name: fname,
                            label: doc.label,
                            created: doc.created,
                            target: doc.target,
                            package_count: doc.packages.len(),
                        });
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| b.created.cmp(&a.created));
    out
}

pub async fn capture_snapshot(adb: &AdbEngine, raw_label: &str) -> Result<SnapshotSummary, String> {
    ensure_storage_dirs();
    let pkgs = adb.list_packages().await?;
    let label = sanitize_snapshot_label(raw_label);
    let now = Utc::now();
    let stamp = now.format("%Y-%m-%dT%H-%M-%S").to_string();
    let file_name = format!("{}{}-{}{}", PREFIX, label, stamp, SUFFIX);

    let mut map = HashMap::new();
    for p in &pkgs {
        map.insert(
            p.pkg.clone(),
            SnapshotPackageState {
                enabled: p.enabled,
                installed_user0: p.installed_user0,
            },
        );
    }

    let doc = SnapshotDocument {
        label: label.clone(),
        created: now.to_rfc3339(),
        target: adb.get_target(),
        packages: map,
    };

    let tmp = snapshot_dir().join(format!(".tmp-{}.json", Uuid::new_v4()));
    let final_path = snapshot_dir().join(&file_name);
    let json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &final_path).map_err(|e| e.to_string())?;

    Ok(SnapshotSummary {
        file_name,
        label,
        created: doc.created,
        target: doc.target,
        package_count: pkgs.len(),
    })
}

pub fn delete_snapshot(file_name: &str) -> Result<(), String> {
    let full = resolve_safe_path(file_name)?;
    if full.exists() {
        fs::remove_file(full).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub async fn preview_snapshot_diff(adb: &AdbEngine, file_name: &str) -> Result<Vec<SnapshotDiffItem>, String> {
    let full = resolve_safe_path(file_name)?;
    let txt = fs::read_to_string(full).map_err(|e| e.to_string())?;
    let doc: SnapshotDocument = serde_json::from_str(&txt).map_err(|_| "Bozuk durum yedeği şeması.".to_string())?;
    let live = adb.list_packages().await?;
    Ok(compute_snapshot_diff(&doc, &live))
}

pub async fn apply_snapshot(adb: &AdbEngine, file_name: &str) -> Result<(usize, Vec<String>), String> {
    let diffs = preview_snapshot_diff(adb, file_name).await?;
    let mut applied = 0usize;
    let mut failed = Vec::new();

    for item in diffs {
        let res = match item.action.as_str() {
            "restore" => adb.restore_package(&item.pkg).await,
            "uninstall" => adb.uninstall_user0(&item.pkg).await,
            "enable" => adb.set_package_enabled(&item.pkg, true).await,
            "disable" => adb.set_package_enabled(&item.pkg, false).await,
            _ => Ok(()),
        };
        match res {
            Ok(_) => applied += 1,
            Err(e) => failed.push(format!("{}: {}", item.pkg, e)),
        }
    }
    Ok((applied, failed))
}
