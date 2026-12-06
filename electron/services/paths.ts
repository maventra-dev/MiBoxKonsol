// electron/services/paths.ts — Portable-Aware Storage Directories
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function resolveBaseDataDir(): string {
  // Check if running as portable / unpacked exe with write access or use user's AppData
  const envOverride = process.env.MIBOX_DATA_DIR;
  if (envOverride) return path.resolve(envOverride);

  const exeDir = path.dirname(process.execPath);
  const portableMarker = path.join(exeDir, "portable.flag");
  if (fs.existsSync(portableMarker)) {
    return path.join(exeDir, "mibox-data");
  }

  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "MiBoxKonsol");
}

export const DATA_ROOT = resolveBaseDataDir();
export const LOG_DIR = path.join(DATA_ROOT, "logs");
export const BACKUP_DIR = path.join(DATA_ROOT, "backups");
export const SNAPSHOT_DIR = path.join(DATA_ROOT, "snapshots");
export const SCREENSHOT_DIR = path.join(DATA_ROOT, "screenshots");
export const DOWNLOAD_DIR = path.join(DATA_ROOT, "downloads");
export const TOOLS_DIR = path.join(DATA_ROOT, "tools");

export function ensureStorageDirs(): void {
  for (const dir of [DATA_ROOT, LOG_DIR, BACKUP_DIR, SNAPSHOT_DIR, SCREENSHOT_DIR, DOWNLOAD_DIR, TOOLS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function resolveBundledCandidates(): string[] {
  const candidates: string[] = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, "platform-tools", "adb.exe"));
    candidates.push(path.join(process.resourcesPath, "adb.exe"));
  }
  const exeDir = path.dirname(process.execPath);
  candidates.push(path.join(exeDir, "platform-tools", "adb.exe"));
  candidates.push(path.join(exeDir, "adb.exe"));
  candidates.push(path.join(process.cwd(), "platform-tools", "adb.exe"));
  candidates.push(path.join(TOOLS_DIR, "platform-tools", "adb.exe"));
  return candidates;
}
