// src/components/stages/BridgeStage.tsx — Finder-Style /sdcard File Bridge, Private DNS Shield & TCP/IP Switch
import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  Bluetooth,
  Download,
  Eye,
  File,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Tv,
  Upload,
  Wifi,
  X,
  Zap
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import type {
  BluetoothCecState,
  PingDiagnostics,
  RemoteFileEntry,
  RemoteFilePreview
} from "../../types/ipc";

const DNS_PRESETS: Array<{
  label: string;
  sub: string;
  mode: "off" | "opportunistic" | "hostname";
  host?: string;
}> = [
  { label: "AdGuard DNS", sub: "TV reklam & izleyici kalkanı", mode: "hostname", host: "dns.adguard-dns.com" },
  { label: "Cloudflare 1.1.1.1", sub: "Ultra düşük gecikmeli DoT", mode: "hostname", host: "one.one.one.one" },
  { label: "Quad9 Güvenlik", sub: "Zararlı alan adı filtresi", mode: "hostname", host: "dns.quad9.net" },
  { label: "Google Public DNS", sub: "dns.google şifreli çözümleme", mode: "hostname", host: "dns.google" },
  { label: "Otomatik (Fırsatçı)", sub: "Varsa şifreli, yoksa standart", mode: "opportunistic" },
  { label: "Özel DNS Kapalı", sub: "Modem / İSS varsayılanı", mode: "off" }
];

