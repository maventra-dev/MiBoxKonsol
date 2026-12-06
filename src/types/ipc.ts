// src/types/ipc.ts — Shared End-to-End TypeScript Contracts

export type LogLevel = "INFO" | "ADB" | "WARN" | "ERROR";

export interface LogEntry {
  id: number;
  ts: string;
  level: LogLevel;
  message: string;
}

export interface AdbDeviceEntry {
  serial: string;
  state: string;
  model?: string;
  product?: string;
  transportId?: string;
}

export interface ConnectionState {
  connected: boolean;
  target: string;
  adbAvailable: boolean;
  adbPath: string;
  adbVersion: string;
  model?: string;
  brand?: string;
  androidVersion?: string;
  sdk?: string;
}

export interface DeviceOverview {
  model: string;
  brand: string;
  device: string;
  androidVersion: string;
  sdk: string;
  buildId: string;
  abi: string;
  serial: string;
  uptime: string;
  resolution: string;
  physicalResolution: string;
  density: string;
  physicalDensity: string;
  refreshRate: string;
  cpuHardware: string;
  cpuCores: number;
  temperatureC: number | null;
  ramTotalMb: number;
  ramUsedMb: number;
  ramAvailMb: number;
  ramPercent: number;
  storageTotalGb: number;
  storageUsedGb: number;
  storageFreeGb: number;
  storagePercent: number;
  wifiSsid: string;
  ipAddress: string;
  privateDnsMode: string;
  privateDnsHost: string;
  windowScale: string;
  transitionScale: string;
  animatorScale: string;
}

export type DebloatCategory = "guvenli" | "opsiyonel" | "riskli" | "dokunma" | "favoriler";
export type UadRemovalTier = "Recommended" | "Advanced" | "Expert" | "Unsafe" | "Unlisted";
export type UadVendorList = "Google" | "Oem" | "Misc" | "Aosp";

export interface PackageInfo {
  pkg: string;
  name: string;
  description: string;
  isSystem: boolean;
  enabled: boolean;
  installedUser0: boolean;
  isProtected: boolean;
  category: DebloatCategory | null;
  uadRemoval: UadRemovalTier;
  uadList: UadVendorList;
  neededBy: string[];
}

export interface DebloatProfile {
  key: string;
  label: string;
  desc: string;
  method: "smart" | "disable" | "uninstall";
  pkgs: string[];
}

export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  badge: string;
  icon: string;
  package: string;
  altPackages?: string[];
  author: string;
  description: string;
  type: "apk" | "store";
  url?: string;
  sha256?: string;
  storeUrl?: string;
  website: string;
}

export interface SnapshotSummary {
  fileName: string;
  label: string;
  created: string;
  target: string;
  packageCount: number;
}

export interface SnapshotDiffItem {
  pkg: string;
  name: string;
  fromState: string;
  toState: string;
  action: "enable" | "disable" | "uninstall" | "restore";
}

export interface LanHostResult {
  ip: string;
  port: number;
  latencyMs: number;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isLink: boolean;
  sizeBytes: number;
  permissions: string;
  modified: string;
}

export interface HistoryRecord {
  id: string;
  ts: string;
  target: string;
  action: string;
  pkg?: string;
  detail: string;
  ok: boolean;
  undoAction?: "enable" | "disable" | "restore";
}

export interface MacroStep {
  kind: "key" | "launch" | "ramsweep" | "anim0" | "volume";
  value: string;
}

export interface RemoteMacro {
  id: string;
  name: string;
  steps: MacroStep[];
}

export interface AppConfig {
  darkMode: boolean;
  logToFile: boolean;
  keyboardRemoteNav: boolean;
  installGrantPermissions: boolean;
  lastTarget: string;
  recentTargets: string[];
  protectedPackages: string[];
  customLabels: Record<string, string>;
  scrcpyProfile: "smooth" | "weak_wifi" | "quality";
  macros: RemoteMacro[];
}

export interface BackgroundAppEntry {
  pkg: string;
  name: string;
  runInBackground: "allow" | "ignore" | "default";
}

export interface DownloadProgressEvent {
  taskId: string;
  label: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface RunningProcessEntry {
  pid: number;
  user: string;
  rssMb: number;
  pkg: string;
  name: string;
  isSystem: boolean;
  isProtected: boolean;
}

export interface RamSweepResult {
  stoppedCount: number;
  freedMb: number;
  beforeUsedMb: number;
  afterUsedMb: number;
}

export interface LauncherEntry {
  pkg: string;
  name: string;
  isStock: boolean;
  enabled: boolean;
  isDefault: boolean;
}

export interface PowerSleepState {
  stayAwake: boolean;
  screenOffTimeoutMs: number;
}

export interface PingDiagnostics {
  host: string;
  reachable: boolean;
  adbRttMs: number | null;
}

export interface PackageInspectDetail {
  pkg: string;
  name: string;
  versionName: string;
  versionCode: string;
  targetSdk: string;
  minSdk: string;
  installer: string;
  firstInstallTime: string;
  lastUpdateTime: string;
  apkPaths: string[];
  apkSizeMb: number | null;
  grantedPermissions: string[];
  deniedPermissions: string[];
}

export interface BluetoothDeviceItem {
  mac: string;
  name: string;
  connected: boolean;
}

export interface BluetoothCecState {
  btEnabled: boolean;
  hdmiCecEnabled: boolean;
  devices: BluetoothDeviceItem[];
}

export interface RemoteFilePreview {
  name: string;
  path: string;
  kind: "text" | "image";
  content: string;
  sizeBytes: number;
}

export type WorkspaceTab =
  | "cockpit"
  | "studio"
  | "discover"
  | "bridge"
  | "console";
