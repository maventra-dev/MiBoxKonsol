// electron/preload.ts — Typed Context-Isolated IPC Bridge
import { contextBridge, ipcRenderer, webUtils } from "electron";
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
} from "../src/types/ipc";

const api = {
  // Window & Shell
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke("window:minimize"),
  toggleMaximizeWindow: (): Promise<boolean> => ipcRenderer.invoke("window:maximize"),
  closeWindow: (): Promise<void> => ipcRenderer.invoke("window:close"),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("window:openExternal", url),
  openStorageFolder: (kind: "root" | "backups" | "snapshots" | "screenshots" | "downloads" | "logs"): Promise<void> =>
    ipcRenderer.invoke("window:openFolder", kind),
  pickLocalFile: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> =>
    ipcRenderer.invoke("dialog:pickFile", filters),
  pickMultiFiles: (filters?: Array<{ name: string; extensions: string[] }>): Promise<string[]> =>
    ipcRenderer.invoke("dialog:pickMultiFiles", filters),
  pickSavePath: (defaultName: string): Promise<string | null> =>
    ipcRenderer.invoke("dialog:saveFile", defaultName),

  // Connection & Device Overview
  getConnectionState: (): Promise<ConnectionState> => ipcRenderer.invoke("adb:getState"),
  listDevices: (): Promise<AdbDeviceEntry[]> => ipcRenderer.invoke("adb:listDevices"),
  connect: (host: string, port?: string): Promise<ConnectionState> => ipcRenderer.invoke("adb:connect", host, port),
  disconnect: (): Promise<ConnectionState> => ipcRenderer.invoke("adb:disconnect"),
  pairDevice: (hostPort: string, code: string): Promise<string> => ipcRenderer.invoke("adb:pair", hostPort, code),
  enableTcpip: (port?: number): Promise<string> => ipcRenderer.invoke("adb:enableTcpip", port),
  getOverview: (): Promise<DeviceOverview> => ipcRenderer.invoke("adb:getOverview"),
  rebootDevice: (mode: "normal" | "recovery" | "bootloader"): Promise<void> => ipcRenderer.invoke("adb:reboot", mode),

  // Packages & Debloat
  listPackages: (): Promise<PackageInfo[]> => ipcRenderer.invoke("pkg:list"),
  launchApp: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:launch", pkg),
  forceStopApp: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:forceStop", pkg),
  setPackageEnabled: (pkg: string, enable: boolean): Promise<void> => ipcRenderer.invoke("pkg:setEnabled", pkg, enable),
  uninstallUser0: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:uninstall", pkg),
  restorePackage: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:restore", pkg),
  clearAppData: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:clearData", pkg),
  backupApk: (pkg: string): Promise<string> => ipcRenderer.invoke("pkg:backupApk", pkg),
  inspectPackage: (pkg: string): Promise<PackageInspectDetail> => ipcRenderer.invoke("pkg:inspect", pkg),
  openTvAppSettings: (pkg: string): Promise<void> => ipcRenderer.invoke("pkg:openTvSettings", pkg),
  installPackageFile: (filePath: string, opts?: { replace?: boolean; downgrade?: boolean; grant?: boolean }): Promise<string> =>
    ipcRenderer.invoke("pkg:installFile", filePath, opts),
  getDebloatMetadata: (): Promise<{
    profiles: DebloatProfile[];
    dbCounts: Record<DebloatCategory, number>;
  }> => ipcRenderer.invoke("debloat:meta"),
  addDebloatFavorite: (pkg: string, name: string, desc: string): Promise<boolean> =>
    ipcRenderer.invoke("debloat:addFavorite", pkg, name, desc),
  removeDebloatFavorite: (pkg: string): Promise<boolean> =>
    ipcRenderer.invoke("debloat:removeFavorite", pkg),
  runDebloatProfile: (profileKey: string): Promise<{ applied: number; skipped: number; failed: string[] }> =>
    ipcRenderer.invoke("debloat:runProfile", profileKey),

  // Store & Scrcpy
  getCatalog: (): Promise<{ categories: string[]; items: CatalogItem[] }> => ipcRenderer.invoke("store:getCatalog"),
  installCatalogApp: (itemId: string): Promise<string> => ipcRenderer.invoke("store:installApp", itemId),
  installFromUrl: (url: string): Promise<string> => ipcRenderer.invoke("store:installUrl", url),
  getScrcpyStatus: (): Promise<{ installed: boolean; path: string | null }> => ipcRenderer.invoke("scrcpy:status"),
  launchScrcpy: (profile: "smooth" | "weak_wifi" | "quality"): Promise<void> => ipcRenderer.invoke("scrcpy:launch", profile),

  // Snapshots
  listSnapshots: (): Promise<SnapshotSummary[]> => ipcRenderer.invoke("snap:list"),
  captureSnapshot: (label: string): Promise<SnapshotSummary> => ipcRenderer.invoke("snap:capture", label),
  previewSnapshotDiff: (fileName: string): Promise<SnapshotDiffItem[]> => ipcRenderer.invoke("snap:diff", fileName),
  applySnapshot: (fileName: string): Promise<{ applied: number; failed: string[] }> => ipcRenderer.invoke("snap:apply", fileName),
  deleteSnapshot: (fileName: string): Promise<void> => ipcRenderer.invoke("snap:delete", fileName),

  // Remote Control & Live Screen
  sendKey: (keyCode: number | string): Promise<void> => ipcRenderer.invoke("remote:key", keyCode),
  sendTap: (x: number, y: number): Promise<void> => ipcRenderer.invoke("remote:tap", x, y),
  sendSwipe: (x1: number, y1: number, x2: number, y2: number, durationMs?: number): Promise<void> =>
    ipcRenderer.invoke("remote:swipe", x1, y1, x2, y2, durationMs),
  sendText: (text: string): Promise<void> => ipcRenderer.invoke("remote:text", text),
  openUrlOnTv: (url: string): Promise<void> => ipcRenderer.invoke("remote:openUrl", url),
  getVolume: (): Promise<{ current: number; max: number }> => ipcRenderer.invoke("remote:getVolume"),
  setVolume: (level: number): Promise<void> => ipcRenderer.invoke("remote:setVolume", level),
  captureScreenDataUrl: (): Promise<string> => ipcRenderer.invoke("remote:screenshot"),
  saveScreenshot: (): Promise<{ filePath: string; dataUrl: string }> => ipcRenderer.invoke("remote:saveScreenshot"),
  startScreenRecord: (seconds?: number): Promise<void> => ipcRenderer.invoke("remote:startRecord", seconds),
  stopScreenRecord: (): Promise<string> => ipcRenderer.invoke("remote:stopRecord"),

  // Performance, Display & Background AppOps
  trimCaches: (): Promise<string> => ipcRenderer.invoke("perf:trimCaches"),
  setAnimationScale: (scale: "0" | "0.5" | "1"): Promise<void> => ipcRenderer.invoke("perf:setAnimScale", scale),
  setDisplaySize: (sizeOrReset: string): Promise<void> => ipcRenderer.invoke("perf:setSize", sizeOrReset),
  setDisplayDensity: (dpiOrReset: string): Promise<void> => ipcRenderer.invoke("perf:setDensity", dpiOrReset),
  setOverscan: (l: number, t: number, r: number, b: number): Promise<void> => ipcRenderer.invoke("perf:setOverscan", l, t, r, b),
  listBackgroundApps: (): Promise<BackgroundAppEntry[]> => ipcRenderer.invoke("perf:listBgApps"),
  setBackgroundApp: (pkg: string, allow: boolean): Promise<void> => ipcRenderer.invoke("perf:setBgApp", pkg, allow),
  listProcesses: (): Promise<RunningProcessEntry[]> => ipcRenderer.invoke("perf:listProcesses"),
  sweepRam: (): Promise<RamSweepResult> => ipcRenderer.invoke("perf:ramSweep"),
  listLaunchers: (): Promise<LauncherEntry[]> => ipcRenderer.invoke("launcher:list"),
  activateCustomLauncher: (pkg: string): Promise<void> => ipcRenderer.invoke("launcher:activateCustom", pkg),
  restoreStockLauncher: (): Promise<void> => ipcRenderer.invoke("launcher:restoreStock"),
  getPowerSleep: (): Promise<PowerSleepState> => ipcRenderer.invoke("power:getSleep"),
  setPowerSleep: (stayAwake: boolean, timeoutMs: number): Promise<void> =>
    ipcRenderer.invoke("power:setSleep", stayAwake, timeoutMs),
  pingTv: (): Promise<PingDiagnostics> => ipcRenderer.invoke("net:pingTv"),
  getBluetoothCec: (): Promise<BluetoothCecState> => ipcRenderer.invoke("bt:getState"),
  setBluetoothEnabled: (enable: boolean): Promise<void> => ipcRenderer.invoke("bt:setEnabled", enable),
  setHdmiCecEnabled: (enable: boolean): Promise<void> => ipcRenderer.invoke("cec:setEnabled", enable),
  openTvBluetoothSettings: (): Promise<void> => ipcRenderer.invoke("bt:openSettings"),
  previewRemoteFile: (remotePath: string, sizeBytes?: number): Promise<RemoteFilePreview> =>
    ipcRenderer.invoke("fs:preview", remotePath, sizeBytes),
  runMacro: (macro: RemoteMacro): Promise<void> => ipcRenderer.invoke("macro:run", macro),

  // Network & Remote File Manager
  getDefaultSubnet: (): Promise<string> => ipcRenderer.invoke("net:defaultSubnet"),
  scanLan: (prefix: string, fromHost: number, toHost: number, port: number): Promise<LanHostResult[]> =>
    ipcRenderer.invoke("net:scanLan", prefix, fromHost, toHost, port),
  setPrivateDns: (mode: "off" | "opportunistic" | "hostname", hostname?: string): Promise<void> =>
    ipcRenderer.invoke("net:setDns", mode, hostname),
  listRemoteDir: (remotePath: string): Promise<RemoteFileEntry[]> => ipcRenderer.invoke("fs:list", remotePath),
  pushFile: (localPath: string, remoteDir: string): Promise<void> => ipcRenderer.invoke("fs:push", localPath, remoteDir),
  pullFile: (remotePath: string, localDest: string): Promise<void> => ipcRenderer.invoke("fs:pull", remotePath, localDest),
  mkdirRemote: (remotePath: string): Promise<void> => ipcRenderer.invoke("fs:mkdir", remotePath),
  deleteRemote: (remotePath: string): Promise<void> => ipcRenderer.invoke("fs:delete", remotePath),
  renameRemote: (oldPath: string, newPath: string): Promise<void> => ipcRenderer.invoke("fs:rename", oldPath, newPath),

  // Developer, Logs, Config & Diagnostics
  runShellCommand: (cmd: string): Promise<{ code: number; stdout: string; stderr: string }> =>
    ipcRenderer.invoke("dev:shell", cmd),
  startLogcat: (): Promise<void> => ipcRenderer.invoke("logcat:start"),
  stopLogcat: (): Promise<void> => ipcRenderer.invoke("logcat:stop"),
  clearLogcat: (): Promise<void> => ipcRenderer.invoke("logcat:clear"),
  getLogs: (): Promise<LogEntry[]> => ipcRenderer.invoke("logs:getAll"),
  clearLogs: (): Promise<void> => ipcRenderer.invoke("logs:clear"),
  getConfig: (): Promise<AppConfig> => ipcRenderer.invoke("config:get"),
  updateConfig: (patch: Partial<AppConfig>): Promise<AppConfig> => ipcRenderer.invoke("config:update", patch),
  getHistory: (): Promise<HistoryRecord[]> => ipcRenderer.invoke("history:get"),
  clearHistory: (): Promise<void> => ipcRenderer.invoke("history:clear"),
  getDiagnosticsSummary: (sanitized: boolean): Promise<string> => ipcRenderer.invoke("diag:summary", sanitized),

  // Event Subscriptions
  onConnectionChanged: (cb: (st: ConnectionState) => void): (() => void) => {
    const handler = (_ev: unknown, st: ConnectionState) => cb(st);
    ipcRenderer.on("event:connectionChanged", handler);
    return () => ipcRenderer.removeListener("event:connectionChanged", handler);
  },
  onLogEntry: (cb: (entry: LogEntry) => void): (() => void) => {
    const handler = (_ev: unknown, entry: LogEntry) => cb(entry);
    ipcRenderer.on("event:logEntry", handler);
    return () => ipcRenderer.removeListener("event:logEntry", handler);
  },
  onLogcatLines: (cb: (lines: string[]) => void): (() => void) => {
    const handler = (_ev: unknown, lines: string[]) => cb(lines);
    ipcRenderer.on("event:logcatLines", handler);
    return () => ipcRenderer.removeListener("event:logcatLines", handler);
  },
  onDownloadProgress: (cb: (ev: DownloadProgressEvent) => void): (() => void) => {
    const handler = (_e: unknown, ev: DownloadProgressEvent) => cb(ev);
    ipcRenderer.on("event:downloadProgress", handler);
    return () => ipcRenderer.removeListener("event:downloadProgress", handler);
  }
};

export type MiboxBridgeApi = typeof api;

contextBridge.exposeInMainWorld("mibox", api);