const QUICK_DIRS = [
  { label: "Ana Dizin", path: "/sdcard" },
  { label: "Download", path: "/sdcard/Download" },
  { label: "Movies", path: "/sdcard/Movies" },
  { label: "Pictures", path: "/sdcard/Pictures" },
  { label: "DCIM", path: "/sdcard/DCIM" }
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const BridgeStage: React.FC = () => {
  const { connection, overview, refreshOverview, setConnectModalOpen, notify } = useApp();

  // DNS, Ping & TCP/IP state
  const [customDns, setCustomDns] = useState("");
  const [dnsBusy, setDnsBusy] = useState(false);
  const [tcpBusy, setTcpBusy] = useState(false);
  const [pingDiag, setPingDiag] = useState<PingDiagnostics | null>(null);
  const [pingBusy, setPingBusy] = useState(false);
  const [fsDragOver, setFsDragOver] = useState(false);
  const [btCec, setBtCec] = useState<BluetoothCecState | null>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<RemoteFilePreview | null>(null);

  // Remote /sdcard Explorer state
  const [cwd, setCwd] = useState("/sdcard");
  const [entries, setEntries] = useState<RemoteFileEntry[]>([]);
  const [fsLoading, setFsLoading] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");

  const loadDirectory = useCallback(
    async (targetPath: string) => {
      if (!connection.connected) {
        setEntries([]);
        return;
      }
      setFsLoading(true);
      try {
        const list = await window.mibox.listRemoteDir(targetPath);
        setCwd(targetPath);
        setEntries(list);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : String(err));
      } finally {
        setFsLoading(false);
      }
    },
    [connection.connected, notify]
  );

  useEffect(() => {
    void loadDirectory(cwd);
    if (connection.connected) {
      void window.mibox
        .getBluetoothCec()
        .then(setBtCec)
        .catch(() => setBtCec(null));
    } else {
      setBtCec(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.connected]);

  useEffect(() => {
    const unsub = window.mibox.onNativeFileDrop((ev) => {
      if (ev.type === "over") setFsDragOver(true);
      else if (ev.type === "leave") setFsDragOver(false);
      else if (ev.type === "drop" && ev.paths.length > 0) {
        setFsDragOver(false);
        if (!connection.connected) {
          setConnectModalOpen(true);
          return;
        }
        setFsLoading(true);
        void (async () => {
          try {
            for (const p of ev.paths) {
              await window.mibox.pushFile(p, cwd);
            }
            await loadDirectory(cwd);
            notify("success", `${ev.paths.length} dosya sürükle-bırak ile ${cwd} dizinine gönderildi`);
          } catch (err) {
            notify("error", err instanceof Error ? err.message : String(err));
          } finally {
            setFsLoading(false);
          }
        })();
      }
    });
    return unsub;
  }, [connection.connected, cwd, loadDirectory, notify, setConnectModalOpen]);

  const applyDns = async (mode: "off" | "opportunistic" | "hostname", host?: string) => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDnsBusy(true);
    try {
      await window.mibox.setPrivateDns(mode, host);
      await refreshOverview();
      notify("success", `Özel DNS güncellendi: ${host || mode}`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDnsBusy(false);
    }
  };

  const handleEnableTcpip = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setTcpBusy(true);
    try {
      const msg = await window.mibox.enableTcpip(5555);
      notify("success", msg || "TCP/IP 5555 kablosuz köprüsü etkinleştirildi");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setTcpBusy(false);
    }
  };

  const handleUpload = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    const localFiles = await window.mibox.pickMultiFiles();
    if (!localFiles || localFiles.length === 0) return;
    setFsLoading(true);
    try {
      for (const f of localFiles) {
        await window.mibox.pushFile(f, cwd);
      }
      await loadDirectory(cwd);
      notify("success", `${localFiles.length} dosya TV belleğine aktarıldı`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setFsLoading(false);
    }
  };

  const handleDropUpload = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setFsDragOver(false);
    const fileList = Array.from(e.dataTransfer.files || []);
    if (fileList.length === 0) return;
    if (!connection.connected) return setConnectModalOpen(true);

    const paths = fileList.map((f) => window.mibox.getPathForFile(f)).filter(Boolean);
    if (paths.length === 0) return;

    setFsLoading(true);
    try {
      for (const p of paths) {
        await window.mibox.pushFile(p, cwd);
      }
      await loadDirectory(cwd);
      notify("success", `${paths.length} dosya sürükle-bırak ile ${cwd} dizinine gönderildi`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setFsLoading(false);
    }
  };

  const handleRunPing = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setPingBusy(true);
    try {
      const diag = await window.mibox.pingTv();
      setPingDiag(diag);
    } finally {
      setPingBusy(false);
    }
  };

  const handleDownload = async (entry: RemoteFileEntry) => {
    const saveTo = await window.mibox.pickSavePath(entry.name);
    if (!saveTo) return;
    setFsLoading(true);
    try {
      await window.mibox.pullFile(entry.path, saveTo);
      notify("success", `Bilgisayara indirildi: ${saveTo}`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setFsLoading(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim().replace(/[\\/]/g, "");
    if (!clean) return;
    try {
      await window.mibox.mkdirRemote(`${cwd.replace(/\/+$/, "")}/${clean}`);
      setNewFolderName("");
      setNewFolderOpen(false);
      await loadDirectory(cwd);
      notify("success", `"${clean}" klasörü oluşturuldu`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameSubmit = async (entry: RemoteFileEntry) => {
    const clean = renameVal.trim().replace(/[\\/]/g, "");
    setRenamingPath(null);
    if (!clean || clean === entry.name) return;
    const parent = entry.path.split("/").slice(0, -1).join("/") || "/";
    try {
      await window.mibox.renameRemote(entry.path, `${parent}/${clean}`);
      await loadDirectory(cwd);
      notify("success", "Yeniden adlandırıldı");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const goParent = () => {
    if (cwd === "/" || cwd === "/sdcard") {
      void loadDirectory("/sdcard");
      return;
    }
    const parent = cwd.split("/").slice(0, -1).join("/") || "/sdcard";
    void loadDirectory(parent);
  };

  const crumbs = cwd.split("/").filter(Boolean);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT COLUMN: Private DNS Shield + TCP/IP 5555 + Local Vaults */}
      <section className="lg:col-span-4 space-y-4">
        <div className="deck-panel p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-extrabold">Özel DNS & Reklam Kalkanı</h2>
            </div>
            {overview && (
              <span className="mono-metric text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-bold truncate max-w-[140px]">
                {overview.privateDnsMode === "hostname" ? overview.privateDnsHost : overview.privateDnsMode}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {DNS_PRESETS.map((preset) => {
              const active =
                overview &&
                overview.privateDnsMode === preset.mode &&
                (!preset.host || overview.privateDnsHost === preset.host);
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={dnsBusy}
                  onClick={() => void applyDns(preset.mode, preset.host)}
                  className={`deck-module deck-module-interactive p-3 text-left flex items-center justify-between gap-2 cursor-pointer ${
                    active ? "border-emerald-500 bg-emerald-500/10" : ""
                  }`}
                >
                  <div>
                    <div className="text-xs font-extrabold">{preset.label}</div>
                    <div className="text-[11px]" style={{ color: "var(--ink-3)" }}>
                      {preset.sub}
                    </div>
                  </div>
                  {preset.host && (
                    <span className="mono-metric text-[10px] opacity-75 shrink-0">{preset.host}</span>
                  )}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customDns.trim()) void applyDns("hostname", customDns.trim());
            }}
            className="flex gap-2 pt-1"
          >
            <input
              type="text"
              value={customDns}
              onChange={(e) => setCustomDns(e.target.value)}
              placeholder="Özel DoT sunucusu (ör. xxx.dns.nextdns.io)"
              className="deck-input flex-1 px-3 py-2 text-xs mono-metric"
            />
            <button
              type="submit"
              disabled={dnsBusy || !customDns.trim()}
              className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold disabled:opacity-45 cursor-pointer"
            >
              Uygula
            </button>
          </form>
        </div>

        {/* Wireless TCP/IP 5555 Bridge + Local Storage Vault */}
        <div className="deck-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wifi className="w-4 h-4 text-orange-500" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Kablosuz ADB & Yerel Kasa</h3>
            </div>
          </div>

          <button
            type="button"
            disabled={tcpBusy}
            onClick={() => void handleEnableTcpip()}
            className="w-full deck-module deck-module-interactive p-3 text-left flex items-center justify-between cursor-pointer"
          >
            <div>
              <div className="text-xs font-extrabold">TCP/IP 5555 Portunu Aç</div>
              <div className="text-[11px]" style={{ color: "var(--ink-3)" }}>
                USB ile bağlı cihazı kalıcı Wi-Fi ADB moduna geçirir
              </div>
            </div>
            <span className="mono-metric text-[11px] font-bold text-orange-500">:5555</span>
          </button>

          <div className="deck-module p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-emerald-500" />
                ADB Hat Gecikme Testi
              </div>
              <div className="mono-metric text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                {pingDiag?.adbRttMs != null
                  ? `Canlı Yanıt Süresi: ${pingDiag.adbRttMs} ms`
                  : "Wi-Fi / USB tepki süresini ölçün"}
              </div>
            </div>
            <button
              type="button"
              disabled={pingBusy}
              onClick={() => void handleRunPing()}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
            >
              {pingBusy ? "..." : "Ping Ölç"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {(
              [
                { kind: "backups", label: "APK Yedekleri" },
                { kind: "screenshots", label: "Ekran Kayıtları" },
                { kind: "downloads", label: "İndirilenler" },
                { kind: "root", label: "Tüm Veri Klasörü" }
              ] as const
            ).map((v) => (
              <button
                key={v.kind}
                type="button"
                onClick={() => void window.mibox.openStorageFolder(v.kind)}
                className="deck-module deck-module-interactive px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                <span className="truncate">{v.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Bluetooth Accessories & HDMI-CEC Power Shield */}
        <div className="deck-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bluetooth className="w-4 h-4 text-sky-400" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Bluetooth & HDMI-CEC</h3>
            </div>
            <button
              type="button"
              disabled={!connection.connected}
              onClick={async () => {
                await window.mibox.openTvBluetoothSettings();
                notify("info", "TV Bluetooth eşleştirme menüsü açıldı");
              }}
              className="text-[11px] font-bold text-orange-500 hover:underline disabled:opacity-40 cursor-pointer"
            >
              Eşleştirme Aç
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!connection.connected || btBusy}
              onClick={async () => {
                setBtBusy(true);
                try {
                  const next = !(btCec?.btEnabled ?? true);
                  await window.mibox.setBluetoothEnabled(next);
                  setBtCec(await window.mibox.getBluetoothCec());
                  notify("success", `Bluetooth ${next ? "açıldı" : "kapatıldı"}`);
                } finally {
                  setBtBusy(false);
                }
              }}
              className={`deck-module deck-module-interactive p-2.5 text-left cursor-pointer ${
                btCec?.btEnabled ? "border-emerald-500/35" : ""
              }`}
            >
              <div className="text-[11px] font-extrabold">Bluetooth Radyo</div>
              <div className="mono-metric text-[10px] text-emerald-500 mt-0.5">
                {btCec ? (btCec.btEnabled ? "AÇIK" : "KAPALI") : "—"}
              </div>
            </button>

            <button
              type="button"
              disabled={!connection.connected || btBusy}
              onClick={async () => {
                setBtBusy(true);
                try {
                  const next = !(btCec?.hdmiCecEnabled ?? true);
                  await window.mibox.setHdmiCecEnabled(next);
                  setBtCec(await window.mibox.getBluetoothCec());
                  notify("success", `HDMI-CEC ortak güç kontrolü ${next ? "açıldı" : "kapatıldı"}`);
                } finally {
                  setBtBusy(false);
                }
              }}
              className={`deck-module deck-module-interactive p-2.5 text-left cursor-pointer ${
                btCec?.hdmiCecEnabled ? "border-orange-500/35" : ""
              }`}
            >
              <div className="text-[11px] font-extrabold flex items-center gap-1">
                <Tv className="w-3 h-3 text-orange-500" />
                HDMI-CEC
              </div>
              <div className="mono-metric text-[10px] text-orange-400 mt-0.5">
                {btCec ? (btCec.hdmiCecEnabled ? "AKTİF" : "DEVRE DIŞI") : "—"}
              </div>
            </button>
          </div>

          {btCec && btCec.devices.length > 0 && (
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {btCec.devices.map((dev) => (
                <div key={dev.mac} className="deck-module px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                  <span className="font-bold truncate">{dev.name}</span>
                  <span
                    className={`mono-metric text-[10px] shrink-0 ${
                      dev.connected ? "text-emerald-500 font-bold" : "opacity-60"
                    }`}
                  >
                    {dev.connected ? "BAĞLI" : dev.mac}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT COLUMN: Finder-Style /sdcard File Bridge (Supports Multi-File Drag & Drop) */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setFsDragOver(true);
        }}
        onDragLeave={() => setFsDragOver(false)}
        onDrop={(e) => void handleDropUpload(e)}
        className={`lg:col-span-8 deck-panel p-4 space-y-3.5 transition ${
          fsDragOver ? "ring-2 ring-orange-500 border-orange-500" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-orange-500" />
            <h2 className="text-sm font-extrabold">TV Dosya Köprüsü (/sdcard)</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={goParent}
              disabled={!connection.connected || fsLoading}
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              Üst Dizin
            </button>
            <button
              type="button"
              onClick={() => setNewFolderOpen((v) => !v)}
              disabled={!connection.connected}
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-emerald-500" />
              Yeni Klasör
            </button>
            <button
              type="button"
              onClick={() => void handleUpload()}
              disabled={!connection.connected || fsLoading}
              className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              TV'ye Dosya Gönder
            </button>
            <button
              type="button"
              onClick={() => void loadDirectory(cwd)}
              disabled={!connection.connected || fsLoading}
              className="deck-module deck-module-interactive p-1.5 rounded-xl disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${fsLoading ? "animate-spin text-emerald-500" : ""}`} />
            </button>
          </div>
        </div>

        {/* Quick Bookmarks + Breadcrumb Trail */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: "var(--line)" }}>
          <div className="flex flex-wrap items-center gap-1 text-xs mono-metric">
            <button
              type="button"
              onClick={() => void loadDirectory("/")}
              className="px-2 py-0.5 rounded hover:bg-zinc-500/15 font-bold cursor-pointer"
            >
              /
            </button>
            {crumbs.map((seg, idx) => {
              const target = "/" + crumbs.slice(0, idx + 1).join("/");
              return (
                <React.Fragment key={target}>
                  <span className="opacity-40">/</span>
                  <button
                    type="button"
                    onClick={() => void loadDirectory(target)}
                    className="px-2 py-0.5 rounded hover:bg-zinc-500/15 font-bold text-orange-500 cursor-pointer"
                  >
                    {seg}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {QUICK_DIRS.map((q) => (
              <button
                key={q.path}
                type="button"
                onClick={() => void loadDirectory(q.path)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  cwd === q.path ? "bg-emerald-500/20 text-emerald-500" : "hover:bg-zinc-500/15 opacity-75"
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {newFolderOpen && (
          <form onSubmit={(e) => void handleCreateFolder(e)} className="flex gap-2">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Yeni klasör adı..."
              autoFocus
              className="deck-input flex-1 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
            >
              Oluştur
            </button>
          </form>
        )}

        {!connection.connected ? (
          <div className="deck-module p-12 text-center space-y-3">
            <Folder className="w-9 h-9 text-orange-500 mx-auto" />
            <div className="text-xs font-bold">Dosya Köprüsü İçin Mi Box Bağlantısı Gerekli</div>
            <button
              type="button"
              onClick={() => setConnectModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
            >
              Cihaz Bağla
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div className="deck-module p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
            {fsLoading ? "Dizin okunuyor..." : "Bu klasör boş."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[500px] overflow-y-auto pr-1">
            {entries.map((entry) => (
              <div
                key={entry.path}
                onDoubleClick={() => {
                  if (entry.isDir) void loadDirectory(entry.path);
                }}
                className="deck-module deck-module-interactive p-2.5 flex items-center justify-between gap-2"
              >
                <div
                  onClick={() => {
                    if (entry.isDir) void loadDirectory(entry.path);
                  }}
                  className={`flex items-center gap-2.5 min-w-0 flex-1 ${entry.isDir ? "cursor-pointer" : ""}`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      entry.isDir
                        ? "bg-orange-500/15 text-orange-500"
                        : "bg-emerald-500/12 text-emerald-500"
                    }`}
                  >
                    {entry.isDir ? <Folder className="w-4 h-4" /> : <File className="w-4 h-4" />}
                  </div>

                  <div className="min-w-0 flex-1">
                    {renamingPath === entry.path ? (
                      <input
                        type="text"
                        value={renameVal}
                        autoFocus
                        onChange={(e) => setRenameVal(e.target.value)}
                        onBlur={() => void handleRenameSubmit(entry)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleRenameSubmit(entry);
                          if (e.key === "Escape") setRenamingPath(null);
                        }}
                        className="deck-input w-full px-2 py-0.5 text-xs"
                      />
                    ) : (
                      <div className="text-xs font-bold truncate">{entry.name}</div>
                    )}
                    <div className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                      {entry.isDir ? "KLASÖR" : formatBytes(entry.sizeBytes)} · {entry.modified}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!entry.isDir && entry.sizeBytes <= 4 * 1024 * 1024 && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const prev = await window.mibox.previewRemoteFile(entry.path, entry.sizeBytes);
                          setPreviewItem(prev);
                        } catch (err) {
                          notify("error", err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="p-1.5 rounded-lg hover:bg-orange-500/15 text-orange-500 cursor-pointer"
                      title="Hızlı Önizleme (Metin / Görsel)"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {!entry.isDir && (
                    <button
                      type="button"
                      onClick={() => void handleDownload(entry)}
                      className="p-1.5 rounded-lg hover:bg-emerald-500/15 text-emerald-500 cursor-pointer"
                      title="Bilgisayara İndir"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingPath(entry.path);
                      setRenameVal(entry.name);
                    }}
                    className="p-1.5 rounded-lg hover:bg-zinc-500/15 cursor-pointer"
                    style={{ color: "var(--ink-2)" }}
                    title="Yeniden Adlandır"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await window.mibox.deleteRemote(entry.path);
                        await loadDirectory(cwd);
                        notify("info", `${entry.name} silindi`);
                      } catch (err) {
                        notify("error", err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                    title="Sil"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quick-Look File Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="deck-panel w-full max-w-2xl max-h-[82vh] overflow-hidden flex flex-col p-5 gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate">{previewItem.name}</div>
                <div className="mono-metric text-[11px] truncate" style={{ color: "var(--ink-3)" }}>
                  {previewItem.path} · {formatBytes(previewItem.sizeBytes)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-500/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto rounded-xl bg-zinc-950 border border-white/10 p-3">
              {previewItem.kind === "image" ? (
                <img
                  src={previewItem.content}
                  alt={previewItem.name}
                  className="max-h-[62vh] mx-auto object-contain rounded-lg"
                />
              ) : (
                <pre className="mono-metric text-xs text-zinc-200 whitespace-pre-wrap break-words">
                  {previewItem.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
