// src/context/AppContext.tsx — Spatial Deck Global State
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type {
  AppConfig,
  ConnectionState,
  DeviceOverview,
  DownloadProgressEvent,
  LogEntry,
  WorkspaceTab
} from "../types/ipc";

export interface ToastItem {
  id: number;
  kind: "success" | "error" | "info";
  title: string;
}

interface AppContextValue {
  activeTab: WorkspaceTab;
  setActiveTab: (tab: WorkspaceTab) => void;
  connection: ConnectionState;
  refreshConnection: () => Promise<void>;
  overview: DeviceOverview | null;
  overviewLoading: boolean;
  refreshOverview: () => Promise<void>;
  config: AppConfig;
  updateConfig: (patch: Partial<AppConfig>) => Promise<void>;
  logs: LogEntry[];
  clearLogs: () => Promise<void>;
  connectModalOpen: boolean;
  setConnectModalOpen: (open: boolean) => void;
  logDrawerOpen: boolean;
  setLogDrawerOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  downloadProgress: DownloadProgressEvent | null;
  toasts: ToastItem[];
  notify: (kind: ToastItem["kind"], title: string) => void;
}

const DEFAULT_CONN: ConnectionState = {
  connected: false,
  target: "",
  adbAvailable: false,
  adbPath: "",
  adbVersion: ""
};

const DEFAULT_CFG: AppConfig = {
  darkMode: true,
  logToFile: true,
  keyboardRemoteNav: true,
  installGrantPermissions: false,
  lastTarget: "",
  recentTargets: [],
  protectedPackages: [],
  customLabels: {},
  scrcpyProfile: "smooth",
  macros: []
};

const AppContext = createContext<AppContextValue | null>(null);
let toastSeq = 1;

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("cockpit");
  const [connection, setConnection] = useState<ConnectionState>(DEFAULT_CONN);
  const [overview, setOverview] = useState<DeviceOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CFG);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [logDrawerOpen, setLogDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressEvent | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((kind: ToastItem["kind"], title: string) => {
    const id = toastSeq++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, title }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshConnection = useCallback(async () => {
    if (!window.mibox) return;
    const st = await window.mibox.getConnectionState();
    setConnection(st);
  }, []);

  const refreshOverview = useCallback(async () => {
    if (!window.mibox) return;
    setOverviewLoading(true);
    try {
      const ov = await window.mibox.getOverview();
      setOverview(ov);
    } catch {
      setOverview(null);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const updateConfig = useCallback(async (patch: Partial<AppConfig>) => {
    if (!window.mibox) return;
    const updated = await window.mibox.updateConfig(patch);
    setConfig(updated);
    document.documentElement.classList.toggle("dark", updated.darkMode);
  }, []);

  const clearLogs = useCallback(async () => {
    if (!window.mibox) return;
    await window.mibox.clearLogs();
    setLogs([]);
  }, []);

  useEffect(() => {
    if (!window.mibox) return;
    void window.mibox.notifyFrontendReady?.().catch(() => undefined);

    void window.mibox.getConfig().then((cfg) => {
      setConfig(cfg);
      document.documentElement.classList.toggle("dark", cfg.darkMode);
    });
    void refreshConnection();
    void window.mibox.getLogs().then(setLogs);

    const unsubConn = window.mibox.onConnectionChanged((st) => {
      setConnection(st);
      if (st.connected) {
        void refreshOverview();
      } else {
        setOverview(null);
      }
    });

    const unsubLog = window.mibox.onLogEntry((entry) => {
      setLogs((prev) => [...prev.slice(-999), entry]);
    });

    const unsubDl = window.mibox.onDownloadProgress((ev) => {
      setDownloadProgress(ev);
      if (ev.percent >= 100) {
        setTimeout(() => setDownloadProgress(null), 1400);
      }
    });

    return () => {
      unsubConn();
      unsubLog();
      unsubDl();
    };
  }, [refreshConnection, refreshOverview]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setLogDrawerOpen((v) => !v);
      } else if (e.altKey && ["1", "2", "3", "4", "5"].includes(e.key)) {
        e.preventDefault();
        const tabs: WorkspaceTab[] = ["cockpit", "studio", "discover", "bridge", "console"];
        setActiveTab(tabs[Number(e.key) - 1]);
      }
    };
    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      ev.preventDefault();
      const reason = ev.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || "İşlem hatası");
      notify("error", msg);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, [notify]);

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        connection,
        refreshConnection,
        overview,
        overviewLoading,
        refreshOverview,
        config,
        updateConfig,
        logs,
        clearLogs,
        connectModalOpen,
        setConnectModalOpen,
        logDrawerOpen,
        setLogDrawerOpen,
        paletteOpen,
        setPaletteOpen,
        downloadProgress,
        toasts,
        notify
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
