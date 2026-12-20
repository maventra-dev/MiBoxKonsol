// src/components/stages/CockpitStage.tsx — 3-Wing Spatial Hardware Cockpit (Remote + 16:9 TV + Telemetry Deck)
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Cpu,
  ExternalLink,
  Flame,
  Gauge,
  HardDrive,
  Home,
  Keyboard,
  Layers,
  Menu,
  MonitorPlay,
  Moon,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Sun,
  Trash2,
  Tv,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  Workflow,
  X,
  Zap
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import type { MacroStep, PowerSleepState, RemoteMacro } from "../../types/ipc";

const QUICK_LAUNCHERS: Array<{ label: string; pkg: string; accent: string }> = [
  { label: "SmartTube", pkg: "com.liskovsoft.smarttubetv.beta", accent: "text-rose-400 border-rose-500/25" },
  { label: "YouTube", pkg: "com.google.android.youtube.tv", accent: "text-red-400 border-red-500/25" },
  { label: "Netflix", pkg: "com.netflix.ninja", accent: "text-orange-400 border-orange-500/25" },
  { label: "Kodi", pkg: "org.xbmc.kodi", accent: "text-sky-400 border-sky-500/25" },
  { label: "Stremio", pkg: "com.stremio.one", accent: "text-emerald-400 border-emerald-500/25" },
  { label: "Projectivy", pkg: "com.spocky.projengmenu", accent: "text-amber-400 border-amber-500/25" }
];

const SegmentedLedBar: React.FC<{ percent: number; tone?: "emerald" | "orange" }> = ({
  percent,
  tone = "emerald"
}) => {
  const total = 20;
  const activeCount = Math.max(0, Math.min(total, Math.round((percent / 100) * total)));
  return (
    <div className="grid grid-cols-20 gap-1 pt-1.5">
      {Array.from({ length: total }).map((_, idx) => {
        const lit = idx < activeCount;
        let bg = "bg-zinc-500/18";
        if (lit) {
          if (idx >= 17) bg = "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.45)]";
          else if (idx >= 13 || tone === "orange") bg = "bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.4)]";
          else bg = "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]";
        }
        return <span key={idx} className={`h-2 rounded-[3px] transition-all duration-300 ${bg}`} />;
      })}
    </div>
  );
};

