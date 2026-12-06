// src/bridge/tauriBridge.ts — Strongly-Typed Tauri v2 IPC & Native WebView2 Window Bridge
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type {
  AdbDeviceEntry,
  AppConfig,
  BackgroundAppEntry,
  BluetoothCecState,
  CatalogItem,
  ConnectionState,
  DebloatCategory,
  DebloatProfile,
  DeviceOverview,
  DownloadProgressEvent,
  HistoryRecord,
  LanHostResult,
  LauncherEntry,
  LogEntry,
  PackageInfo,
  PackageInspectDetail,
  PingDiagnostics,
  PowerSleepState,
  RamSweepResult,
  RemoteFileEntry,
  RemoteFilePreview,
  RemoteMacro,
  RunningProcessEntry,
  SnapshotDiffItem,
  SnapshotSummary
} from "../types/ipc";

function safeListen<T>(eventName: string, cb: (payload: T) => void): () => void {
  let unlistenFn: (() => void) | null = null;
  let disposed = false;

  void listen<T>(eventName, (event) => {
    if (!disposed) cb(event.payload);
  }).then((fn) => {
    if (disposed) fn();
    else unlistenFn = fn;
  });

  return () => {
    disposed = true;
    if (unlistenFn) unlistenFn();
  };
}

export const tauriMiboxBridge = {
  // Window & OS Shell
  notifyFrontendReady: (): Promise<void> => invoke("frontend_ready"),
  getPathForFile: (file: File): string => (file as unknown as { path?: string }).path || file.name,
  startWindowDrag: async (): Promise<void> => {
    await getCurrentWebviewWindow().startDragging();
  },
  minimizeWindow: async (): Promise<void> => {
    await getCurrentWebviewWindow().minimize();
  },
  toggleMaximizeWindow: async (): Promise<boolean> => {
    const win = getCurrentWebviewWindow();
    await win.toggleMaximize();
    return win.isMaximized();
  },
  closeWindow: async (): Promise<void> => {
    await getCurrentWebviewWindow().close();
  },
  openExternal: (url: string): Promise<void> => invoke("window_open_external", { url }),
  openStorageFolder: (
    kind: "root" | "backups" | "snapshots" | "screenshots" | "downloads" | "logs"
  ): Promise<void> => invoke("window_open_folder", { kind }),
  pickLocalFile: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> =>
    invoke("dialog_pick_file", { filters }),
  pickMultiFiles: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string[]> =>
    invoke("dialog_pick_multi_files", { filters }),
  pickSavePath: (defaultName: string): Promise<string | null> =>
    invoke("dialog_save_file", { defaultName }),

  // Connection & Device Overview
  getConnectionState: (): Promise<ConnectionState> => invoke("adb_get_state"),
  listDevices: (): Promise<AdbDeviceEntry[]> => invoke("adb_list_devices"),
  connect: (host: string, port?: string): Promise<ConnectionState> =>
    invoke("adb_connect", { host, port }),
  disconnect: (): Promise<ConnectionState> => invoke("adb_disconnect"),
  pairDevice: (hostPort: string, code: string): Promise<string> =>
    invoke("adb_pair", { hostPort, code }),
  enableTcpip: (port?: number): Promise<string> => invoke("adb_enable_tcpip", { port }),
  getOverview: (): Promise<DeviceOverview> => invoke("adb_get_overview"),
  rebootDevice: (mode: "normal" | "recovery" | "bootloader"): Promise<void> =>
    invoke("adb_reboot", { mode }),

  // Packages, Debloat & X-Ray
  listPackages: (): Promise<PackageInfo[]> => invoke("pkg_list"),
  launchApp: (pkg: string): Promise<void> => invoke("pkg_launch", { pkg }),
  forceStopApp: (pkg: string): Promise<void> => invoke("pkg_force_stop", { pkg }),
  setPackageEnabled: (pkg: string, enable: boolean): Promise<void> =>
    invoke("pkg_set_enabled", { pkg, enable }),
  uninstallUser0: (pkg: string): Promise<void> => invoke("pkg_uninstall", { pkg }),
  restorePackage: (pkg: string): Promise<void> => invoke("pkg_restore", { pkg }),
  clearAppData: (pkg: string): Promise<void> => invoke("pkg_clear_data", { pkg }),
  backupApk: (pkg: string): Promise<string> => invoke("pkg_backup_apk", { pkg }),
  inspectPackage: (pkg: string): Promise<PackageInspectDetail> => invoke("pkg_inspect", { pkg }),
  openTvAppSettings: (pkg: string): Promise<void> => invoke("pkg_open_tv_settings", { pkg }),
  installPackageFile: (
    filePath: string,
    opts?: { replace?: boolean; downgrade?: boolean; grant?: boolean }
  ): Promise<string> => invoke("pkg_install_file", { filePath, opts }),
  getDebloatMetadata: (): Promise<{
    profiles: DebloatProfile[];
    dbCounts: Record<DebloatCategory, number>;
  }> => invoke("debloat_meta"),
  addDebloatFavorite: (pkg: string, name: string, desc: string): Promise<boolean> =>
    invoke("debloat_add_favorite", { pkg, name, desc }),
  removeDebloatFavorite: (pkg: string): Promise<boolean> =>
    invoke("debloat_remove_favorite", { pkg }),
  runDebloatProfile: (
    profileKey: string
  ): Promise<{ applied: number; skipped: number; failed: string[] }> =>
    invoke("debloat_run_profile", { profileKey }),

  // Store, URL Sideloader & Scrcpy
  getCatalog: (): Promise<{ categories: string[]; items: CatalogItem[] }> =>
    invoke("store_get_catalog"),
  installCatalogApp: (itemId: string): Promise<string> =>
    invoke("store_install_app", { itemId }),
  installFromUrl: (rawUrl: string): Promise<string> =>
    invoke("store_install_url", { rawUrl }),
  getScrcpyStatus: (): Promise<{ installed: boolean; path: string | null }> =>
    invoke("scrcpy_status"),
  launchScrcpy: (profile: "smooth" | "weak_wifi" | "quality"): Promise<void> =>
    invoke("scrcpy_launch", { profile }),

  // Snapshots
  listSnapshots: (): Promise<SnapshotSummary[]> => invoke("snap_list"),
  captureSnapshot: (label: string): Promise<SnapshotSummary> =>
    invoke("snap_capture", { label }),
  previewSnapshotDiff: (fileName: string): Promise<SnapshotDiffItem[]> =>
    invoke("snap_diff", { fileName }),
  applySnapshot: (fileName: string): Promise<{ applied: number; failed: string[] }> =>
    invoke("snap_apply", { fileName }),
  deleteSnapshot: (fileName: string): Promise<void> => invoke("snap_delete", { fileName }),

  // Remote Control & Live Screen
  sendKey: (keyCode: number | string): Promise<void> => invoke("remote_key", { keyCode }),
  sendTap: (x: number, y: number): Promise<void> => invoke("remote_tap", { x, y }),
  sendSwipe: (x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void> =>
    invoke("remote_swipe", { x1, y1, x2, y2, durationMs }),
  sendText: (text: string): Promise<void> => invoke("remote_text", { text }),
  openUrlOnTv: (url: string): Promise<void> => invoke("remote_open_url", { url }),
  getVolume: (): Promise<{ current: number; max: number }> => invoke("remote_get_volume"),
  setVolume: (level: number): Promise<void> => invoke("remote_set_volume", { level }),
  captureScreenDataUrl: (): Promise<string> => invoke("remote_screenshot"),
  saveScreenshot: (): Promise<{ filePath: string; dataUrl: string }> =>
    invoke("remote_save_screenshot"),
  startScreenRecord: (seconds?: number): Promise<void> =>
    invoke("remote_start_record", { seconds }),
  stopScreenRecord: (): Promise<string> => invoke("remote_stop_record"),

  // Performance, Display, RAM Sweep, Launcher & Power
  trimCaches: (): Promise<string> => invoke("perf_trim_caches"),
  setAnimationScale: (scale: "0" | "0.5" | "1"): Promise<void> =>
    invoke("perf_set_anim_scale", { scale }),
  setDisplaySize: (sizeOrReset: string): Promise<void> =>
    invoke("perf_set_size", { sizeOrReset }),
  setDisplayDensity: (dpiOrReset: string): Promise<void> =>
    invoke("perf_set_density", { dpiOrReset }),
  setOverscan: (l: number, t: number, r: number, b: number): Promise<void> =>
    invoke("perf_set_overscan", { l, t, r, b }),
  listBackgroundApps: (): Promise<BackgroundAppEntry[]> => invoke("perf_list_bg_apps"),
  setBackgroundApp: (pkg: string, allow: boolean): Promise<void> =>
    invoke("perf_set_bg_app", { pkg, allow }),
  listProcesses: (): Promise<RunningProcessEntry[]> => invoke("perf_list_processes"),
  sweepRam: (): Promise<RamSweepResult> => invoke("perf_ram_sweep"),
  listLaunchers: (): Promise<LauncherEntry[]> => invoke("launcher_list"),
  activateCustomLauncher: (pkg: string): Promise<void> =>
    invoke("launcher_activate_custom", { pkg }),
  restoreStockLauncher: (): Promise<void> => invoke("launcher_restore_stock"),
  getPowerSleep: (): Promise<PowerSleepState> => invoke("power_get_sleep"),
  setPowerSleep: (stayAwake: boolean, timeoutMs: number): Promise<void> =>
    invoke("power_set_sleep", { stayAwake, timeoutMs }),

  // Network, Bluetooth/CEC, File Bridge & Macros
  getDefaultSubnet: (): Promise<string> => invoke("net_default_subnet"),
  scanLan: (prefix: string, fromHost: number, toHost: number, port: number): Promise<LanHostResult[]> =>
    invoke("net_scan_lan", { prefix, fromHost, toHost, port }),
  setPrivateDns: (mode: "off" | "opportunistic" | "hostname", hostname?: string): Promise<void> =>
    invoke("net_set_dns", { mode, hostname }),
  pingTv: (): Promise<PingDiagnostics> => invoke("net_ping_tv"),
  getBluetoothCec: (): Promise<BluetoothCecState> => invoke("bt_get_state"),
  setBluetoothEnabled: (enable: boolean): Promise<void> => invoke("bt_set_enabled", { enable }),
  setHdmiCecEnabled: (enable: boolean): Promise<void> => invoke("cec_set_enabled", { enable }),
  openTvBluetoothSettings: (): Promise<void> => invoke("bt_open_settings"),
  listRemoteDir: (remotePath: string): Promise<RemoteFileEntry[]> =>
    invoke("fs_list", { remotePath }),
  pushFile: (localPath: string, remoteDir: string): Promise<void> =>
    invoke("fs_push", { localPath, remoteDir }),
  pullFile: (remotePath: string, localDest: string): Promise<void> =>
    invoke("fs_pull", { remotePath, localDest }),
  mkdirRemote: (remotePath: string): Promise<void> => invoke("fs_mkdir", { remotePath }),
  deleteRemote: (remotePath: string): Promise<void> => invoke("fs_delete", { remotePath }),
  renameRemote: (oldPath: string, newPath: string): Promise<void> =>
    invoke("fs_rename", { oldPath, newPath }),
  previewRemoteFile: (remotePath: string, sizeBytes?: number): Promise<RemoteFilePreview> =>
    invoke("fs_preview", { remotePath, sizeBytes }),
  runMacro: (macroDef: RemoteMacro): Promise<void> => invoke("macro_run", { macroDef }),

  // Developer, Logs, Config & Diagnostics
  runShellCommand: (cmd: string): Promise<{ code: number; stdout: string; stderr: string }> =>
    invoke("dev_shell", { cmd }),
  startLogcat: (): Promise<void> => invoke("logcat_start"),
  stopLogcat: (): Promise<void> => invoke("logcat_stop"),
  clearLogcat: (): Promise<void> => invoke("logcat_clear"),
  getLogs: (): Promise<LogEntry[]> => invoke("logs_get_all"),
  clearLogs: (): Promise<void> => invoke("logs_clear"),
  getConfig: (): Promise<AppConfig> => invoke("config_get"),
  updateConfig: (patch: Partial<AppConfig>): Promise<AppConfig> =>
    invoke("config_update", { patch }),
  getHistory: (): Promise<HistoryRecord[]> => invoke("history_get"),
  clearHistory: (): Promise<void> => invoke("history_clear"),
  getDiagnosticsSummary: (sanitized: boolean): Promise<string> =>
    invoke("diag_summary", { sanitized }),

  // Event Subscriptions & Native WebView2 File Drop
  onConnectionChanged: (cb: (st: ConnectionState) => void): (() => void) =>
    safeListen("event:connectionChanged", cb),
  onLogEntry: (cb: (entry: LogEntry) => void): (() => void) =>
    safeListen("event:logEntry", cb),
  onLogcatLines: (cb: (lines: string[]) => void): (() => void) =>
    safeListen("event:logcatLines", cb),
  onDownloadProgress: (cb: (ev: DownloadProgressEvent) => void): (() => void) =>
    safeListen("event:downloadProgress", cb),
  onNativeFileDrop: (
    cb: (ev: { type: "over" | "drop" | "leave"; paths: string[] }) => void
  ): (() => void) => {
    let unlistenFn: (() => void) | null = null;
    let disposed = false;

    void getCurrentWebviewWindow()
      .onDragDropEvent((event) => {
        if (disposed) return;
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") {
          cb({ type: "over", paths: [] });
        } else if (p.type === "drop") {
          cb({ type: "drop", paths: p.paths });
        } else {
          cb({ type: "leave", paths: [] });
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenFn = fn;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (unlistenFn) unlistenFn();
    };
  }
};

export type MiboxBridgeApi = typeof tauriMiboxBridge;

if (typeof window !== "undefined") {
  window.mibox = tauriMiboxBridge;
}
