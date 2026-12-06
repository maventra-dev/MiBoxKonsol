// src-tauri/src/models.rs — Shared End-to-End Serde Contracts (camelCase matching src/types/ipc.ts)
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: u64,
    pub ts: String,
    pub level: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AdbDeviceEntry {
    pub serial: String,
    pub state: String,
    pub model: Option<String>,
    pub product: Option<String>,
    pub transport_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionState {
    pub connected: bool,
    pub target: String,
    pub adb_available: bool,
    pub adb_path: String,
    pub adb_version: String,
    pub model: Option<String>,
    pub brand: Option<String>,
    pub android_version: Option<String>,
    pub sdk: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceOverview {
    pub model: String,
    pub brand: String,
    pub device: String,
    pub android_version: String,
    pub sdk: String,
    pub build_id: String,
    pub abi: String,
    pub serial: String,
    pub uptime: String,
    pub resolution: String,
    pub physical_resolution: String,
    pub density: String,
    pub physical_density: String,
    pub refresh_rate: String,
    pub cpu_hardware: String,
    pub cpu_cores: usize,
    pub temperature_c: Option<f64>,
    pub ram_total_mb: u64,
    pub ram_used_mb: u64,
    pub ram_avail_mb: u64,
    pub ram_percent: u64,
    pub storage_total_gb: f64,
    pub storage_used_gb: f64,
    pub storage_free_gb: f64,
    pub storage_percent: u64,
    pub wifi_ssid: String,
    pub ip_address: String,
    pub private_dns_mode: String,
    pub private_dns_host: String,
    pub window_scale: String,
    pub transition_scale: String,
    pub animator_scale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageInfo {
    pub pkg: String,
    pub name: String,
    pub description: String,
    pub is_system: bool,
    pub enabled: bool,
    pub installed_user0: bool,
    pub is_protected: bool,
    pub category: Option<String>,
    pub uad_removal: String,
    pub uad_list: String,
    pub needed_by: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatProfile {
    pub key: String,
    pub label: String,
    pub desc: String,
    pub method: String,
    pub pkgs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub badge: String,
    pub icon: String,
    pub package: String,
    pub alt_packages: Option<Vec<String>>,
    pub author: String,
    pub description: String,
    #[serde(rename = "type")]
    pub item_type: String,
    pub url: Option<String>,
    pub sha256: Option<String>,
    pub store_url: Option<String>,
    pub website: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotSummary {
    pub file_name: String,
    pub label: String,
    pub created: String,
    pub target: String,
    pub package_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDiffItem {
    pub pkg: String,
    pub name: String,
    pub from_state: String,
    pub to_state: String,
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanHostResult {
    pub ip: String,
    pub port: u16,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_link: bool,
    pub size_bytes: u64,
    pub permissions: String,
    pub modified: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRecord {
    pub id: String,
    pub ts: String,
    pub target: String,
    pub action: String,
    pub pkg: Option<String>,
    pub detail: String,
    pub ok: bool,
    pub undo_action: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroStep {
    pub kind: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteMacro {
    pub id: String,
    pub name: String,
    pub steps: Vec<MacroStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub dark_mode: bool,
    pub log_to_file: bool,
    pub keyboard_remote_nav: bool,
    pub install_grant_permissions: bool,
    pub last_target: String,
    pub recent_targets: Vec<String>,
    pub protected_packages: Vec<String>,
    pub custom_labels: HashMap<String, String>,
    pub scrcpy_profile: String,
    pub macros: Vec<RemoteMacro>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundAppEntry {
    pub pkg: String,
    pub name: String,
    pub run_in_background: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub task_id: String,
    pub label: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcessEntry {
    pub pid: u32,
    pub user: String,
    pub rss_mb: u64,
    pub pkg: String,
    pub name: String,
    pub is_system: bool,
    pub is_protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RamSweepResult {
    pub stopped_count: usize,
    pub freed_mb: u64,
    pub before_used_mb: u64,
    pub after_used_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LauncherEntry {
    pub pkg: String,
    pub name: String,
    pub is_stock: bool,
    pub enabled: bool,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerSleepState {
    pub stay_awake: bool,
    pub screen_off_timeout_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PingDiagnostics {
    pub host: String,
    pub reachable: bool,
    pub adb_rtt_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageInspectDetail {
    pub pkg: String,
    pub name: String,
    pub version_name: String,
    pub version_code: String,
    pub target_sdk: String,
    pub min_sdk: String,
    pub installer: String,
    pub first_install_time: String,
    pub last_update_time: String,
    pub apk_paths: Vec<String>,
    pub apk_size_mb: Option<f64>,
    pub granted_permissions: Vec<String>,
    pub denied_permissions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDeviceItem {
    pub mac: String,
    pub name: String,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothCecState {
    pub bt_enabled: bool,
    pub hdmi_cec_enabled: bool,
    pub devices: Vec<BluetoothDeviceItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFilePreview {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub content: String,
    pub size_bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstallOpts {
    pub replace: Option<bool>,
    pub downgrade: Option<bool>,
    pub grant: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}