export const CockpitStage: React.FC = () => {
  const {
    connection,
    overview,
    overviewLoading,
    refreshOverview,
    config,
    updateConfig,
    setConnectModalOpen,
    downloadProgress,
    notify
  } = useApp();

  // Remote & Screen state
  const [irPulse, setIrPulse] = useState(false);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [liveLoop, setLiveLoop] = useState(false);
  const [recording, setRecording] = useState(false);
  const [scrcpyInstalled, setScrcpyInstalled] = useState(false);
  const [scrcpyBusy, setScrcpyBusy] = useState(false);

  // Volume, Beam & Turbo Deck state
  const [vol, setVol] = useState<{ current: number; max: number }>({ current: 8, max: 15 });
  const [extraPadOpen, setExtraPadOpen] = useState(false);
  const [beamInput, setBeamInput] = useState("");
  const [beamBusy, setBeamBusy] = useState(false);
  const [deckBusy, setDeckBusy] = useState<string | null>(null);
  const [rebootMenu, setRebootMenu] = useState(false);
  const [sleepState, setSleepState] = useState<PowerSleepState>({
    stayAwake: false,
    screenOffTimeoutMs: 1800000
  });
  const [macroBusyId, setMacroBusyId] = useState<string | null>(null);
  const [macroCreatorOpen, setMacroCreatorOpen] = useState(false);
  const [newMacroName, setNewMacroName] = useState("");
  const [newMacroApp, setNewMacroApp] = useState("org.smarttube.stable");
  const [newMacroSweep, setNewMacroSweep] = useState(true);
  const [newMacroVol, setNewMacroVol] = useState("6");

  // Pointer gesture tracking on TV canvas
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);

  const pulseIr = useCallback(() => {
    setIrPulse(true);
    window.setTimeout(() => setIrPulse(false), 160);
  }, []);

  const pressKey = useCallback(
    async (keyCode: number | string) => {
      if (!connection.connected) {
        setConnectModalOpen(true);
        return;
      }
      pulseIr();
      try {
        await window.mibox.sendKey(keyCode);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : String(err));
      }
    },
    [connection.connected, notify, pulseIr, setConnectModalOpen]
  );

  const grabFrame = useCallback(
    async (silent = false) => {
      if (!connection.connected) return;
      setCapturing(true);
      try {
        const url = await window.mibox.captureScreenDataUrl();
        setFrameUrl(url);
      } catch (err) {
        if (!silent) notify("error", err instanceof Error ? err.message : String(err));
        setLiveLoop(false);
      } finally {
        setCapturing(false);
      }
    },
    [connection.connected, notify]
  );

  useEffect(() => {
    void window.mibox?.getScrcpyStatus().then((st) => setScrcpyInstalled(st.installed));
  }, []);

  useEffect(() => {
    if (!connection.connected) {
      setLiveLoop(false);
      setFrameUrl(null);
      return;
    }
    void grabFrame(true);
    void window.mibox
      .getVolume()
      .then((v) => setVol(v))
      .catch(() => undefined);
    void window.mibox
      .getPowerSleep()
      .then((s) => setSleepState(s))
      .catch(() => undefined);
  }, [connection.connected, grabFrame]);

  useEffect(() => {
    if (!liveLoop || !connection.connected) return;
    const timer = window.setInterval(() => {
      if (!capturing) void grabFrame(true);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [liveLoop, connection.connected, capturing, grabFrame]);

  // Keyboard navigation listener when Cockpit is open and no text field is focused
  useEffect(() => {
    if (!config.keyboardRemoteNav || !connection.connected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || e.ctrlKey || e.metaKey || e.altKey) return;
      const map: Record<string, number> = {
        ArrowUp: 19,
        ArrowDown: 20,
        ArrowLeft: 21,
        ArrowRight: 22,
        Enter: 23,
        Backspace: 4,
        Home: 3,
        ContextMenu: 82
      };
      const code = map[e.key];
      if (code) {
        e.preventDefault();
        void pressKey(code);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [config.keyboardRemoteNav, connection.connected, pressKey]);

  const resolveTvCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = imgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    let tvW = el.naturalWidth || 1920;
    let tvH = el.naturalHeight || 1080;
    if (overview?.resolution) {
      const m = overview.resolution.match(/(\d+)x(\d+)/);
      if (m) {
        tvW = Number(m[1]);
        tvH = Number(m[2]);
      }
    }
    const x = Math.max(0, Math.min(tvW, Math.round(((clientX - rect.left) / rect.width) * tvW)));
    const y = Math.max(0, Math.min(tvH, Math.round(((clientY - rect.top) / rect.height) * tvH)));
    return { x, y };
  };

  const handleScreenPointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    const pt = resolveTvCoords(e.clientX, e.clientY);
    if (!pt) return;
    dragStartRef.current = { ...pt, clientX: e.clientX, clientY: e.clientY };
  };

  const handleScreenPointerUp = async (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start || !connection.connected) return;
    const end = resolveTvCoords(e.clientX, e.clientY);
    if (!end) return;
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    pulseIr();
    try {
      if (dist < 10) {
        await window.mibox.sendTap(end.x, end.y);
      } else {
        await window.mibox.sendSwipe(start.x, start.y, end.x, end.y, 260);
      }
      window.setTimeout(() => void grabFrame(true), 450);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleSavePng = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setCapturing(true);
    try {
      const saved = await window.mibox.saveScreenshot();
      setFrameUrl(saved.dataUrl);
      notify("success", `PNG kaydedildi: ${saved.filePath}`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const handleToggleRecord = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    try {
      if (!recording) {
        await window.mibox.startScreenRecord(45);
        setRecording(true);
        notify("info", "TV üzerinde MP4 ekran kaydı başlatıldı (maks 45 sn)");
      } else {
        const dest = await window.mibox.stopScreenRecord();
        setRecording(false);
        notify("success", `MP4 kaydedildi: ${dest}`);
      }
    } catch (err) {
      setRecording(false);
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleLaunchScrcpy = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setScrcpyBusy(true);
    try {
      await window.mibox.launchScrcpy(config.scrcpyProfile);
      setScrcpyInstalled(true);
      notify("success", "Scrcpy düşük gecikmeli ekran penceresi başlatıldı");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setScrcpyBusy(false);
    }
  };

  const handleBeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = beamInput.trim();
    if (!val) return;
    if (!connection.connected) return setConnectModalOpen(true);
    setBeamBusy(true);
    try {
      if (/^https?:\/\//i.test(val)) {
        await window.mibox.openUrlOnTv(val);
        notify("success", "Bağlantı doğrudan TV ekranında açıldı");
      } else {
        await window.mibox.sendText(val);
        notify("success", "Metin TV klavye alanına ışınlandı");
      }
      setBeamInput("");
      window.setTimeout(() => void grabFrame(true), 500);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBeamBusy(false);
    }
  };

  const handleVolumeSlider = async (level: number) => {
    setVol((prev) => ({ ...prev, current: level }));
    if (!connection.connected) return;
    try {
      await window.mibox.setVolume(level);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleAnimScale = async (scale: "0" | "0.5" | "1") => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDeckBusy(`anim-${scale}`);
    try {
      await window.mibox.setAnimationScale(scale);
      await refreshOverview();
      notify("success", `Sistem animasyon ölçeği ${scale}x olarak ayarlandı`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeckBusy(null);
    }
  };

  const handleTrimCache = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDeckBusy("trim");
    try {
      await window.mibox.trimCaches();
      await refreshOverview();
      notify("success", "Uygulama önbellekleri temizlendi");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeckBusy(null);
    }
  };

  const handleQuickSnapshot = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDeckBusy("snap");
    try {
      const stamp = new Date().toLocaleDateString("tr-TR");
      const snap = await window.mibox.captureSnapshot(`Kokpit Yedeği (${stamp})`);
      notify("success", `Durum yedeği alındı (${snap.packageCount} paket)`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeckBusy(null);
    }
  };

  const handleRamSweep = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDeckBusy("ramsweep");
    try {
      const res = await window.mibox.sweepRam();
      await refreshOverview();
      notify(
        "success",
        `RAM Süpürüldü: ${res.stoppedCount} arka plan süreci kapatıldı (+${res.freedMb} MB boşaltıldı)`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeckBusy(null);
    }
  };

  const handleSetSleepPreset = async (stayAwake: boolean, timeoutMs: number, label: string) => {
    if (!connection.connected) return setConnectModalOpen(true);
    setDeckBusy("sleep");
    try {
      await window.mibox.setPowerSleep(stayAwake, timeoutMs);
      setSleepState({ stayAwake, screenOffTimeoutMs: timeoutMs });
      notify("success", `Ekran uyku modu: ${label}`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setDeckBusy(null);
    }
  };

  const handlePasteAndBeam = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        notify("info", "Panoda gönderilecek metin bulunamadı");
        return;
      }
      setBeamInput(clip);
      if (!connection.connected) return setConnectModalOpen(true);
      setBeamBusy(true);
      if (/^https?:\/\//i.test(clip)) {
        await window.mibox.openUrlOnTv(clip);
        notify("success", "Panodaki bağlantı TV ekranında açıldı");
      } else {
        await window.mibox.sendText(clip);
        notify("success", "Panodaki metin TV'ye ışınlandı");
      }
      setBeamInput("");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBeamBusy(false);
    }
  };

  const handleReboot = async (mode: "normal" | "recovery" | "bootloader") => {
    setRebootMenu(false);
    if (!connection.connected) return setConnectModalOpen(true);
    try {
      await window.mibox.rebootDevice(mode);
      notify("info", `Cihaz yeniden başlatılıyor (${mode})...`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const activeScale = overview?.windowScale ?? "1.0";
  const connected = connection.connected;

  const IconAction: React.FC<{
    title: string;
    onClick: () => void;
    active?: boolean;
    disabled?: boolean;
    danger?: boolean;
    children: React.ReactNode;
  }> = ({ title, onClick, active, disabled, danger, children }) => (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className="btn h-7 w-7 px-0"
      style={
        active
          ? { backgroundColor: "var(--accent-soft)", color: "var(--accent)" }
          : danger
            ? { color: "var(--danger)" }
            : undefined
      }
    >
      {children}
    </button>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* ═══ SOL: Kumanda ═══ */}
      <section className="lg:col-span-3">
        <div className="deck-panel p-3 flex flex-col gap-3">
          <div className="section-head">
            <div className="flex items-center gap-2">
              <span
                className="dot"
                data-tone={irPulse ? "accent" : connected ? "ok" : undefined}
              />
              <span className="eyebrow">Kumanda</span>
            </div>
            <button
              type="button"
              onClick={() => void updateConfig({ keyboardRemoteNav: !config.keyboardRemoteNav })}
              title="Bilgisayar yön tuşlarıyla TV'yi kontrol et"
              className="btn h-6 px-2 text-[10.5px]"
              style={
                config.keyboardRemoteNav
                  ? { backgroundColor: "var(--ok-soft)", color: "var(--ok)" }
                  : { color: "var(--ink-3)" }
              }
            >
              <Keyboard className="w-3 h-3" />
              Klavye
            </button>
          </div>

          {/* Güç satırı */}
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { icon: <Power className="w-4 h-4" />, label: "Güç", key: 26, danger: true },
              { icon: <Moon className="w-4 h-4" />, label: "Uyku", key: 223 },
              { icon: <Sun className="w-4 h-4" />, label: "Uyandır", key: 224 }
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={() => void pressKey(b.key)}
                className="deck-module deck-module-interactive py-2 flex flex-col items-center gap-1 text-[10.5px] font-medium"
                style={{ color: b.danger ? "var(--danger)" : "var(--ink-2)" }}
              >
                {b.icon}
                {b.label}
              </button>
            ))}
          </div>

          {/* D-Pad */}
          <div className="flex justify-center py-1">
            <div className="remote-dpad-well relative w-40 h-40 rounded-full flex items-center justify-center">
              <button
                type="button"
                onClick={() => void pressKey(19)}
                aria-label="Yukarı"
                className="absolute top-1 left-1/2 -translate-x-1/2 w-12 h-9 rounded-lg flex items-center justify-center hover:bg-[var(--module-hover)] active:scale-95 transition cursor-pointer"
                style={{ color: "var(--ink-2)" }}
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(20)}
                aria-label="Aşağı"
                className="absolute bottom-1 left-1/2 -translate-x-1/2 w-12 h-9 rounded-lg flex items-center justify-center hover:bg-[var(--module-hover)] active:scale-95 transition cursor-pointer"
                style={{ color: "var(--ink-2)" }}
              >
                <ChevronDown className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(21)}
                aria-label="Sol"
                className="absolute left-1 top-1/2 -translate-y-1/2 w-9 h-12 rounded-lg flex items-center justify-center hover:bg-[var(--module-hover)] active:scale-95 transition cursor-pointer"
                style={{ color: "var(--ink-2)" }}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(22)}
                aria-label="Sağ"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-12 rounded-lg flex items-center justify-center hover:bg-[var(--module-hover)] active:scale-95 transition cursor-pointer"
                style={{ color: "var(--ink-2)" }}
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => void pressKey(23)}
                className="w-14 h-14 rounded-full text-[11px] font-semibold tracking-wide active:scale-95 transition flex items-center justify-center cursor-pointer"
                style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
              >
                OK
              </button>
            </div>
          </div>

          {/* Geri / Ana ekran / Menü */}
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { icon: <RotateCcw className="w-4 h-4" />, label: "Geri", key: 4 },
              { icon: <Home className="w-4 h-4" />, label: "Ana ekran", key: 3 },
              { icon: <Menu className="w-4 h-4" />, label: "Menü", key: 82 }
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={() => void pressKey(b.key)}
                className="deck-module deck-module-interactive py-2 flex flex-col items-center gap-1 text-[10.5px] font-medium"
                style={{ color: "var(--ink-2)" }}
              >
                {b.icon}
                {b.label}
              </button>
            ))}
          </div>

          {/* Medya */}
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { icon: <SkipBack className="w-4 h-4" />, title: "Önceki", key: 88 },
              { icon: <Play className="w-4 h-4" />, title: "Oynat / Duraklat", key: 85 },
              { icon: <SkipForward className="w-4 h-4" />, title: "Sonraki", key: 87 }
            ].map((b) => (
              <button
                key={b.title}
                type="button"
                title={b.title}
                onClick={() => void pressKey(b.key)}
                className="deck-module deck-module-interactive h-8 flex items-center justify-center"
                style={{ color: "var(--ink-2)" }}
              >
                {b.icon}
              </button>
            ))}
          </div>

          {/* Ses */}
          <div className="deck-module px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => void pressKey(25)}
                className="btn h-6 px-2 text-[11px]"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => void pressKey(164)}
                title="Sessize al"
                className="btn h-6 px-2 gap-1.5"
                style={{ color: vol.current === 0 ? "var(--danger)" : "var(--ink-2)" }}
              >
                {vol.current === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span className="mono-metric text-[11px]">
                  {vol.current}/{vol.max}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void pressKey(24)}
                className="btn h-6 px-2 text-[11px]"
              >
                +
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={vol.max || 15}
              value={vol.current}
              onChange={(e) => void handleVolumeSlider(Number(e.target.value))}
              className="w-full h-1 cursor-pointer"
            />
          </div>

          {/* Ek TV tuşları */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setExtraPadOpen((v) => !v)}
              className="btn w-full h-7 justify-between px-2 text-[10.5px]"
            >
              <span>TV renk, kanal, altyazı</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${extraPadOpen ? "rotate-180" : ""}`} />
            </button>

            {extraPadOpen && (
              <div className="deck-module p-2 space-y-1.5">
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: "R", key: 183, color: "#ef4444" },
                    { label: "G", key: 184, color: "#22c55e" },
                    { label: "Y", key: 185, color: "#eab308" },
                    { label: "B", key: 186, color: "#3b82f6" }
                  ].map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => void pressKey(c.key)}
                      title={`Renk tuşu ${c.label}`}
                      className="h-6 rounded-md text-[10px] font-bold text-white cursor-pointer opacity-80 hover:opacity-100 transition"
                      style={{ backgroundColor: c.color }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-medium">
                  <button type="button" onClick={() => void pressKey(166)} className="btn btn-tile h-7">Kanal +</button>
                  <button type="button" onClick={() => void pressKey(167)} className="btn btn-tile h-7">Kanal −</button>
                  <button type="button" onClick={() => void pressKey(175)} className="btn btn-tile h-7">
                    <Subtitles className="w-3 h-3" />
                    Altyazı
                  </button>
                  <button type="button" onClick={() => void pressKey(176)} className="btn btn-tile h-7">
                    <Settings className="w-3 h-3" />
                    TV ayarları
                  </button>
                  <button type="button" onClick={() => void pressKey(222)} className="btn btn-tile h-7">Ses izi</button>
                  <button type="button" onClick={() => void pressKey(187)} className="btn btn-tile h-7">
                    <Layers className="w-3 h-3" />
                    Son açılanlar
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Hızlı başlatıcılar */}
          <div>
            <div className="eyebrow px-1 pb-1.5">Hızlı başlat</div>
            <div className="grid grid-cols-2 gap-1.5">
              {QUICK_LAUNCHERS.map((item) => (
                <button
                  key={item.pkg}
                  type="button"
                  onClick={async () => {
                    if (!connected) return setConnectModalOpen(true);
                    pulseIr();
                    try {
                      await window.mibox.launchApp(item.pkg);
                      notify("success", `${item.label} başlatıldı`);
                    } catch (err) {
                      notify("error", err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="deck-module deck-module-interactive h-7 px-2 text-[11px] font-medium truncate"
                  style={{ color: "var(--ink-2)" }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ═══ ORTA: Ekran ═══ */}
      <section className="lg:col-span-6 space-y-4">
        <div className="deck-panel p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="dot"
                data-tone={liveLoop ? "danger" : connected ? "ok" : undefined}
                data-live={liveLoop ? "true" : undefined}
              />
              <span className="title-md">Canlı ekran</span>
              {overview?.resolution && (
                <span className="mono-metric text-[10.5px]" style={{ color: "var(--ink-3)" }}>
                  {overview.resolution}
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              <IconAction title="Kare çek" onClick={() => void grabFrame(false)} disabled={!connected || capturing}>
                <RefreshCw className={`w-3.5 h-3.5 ${capturing ? "animate-spin" : ""}`} />
              </IconAction>
              <IconAction title={liveLoop ? "Canlı akışı kapat" : "Canlı akışı aç"} onClick={() => setLiveLoop((v) => !v)} active={liveLoop} disabled={!connected}>
                <Radio className="w-3.5 h-3.5" />
              </IconAction>
              <IconAction title="PNG kaydet" onClick={() => void handleSavePng()} disabled={!connected}>
                <Camera className="w-3.5 h-3.5" />
              </IconAction>
              <IconAction
                title={recording ? "Kaydı bitir" : "MP4 kaydet"}
                onClick={() => void handleToggleRecord()}
                disabled={!connected}
                danger={recording}
              >
                <Video className="w-3.5 h-3.5" />
              </IconAction>
              <div className="w-px h-4 mx-1" style={{ backgroundColor: "var(--line)" }} />
              <button
                type="button"
                onClick={() => void handleLaunchScrcpy()}
                disabled={scrcpyBusy}
                className="btn btn-tile h-7 px-2.5 text-[11px]"
                title="Scrcpy donanım yansıtma penceresi"
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                Scrcpy
              </button>
            </div>
          </div>

          {/* 16:9 görüntü */}
          <div
            className="relative aspect-video w-full rounded-xl overflow-hidden flex items-center justify-center"
            style={{ backgroundColor: "#08090b", border: "1px solid var(--line)" }}
          >
            {!connected ? (
              <div className="text-center p-6 max-w-[300px] space-y-3.5">
                <div className="mx-auto w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}>
                  <Tv className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-[13px] font-semibold text-white">Sinyal bekleniyor</h3>
                  <p className="text-[11.5px] leading-relaxed text-zinc-400">
                    Aynı ağdaki Android TV veya Mi Box cihazını tarayın ya da IP ile bağlanın.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="btn btn-primary h-9 px-4"
                >
                  <Radio className="w-3.5 h-3.5" />
                  Cihaz bağla
                </button>
              </div>
            ) : frameUrl ? (
              <>
                <img
                  ref={imgRef}
                  src={frameUrl}
                  alt="Canlı Android TV ekranı"
                  draggable={false}
                  onPointerDown={handleScreenPointerDown}
                  onPointerUp={(e) => void handleScreenPointerUp(e)}
                  className="w-full h-full object-contain cursor-crosshair select-none"
                />
                <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-1 rounded-md bg-black/60 text-[10px] text-zinc-300 mono-metric">
                  Dokun = tıkla · Sürükle = kaydır
                </div>
              </>
            ) : (
              <div className="text-center space-y-2 text-zinc-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto" />
                <div className="text-[11.5px]">Kare alınıyor…</div>
              </div>
            )}
          </div>

          {/* Scrcpy ayarları */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px]" style={{ color: "var(--ink-3)" }}>
              <MonitorPlay className="w-3.5 h-3.5" />
              <span>60 FPS yansıtma</span>
              <span className="mono-metric" style={{ color: scrcpyInstalled ? "var(--ok)" : "var(--ink-3)" }}>
                {scrcpyInstalled ? "hazır" : "oto-indirilir"}
              </span>
            </div>
            <div className="seg w-[236px]">
              {(
                [
                  { id: "weak_wifi", label: "720p" },
                  { id: "smooth", label: "1080p" },
                  { id: "quality", label: "4K" }
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-active={config.scrcpyProfile === p.id}
                  onClick={() => void updateConfig({ scrcpyProfile: p.id })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {downloadProgress && downloadProgress.taskId === "scrcpy" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10.5px] mono-metric" style={{ color: "var(--ink-3)" }}>
                <span>{downloadProgress.label}</span>
                <span>%{downloadProgress.percent}</span>
              </div>
              <div className="meter">
                <i style={{ width: `${downloadProgress.percent}%` }} />
              </div>
            </div>
          )}
        </div>

        {/* Metin / bağlantı gönder */}
        <form onSubmit={(e) => void handleBeamSubmit(e)} className="deck-panel p-2.5 flex items-center gap-2">
          <ExternalLink className="w-3.5 h-3.5 shrink-0 ml-1" style={{ color: "var(--ink-3)" }} />
          <input
            type="text"
            value={beamInput}
            onChange={(e) => setBeamInput(e.target.value)}
            placeholder="TV'ye metin gönder veya https:// bağlantı aç…"
            className="deck-input flex-1 px-3 py-1.5 text-[12px]"
          />
          <button
            type="button"
            disabled={beamBusy}
            onClick={() => void handlePasteAndBeam()}
            title="Panodaki metni TV'ye gönder"
            className="btn h-8 px-2.5"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pano</span>
          </button>
          <button type="submit" disabled={beamBusy || !beamInput.trim()} className="btn btn-primary h-8 px-3.5">
            <Send className="w-3.5 h-3.5" />
            Gönder
          </button>
        </form>

        {/* Makrolar */}
        <div className="deck-panel p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Workflow className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
              <span className="title-md">Makrolar</span>
            </div>
            <button type="button" onClick={() => setMacroCreatorOpen((v) => !v)} className="btn h-7 px-2">
              <Plus className="w-3.5 h-3.5" />
              Yeni
            </button>
          </div>

          {macroCreatorOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newMacroName.trim()) return;
                const steps: MacroStep[] = [];
                if (newMacroSweep) steps.push({ kind: "ramsweep", value: "sweep" });
                if (newMacroVol.trim()) steps.push({ kind: "volume", value: newMacroVol.trim() });
                if (newMacroApp.trim()) steps.push({ kind: "launch", value: newMacroApp.trim() });
                const created: RemoteMacro = {
                  id: `m-${Date.now()}`,
                  name: newMacroName.trim(),
                  steps
                };
                await updateConfig({ macros: [...(config.macros || []), created] });
                setNewMacroName("");
                setMacroCreatorOpen(false);
                notify("success", `"${created.name}" makrosu eklendi`);
              }}
              className="deck-module p-2.5 space-y-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newMacroName}
                  onChange={(e) => setNewMacroName(e.target.value)}
                  placeholder="Makro adı"
                  className="deck-input px-2.5 py-1.5 text-[11.5px]"
                />
                <input
                  type="text"
                  value={newMacroApp}
                  onChange={(e) => setNewMacroApp(e.target.value)}
                  placeholder="Paket adı (opsiyonel)"
                  className="deck-input px-2.5 py-1.5 text-[11.5px] mono-metric"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={newMacroVol}
                    onChange={(e) => setNewMacroVol(e.target.value)}
                    placeholder="Ses"
                    title="Ses seviyesi"
                    className="deck-input w-14 px-2 py-1.5 text-[11.5px] mono-metric"
                  />
                  <label className="text-[11px] flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--ink-2)" }}>
                    <input type="checkbox" checked={newMacroSweep} onChange={(e) => setNewMacroSweep(e.target.checked)} />
                    RAM süpür
                  </label>
                  <button type="submit" className="btn btn-solid h-7 px-3 ml-auto">
                    Kaydet
                  </button>
                </div>
              </div>
            </form>
          )}

          {(config.macros || []).length === 0 ? (
            <div className="subtle">Henüz makro yok. Tek tuşla ses + uygulama + RAM temizliği zinciri kurun.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {(config.macros || []).map((mac) => (
                <div key={mac.id} className="deck-module flex items-center gap-1 pl-2.5 pr-1.5 py-1">
                  <button
                    type="button"
                    disabled={macroBusyId !== null}
                    onClick={async () => {
                      if (!connected) return setConnectModalOpen(true);
                      setMacroBusyId(mac.id);
                      pulseIr();
                      try {
                        await window.mibox.runMacro(mac);
                        await refreshOverview();
                        notify("success", `"${mac.name}" tamamlandı`);
                      } catch (err) {
                        notify("error", err instanceof Error ? err.message : String(err));
                      } finally {
                        setMacroBusyId(null);
                      }
                    }}
                    className="flex items-center gap-1.5 text-[11.5px] font-medium cursor-pointer"
                    style={{ color: "var(--ink)" }}
                  >
                    <Play className="w-3 h-3" style={{ color: "var(--ink-3)" }} />
                    {macroBusyId === mac.id ? "Çalışıyor…" : mac.name}
                    <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                      {mac.steps.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateConfig({ macros: (config.macros || []).filter((x) => x.id !== mac.id) })}
                    className="btn h-5 w-5 px-0"
                    title="Makroyu sil"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ═══ SAĞ: Telemetri ═══ */}
      <section className="lg:col-span-3">
        <div className="deck-panel p-3 space-y-3.5">
          <div className="section-head">
            <div className="min-w-0">
              <div className="eyebrow">Cihaz</div>
              <h2 className="text-[13px] font-semibold tracking-tight mt-0.5 truncate">
                {connected
                  ? `${overview?.brand || connection.brand || "Android"} ${overview?.model || connection.model || "TV"}`
                  : "Bağlı değil"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void refreshOverview()}
              disabled={!connected || overviewLoading}
              className="btn h-7 w-7 px-0"
              title="Yenile"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="mono-metric text-[10.5px] -mt-1.5" style={{ color: "var(--ink-3)" }}>
            {overview
              ? `Android ${overview.androidVersion} · SDK ${overview.sdk} · ${overview.abi}`
              : connection.adbAvailable
                ? connection.adbVersion
                : "ADB aranıyor"}
          </div>

          {/* RAM */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium flex items-center gap-1.5" style={{ color: "var(--ink-2)" }}>
                <Gauge className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                RAM
              </span>
              <span className="mono-metric text-[11px]">
                {overview ? `${overview.ramUsedMb} / ${overview.ramTotalMb} MB` : "—"}
              </span>
            </div>
            <div className="meter" data-tone={(overview?.ramPercent ?? 0) > 85 ? "danger" : "ok"}>
              <i style={{ width: `${Math.min(100, overview?.ramPercent ?? 0)}%` }} />
            </div>
            <div className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
              %{overview?.ramPercent ?? 0} dolu
            </div>
          </div>

          {/* NAND */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium flex items-center gap-1.5" style={{ color: "var(--ink-2)" }}>
                <HardDrive className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                Dahili depolama
              </span>
              <span className="mono-metric text-[11px]">{overview ? `${overview.storageFreeGb} GB boş` : "—"}</span>
            </div>
            <div className="meter" data-tone="accent">
              <i style={{ width: `${Math.min(100, overview?.storagePercent ?? 0)}%` }} />
            </div>
            <div className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
              {overview ? `${overview.storageUsedGb} / ${overview.storageTotalGb} GB kullanılıyor` : "—"}
            </div>
          </div>

          {/* SoC + Ağ */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="deck-module p-2.5">
              <div className="eyebrow flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                İşlemci
              </div>
              <div className="mono-metric text-[11.5px] font-semibold mt-1 truncate">
                {overview ? `${overview.cpuCores} çekirdek` : "—"}
              </div>
              <div className="mono-metric text-[10.5px] flex items-center gap-1 mt-0.5" style={{ color: "var(--ink-3)" }}>
                <Flame className="w-3 h-3" />
                {overview?.temperatureC != null ? `${overview.temperatureC}°C` : "sensör yok"}
              </div>
            </div>
            <div className="deck-module p-2.5">
              <div className="eyebrow flex items-center gap-1">
                <Wifi className="w-3 h-3" />
                Ağ
              </div>
              <div className="mono-metric text-[11.5px] font-semibold mt-1 truncate">
                {overview?.wifiSsid || overview?.ipAddress || "—"}
              </div>
              <div className="mono-metric text-[10.5px] flex items-center gap-1 mt-0.5 truncate" style={{ color: "var(--ink-3)" }}>
                <ShieldCheck className="w-3 h-3 shrink-0" />
                {overview?.privateDnsMode === "hostname" ? overview.privateDnsHost : overview?.privateDnsMode || "Standart DNS"}
              </div>
            </div>
          </div>

          {/* Animasyon hızı */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium flex items-center gap-1.5" style={{ color: "var(--ink-2)" }}>
                <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                Animasyon hızı
              </span>
              <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                {activeScale}x
              </span>
            </div>
            <div className="seg">
              {(
                [
                  { scale: "0", label: "0x" },
                  { scale: "0.5", label: "0.5x" },
                  { scale: "1", label: "1x" }
                ] as const
              ).map((opt) => {
                const active =
                  (opt.scale === "0" && (activeScale === "0" || activeScale === "0.0")) ||
                  (opt.scale === "0.5" && activeScale === "0.5") ||
                  (opt.scale === "1" && (activeScale === "1" || activeScale === "1.0"));
                return (
                  <button
                    key={opt.scale}
                    type="button"
                    disabled={deckBusy !== null}
                    data-active={active}
                    onClick={() => void handleAnimScale(opt.scale)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Uyku */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium flex items-center gap-1.5" style={{ color: "var(--ink-2)" }}>
                <Clock className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                Ekran uykusu
              </span>
              <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                {sleepState.stayAwake ? "hep açık" : `${Math.round(sleepState.screenOffTimeoutMs / 60000)} dk`}
              </span>
            </div>
            <div className="seg">
              {(
                [
                  { label: "15 dk", stay: false, ms: 900000 },
                  { label: "30 dk", stay: false, ms: 1800000 },
                  { label: "1 saat", stay: false, ms: 3600000 },
                  { label: "Açık", stay: true, ms: 3600000 }
                ] as const
              ).map((preset) => {
                const active = preset.stay
                  ? sleepState.stayAwake
                  : !sleepState.stayAwake && sleepState.screenOffTimeoutMs === preset.ms;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={deckBusy !== null}
                    data-active={active}
                    onClick={() => void handleSetSleepPreset(preset.stay, preset.ms, preset.label)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bakım */}
          <div className="space-y-1.5 pt-0.5">
            <button
              type="button"
              disabled={deckBusy !== null}
              onClick={() => void handleRamSweep()}
              className="deck-module deck-module-interactive w-full px-2.5 py-2 flex items-center justify-between"
            >
              <span className="flex items-center gap-2 text-[11.5px] font-medium">
                <Zap className="w-3.5 h-3.5" style={{ color: "var(--ok)" }} />
                RAM süpür
              </span>
              <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                {deckBusy === "ramsweep" ? "…" : "başlat"}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={deckBusy !== null}
                onClick={() => void handleTrimCache()}
                className="deck-module deck-module-interactive px-2.5 py-2 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                <div className="text-[11.5px] font-medium mt-1">Önbellek</div>
                <div className="mono-metric text-[9.5px]" style={{ color: "var(--ink-3)" }}>
                  trim-caches
                </div>
              </button>

              <button
                type="button"
                disabled={deckBusy !== null}
                onClick={() => void handleQuickSnapshot()}
                className="deck-module deck-module-interactive px-2.5 py-2 text-left"
              >
                <Archive className="w-3.5 h-3.5" style={{ color: "var(--ink-3)" }} />
                <div className="text-[11.5px] font-medium mt-1">Yedek al</div>
                <div className="mono-metric text-[9.5px]" style={{ color: "var(--ink-3)" }}>
                  snapshot
                </div>
              </button>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setRebootMenu((v) => !v)}
                className="btn w-full h-8 justify-between px-2.5"
                style={{ color: "var(--ink-2)" }}
              >
                <span className="flex items-center gap-2 text-[11.5px] font-medium">
                  <Power className="w-3.5 h-3.5" />
                  Yeniden başlat
                </span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${rebootMenu ? "rotate-180" : ""}`} />
              </button>

              {rebootMenu && (
                <div className="mt-1.5 deck-module p-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => void handleReboot("normal")}
                    className="btn w-full h-7 justify-start px-2.5 text-[11.5px]"
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReboot("recovery")}
                    className="btn w-full h-7 justify-start px-2.5 text-[11.5px]"
                    style={{ color: "var(--accent)" }}
                  >
                    Recovery
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReboot("bootloader")}
                    className="btn btn-danger w-full h-7 justify-start px-2.5 text-[11.5px]"
                  >
                    Bootloader
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
