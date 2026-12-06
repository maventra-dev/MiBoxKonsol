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

/**
 * Normalizes Tauri string rejections into standard JavaScript `Error` objects
 * so every UI `catch (err)` block reliably reads `err.message`.
 */
async function callIpc<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    if (err instanceof Error) throw err;
    const msg = typeof err === "string" ? err : JSON.stringify(err);
    throw new Error(msg || "İşlem sırasında beklenmeyen bir hata oluştu.");
  }
}

function safeListen<T>(eventName: string, cb: (payload: T) => void): () => void {
  let unlistenFn: (() => void) | null = null;
  let disposed = false;

  void listen<T>(eventName, (event) => {
    if (!disposed) cb(event.payload);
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

export const tauriMiboxBridge = {
  // Window & OS Shell
  notifyFrontendReady: (): Promise<void> => callIpc("frontend_ready"),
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
  openExternal: (url: string): Promise<void> => callIpc("window_open_external", { url }),
  openStorageFolder: (
    kind: "root" | "backups" | "snapshots" | "screenshots" | "downloads" | "logs"
  ): Promise<void> => callIpc("window_open_folder", { kind }),
  pickLocalFile: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> =>
    callIpc("dialog_pick_file", { filters }),
  pickMultiFiles: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string[]> =>
    callIpc("dialog_pick_multi_files", { filters }),
  pickSavePath: (defaultName: string): Promise<string | null> =>
    callIpc("dialog_save_file", { defaultName }),

  // Connection & Device Overview
  getConnectionState: (): Promise<ConnectionState> => callIpc("adb_get_state"),
  listDevices: (): Promise<AdbDeviceEntry[]> => callIpc("adb_list_devices"),
  connect: (host: string, port?: string): Promise<ConnectionState> =>
    callIpc("adb_connect", { host, port }),
  disconnect: (): Promise<ConnectionState> => callIpc("adb_disconnect"),
  pairDevice: (hostPort: string, code: string): Promise<string> =>
    callIpc("adb_pair", { hostPort, code }),
  enableTcpip: (port?: number): Promise<string> => callIpc("adb_enable_tcpip", { port }),
  getOverview: (): Promise<DeviceOverview> => callIpc("adb_get_overview"),
  rebootDevice: (mode: "normal" | "recovery" | "bootloader"): Promise<void> =>
    callIpc("adb_reboot", { mode }),

  // Packages, Debloat & X-Ray
  listPackages: (): Promise<PackageInfo[]> => callIpc("pkg_list"),
  launchApp: (pkg: string): Promise<void> => callIpc("pkg_launch", { pkg }),
  forceStopApp: (pkg: string): Promise<void> => callIpc("pkg_force_stop", { pkg }),
  setPackageEnabled: (pkg: string, enable: boolean): Promise<void> =>
    callIpc("pkg_set_enabled", { pkg, enable }),
  uninstallUser0: (pkg: string): Promise<void> => callIpc("pkg_uninstall", { pkg }),
  restorePackage: (pkg: string): Promise<void> => callIpc("pkg_restore", { pkg }),
  clearAppData: (pkg: string): Promise<void> => callIpc("pkg_clear_data", { pkg }),
  backupApk: (pkg: string): Promise<string> => callIpc("pkg_backup_apk", { pkg }),
  inspectPackage: (pkg: string): Promise<PackageInspectDetail> => callIpc("pkg_inspect", { pkg }),
  openTvAppSettings: (pkg: string): Promise<void> => callIpc("pkg_open_tv_settings", { pkg }),
  installPackageFile: (
    filePath: string,
    opts?: { replace?: boolean; downgrade?: boolean; grant?: boolean }
  ): Promise<string> => callIpc("pkg_install_file", { filePath, opts }),
  getDebloatMetadata: (): Promise<{
    profiles: DebloatProfile[];
    dbCounts: Record<DebloatCategory, number>;
  }> => callIpc("debloat_meta"),
  addDebloatFavorite: (pkg: string, name: string, desc: string): Promise<boolean> =>
    callIpc("debloat_add_favorite", { pkg, name, desc }),
  removeDebloatFavorite: (pkg: string): Promise<boolean> =>
    callIpc("debloat_remove_favorite", { pkg }),
  runDebloatProfile: (
    profileKey: string
  ): Promise<{ applied: number; skipped: number; failed: string[] }> =>
    callIpc("debloat_run_profile", { profileKey }),

  // Store, URL Sideloader & Scrcpy
  getCatalog: (): Promise<{ categories: string[]; items: CatalogItem[] }> =>
    callIpc("store_get_catalog"),
  installCatalogApp: (itemId: string): Promise<string> =>
    callIpc("store_install_app", { itemId }),
  installFromUrl: (rawUrl: string): Promise<string> =>
    callIpc("store_install_url", { rawUrl }),
  getScrcpyStatus: (): Promise<{ installed: boolean; path: string | null }> =>
    callIpc("scrcpy_status"),
  launchScrcpy: (profile: "smooth" | "weak_wifi" | "quality"): Promise<void> =>
    callIpc("scrcpy_launch", { profile }),

  // Snapshots
  listSnapshots: (): Promise<SnapshotSummary[]> => callIpc("snap_list"),
  captureSnapshot: (label: string): Promise<SnapshotSummary> =>
    callIpc("snap_capture", { label }),
  previewSnapshotDiff: (fileName: string): Promise<SnapshotDiffItem[]> =>
    callIpc("snap_diff", { fileName }),
  applySnapshot: (fileName: string): Promise<{ applied: number; failed: string[] }> =>
    callIpc("snap_apply", { fileName }),
  deleteSnapshot: (fileName: string): Promise<void> => callIpc("snap_delete", { fileName }),

  // Remote Control & Live Screen
  sendKey: (keyCode: number | string): Promise<void> => callIpc("remote_key", { keyCode }),
  sendTap: (x: number, y: number): Promise<void> => callIpc("remote_tap", { x, y }),
  sendSwipe: (x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void> =>
    callIpc("remote_swipe", { x1, y1, x2, y2, durationMs }),
  sendText: (text: string): Promise<void> => callIpc("remote_text", { text }),
  openUrlOnTv: (url: string): Promise<void> => callIpc("remote_open_url", { url }),
  getVolume: (): Promise<{ current: number; max: number }> => callIpc("remote_get_volume"),
  setVolume: (level: number): Promise<void> => callIpc("remote_set_volume", { level }),
  captureScreenDataUrl: (): Promise<string> => callIpc("remote_screenshot"),
  saveScreenshot: (): Promise<{ filePath: string; dataUrl: string }> =>
    callIpc("remote_save_screenshot"),
  startScreenRecord: (seconds?: number): Promise<void> =>
    callIpc("remote_start_record", { seconds }),
  stopScreenRecord: (): Promise<string> => callIpc("remote_stop_record"),

  // Performance, Display, RAM Sweep, Launcher & Power
  trimCaches: (): Promise<string> => callIpc("perf_trim_caches"),
  setAnimationScale: (scale: "0" | "0.5" | "1"): Promise<void> =>
    callIpc("perf_set_anim_scale", { scale }),
  setDisplaySize: (sizeOrReset: string): Promise<void> =>
    callIpc("perf_set_size", { sizeOrReset }),
  setDisplayDensity: (dpiOrReset: string): Promise<void> =>
    callIpc("perf_set_density", { dpiOrReset }),
  setOverscan: (l: number, t: number, r: number, b: number): Promise<void> =>
    callIpc("perf_set_overscan", { l, t, r, b }),
  listBackgroundApps: (): Promise<BackgroundAppEntry[]> => callIpc("perf_list_bg_apps"),
  setBackgroundApp: (pkg: string, allow: boolean): Promise<void> =>
    callIpc("perf_set_bg_app", { pkg, allow }),
  listProcesses: (): Promise<RunningProcessEntry[]> => callIpc("perf_list_processes"),
  sweepRam: (): Promise<RamSweepResult> => callIpc("perf_ram_sweep"),
  listLaunchers: (): Promise<LauncherEntry[]> => callIpc("launcher_list"),
  activateCustomLauncher: (pkg: string): Promise<void> =>
    callIpc("launcher_activate_custom", { pkg }),
  restoreStockLauncher: (): Promise<void> => callIpc("launcher_restore_stock"),
  getPowerSleep: (): Promise<PowerSleepState> => callIpc("power_get_sleep"),
  setPowerSleep: (stayAwake: boolean, timeoutMs: number): Promise<void> =>
    callIpc("power_set_sleep", { stayAwake, timeoutMs }),

  // Network, Bluetooth/CEC, File Bridge & Macros
  getDefaultSubnet: (): Promise<string> => callIpc("net_default_subnet"),
  scanLan: (prefix: string, fromHost: number, toHost: number, port: number): Promise<LanHostResult[]> =>
    callIpc("net_scan_lan", { prefix, fromHost, toHost, port }),
  setPrivateDns: (mode: "off" | "opportunistic" | "hostname", hostname?: string): Promise<void> =>
    callIpc("net_set_dns", { mode, hostname }),
  pingTv: (): Promise<PingDiagnostics> => callIpc("net_ping_tv"),
  getBluetoothCec: (): Promise<BluetoothCecState> => callIpc("bt_get_state"),
  setBluetoothEnabled: (enable: boolean): Promise<void> => callIpc("bt_set_enabled", { enable }),
  setHdmiCecEnabled: (enable: boolean): Promise<void> => callIpc("cec_set_enabled", { enable }),
  openTvBluetoothSettings: (): Promise<void> => callIpc("bt_open_settings"),
  listRemoteDir: (remotePath: string): Promise<RemoteFileEntry[]> =>
    callIpc("fs_list", { remotePath }),
  pushFile: (localPath: string, remoteDir: string): Promise<void> =>
    callIpc("fs_push", { localPath, remoteDir }),
  pullFile: (remotePath: string, localDest: string): Promise<void> =>
    callIpc("fs_pull", { remotePath, localDest }),
  mkdirRemote: (remotePath: string): Promise<void> => callIpc("fs_mkdir", { remotePath }),
  deleteRemote: (remotePath: string): Promise<void> => callIpc("fs_delete", { remotePath }),
  renameRemote: (oldPath: string, newPath: string): Promise<void> =>
    callIpc("fs_rename", { oldPath, newPath }),
  previewRemoteFile: (remotePath: string, sizeBytes?: number): Promise<RemoteFilePreview> =>
    callIpc("fs_preview", { remotePath, sizeBytes }),
  runMacro: (macroDef: RemoteMacro): Promise<void> => callIpc("macro_run", { macroDef }),

  // Developer, Logs, Config & Diagnostics
  runShellCommand: (cmd: string): Promise<{ code: number; stdout: string; stderr: string }> =>
    callIpc("dev_shell", { cmd }),
  startLogcat: (): Promise<void> => callIpc("logcat_start"),
  stopLogcat: (): Promise<void> => callIpc("logcat_stop"),
  clearLogcat: (): Promise<void> => callIpc("logcat_clear"),
  getLogs: (): Promise<LogEntry[]> => callIpc("logs_get_all"),
  clearLogs: (): Promise<void> => callIpc("logs_clear"),
  getConfig: (): Promise<AppConfig> => callIpc("config_get"),
  updateConfig: (patch: Partial<AppConfig>): Promise<AppConfig> =>
    callIpc("config_update", { patch }),
  getHistory: (): Promise<HistoryRecord[]> => callIpc("history_get"),
  clearHistory: (): Promise<void> => callIpc("history_clear"),
  getDiagnosticsSummary: (sanitized: boolean): Promise<string> =>
    callIpc("diag_summary", { sanitized }),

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
