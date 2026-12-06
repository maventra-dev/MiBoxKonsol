// electron/services/adbEngine.ts — Modular Async ADB Engine & Pure Output Parsers
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import type {
  AdbDeviceEntry,
  BackgroundAppEntry,
  BluetoothCecState,
  BluetoothDeviceItem,
  ConnectionState,
  DeviceOverview,
  LauncherEntry,
  LogLevel,
  PackageInfo,
  PackageInspectDetail,
  PingDiagnostics,
  PowerSleepState,
  RamSweepResult,
  RemoteFileEntry,
  RemoteFilePreview,
  RemoteMacro,
  RunningProcessEntry
} from "../../src/types/ipc";
import type { ConfigStore } from "./configStore";
import { lookupPackageMeta } from "./debloatDb";
import { BACKUP_DIR, ensureStorageDirs, resolveBundledCandidates, SCREENSHOT_DIR } from "./paths";
import { isValidHostOrTarget, isValidPackageName } from "./sanitize";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

// ---------- Pure Output Parsers (Unit-Tested) ----------

export function shQuote(arg: string): string {
  return `'${String(arg).replace(/'/g, `'\\''`)}'`;
}

export function parseAdbDevices(raw: string): AdbDeviceEntry[] {
  const out: AdbDeviceEntry[] = [];
  const lines = (raw || "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("List of devices") || trimmed.startsWith("*")) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    const kv: Record<string, string> = {};
    for (const token of rest) {
      const idx = token.indexOf(":");
      if (idx > 0) kv[token.slice(0, idx)] = token.slice(idx + 1);
    }
    out.push({
      serial,
      state,
      model: kv.model ? kv.model.replace(/_/g, " ") : undefined,
      product: kv.product,
      transportId: kv.transport_id
    });
  }
  return out;
}

export function parseGetPropMap(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  const re = /^\[([^\]]+)\]:\s*\[([^\]]*)\]$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw || "")) !== null) {
    map[m[1].trim()] = m[2].trim();
  }
  return map;
}

export function parseMemInfo(raw: string): { totalMb: number; usedMb: number; availMb: number; percent: number } {
  let totalKb = 0;
  let availKb = 0;
  let freeKb = 0;
  let cachedKb = 0;

  for (const line of (raw || "").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_()]+):\s+(\d+)\s*kB/i);
    if (!m) continue;
    const key = m[1];
    const val = Number(m[2]);
    if (key === "MemTotal") totalKb = val;
    else if (key === "MemAvailable") availKb = val;
    else if (key === "MemFree") freeKb = val;
    else if (key === "Cached") cachedKb = val;
  }

  if (totalKb <= 0) return { totalMb: 0, usedMb: 0, availMb: 0, percent: 0 };
  if (availKb <= 0) availKb = freeKb + cachedKb;
  const usedKb = Math.max(0, totalKb - availKb);
  const totalMb = Math.round(totalKb / 1024);
  const usedMb = Math.round(usedKb / 1024);
  const availMb = Math.round(availKb / 1024);
  const percent = Math.min(100, Math.max(0, Math.round((usedKb / totalKb) * 100)));
  return { totalMb, usedMb, availMb, percent };
}

export function parseDfData(raw: string): { totalGb: number; usedGb: number; freeGb: number; percent: number } {
  const lines = (raw || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.startsWith("Filesystem") || line.startsWith("df:")) continue;
    const nums = line.match(/\b(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%/);
    if (nums) {
      const totalKb = Number(nums[1]);
      const usedKb = Number(nums[2]);
      const availKb = Number(nums[3]);
      if (totalKb > 0) {
        const totalGb = Number((totalKb / (1024 * 1024)).toFixed(2));
        const usedGb = Number((usedKb / (1024 * 1024)).toFixed(2));
        const freeGb = Number((availKb / (1024 * 1024)).toFixed(2));
        const percent = Math.min(100, Math.max(0, Math.round((usedKb / totalKb) * 100)));
        return { totalGb, usedGb, freeGb, percent };
      }
    }
  }
  return { totalGb: 0, usedGb: 0, freeGb: 0, percent: 0 };
}

export function parseLsLa(raw: string, parentDir: string): RemoteFileEntry[] {
  const entries: RemoteFileEntry[] = [];
  const base = parentDir.endsWith("/") ? parentDir.slice(0, -1) : parentDir;

  for (const line of (raw || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("total ")) continue;
    // Android toybox `ls -la`: drwxrwx--x 4 root sdcard_rw 4096 2026-05-10 14:22 Movies
    const m = trimmed.match(/^([dlcbps-][rwxstST-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$/);
    if (!m) continue;
    const perms = m[1];
    const sizeBytes = Number(m[2]) || 0;
    const modified = m[3];
    let namePart = m[4].trim();
    const isLink = perms.startsWith("l");
    let linkTarget = "";
    if (isLink && namePart.includes(" -> ")) {
      const idx = namePart.indexOf(" -> ");
      linkTarget = namePart.slice(idx + 4).trim();
      namePart = namePart.slice(0, idx).trim();
    }
    if (namePart === "." || namePart === "..") continue;
    const isDir = perms.startsWith("d") || (isLink && !namePart.includes(".") && !linkTarget.includes("."));
    const fullPath = `${base || ""}/${namePart}`.replace(/\/+/g, "/");
    entries.push({
      name: namePart,
      path: fullPath,
      isDir,
      isLink,
      sizeBytes,
      permissions: perms,
      modified
    });
  }

  return entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, "tr");
  });
}

export function parseDisplayInfo(wmSize: string, wmDensity: string, dumpsysDisplay: string): {
  physicalRes: string;
  activeRes: string;
  physicalDpi: string;
  activeDpi: string;
  refreshRate: string;
} {
  const physSizeMatch = (wmSize || "").match(/Physical size:\s*([0-9]+x[0-9]+)/i);
  const overSizeMatch = (wmSize || "").match(/Override size:\s*([0-9]+x[0-9]+)/i);
  const physDpiMatch = (wmDensity || "").match(/Physical density:\s*([0-9]+)/i);
  const overDpiMatch = (wmDensity || "").match(/Override density:\s*([0-9]+)/i);

  let fps = "";
  const fpsMatch =
    (dumpsysDisplay || "").match(/fps=([0-9]+(?:\.[0-9]+)?)/i) ||
    (dumpsysDisplay || "").match(/refreshRate=([0-9]+(?:\.[0-9]+)?)/i);
  if (fpsMatch) {
    fps = `${Math.round(Number(fpsMatch[1]))} Hz`;
  }

  const physicalRes = physSizeMatch ? physSizeMatch[1] : "Bilinmiyor";
  const activeRes = overSizeMatch ? overSizeMatch[1] : physicalRes;
  const physicalDpi = physDpiMatch ? `${physDpiMatch[1]} dpi` : "Bilinmiyor";
  const activeDpi = overDpiMatch ? `${overDpiMatch[1]} dpi` : physicalDpi;

  return {
    physicalRes,
    activeRes,
    physicalDpi,
    activeDpi,
    refreshRate: fps || "60 Hz"
  };
}

export const STOCK_TV_LAUNCHERS = [
  "com.google.android.tvlauncher",
  "com.google.android.apps.tv.launcherx",
  "com.mitv.tvhome",
  "com.xiaomi.mitv.tvhome"
];

export const KNOWN_CUSTOM_LAUNCHERS: Record<string, string> = {
  "com.spocky.projengmenu": "Projectivy Launcher",
  "me.efdev.flauncher": "FLauncher",
  "ca.dstudio.atvlauncher.pro": "ATV Launcher Pro",
  "ca.dstudio.atvlauncher.free": "ATV Launcher",
  "com.wolf.google.lm": "Wolf Launcher",
  "com.sweenwolf.wolf": "Wolf Launcher"
};

export function parseTopProcesses(rawPs: string): Array<{ pid: number; user: string; rssKb: number; pkg: string }> {
  const out: Array<{ pid: number; user: string; rssKb: number; pkg: string }> = [];
  for (const line of (rawPs || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^PID\b/i.test(trimmed)) continue;
    const m = trimmed.match(/^(\d+)\s+(\S+)\s+(\d+)\s+(\S+)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    const user = m[2];
    const rssKb = Number(m[3]);
    const procName = m[4];
    if (rssKb <= 0 || procName.startsWith("[") || procName.startsWith("/")) continue;
    const basePkg = procName.split(":")[0];
    if (!isValidPackageName(basePkg)) continue;
    out.push({ pid, user, rssKb, pkg: basePkg });
  }
  return out.sort((a, b) => b.rssKb - a.rssKb);
}

export function canSafelyDisableStockLauncher(
  launchers: Array<{ pkg: string; isStock: boolean; enabled: boolean }>
): boolean {
  return launchers.some((l) => !l.isStock && l.enabled);
}

export function parseDumpsysPackage(
  pkg: string,
  name: string,
  rawDumpsys: string,
  rawPaths: string,
  rawStatBytes: string
): PackageInspectDetail {
  const txt = rawDumpsys || "";
  const verName = txt.match(/versionName=([^\s\r\n]+)/)?.[1] || "-";
  const verCode = txt.match(/versionCode=(\d+)/)?.[1] || "-";
  const minSdk = txt.match(/minSdk=(\d+)/)?.[1] || "-";
  const targetSdk = txt.match(/targetSdk=(\d+)/)?.[1] || "-";
  const installer = txt.match(/installerPackageName=([^\s\r\n]+)/)?.[1] || "ADB / Manuel";
  const firstInstall = txt.match(/firstInstallTime=([^\r\n]+)/)?.[1]?.trim() || "-";
  const lastUpdate = txt.match(/lastUpdateTime=([^\r\n]+)/)?.[1]?.trim() || "-";

  const apkPaths = (rawPaths || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("package:"))
    .map((l) => l.slice("package:".length).trim());

  let totalBytes = 0;
  for (const num of (rawStatBytes || "").split(/\s+/)) {
    const v = Number(num);
    if (!Number.isNaN(v) && v > 0) totalBytes += v;
  }
  const apkSizeMb = totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(2)) : null;

  const granted = new Set<string>();
  const denied = new Set<string>();
  const permRe = /([a-zA-Z0-9_.]+\.permission\.[A-Z0-9_]+):\s*granted=(true|false)/g;
  let m: RegExpExecArray | null;
  while ((m = permRe.exec(txt)) !== null) {
    if (m[2] === "true") granted.add(m[1]);
    else denied.add(m[1]);
  }

  return {
    pkg,
    name,
    versionName: verName,
    versionCode: verCode,
    targetSdk,
    minSdk,
    installer: installer === "null" ? "ADB / Sideload" : installer,
    firstInstallTime: firstInstall,
    lastUpdateTime: lastUpdate,
    apkPaths,
    apkSizeMb,
    grantedPermissions: Array.from(granted).sort(),
    deniedPermissions: Array.from(denied).sort()
  };
}

export function parseBluetoothDevices(rawBt: string): { enabled: boolean; devices: BluetoothDeviceItem[] } {
  const txt = rawBt || "";
  const enabled =
    /enabled:\s*true/i.test(txt) ||
    /state:\s*ON/i.test(txt) ||
    /mEnableExternal:\s*true/i.test(txt);

  const map = new Map<string, BluetoothDeviceItem>();
  for (const line of txt.split(/\r?\n/)) {
    const macMatch = line.match(/([0-9A-F]{2}(?::[0-9A-F]{2}){5})/i);
    if (!macMatch) continue;
    const mac = macMatch[1].toUpperCase();
    // Skip local adapter self-address lines
    if (/address:/i.test(line) && !/device|bonded|connected/i.test(line)) continue;

    const rest = line.slice((macMatch.index || 0) + mac.length).trim();
    const cleanedName = rest
      .replace(/^\[[^\]]*\]\s*/, "")
      .replace(/^\([^)]*\)\s*/, "")
      .replace(/\b(connected|bonded|true|false)\b/gi, "")
      .replace(/[-:(),]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const isConn = /\bconnected\b/i.test(line) && !/disconnected/i.test(line);
    const prev = map.get(mac);
    map.set(mac, {
      mac,
      name: cleanedName || prev?.name || "Bluetooth Aygıtı",
      connected: Boolean(prev?.connected || isConn)
    });
  }

  return {
    enabled,
    devices: Array.from(map.values())
  };
}

// ---------- ADB Engine Service ----------

export class AdbEngine {
  private adbPath = "";
  private adbVersion = "";
  private target = "";
  private connected = false;
  private cachedDeviceMeta: { model?: string; brand?: string; androidVersion?: string; sdk?: string } = {};

  constructor(
    private readonly configStore: ConfigStore,
    private readonly onLog: (level: LogLevel, message: string) => void
  ) {
    this.detectAdbSync();
  }

  detectAdbSync(): string {
    for (const cand of resolveBundledCandidates()) {
      if (fs.existsSync(cand)) {
        this.adbPath = cand;
        return cand;
      }
    }

    // Search system PATH
    const pathDirs = (process.env.PATH || "").split(path.delimiter);
    const binName = process.platform === "win32" ? "adb.exe" : "adb";
    for (const dir of pathDirs) {
      if (!dir) continue;
      const full = path.join(dir, binName);
      if (fs.existsSync(full)) {
        this.adbPath = full;
        return full;
      }
    }
    this.adbPath = "";
    return "";
  }

  getAdbPath(): string {
    if (!this.adbPath || !fs.existsSync(this.adbPath)) {
      this.detectAdbSync();
    }
    return this.adbPath;
  }

  getTarget(): string {
    return this.target;
  }

  isConnected(): boolean {
    return this.connected && Boolean(this.target);
  }

  async runAdb(args: string[], timeoutMs = 15000, logCmd = true): Promise<ExecResult> {
    const bin = this.getAdbPath();
    if (!bin) {
      throw new Error("ADB aracı bulunamadı. Lütfen platform-tools (adb.exe) kurulu olduğundan emin olun.");
    }
    if (logCmd) {
      this.onLog("ADB", `adb ${args.join(" ")}`);
    }

    return new Promise((resolve, reject) => {
      execFile(
        bin,
        args,
        { timeout: timeoutMs, maxBuffer: 24 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          const outStr = String(stdout ?? "");
          const errStr = String(stderr ?? "");
          if (err && (err as NodeJS.ErrnoException).code === "ETIMEDOUT") {
            reject(new Error(`ADB komutu zaman aşımına uğradı (${Math.round(timeoutMs / 1000)} sn).`));
            return;
          }
          const exitCode = err && typeof (err as { code?: unknown }).code === "number"
            ? Number((err as { code: number }).code)
            : err ? 1 : 0;
          resolve({ code: exitCode, stdout: outStr, stderr: errStr });
        }
      );
    });
  }

  async runTargetAdb(args: string[], timeoutMs = 15000, logCmd = true): Promise<ExecResult> {
    if (!this.target) {
      throw new Error("Önce bir Android TV / Mi Box cihazına bağlanın.");
    }
    return this.runAdb(["-s", this.target, ...args], timeoutMs, logCmd);
  }

  async runShell(command: string, timeoutMs = 15000, logCmd = true): Promise<ExecResult> {
    return this.runTargetAdb(["shell", command], timeoutMs, logCmd);
  }

  async getConnectionState(): Promise<ConnectionState> {
    const bin = this.getAdbPath();
    if (bin && !this.adbVersion) {
      try {
        const res = await this.runAdb(["version"], 5000, false);
        const firstLine = res.stdout.split(/\r?\n/)[0] || "";
        this.adbVersion = firstLine.replace("Android Debug Bridge version ", "ADB ").trim();
      } catch {
        this.adbVersion = "";
      }
    }

    return {
      connected: this.connected,
      target: this.target,
      adbAvailable: Boolean(bin),
      adbPath: bin,
      adbVersion: this.adbVersion,
      ...this.cachedDeviceMeta
    };
  }

  async listDevices(): Promise<AdbDeviceEntry[]> {
    if (!this.getAdbPath()) return [];
    const res = await this.runAdb(["devices", "-l"], 8000, false);
    return parseAdbDevices(res.stdout);
  }

  async connect(rawHost: string, rawPort = "5555"): Promise<ConnectionState> {
    const cleanHost = rawHost.trim();
    if (!isValidHostOrTarget(cleanHost)) {
      throw new Error("Geçerli bir IP adresi, cihaz adı veya seri numarası girin.");
    }

    // Check if it's an already-attached USB/emulator serial vs network IP:port
    const isNetwork = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleanHost) || cleanHost.includes(".");
    const fullTarget = cleanHost.includes(":")
      ? cleanHost
      : isNetwork
        ? `${cleanHost}:${(rawPort || "5555").trim()}`
        : cleanHost;

    if (fullTarget.includes(":")) {
      const res = await this.runAdb(["connect", fullTarget], 10000);
      const combined = `${res.stdout}\n${res.stderr}`.toLowerCase();
      if (combined.includes("cannot connect") || combined.includes("failed to connect") || combined.includes("refused")) {
        this.connected = false;
        throw new Error(`Bağlantı reddedildi (${fullTarget}). TV'de ADB hata ayıklamanın açık olduğundan ve izin ekranını onayladığınızdan emin olun.`);
      }
    }

    const devices = await this.listDevices();
    const found = devices.find((d) => d.serial === fullTarget || d.serial === cleanHost);
    if (!found) {
      this.connected = false;
      throw new Error(`Cihaz listesinde ${fullTarget} bulunamadı.`);
    }
    if (found.state === "unauthorized") {
      this.connected = false;
      throw new Error("TV ekranında beliren 'USB Hata Ayıklamaya İzin Ver' onay kutusunu kumandayla onaylayın.");
    }
    if (found.state !== "device") {
      this.connected = false;
      throw new Error(`Cihaz hazır değil (durum: ${found.state}).`);
    }

    this.target = found.serial;
    this.connected = true;
    this.configStore.rememberTarget(found.serial);

    // Fetch quick device identity
    try {
      const propRes = await this.runShell("getprop ro.product.model; getprop ro.product.brand; getprop ro.build.version.release; getprop ro.build.version.sdk", 6000, false);
      const lines = propRes.stdout.split(/\r?\n/).map((s) => s.trim());
      this.cachedDeviceMeta = {
        model: lines[0] || found.model || "Android TV",
        brand: lines[1] || "TV",
        androidVersion: lines[2] || "",
        sdk: lines[3] || ""
      };
    } catch {
      this.cachedDeviceMeta = { model: found.model || "Android TV" };
    }

    this.onLog("INFO", `Cihaza bağlanıldı: ${this.cachedDeviceMeta.model} (${this.target})`);
    return this.getConnectionState();
  }

  async disconnect(): Promise<ConnectionState> {
    const prev = this.target;
    if (prev && prev.includes(":")) {
      await this.runAdb(["disconnect", prev], 6000).catch(() => null);
    }
    this.connected = false;
    this.target = "";
    this.cachedDeviceMeta = {};
    this.onLog("INFO", "Cihaz bağlantısı kesildi.");
    return this.getConnectionState();
  }

  async pairDevice(hostPort: string, code: string): Promise<string> {
    if (!isValidHostOrTarget(hostPort) || !/^\d{6}$/.test(code.trim())) {
      throw new Error("Geçerli bir IP:Port ve 6 haneli eşleştirme kodu girin.");
    }
    const res = await this.runAdb(["pair", hostPort.trim(), code.trim()], 15000);
    const out = `${res.stdout}\n${res.stderr}`.trim();
    if (res.code !== 0 || /failed|error/i.test(out)) {
      throw new Error(out || "Kablosuz eşleştirme başarısız oldu.");
    }
    this.onLog("INFO", `Kablosuz eşleştirme başarılı: ${hostPort}`);
    return out;
  }

  async enableTcpip(port = 5555): Promise<string> {
    const res = await this.runTargetAdb(["tcpip", String(port)], 10000);
    return `${res.stdout}\n${res.stderr}`.trim();
  }

  async checkHeartbeat(): Promise<boolean> {
    if (!this.connected || !this.target) return false;
    try {
      const devices = await this.listDevices();
      const match = devices.find((d) => d.serial === this.target && d.state === "device");
      if (!match) {
        this.connected = false;
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  async getOverview(): Promise<DeviceOverview> {
    const script = [
      "echo '===PROPS==='",
      "getprop",
      "echo '===MEM==='",
      "cat /proc/meminfo",
      "echo '===DF==='",
      "df -k /data 2>/dev/null || df /data 2>/dev/null",
      "echo '===UPTIME==='",
      "uptime -p 2>/dev/null || uptime",
      "echo '===WMSIZE==='",
      "wm size 2>/dev/null",
      "echo '===WMDENSITY==='",
      "wm density 2>/dev/null",
      "echo '===CPU==='",
      "grep -E 'Hardware|model name|processor' /proc/cpuinfo 2>/dev/null",
      "echo '===TEMP==='",
      "cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null",
      "echo '===SETTINGS==='",
      "settings get global window_animation_scale; settings get global transition_animation_scale; settings get global animator_duration_scale; settings get global private_dns_mode; settings get global private_dns_specifier",
      "echo '===NET==='",
      "ip -4 addr show wlan0 2>/dev/null || ip -4 addr show eth0 2>/dev/null",
      "dumpsys wifi 2>/dev/null | grep -m 1 'SSID:'",
      "echo '===DISPLAY==='",
      "dumpsys display 2>/dev/null | grep -E 'fps=|refreshRate=' | head -n 3"
    ].join("; ");

    const res = await this.runShell(script, 15000, false);
    const sections: Record<string, string> = {};
    let currentKey = "";
    for (const line of res.stdout.split(/\r?\n/)) {
      const m = line.match(/^===([A-Z]+)===$/);
      if (m) {
        currentKey = m[1];
        sections[currentKey] = "";
      } else if (currentKey) {
        sections[currentKey] += line + "\n";
      }
    }

    const props = parseGetPropMap(sections.PROPS || "");
    const mem = parseMemInfo(sections.MEM || "");
    const disk = parseDfData(sections.DF || "");
    const disp = parseDisplayInfo(sections.WMSIZE || "", sections.WMDENSITY || "", sections.DISPLAY || "");

    const cpuLines = (sections.CPU || "").split(/\r?\n/).filter(Boolean);
    const cores = cpuLines.filter((l) => /^processor\s*:/i.test(l)).length || 4;
    const hwLine = cpuLines.find((l) => /^(Hardware|model name)\s*:/i.test(l));
    const cpuHw = hwLine ? hwLine.split(":")[1]?.trim() || props["ro.board.platform"] || "ARM SoC" : (props["ro.board.platform"] || "ARM SoC");

    let tempC: number | null = null;
    const rawTemp = parseFloat((sections.TEMP || "").trim());
    if (!Number.isNaN(rawTemp) && rawTemp > 0) {
      tempC = rawTemp > 200 ? Math.round((rawTemp / 1000) * 10) / 10 : Math.round(rawTemp * 10) / 10;
    }

    const setLines = (sections.SETTINGS || "").split(/\r?\n/).map((s) => s.trim());
    const normalizeScale = (v: string) => (!v || v === "null" ? "1.0" : v);

    const ipMatch = (sections.NET || "").match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
    const ssidMatch = (sections.NET || "").match(/SSID:\s*"?([^",\r\n]+)"?/);

    return {
      model: props["ro.product.model"] || this.cachedDeviceMeta.model || "Android TV",
      brand: props["ro.product.brand"] || "Android",
      device: props["ro.product.device"] || "-",
      androidVersion: props["ro.build.version.release"] || "-",
      sdk: props["ro.build.version.sdk"] || "-",
      buildId: props["ro.build.display.id"] || props["ro.build.id"] || "-",
      abi: props["ro.product.cpu.abi"] || "-",
      serial: this.target,
      uptime: (sections.UPTIME || "").trim() || "-",
      resolution: disp.activeRes,
      physicalResolution: disp.physicalRes,
      density: disp.activeDpi,
      physicalDensity: disp.physicalDpi,
      refreshRate: disp.refreshRate,
      cpuHardware: cpuHw,
      cpuCores: cores,
      temperatureC: tempC,
      ramTotalMb: mem.totalMb,
      ramUsedMb: mem.usedMb,
      ramAvailMb: mem.availMb,
      ramPercent: mem.percent,
      storageTotalGb: disk.totalGb,
      storageUsedGb: disk.usedGb,
      storageFreeGb: disk.freeGb,
      storagePercent: disk.percent,
      wifiSsid: ssidMatch ? ssidMatch[1].trim() : "Kablolu / Bilinmiyor",
      ipAddress: ipMatch ? ipMatch[1] : (this.target.includes(":") ? this.target.split(":")[0] : "-"),
      privateDnsMode: setLines[3] && setLines[3] !== "null" ? setLines[3] : "opportunistic",
      privateDnsHost: setLines[4] && setLines[4] !== "null" ? setLines[4] : "",
      windowScale: normalizeScale(setLines[0]),
      transitionScale: normalizeScale(setLines[1]),
      animatorScale: normalizeScale(setLines[2])
    };
  }

  // ---------- Package & Debloat Operations ----------

  async listPackages(): Promise<PackageInfo[]> {
    const script = [
      "echo '===ALL_U0==='; pm list packages --user 0",
      "echo '===SYS==='; pm list packages -s --user 0",
      "echo '===DIS==='; pm list packages -d --user 0",
      "echo '===UNINST==='; pm list packages -u --user 0"
    ].join("; ");

    const res = await this.runShell(script, 20000, false);
    const buckets: Record<string, Set<string>> = {
      ALL_U0: new Set(),
      SYS: new Set(),
      DIS: new Set(),
      UNINST: new Set()
    };

    let current = "";
    for (const line of res.stdout.split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith("===") && t.endsWith("===")) {
        current = t.slice(3, -3);
      } else if (current && t.startsWith("package:")) {
        const pkg = t.slice("package:".length).trim();
        if (isValidPackageName(pkg)) buckets[current]?.add(pkg);
      }
    }

    const cfg = this.configStore.get();
    const allKnown = new Set<string>([...buckets.UNINST, ...buckets.ALL_U0]);
    const items: PackageInfo[] = [];

    for (const pkg of allKnown) {
      const installedUser0 = buckets.ALL_U0.has(pkg);
      const enabled = installedUser0 && !buckets.DIS.has(pkg);
      const isSystem = buckets.SYS.has(pkg) || !installedUser0;
      const meta = lookupPackageMeta(pkg);
      const customName = cfg.customLabels[pkg];

      items.push({
        pkg,
        name: customName || meta.name,
        description: meta.desc,
        isSystem,
        enabled,
        installedUser0,
        isProtected: cfg.protectedPackages.includes(pkg) || meta.category === "dokunma",
        category: meta.category,
        uadRemoval: meta.uadRemoval,
        uadList: meta.uadList,
        neededBy: meta.neededBy
      });
    }

    return items.sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }

  private assertSafePackage(pkg: string, allowProtected = false): void {
    if (!isValidPackageName(pkg)) {
      throw new Error(`Geçersiz paket adı: ${pkg}`);
    }
    if (!allowProtected) {
      const meta = lookupPackageMeta(pkg);
      if (meta.category === "dokunma") {
        throw new Error(`${pkg} kritik sistem paketidir ve güvenlik kilidi nedeniyle değiştirilemez.`);
      }
      if (this.configStore.isProtected(pkg)) {
        throw new Error(`${pkg} koruma listesinde yer alıyor. İşlem yapmak için önce Ayarlar'dan kilidi kaldırın.`);
      }
    }
  }

  async launchApp(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, true);
    const cmd = `monkey -p ${shQuote(pkg)} -c android.intent.category.LEANBACK_LAUNCHER 1 2>/dev/null || monkey -p ${shQuote(pkg)} -c android.intent.category.LAUNCHER 1`;
    await this.runShell(cmd, 10000);
  }

  async forceStopApp(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, false);
    await this.runShell(`am force-stop ${shQuote(pkg)}`, 8000);
  }

  async setPackageEnabled(pkg: string, enable: boolean): Promise<void> {
    this.assertSafePackage(pkg, enable);
    const sub = enable ? "enable" : "disable-user --user 0";
    const res = await this.runShell(`pm ${sub} ${shQuote(pkg)}`, 12000);
    const ok = res.code === 0;
    this.configStore.addHistory({
      target: this.target,
      action: enable ? "Paketi Etkinleştir" : "Paketi Devre Dışı Bırak",
      pkg,
      detail: `${res.stdout} ${res.stderr}`.trim(),
      ok,
      undoAction: enable ? "disable" : "enable"
    });
    if (!ok) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Paket durumu değiştirilemedi.");
  }

  async uninstallUser0(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, false);
    const res = await this.runShell(`pm uninstall -k --user 0 ${shQuote(pkg)}`, 15000);
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    const ok = /success/i.test(combined);
    this.configStore.addHistory({
      target: this.target,
      action: "Kullanıcı İçin Kaldır (User 0)",
      pkg,
      detail: combined,
      ok,
      undoAction: "restore"
    });
    if (!ok) {
      // Fallback: disable-user if system blocks uninstall
      const fallback = await this.runShell(`pm disable-user --user 0 ${shQuote(pkg)}`, 10000);
      if (fallback.code !== 0) {
        throw new Error(combined || "Paket kaldırılamadı.");
      }
    }
  }

  async restorePackage(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, true);
    const res = await this.runShell(`cmd package install-existing --user 0 ${shQuote(pkg)} && pm enable ${shQuote(pkg)}`, 15000);
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    this.configStore.addHistory({
      target: this.target,
      action: "Sistem Paketini Geri Yükle",
      pkg,
      detail: combined,
      ok: res.code === 0
    });
    if (res.code !== 0) throw new Error(combined || "Paket geri yüklenemedi.");
  }

  async clearAppData(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, false);
    const res = await this.runShell(`pm clear ${shQuote(pkg)}`, 12000);
    if (!/success/i.test(res.stdout)) {
      throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Veri temizlenemedi.");
    }
  }

  async backupApk(pkg: string): Promise<string> {
    this.assertSafePackage(pkg, true);
    ensureStorageDirs();
    const pathRes = await this.runShell(`pm path ${shQuote(pkg)}`, 8000);
    const apkLines = pathRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("package:"))
      .map((l) => l.slice("package:".length).trim());

    if (apkLines.length === 0) {
      throw new Error("Cihazda bu paketin APK yolu bulunamadı.");
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    if (apkLines.length === 1) {
      const dest = path.join(BACKUP_DIR, `${pkg}-${stamp}.apk`);
      const pullRes = await this.runTargetAdb(["pull", apkLines[0], dest], 60000);
      if (pullRes.code !== 0 || !fs.existsSync(dest)) {
        throw new Error(`${pullRes.stdout}\n${pullRes.stderr}`.trim() || "APK çekilemedi.");
      }
      return dest;
    }

    // Split APK bundle -> pull into temp folder and zip as .apks
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mibox-backup-"));
    try {
      const zip = new AdmZip();
      for (let i = 0; i < apkLines.length; i++) {
        const localSplit = path.join(tmpDir, `split_${i}_${path.basename(apkLines[i])}`);
        const r = await this.runTargetAdb(["pull", apkLines[i], localSplit], 60000);
        if (r.code === 0 && fs.existsSync(localSplit)) {
          zip.addLocalFile(localSplit);
        }
      }
      const bundleDest = path.join(BACKUP_DIR, `${pkg}-${stamp}.apks`);
      zip.writeZip(bundleDest);
      return bundleDest;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  async installApkOrBundle(filePath: string, opts: { replace?: boolean; downgrade?: boolean; grant?: boolean } = {}): Promise<string> {
    if (!fs.existsSync(filePath)) {
      throw new Error("Kurulacak paket dosyası bulunamadı.");
    }

    const flags: string[] = [];
    if (opts.replace !== false) flags.push("-r");
    if (opts.downgrade) flags.push("-d");
    if (opts.grant) flags.push("-g");

    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".apk") {
      const res = await this.runTargetAdb(["install", ...flags, filePath], 180000);
      const out = `${res.stdout}\n${res.stderr}`.trim();
      const ok = /success/i.test(out);
      this.configStore.addHistory({
        target: this.target,
        action: "APK Kurulumu",
        detail: `${path.basename(filePath)} → ${out}`,
        ok
      });
      if (!ok) throw new Error(out || "APK kurulumu başarısız.");
      return out;
    }

    // Split APK archive (.apks, .xapk, .apkm, .zip)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mibox-splits-"));
    try {
      const zip = new AdmZip(filePath);
      const apkFiles: string[] = [];
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || !entry.entryName.toLowerCase().endsWith(".apk")) continue;
        const safeName = `${apkFiles.length}_${path.basename(entry.entryName).replace(/[^A-Za-z0-9._-]/g, "_")}`;
        const outApk = path.join(tmpDir, safeName);
        fs.writeFileSync(outApk, entry.getData());
        apkFiles.push(outApk);
      }

      if (apkFiles.length === 0) {
        throw new Error("Arşiv içinde kurulabilir .apk parçası bulunamadı.");
      }

      const res = await this.runTargetAdb(["install-multiple", ...flags, ...apkFiles], 240000);
      const out = `${res.stdout}\n${res.stderr}`.trim();
      const ok = /success/i.test(out);
      this.configStore.addHistory({
        target: this.target,
        action: "Split APK Kurulumu",
        detail: `${path.basename(filePath)} (${apkFiles.length} parça) → ${out}`,
        ok
      });
      if (!ok) throw new Error(out || "Bölünmüş APK kurulumu başarısız.");
      return out;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // ---------- Remote Control, Screen & Media ----------

  async sendKeyEvent(keyCode: number | string): Promise<void> {
    const clean = String(keyCode).replace(/[^A-Za-z0-9_]/g, "");
    await this.runShell(`input keyevent ${clean}`, 5000);
  }

  async sendTap(x: number, y: number): Promise<void> {
    await this.runShell(`input tap ${Math.round(x)} ${Math.round(y)}`, 5000);
  }

  async sendSwipe(x1: number, y1: number, x2: number, y2: number, durationMs = 260): Promise<void> {
    await this.runShell(
      `input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${Math.round(durationMs)}`,
      6000
    );
  }

  async sendText(text: string): Promise<void> {
    if (!text) return;
    // Escape ADB input text special chars
    const encoded = text
      .replace(/ /g, "%s")
      .replace(/[&|;<>()$`\\"'*?[\]#~=%]/g, (ch) => (ch === "%" ? "%" : `\\${ch}`));
    await this.runShell(`input text "${encoded}"`, 8000);
  }

  async openUrlOnTv(url: string): Promise<void> {
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed) && !/^market:\/\//i.test(trimmed)) {
      throw new Error("Geçerli bir http:// veya https:// bağlantısı girin.");
    }
    await this.runShell(`am start -a android.intent.action.VIEW -d ${shQuote(trimmed)}`, 8000);
  }

  async getVolume(): Promise<{ current: number; max: number }> {
    const res = await this.runShell("cmd media_session volume --stream 3 --get 2>/dev/null || dumpsys audio | grep -A 5 'STREAM_MUSIC'", 6000, false);
    const rangeMatch = res.stdout.match(/volume is\s*(\d+)\s*in range\s*\[\d+\.\.(\d+)\]/i);
    if (rangeMatch) {
      return { current: Number(rangeMatch[1]), max: Number(rangeMatch[2]) || 15 };
    }
    return { current: 8, max: 15 };
  }

  async setVolume(level: number): Promise<void> {
    const v = Math.max(0, Math.min(25, Math.round(level)));
    await this.runShell(`cmd media_session volume --stream 3 --set ${v} 2>/dev/null || media volume --stream 3 --set ${v}`, 6000);
  }

  async captureScreenshotPng(): Promise<Buffer> {
    const bin = this.getAdbPath();
    if (!bin || !this.target) throw new Error("Cihaz bağlı değil.");

    return new Promise((resolve, reject) => {
      const child = spawn(bin, ["-s", this.target, "exec-out", "screencap", "-p"], { windowsHide: true });
      const chunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("Ekran görüntüsü alma zaman aşımına uğradı."));
      }, 12000);

      child.stdout.on("data", (d: Buffer) => chunks.push(d));
      child.stderr.on("data", (d: Buffer) => errChunks.push(d));
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        const buf = Buffer.concat(chunks);
        // Verify PNG magic signature
        if (code !== 0 || buf.length < 64 || buf[0] !== 0x89 || buf[1] !== 0x50) {
          reject(new Error(Buffer.concat(errChunks).toString("utf-8").trim() || "TV ekran görüntüsü alınamadı (DRM korumalı içerik açık olabilir)."));
          return;
        }
        resolve(buf);
      });
    });
  }

  async saveScreenshotToDisk(): Promise<{ filePath: string; dataUrl: string }> {
    ensureStorageDirs();
    const buf = await this.captureScreenshotPng();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filePath = path.join(SCREENSHOT_DIR, `mibox-ekran-${stamp}.png`);
    fs.writeFileSync(filePath, buf);
    return {
      filePath,
      dataUrl: `data:image/png;base64,${buf.toString("base64")}`
    };
  }

  // ---------- Performance, Display & AppOps ----------

  async trimCaches(): Promise<string> {
    const res = await this.runShell("pm trim-caches 999999999999999", 15000);
    this.configStore.addHistory({
      target: this.target,
      action: "Önbellek Temizleme (trim-caches)",
      detail: "Uygulama önbellekleri temizlendi",
      ok: res.code === 0
    });
    return "Tüm geçici uygulama önbellekleri temizlendi.";
  }

  async setAnimationScale(scale: "0" | "0.5" | "1"): Promise<void> {
    const cmd = [
      `settings put global window_animation_scale ${scale}`,
      `settings put global transition_animation_scale ${scale}`,
      `settings put global animator_duration_scale ${scale}`
    ].join("; ");
    await this.runShell(cmd, 8000);
    this.configStore.addHistory({
      target: this.target,
      action: "Animasyon Hızı Ayarı",
      detail: `Ölçek: ${scale}x`,
      ok: true
    });
  }

  async setDisplaySize(sizeOrReset: string): Promise<void> {
    if (sizeOrReset === "reset") {
      await this.runShell("wm size reset", 6000);
    } else if (/^\d{3,5}x\d{3,5}$/.test(sizeOrReset.trim())) {
      await this.runShell(`wm size ${sizeOrReset.trim()}`, 6000);
    } else {
      throw new Error("Geçerli bir çözünürlük girin (örn. 1920x1080).");
    }
  }

  async setDisplayDensity(dpiOrReset: string): Promise<void> {
    if (dpiOrReset === "reset") {
      await this.runShell("wm density reset", 6000);
    } else if (/^\d{2,4}$/.test(dpiOrReset.trim())) {
      await this.runShell(`wm density ${dpiOrReset.trim()}`, 6000);
    } else {
      throw new Error("Geçerli bir DPI değeri girin (örn. 320).");
    }
  }

  async setOverscan(left: number, top: number, right: number, bottom: number): Promise<void> {
    if (left === 0 && top === 0 && right === 0 && bottom === 0) {
      await this.runShell("wm overscan reset", 6000);
    } else {
      await this.runShell(`wm overscan ${Math.round(left)},${Math.round(top)},${Math.round(right)},${Math.round(bottom)}`, 6000);
    }
  }

  async listBackgroundPermissions(): Promise<BackgroundAppEntry[]> {
    const pkgsRes = await this.runShell("pm list packages -3 --user 0", 10000, false);
    const userPkgs = pkgsRes.stdout
      .split(/\r?\n/)
      .filter((l) => l.trim().startsWith("package:"))
      .map((l) => l.trim().slice("package:".length))
      .filter(isValidPackageName);

    const out: BackgroundAppEntry[] = [];
    const cfg = this.configStore.get();

    for (const pkg of userPkgs.slice(0, 60)) {
      const opRes = await this.runShell(`cmd appops get ${shQuote(pkg)} RUN_IN_BACKGROUND 2>/dev/null`, 4000, false);
      const text = opRes.stdout.toLowerCase();
      const state: "allow" | "ignore" | "default" = text.includes("ignore")
        ? "ignore"
        : text.includes("allow")
          ? "allow"
          : "default";
      const meta = lookupPackageMeta(pkg);
      out.push({
        pkg,
        name: cfg.customLabels[pkg] || meta.name,
        runInBackground: state
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, "tr"));
  }

  async setBackgroundPermission(pkg: string, allow: boolean): Promise<void> {
    this.assertSafePackage(pkg, true);
    const mode = allow ? "allow" : "ignore";
    await this.runShell(`cmd appops set ${shQuote(pkg)} RUN_IN_BACKGROUND ${mode}`, 6000);
  }

  async setPrivateDns(mode: "off" | "opportunistic" | "hostname", hostname = ""): Promise<void> {
    if (mode === "hostname") {
      const cleanHost = hostname.trim();
      if (!/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanHost)) {
        throw new Error("Geçerli bir Private DNS sunucu adresi girin (örn. dns.adguard-dns.com).");
      }
      await this.runShell(
        `settings put global private_dns_mode hostname; settings put global private_dns_specifier ${shQuote(cleanHost)}`,
        8000
      );
    } else {
      await this.runShell(`settings put global private_dns_mode ${mode}`, 8000);
    }
  }

  // ---------- Remote File Manager ----------

  async listRemoteDir(remotePath: string): Promise<RemoteFileEntry[]> {
    const clean = (remotePath || "/sdcard").trim();
    const res = await this.runShell(`ls -la ${shQuote(clean + "/")}`, 10000, false);
    return parseLsLa(res.stdout, clean);
  }

  async pushFile(localPath: string, remoteDir: string): Promise<void> {
    const targetPath = `${remoteDir.replace(/\/+$/, "")}/${path.basename(localPath)}`;
    const res = await this.runTargetAdb(["push", localPath, targetPath], 180000);
    if (res.code !== 0) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Dosya gönderilemedi.");
  }

  async pullFile(remotePath: string, localDest: string): Promise<void> {
    const res = await this.runTargetAdb(["pull", remotePath, localDest], 180000);
    if (res.code !== 0) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Dosya indirilemedi.");
  }

  async mkdirRemote(remotePath: string): Promise<void> {
    const res = await this.runShell(`mkdir -p ${shQuote(remotePath)}`, 8000);
    if (res.code !== 0) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Klasör oluşturulamadı.");
  }

  async deleteRemote(remotePath: string): Promise<void> {
    const trimmed = remotePath.trim();
    if (!trimmed || trimmed === "/" || trimmed === "/sdcard" || trimmed === "/storage" || trimmed === "/system") {
      throw new Error("Kök dizinler silinemez.");
    }
    const res = await this.runShell(`rm -rf ${shQuote(trimmed)}`, 12000);
    if (res.code !== 0) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Öğe silinemedi.");
  }

  async renameRemote(oldPath: string, newPath: string): Promise<void> {
    const res = await this.runShell(`mv ${shQuote(oldPath)} ${shQuote(newPath)}`, 8000);
    if (res.code !== 0) throw new Error(`${res.stdout}\n${res.stderr}`.trim() || "Yeniden adlandırılamadı.");
  }

  // ---------- Developer Shell & Power ----------

  async executeUserShell(command: string): Promise<ExecResult> {
    const trimmed = command.trim();
    if (!trimmed) return { code: 0, stdout: "", stderr: "" };
    return this.runShell(trimmed, 20000, true);
  }

  async rebootDevice(mode: "normal" | "recovery" | "bootloader"): Promise<void> {
    const args = mode === "normal" ? ["reboot"] : ["reboot", mode];
    await this.runTargetAdb(args, 10000);
    this.connected = false;
  }

  // ---------- Deck 2.1: Live RAM Process Radar, Launcher Guard, Sleep & Link Quality ----------

  async listRunningProcesses(): Promise<RunningProcessEntry[]> {
    const script = [
      "echo '===PS==='",
      "ps -A -o PID,USER,RSS,NAME 2>/dev/null || ps -o PID,USER,RSS,NAME 2>/dev/null",
      "echo '===SYS==='",
      "pm list packages -s --user 0 2>/dev/null"
    ].join("; ");

    const res = await this.runShell(script, 12000, false);
    const [psPart, sysPart] = res.stdout.split("===SYS===");
    const sysSet = new Set(
      (sysPart || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith("package:"))
        .map((l) => l.slice("package:".length).trim())
    );

    const cfg = this.configStore.get();
    const parsed = parseTopProcesses((psPart || "").replace("===PS===", ""));

    return parsed.slice(0, 60).map((row) => {
      const meta = lookupPackageMeta(row.pkg);
      const isSystem = sysSet.has(row.pkg);
      const isProtected = cfg.protectedPackages.includes(row.pkg) || meta.category === "dokunma";
      return {
        pid: row.pid,
        user: row.user,
        rssMb: Math.max(1, Math.round(row.rssKb / 1024)),
        pkg: row.pkg,
        name: cfg.customLabels[row.pkg] || meta.name,
        isSystem,
        isProtected
      };
    });
  }

  async sweepBackgroundRam(): Promise<RamSweepResult> {
    const beforeMemRes = await this.runShell("cat /proc/meminfo", 6000, false);
    const beforeMem = parseMemInfo(beforeMemRes.stdout);

    const procs = await this.listRunningProcesses();
    const launchers = await this.getLauncherState().catch(() => [] as LauncherEntry[]);
    const activeLauncherSet = new Set(launchers.filter((l) => l.enabled).map((l) => l.pkg));

    const killTargets = Array.from(
      new Set(
        procs
          .filter((p) => !p.isSystem && !p.isProtected && !activeLauncherSet.has(p.pkg))
          .map((p) => p.pkg)
      )
    );

    for (const pkg of killTargets) {
      await this.runShell(`am force-stop ${shQuote(pkg)}`, 5000, false).catch(() => null);
    }
    await this.runShell("am kill-all 2>/dev/null", 6000, false).catch(() => null);

    const afterMemRes = await this.runShell("cat /proc/meminfo", 6000, false);
    const afterMem = parseMemInfo(afterMemRes.stdout);
    const freedMb = Math.max(0, beforeMem.usedMb - afterMem.usedMb);

    this.configStore.addHistory({
      target: this.target,
      action: "RAM Turbo Süpürme",
      detail: `${killTargets.length} arka plan uygulaması durduruldu (+${freedMb} MB boşaltıldı)`,
      ok: true
    });

    return {
      stoppedCount: killTargets.length,
      freedMb,
      beforeUsedMb: beforeMem.usedMb,
      afterUsedMb: afterMem.usedMb
    };
  }

  async getLauncherState(): Promise<LauncherEntry[]> {
    const script = [
      "echo '===ALL==='; pm list packages --user 0",
      "echo '===DIS==='; pm list packages -d --user 0",
      "echo '===HOME==='; cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null",
      "echo '===QUERY==='; cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null"
    ].join("; ");

    const res = await this.runShell(script, 12000, false);
    const sections: Record<string, string> = {};
    let cur = "";
    for (const line of res.stdout.split(/\r?\n/)) {
      const m = line.trim().match(/^===([A-Z]+)===$/);
      if (m) {
        cur = m[1];
        sections[cur] = "";
      } else if (cur) {
        sections[cur] += line + "\n";
      }
    }

    const extractPkgs = (txt: string) =>
      new Set(
        txt
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith("package:"))
          .map((l) => l.slice("package:".length).trim())
      );

    const allSet = extractPkgs(sections.ALL || "");
    const disSet = extractPkgs(sections.DIS || "");

    const candidatePkgs = new Set<string>();
    for (const st of STOCK_TV_LAUNCHERS) {
      if (allSet.has(st) || disSet.has(st)) candidatePkgs.add(st);
    }
    for (const cu of Object.keys(KNOWN_CUSTOM_LAUNCHERS)) {
      if (allSet.has(cu) || disSet.has(cu)) candidatePkgs.add(cu);
    }
    for (const line of (sections.QUERY || "").split(/\r?\n/)) {
      const m = line.trim().match(/^([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\//);
      if (m && isValidPackageName(m[1]) && !m[1].includes("settings")) {
        candidatePkgs.add(m[1]);
      }
    }

    let currentHomePkg = "";
    for (const line of (sections.HOME || "").split(/\r?\n/)) {
      const m = line.trim().match(/^([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\//);
      if (m) currentHomePkg = m[1];
    }

    const out: LauncherEntry[] = [];
    for (const pkg of candidatePkgs) {
      const isStock = STOCK_TV_LAUNCHERS.includes(pkg);
      const enabled = allSet.has(pkg) && !disSet.has(pkg);
      const meta = lookupPackageMeta(pkg);
      out.push({
        pkg,
        name: KNOWN_CUSTOM_LAUNCHERS[pkg] || meta.name,
        isStock,
        enabled,
        isDefault: pkg === currentHomePkg || (!currentHomePkg && enabled && !isStock)
      });
    }

    return out.sort((a, b) => Number(a.isStock) - Number(b.isStock));
  }

  async activateCustomLauncher(targetPkg: string): Promise<void> {
    if (!isValidPackageName(targetPkg)) throw new Error("Geçersiz başlatıcı paketi.");
    await this.runShell(`pm enable ${shQuote(targetPkg)}`, 8000);

    const current = await this.getLauncherState();
    if (!canSafelyDisableStockLauncher(current)) {
      throw new Error(
        "Güvenlik Kilidi: Cihazda etkin bir alternatif başlatıcı doğrulanamadığı için stok başlatıcı devre dışı bırakılmadı."
      );
    }

    for (const stockPkg of STOCK_TV_LAUNCHERS) {
      if (stockPkg === targetPkg) continue;
      if (current.some((x) => x.pkg === stockPkg && x.enabled)) {
        await this.runShell(`pm disable-user --user 0 ${shQuote(stockPkg)}`, 8000).catch(() => null);
      }
    }

    await this.sendKeyEvent(3); // KEYCODE_HOME
    this.configStore.addHistory({
      target: this.target,
      action: "Özel Başlatıcı Etkinleştirildi",
      pkg: targetPkg,
      detail: `${targetPkg} varsayılan ana ekran yapıldı`,
      ok: true
    });
  }

  async restoreStockLauncher(): Promise<void> {
    for (const stockPkg of STOCK_TV_LAUNCHERS) {
      await this.runShell(
        `cmd package install-existing --user 0 ${shQuote(stockPkg)} 2>/dev/null; pm enable ${shQuote(stockPkg)} 2>/dev/null`,
        8000,
        false
      ).catch(() => null);
    }
    await this.sendKeyEvent(3);
    this.configStore.addHistory({
      target: this.target,
      action: "Stok Google TV Başlatıcı Geri Yüklendi",
      detail: "Orijinal TV ana ekran başlatıcısı yeniden etkinleştirildi",
      ok: true
    });
  }

  async getPowerSleepState(): Promise<PowerSleepState> {
    const res = await this.runShell(
      "settings get global stay_on_while_plugged_in; settings get system screen_off_timeout",
      6000,
      false
    );
    const lines = res.stdout.split(/\r?\n/).map((s) => s.trim());
    const stayVal = Number(lines[0] || "0");
    const timeoutVal = Number(lines[1] || "1800000");
    return {
      stayAwake: stayVal > 0,
      screenOffTimeoutMs: Number.isNaN(timeoutVal) || timeoutVal <= 0 ? 1800000 : timeoutVal
    };
  }

  async setPowerSleepState(stayAwake: boolean, timeoutMs: number): Promise<void> {
    const cleanTimeout = Math.max(60000, Math.min(86400000, Math.round(timeoutMs)));
    const stayCmd = stayAwake ? "svc power stayon true" : "svc power stayon false";
    await this.runShell(`${stayCmd}; settings put system screen_off_timeout ${cleanTimeout}`, 8000);
    this.configStore.addHistory({
      target: this.target,
      action: "Uyku & Uyanık Kalma Ayarı",
      detail: `Uyanık Tut: ${stayAwake ? "Açık" : "Kapalı"} · Zaman Aşımı: ${Math.round(cleanTimeout / 60000)} dk`,
      ok: true
    });
  }

  async measureLinkQuality(): Promise<PingDiagnostics> {
    if (!this.connected || !this.target) {
      return { host: "-", reachable: false, adbRttMs: null };
    }
    const t0 = Date.now();
    try {
      const res = await this.runShell("echo mibox_pong", 5000, false);
      const rtt = Date.now() - t0;
      const ok = res.code === 0 && res.stdout.includes("mibox_pong");
      return {
        host: this.target,
        reachable: ok,
        adbRttMs: ok ? rtt : null
      };
    } catch {
      return { host: this.target, reachable: false, adbRttMs: null };
    }
  }

  // ---------- Deck 2.2: Package X-Ray, Bluetooth/HDMI-CEC, File Quick-Look & Macros ----------

  async inspectPackage(pkg: string): Promise<PackageInspectDetail> {
    this.assertSafePackage(pkg, true);
    const script = [
      `echo '===PATHS==='; pm path ${shQuote(pkg)}`,
      `echo '===STAT==='; for p in $(pm path ${shQuote(pkg)} | cut -d: -f2); do stat -c %s "$p" 2>/dev/null || wc -c < "$p" 2>/dev/null; done`,
      `echo '===DUMP==='; dumpsys package ${shQuote(pkg)}`
    ].join("; ");

    const res = await this.runShell(script, 15000, false);
    const [beforeStat, afterStat] = res.stdout.split("===STAT===");
    const [statPart, dumpPart] = (afterStat || "").split("===DUMP===");

    const cfg = this.configStore.get();
    const meta = lookupPackageMeta(pkg);
    return parseDumpsysPackage(
      pkg,
      cfg.customLabels[pkg] || meta.name,
      dumpPart || "",
      (beforeStat || "").replace("===PATHS===", ""),
      statPart || ""
    );
  }

  async openTvAppSettings(pkg: string): Promise<void> {
    this.assertSafePackage(pkg, true);
    await this.runShell(
      `am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d ${shQuote(`package:${pkg}`)}`,
      8000
    );
  }

  async getBluetoothAndCecState(): Promise<BluetoothCecState> {
    const script = [
      "echo '===CEC==='; settings get global hdmi_control_enabled",
      "echo '===BTSET==='; settings get global bluetooth_on",
      "echo '===BTDUMP==='; dumpsys bluetooth_manager 2>/dev/null | head -n 220"
    ].join("; ");

    const res = await this.runShell(script, 10000, false);
    const cecMatch = res.stdout.match(/===CEC===\s*([^\r\n]*)/);
    const btSetMatch = res.stdout.match(/===BTSET===\s*([^\r\n]*)/);
    const dumpIdx = res.stdout.indexOf("===BTDUMP===");
    const dumpTxt = dumpIdx >= 0 ? res.stdout.slice(dumpIdx + 12) : "";

    const parsedBt = parseBluetoothDevices(dumpTxt);
    const btFlag = (btSetMatch?.[1] || "").trim();
    const cecFlag = (cecMatch?.[1] || "").trim();

    return {
      btEnabled: btFlag === "1" || parsedBt.enabled,
      hdmiCecEnabled: cecFlag !== "0",
      devices: parsedBt.devices
    };
  }

  async setBluetoothEnabled(enable: boolean): Promise<void> {
    await this.runShell(`svc bluetooth ${enable ? "enable" : "disable"}`, 8000);
  }

  async setHdmiCecEnabled(enable: boolean): Promise<void> {
    await this.runShell(`settings put global hdmi_control_enabled ${enable ? "1" : "0"}`, 8000);
  }

  async openTvBluetoothSettings(): Promise<void> {
    await this.runShell("am start -a android.settings.BLUETOOTH_SETTINGS", 8000);
  }

  async previewRemoteFile(remotePath: string, sizeBytes = 0): Promise<RemoteFilePreview> {
    if (sizeBytes > 4 * 1024 * 1024) {
      throw new Error("Önizleme yalnızca 4 MB altındaki metin ve görsel dosyalar için desteklenir.");
    }
    const ext = path.extname(remotePath).toLowerCase();
    const imageMime: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif"
    };

    const tmpFile = path.join(os.tmpdir(), `mibox-preview-${Date.now()}${ext}`);
    try {
      const pullRes = await this.runTargetAdb(["pull", remotePath, tmpFile], 20000, false);
      if (pullRes.code !== 0 || !fs.existsSync(tmpFile)) {
        throw new Error("Dosya önizleme için okunamadı.");
      }
      const buf = fs.readFileSync(tmpFile);
      if (imageMime[ext]) {
        return {
          name: path.basename(remotePath),
          path: remotePath,
          kind: "image",
          content: `data:${imageMime[ext]};base64,${buf.toString("base64")}`,
          sizeBytes: buf.length
        };
      }
      return {
        name: path.basename(remotePath),
        path: remotePath,
        kind: "text",
        content: buf.subarray(0, 65536).toString("utf-8"),
        sizeBytes: buf.length
      };
    } finally {
      if (fs.existsSync(tmpFile)) {
        try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }
      }
    }
  }

  async runMacro(macro: RemoteMacro): Promise<void> {
    for (const step of macro.steps) {
      if (step.kind === "key") {
        await this.sendKeyEvent(step.value);
      } else if (step.kind === "launch") {
        await this.launchApp(step.value).catch(() => null);
      } else if (step.kind === "ramsweep") {
        await this.sweepBackgroundRam().catch(() => null);
      } else if (step.kind === "anim0") {
        await this.setAnimationScale("0").catch(() => null);
      } else if (step.kind === "volume") {
        await this.setVolume(Number(step.value) || 5).catch(() => null);
      }
      await new Promise((r) => setTimeout(r, 320));
    }
    this.configStore.addHistory({
      target: this.target,
      action: `Makro Çalıştırıldı: ${macro.name}`,
      detail: `${macro.steps.length} adım tamamlandı`,
      ok: true
    });
  }
}
