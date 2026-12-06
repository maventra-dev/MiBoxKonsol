// electron/services/configStore.ts — Atomic Persistent Config & Audit History
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppConfig, HistoryRecord, RemoteMacro } from "../../src/types/ipc";
import { DATA_ROOT, ensureStorageDirs } from "./paths";
import { isValidPackageName } from "./sanitize";

const CONFIG_FILE = path.join(DATA_ROOT, "config.json");
const HISTORY_FILE = path.join(DATA_ROOT, "history.json");
const MAX_HISTORY = 300;
const MAX_RECENT_TARGETS = 12;

export const DEFAULT_PROTECTED_PACKAGES = [
  "com.android.shell",
  "com.android.settings",
  "com.android.systemui",
  "com.android.bluetooth",
  "com.dolby.android.audio.service",
  "com.droidlogic",
  "com.google.android.gms",
  "com.android.vending"
];

export const DEFAULT_MACROS: RemoteMacro[] = [
  {
    id: "cinema_night",
    name: "Gece Sinema Modu",
    steps: [
      { kind: "anim0", value: "0" },
      { kind: "ramsweep", value: "sweep" },
      { kind: "volume", value: "5" },
      { kind: "launch", value: "org.smarttube.stable" }
    ]
  },
  {
    id: "home_turbo",
    name: "Ana Ekran + RAM Temizle",
    steps: [
      { kind: "key", value: "3" },
      { kind: "ramsweep", value: "sweep" }
    ]
  }
];

export const DEFAULT_CONFIG: AppConfig = {
  darkMode: true,
  logToFile: true,
  keyboardRemoteNav: true,
  installGrantPermissions: false,
  lastTarget: "",
  recentTargets: [],
  protectedPackages: [...DEFAULT_PROTECTED_PACKAGES],
  customLabels: {},
  scrcpyProfile: "smooth",
  macros: [...DEFAULT_MACROS]
};

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureStorageDirs();
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

export class ConfigStore {
  private config: AppConfig;
  private history: HistoryRecord[] = [];

  constructor() {
    this.config = this.loadConfig();
    this.history = this.loadHistory();
  }

  private loadConfig(): AppConfig {
    try {
      if (!fs.existsSync(CONFIG_FILE)) return structuredClone(DEFAULT_CONFIG);
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      if (!raw || typeof raw !== "object") return structuredClone(DEFAULT_CONFIG);

      const prot = Array.isArray(raw.protectedPackages)
        ? raw.protectedPackages.filter((p: unknown) => typeof p === "string" && isValidPackageName(p))
        : [...DEFAULT_PROTECTED_PACKAGES];

      const recent = Array.isArray(raw.recentTargets)
        ? raw.recentTargets.filter((t: unknown) => typeof t === "string" && t.trim().length > 0).slice(0, MAX_RECENT_TARGETS)
        : [];

      const customLabels: Record<string, string> = {};
      if (raw.customLabels && typeof raw.customLabels === "object") {
        for (const [k, v] of Object.entries(raw.customLabels)) {
          if (isValidPackageName(k) && typeof v === "string" && v.trim()) {
            customLabels[k] = v.trim().slice(0, 80);
          }
        }
      }

      return {
        darkMode: typeof raw.darkMode === "boolean" ? raw.darkMode : true,
        logToFile: typeof raw.logToFile === "boolean" ? raw.logToFile : true,
        keyboardRemoteNav: typeof raw.keyboardRemoteNav === "boolean" ? raw.keyboardRemoteNav : true,
        installGrantPermissions: typeof raw.installGrantPermissions === "boolean" ? raw.installGrantPermissions : false,
        lastTarget: typeof raw.lastTarget === "string" ? raw.lastTarget : "",
        recentTargets: recent,
        protectedPackages: Array.from(new Set([...DEFAULT_PROTECTED_PACKAGES, ...prot])),
        customLabels,
        scrcpyProfile: raw.scrcpyProfile === "weak_wifi" || raw.scrcpyProfile === "quality" ? raw.scrcpyProfile : "smooth",
        macros: Array.isArray(raw.macros) ? raw.macros.slice(0, 24) : structuredClone(DEFAULT_MACROS)
      };
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  private loadHistory(): HistoryRecord[] {
    try {
      if (!fs.existsSync(HISTORY_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8"));
      return Array.isArray(raw) ? raw.slice(0, MAX_HISTORY) : [];
    } catch {
      return [];
    }
  }

  get(): AppConfig {
    return structuredClone(this.config);
  }

  update(patch: Partial<AppConfig>): AppConfig {
    if (typeof patch.darkMode === "boolean") this.config.darkMode = patch.darkMode;
    if (typeof patch.logToFile === "boolean") this.config.logToFile = patch.logToFile;
    if (typeof patch.keyboardRemoteNav === "boolean") this.config.keyboardRemoteNav = patch.keyboardRemoteNav;
    if (typeof patch.installGrantPermissions === "boolean") this.config.installGrantPermissions = patch.installGrantPermissions;
    if (typeof patch.lastTarget === "string") this.config.lastTarget = patch.lastTarget.trim();
    if (patch.scrcpyProfile === "smooth" || patch.scrcpyProfile === "weak_wifi" || patch.scrcpyProfile === "quality") {
      this.config.scrcpyProfile = patch.scrcpyProfile;
    }
    if (Array.isArray(patch.protectedPackages)) {
      const valid = patch.protectedPackages.filter((p) => isValidPackageName(p));
      this.config.protectedPackages = Array.from(new Set([...DEFAULT_PROTECTED_PACKAGES, ...valid]));
    }
    if (patch.customLabels && typeof patch.customLabels === "object") {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(patch.customLabels)) {
        if (isValidPackageName(k) && typeof v === "string" && v.trim()) {
          next[k] = v.trim().slice(0, 80);
        }
      }
      this.config.customLabels = next;
    }
    if (Array.isArray(patch.macros)) {
      this.config.macros = patch.macros.slice(0, 24);
    }
    writeJsonAtomic(CONFIG_FILE, this.config);
    return this.get();
  }

  rememberTarget(target: string): void {
    const clean = target.trim();
    if (!clean) return;
    this.config.lastTarget = clean;
    this.config.recentTargets = [clean, ...this.config.recentTargets.filter((x) => x !== clean)].slice(0, MAX_RECENT_TARGETS);
    writeJsonAtomic(CONFIG_FILE, this.config);
  }

  isProtected(pkg: string): boolean {
    return this.config.protectedPackages.includes(pkg);
  }

  getHistory(): HistoryRecord[] {
    return [...this.history];
  }

  addHistory(entry: Omit<HistoryRecord, "id" | "ts">): HistoryRecord {
    const record: HistoryRecord = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      ...entry
    };
    this.history = [record, ...this.history].slice(0, MAX_HISTORY);
    writeJsonAtomic(HISTORY_FILE, this.history);
    return record;
  }

  clearHistory(): void {
    this.history = [];
    writeJsonAtomic(HISTORY_FILE, this.history);
  }
}
