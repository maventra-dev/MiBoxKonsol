// electron/main.ts — Electron Main Process, CLI Smoke Flags & IPC Router
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DownloadProgressEvent, LogEntry, LogLevel, RemoteMacro } from "../src/types/ipc";
import { AdbEngine } from "./services/adbEngine";
import {
  downloadCatalogApk,
  downloadCustomUrlPackage,
  TV_CATALOG,
  TV_CATEGORIES
} from "./services/catalogService";
import { ConfigStore } from "./services/configStore";
import {
  addUserFavorite,
  DEBLOAT_DB,
  DEBLOAT_PROFILES,
  loadUserFavorites,
  removeUserFavorite,
  validateProfileSafety
} from "./services/debloatDb";
import { detectLocalSubnetPrefix, scanLanAdbHosts } from "./services/networkService";
import {
  BACKUP_DIR,
  DATA_ROOT,
  DOWNLOAD_DIR,
  ensureStorageDirs,
  LOG_DIR,
  SCREENSHOT_DIR,
  SNAPSHOT_DIR
} from "./services/paths";
import { sanitizeText } from "./services/sanitize";
import { findScrcpyExecutable, launchScrcpy } from "./services/scrcpyService";
import { SnapshotService } from "./services/snapshotService";
import { StreamService } from "./services/streamService";

const APP_VERSION = "2.2.0";
const args = process.argv.slice(1);
const isVersionFlag = args.includes("--version");
const isSelftestFlag = args.includes("--selftest");

// Handle `--version` immediately for fast CLI / CI verification
if (isVersionFlag) {
  const reportIdx = args.indexOf("--report-file");
  const versionLine = `MiBox Konsol v${APP_VERSION}\n`;
  if (reportIdx !== -1 && args[reportIdx + 1]) {
    fs.writeFileSync(args[reportIdx + 1], versionLine, "utf-8");
  }
  process.stdout.write(versionLine);
  app.exit(0);
}

if (isSelftestFlag) {
  app.disableHardwareAcceleration();
}

let mainWindow: BrowserWindow | null = null;
let logSeq = 1;
const logBuffer: LogEntry[] = [];
const MAX_LOGS = 1500;

ensureStorageDirs();
const configStore = new ConfigStore();
const snapshotService = new SnapshotService();
const streamService = new StreamService();

function pushLog(level: LogLevel, rawMessage: string): void {
  const target = adbEngine ? adbEngine.getTarget() : "";
  const safeMsg = sanitizeText(rawMessage, target ? [target] : []);
  const now = new Date();
  const ts = now.toTimeString().slice(0, 8) + "." + String(now.getMilliseconds()).padStart(3, "0");
  const entry: LogEntry = {
    id: logSeq++,
    ts,
    level,
    message: safeMsg
  };

  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOGS) logBuffer.shift();

  if (configStore.get().logToFile) {
    try {
      const day = now.toISOString().slice(0, 10);
      const logFile = path.join(LOG_DIR, `mibox-${day}.log`);
      fs.appendFileSync(logFile, `[${ts}] [${level}] ${safeMsg}\n`, "utf-8");
    } catch {
      // Ignore file log errors
    }
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("event:logEntry", entry);
  }
}

const adbEngine = new AdbEngine(configStore, pushLog);

function emitDownloadProgress(ev: DownloadProgressEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("event:downloadProgress", ev);
  }
}

async function broadcastConnectionState(): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const st = await adbEngine.getConnectionState();
  mainWindow.webContents.send("event:connectionChanged", st);
}

function registerIpcHandlers(): void {
  // Window & Dialogs
  ipcMain.handle("window:minimize", () => {
    mainWindow?.minimize();
  });
  ipcMain.handle("window:maximize", () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle("window:close", () => {
    mainWindow?.close();
  });
  ipcMain.handle("window:openExternal", async (_e, url: string) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });
  ipcMain.handle("window:openFolder", async (_e, kind: string) => {
    ensureStorageDirs();
    const map: Record<string, string> = {
      root: DATA_ROOT,
      backups: BACKUP_DIR,
      snapshots: SNAPSHOT_DIR,
      screenshots: SCREENSHOT_DIR,
      downloads: DOWNLOAD_DIR,
      logs: LOG_DIR
    };
    await shell.openPath(map[kind] || DATA_ROOT);
  });
  ipcMain.handle("dialog:pickFile", async (_e, filters?: Array<{ name: string; extensions: string[] }>) => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile", "multiSelections"],
      filters: filters || [{ name: "Tüm Dosyalar", extensions: ["*"] }]
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });
  ipcMain.handle("dialog:pickMultiFiles", async (_e, filters?: Array<{ name: string; extensions: string[] }>) => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile", "multiSelections"],
      filters: filters || [{ name: "Tüm Dosyalar", extensions: ["*"] }]
    });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle("dialog:saveFile", async (_e, defaultName: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  });

  // Connection
  ipcMain.handle("adb:getState", () => adbEngine.getConnectionState());
  ipcMain.handle("adb:listDevices", () => adbEngine.listDevices());
  ipcMain.handle("adb:connect", async (_e, host: string, port?: string) => {
    const st = await adbEngine.connect(host, port);
    await broadcastConnectionState();
    return st;
  });
  ipcMain.handle("adb:disconnect", async () => {
    streamService.disposeAll();
    const st = await adbEngine.disconnect();
    await broadcastConnectionState();
    return st;
  });
  ipcMain.handle("adb:pair", (_e, hostPort: string, code: string) => adbEngine.pairDevice(hostPort, code));
  ipcMain.handle("adb:enableTcpip", (_e, port?: number) => adbEngine.enableTcpip(port));
  ipcMain.handle("adb:getOverview", () => adbEngine.getOverview());
  ipcMain.handle("adb:reboot", async (_e, mode: "normal" | "recovery" | "bootloader") => {
    await adbEngine.rebootDevice(mode);
    await broadcastConnectionState();
  });

  // Packages & Debloat
  ipcMain.handle("pkg:list", () => adbEngine.listPackages());
  ipcMain.handle("pkg:launch", (_e, pkg: string) => adbEngine.launchApp(pkg));
  ipcMain.handle("pkg:forceStop", (_e, pkg: string) => adbEngine.forceStopApp(pkg));
  ipcMain.handle("pkg:setEnabled", (_e, pkg: string, enable: boolean) => adbEngine.setPackageEnabled(pkg, enable));
  ipcMain.handle("pkg:uninstall", (_e, pkg: string) => adbEngine.uninstallUser0(pkg));
  ipcMain.handle("pkg:restore", (_e, pkg: string) => adbEngine.restorePackage(pkg));
  ipcMain.handle("pkg:clearData", (_e, pkg: string) => adbEngine.clearAppData(pkg));
  ipcMain.handle("pkg:backupApk", (_e, pkg: string) => adbEngine.backupApk(pkg));
  ipcMain.handle("pkg:inspect", (_e, pkg: string) => adbEngine.inspectPackage(pkg));
  ipcMain.handle("pkg:openTvSettings", (_e, pkg: string) => adbEngine.openTvAppSettings(pkg));
  ipcMain.handle("pkg:installFile", (_e, filePath: string, opts?: { replace?: boolean; downgrade?: boolean; grant?: boolean }) =>
    adbEngine.installApkOrBundle(filePath, opts)
  );
  ipcMain.handle("debloat:meta", () => ({
    profiles: DEBLOAT_PROFILES,
    dbCounts: {
      guvenli: DEBLOAT_DB.guvenli.length,
      opsiyonel: DEBLOAT_DB.opsiyonel.length,
      riskli: DEBLOAT_DB.riskli.length,
      dokunma: DEBLOAT_DB.dokunma.length,
      favoriler: loadUserFavorites().length
    }
  }));
  ipcMain.handle("debloat:addFavorite", (_e, pkg: string, name: string, desc: string) =>
    addUserFavorite(pkg, name, desc)
  );
  ipcMain.handle("debloat:removeFavorite", (_e, pkg: string) => removeUserFavorite(pkg));
  ipcMain.handle("debloat:runProfile", async (_e, profileKey: string) => {
    const prof = DEBLOAT_PROFILES.find((p) => p.key === profileKey);
    if (!prof) throw new Error("Profil bulunamadı.");
    const { valid } = validateProfileSafety(profileKey);
    const live = await adbEngine.listPackages();
    const liveActive = new Set(live.filter((x) => x.installedUser0 && x.enabled).map((x) => x.pkg));

    let applied = 0;
    let skipped = 0;
    const failed: string[] = [];

    for (const pkg of valid) {
      if (!liveActive.has(pkg) || configStore.isProtected(pkg)) {
        skipped++;
        continue;
      }
      try {
        if (prof.method === "disable") {
          await adbEngine.setPackageEnabled(pkg, false);
        } else {
          await adbEngine.uninstallUser0(pkg);
        }
        applied++;
      } catch (err) {
        failed.push(`${pkg}: ${(err as Error).message}`);
      }
    }
    pushLog("INFO", `Profil uygulandı (${prof.label}): ${applied} paket işlendi, ${skipped} atlandı.`);
    return { applied, skipped, failed };
  });

  // Store & Scrcpy
  ipcMain.handle("store:getCatalog", () => ({
    categories: TV_CATEGORIES,
    items: TV_CATALOG
  }));
  ipcMain.handle("store:installApp", async (_e, itemId: string) => {
    const item = TV_CATALOG.find((x) => x.id === itemId);
    if (!item) throw new Error("Katalog öğesi bulunamadı.");
    if (item.type === "store" && item.storeUrl) {
      await adbEngine.openUrlOnTv(item.storeUrl);
      return "Play Store sayfası TV ekranında açıldı.";
    }
    pushLog("INFO", `${item.name} indiriliyor...`);
    const apkPath = await downloadCatalogApk(item, emitDownloadProgress);
    pushLog("INFO", `${item.name} TV'ye kuruluyor...`);
    const out = await adbEngine.installApkOrBundle(apkPath, {
      replace: true,
      grant: configStore.get().installGrantPermissions
    });
    return out;
  });
  ipcMain.handle("store:installUrl", async (_e, rawUrl: string) => {
    pushLog("INFO", `Uzak paket indiriliyor: ${rawUrl}`);
    const pkgPath = await downloadCustomUrlPackage(rawUrl, emitDownloadProgress);
    pushLog("INFO", `İndirilen paket doğrulanıp kuruluyor: ${path.basename(pkgPath)}`);
    return adbEngine.installApkOrBundle(pkgPath, {
      replace: true,
      grant: configStore.get().installGrantPermissions
    });
  });
  ipcMain.handle("scrcpy:status", () => {
    const p = findScrcpyExecutable();
    return { installed: Boolean(p), path: p };
  });
  ipcMain.handle("scrcpy:launch", async (_e, profile: "smooth" | "weak_wifi" | "quality") => {
    await launchScrcpy(adbEngine.getTarget(), adbEngine.getAdbPath(), profile, emitDownloadProgress);
    pushLog("INFO", `Scrcpy başlatıldı (profil: ${profile}).`);
  });

  // Snapshots
  ipcMain.handle("snap:list", () => snapshotService.list());
  ipcMain.handle("snap:capture", (_e, label: string) => snapshotService.capture(adbEngine, label));
  ipcMain.handle("snap:diff", (_e, fileName: string) => snapshotService.previewDiff(adbEngine, fileName));
  ipcMain.handle("snap:apply", (_e, fileName: string) => snapshotService.apply(adbEngine, fileName));
  ipcMain.handle("snap:delete", (_e, fileName: string) => snapshotService.delete(fileName));

  // Remote & Live Screen
  ipcMain.handle("remote:key", (_e, keyCode: number | string) => adbEngine.sendKeyEvent(keyCode));
  ipcMain.handle("remote:tap", (_e, x: number, y: number) => adbEngine.sendTap(x, y));
  ipcMain.handle("remote:swipe", (_e, x1: number, y1: number, x2: number, y2: number, dur?: number) =>
    adbEngine.sendSwipe(x1, y1, x2, y2, dur)
  );
  ipcMain.handle("remote:text", (_e, text: string) => adbEngine.sendText(text));
  ipcMain.handle("remote:openUrl", (_e, url: string) => adbEngine.openUrlOnTv(url));
  ipcMain.handle("remote:getVolume", () => adbEngine.getVolume());
  ipcMain.handle("remote:setVolume", (_e, level: number) => adbEngine.setVolume(level));
  ipcMain.handle("remote:screenshot", async () => {
    const buf = await adbEngine.captureScreenshotPng();
    return `data:image/png;base64,${buf.toString("base64")}`;
  });
  ipcMain.handle("remote:saveScreenshot", () => adbEngine.saveScreenshotToDisk());
  ipcMain.handle("remote:startRecord", (_e, seconds?: number) => {
    streamService.startScreenRecord(adbEngine, seconds);
    pushLog("INFO", "TV ekran kaydı başlatıldı.");
  });
  ipcMain.handle("remote:stopRecord", async () => {
    const saved = await streamService.stopAndPullScreenRecord(adbEngine);
    pushLog("INFO", `Ekran videosu kaydedildi: ${path.basename(saved)}`);
    return saved;
  });

  // Performance, Display & Background AppOps
  ipcMain.handle("perf:trimCaches", () => adbEngine.trimCaches());
  ipcMain.handle("perf:setAnimScale", (_e, scale: "0" | "0.5" | "1") => adbEngine.setAnimationScale(scale));
  ipcMain.handle("perf:setSize", (_e, sizeOrReset: string) => adbEngine.setDisplaySize(sizeOrReset));
  ipcMain.handle("perf:setDensity", (_e, dpiOrReset: string) => adbEngine.setDisplayDensity(dpiOrReset));
  ipcMain.handle("perf:setOverscan", (_e, l: number, t: number, r: number, b: number) =>
    adbEngine.setOverscan(l, t, r, b)
  );
  ipcMain.handle("perf:listBgApps", () => adbEngine.listBackgroundPermissions());
  ipcMain.handle("perf:setBgApp", (_e, pkg: string, allow: boolean) => adbEngine.setBackgroundPermission(pkg, allow));
  ipcMain.handle("perf:listProcesses", () => adbEngine.listRunningProcesses());
  ipcMain.handle("perf:ramSweep", () => adbEngine.sweepBackgroundRam());
  ipcMain.handle("launcher:list", () => adbEngine.getLauncherState());
  ipcMain.handle("launcher:activateCustom", (_e, pkg: string) => adbEngine.activateCustomLauncher(pkg));
  ipcMain.handle("launcher:restoreStock", () => adbEngine.restoreStockLauncher());
  ipcMain.handle("power:getSleep", () => adbEngine.getPowerSleepState());
  ipcMain.handle("power:setSleep", (_e, stayAwake: boolean, timeoutMs: number) =>
    adbEngine.setPowerSleepState(stayAwake, timeoutMs)
  );
  ipcMain.handle("net:pingTv", () => adbEngine.measureLinkQuality());
  ipcMain.handle("bt:getState", () => adbEngine.getBluetoothAndCecState());
  ipcMain.handle("bt:setEnabled", (_e, enable: boolean) => adbEngine.setBluetoothEnabled(enable));
  ipcMain.handle("cec:setEnabled", (_e, enable: boolean) => adbEngine.setHdmiCecEnabled(enable));
  ipcMain.handle("bt:openSettings", () => adbEngine.openTvBluetoothSettings());
  ipcMain.handle("fs:preview", (_e, remotePath: string, sizeBytes?: number) =>
    adbEngine.previewRemoteFile(remotePath, sizeBytes)
  );
  ipcMain.handle("macro:run", (_e, macro: RemoteMacro) => adbEngine.runMacro(macro));

  // Network & Files
  ipcMain.handle("net:defaultSubnet", () => detectLocalSubnetPrefix());
  ipcMain.handle("net:scanLan", (_e, prefix: string, fromHost: number, toHost: number, port: number) =>
    scanLanAdbHosts(prefix, fromHost, toHost, port)
  );
  ipcMain.handle("net:setDns", (_e, mode: "off" | "opportunistic" | "hostname", hostname?: string) =>
    adbEngine.setPrivateDns(mode, hostname)
  );
  ipcMain.handle("fs:list", (_e, remotePath: string) => adbEngine.listRemoteDir(remotePath));
  ipcMain.handle("fs:push", (_e, localPath: string, remoteDir: string) => adbEngine.pushFile(localPath, remoteDir));
  ipcMain.handle("fs:pull", (_e, remotePath: string, localDest: string) => adbEngine.pullFile(remotePath, localDest));
  ipcMain.handle("fs:mkdir", (_e, remotePath: string) => adbEngine.mkdirRemote(remotePath));
  ipcMain.handle("fs:delete", (_e, remotePath: string) => adbEngine.deleteRemote(remotePath));
  ipcMain.handle("fs:rename", (_e, oldPath: string, newPath: string) => adbEngine.renameRemote(oldPath, newPath));

  // Developer, Logs, Config & Diagnostics
  ipcMain.handle("dev:shell", (_e, cmd: string) => adbEngine.executeUserShell(cmd));
  ipcMain.handle("logcat:start", () => {
    streamService.startLogcat(adbEngine, (lines) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("event:logcatLines", lines);
      }
    });
  });
  ipcMain.handle("logcat:stop", () => streamService.stopLogcat());
  ipcMain.handle("logcat:clear", () => streamService.clearLogcat(adbEngine));
  ipcMain.handle("logs:getAll", () => [...logBuffer]);
  ipcMain.handle("logs:clear", () => {
    logBuffer.length = 0;
  });
  ipcMain.handle("config:get", () => configStore.get());
  ipcMain.handle("config:update", (_e, patch: Record<string, unknown>) => configStore.update(patch));
  ipcMain.handle("history:get", () => configStore.getHistory());
  ipcMain.handle("history:clear", () => configStore.clearHistory());
  ipcMain.handle("diag:summary", async (_e, sanitized: boolean) => {
    const st = await adbEngine.getConnectionState();
    const scrcpy = findScrcpyExecutable();
    const lines = [
      `Uygulama: MiBox Konsol v${APP_VERSION}`,
      `Platform: ${process.platform} (${os.arch()}) · Electron ${process.versions.electron} · Node ${process.versions.node}`,
      `ADB Durumu: ${st.adbAvailable ? st.adbVersion || "Hazır" : "Bulunamadı"}`,
      `ADB Yolu: ${sanitized ? (st.adbAvailable ? "<adb-hazir>" : "-") : st.adbPath || "-"}`,
      `Scrcpy: ${scrcpy ? (sanitized ? "Kurulu" : scrcpy) : "Kurulu değil"}`,
      `Bağlantı: ${st.connected ? `Bağlı (${sanitized ? "<cihaz>" : st.target}) · ${st.model || ""}` : "Çevrimdışı"}`,
      `Veri Dizini: ${sanitized ? "<yerel-veri-dizini>" : DATA_ROOT}`
    ];
    return lines.join("\n");
  });
}

function createWindow(): void {
  const iconPath = path.join(__dirname, "../../build/icon.png");
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 890,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    show: !isSelftestFlag,
    backgroundColor: "#09090b",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../../dist/index.html"));
  }

  if (isSelftestFlag) {
    mainWindow.webContents.once("did-finish-load", () => {
      try {
        const marker = path.join(process.cwd(), "mibox-selftest-ok.txt");
        fs.writeFileSync(marker, "SELFTEST_OK\n", "utf-8");
      } finally {
        setTimeout(() => app.exit(0), 250);
      }
    });
  }

  mainWindow.on("closed", () => {
    streamService.disposeAll();
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
  pushLog("INFO", `MiBox Konsol v${APP_VERSION} başlatıldı.`);

  // Periodic lightweight connection heartbeat (every 15s)
  if (!isSelftestFlag) {
    setInterval(async () => {
      if (!adbEngine.isConnected()) return;
      const alive = await adbEngine.checkHeartbeat();
      if (!alive) {
        pushLog("WARN", "Cihaz bağlantısı koptu.");
        await broadcastConnectionState();
      }
    }, 15000);
  }
});

app.on("window-all-closed", () => {
  streamService.disposeAll();
  app.quit();
});
