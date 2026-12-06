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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT WING: Tactile Physical Mi Box Remote Silhouette */}
      <section className="lg:col-span-3 flex flex-col items-center">
        <div className="remote-chassis w-full max-w-[292px] rounded-[34px] p-4 flex flex-col gap-3.5">
          {/* IR Blaster Header + Power Strip */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full transition-all duration-150 ${
                  irPulse
                    ? "bg-orange-500 shadow-[0_0_12px_#f97316] scale-125"
                    : connection.connected
                      ? "bg-emerald-500/80"
                      : "bg-zinc-500/40"
                }`}
              />
              <span className="mono-metric text-[10px] font-bold tracking-widest uppercase" style={{ color: "var(--ink-3)" }}>
                IR // HID KUMANDA
              </span>
            </div>

            <button
              type="button"
              onClick={() => void updateConfig({ keyboardRemoteNav: !config.keyboardRemoteNav })}
              title="Bilgisayar yön tuşlarıyla TV'yi kontrol et"
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 border transition cursor-pointer ${
                config.keyboardRemoteNav
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-500"
                  : "border-zinc-500/25 opacity-60"
              }`}
            >
              <Keyboard className="w-3 h-3" />
              KLAVYE
            </button>
          </div>

          {/* Power / Sleep / Wake Row */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void pressKey(26)}
              className="deck-module deck-module-interactive py-2 rounded-2xl flex flex-col items-center gap-0.5 text-rose-500 font-bold text-[10px] cursor-pointer"
            >
              <Power className="w-4 h-4" />
              GÜÇ
            </button>
            <button
              type="button"
              onClick={() => void pressKey(223)}
              className="deck-module deck-module-interactive py-2 rounded-2xl flex flex-col items-center gap-0.5 text-[10px] font-semibold cursor-pointer"
              style={{ color: "var(--ink-2)" }}
            >
              <Moon className="w-4 h-4" />
              UYKU
            </button>
            <button
              type="button"
              onClick={() => void pressKey(224)}
              className="deck-module deck-module-interactive py-2 rounded-2xl flex flex-col items-center gap-0.5 text-[10px] font-semibold text-amber-500 cursor-pointer"
            >
              <Sun className="w-4 h-4" />
              UYANDIR
            </button>
          </div>

          {/* Sculpted Circular D-Pad Well */}
          <div className="flex justify-center py-1">
            <div className="remote-dpad-well relative w-44 h-44 rounded-full flex items-center justify-center">
              <button
                type="button"
                onClick={() => void pressKey(19)}
                aria-label="Yukarı"
                className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-10 rounded-xl flex items-center justify-center hover:bg-zinc-500/20 active:scale-95 transition cursor-pointer"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(20)}
                aria-label="Aşağı"
                className="absolute bottom-2 left-1/2 -translate-x-1/2 w-12 h-10 rounded-xl flex items-center justify-center hover:bg-zinc-500/20 active:scale-95 transition cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(21)}
                aria-label="Sol"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-12 rounded-xl flex items-center justify-center hover:bg-zinc-500/20 active:scale-95 transition cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void pressKey(22)}
                aria-label="Sağ"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-12 rounded-xl flex items-center justify-center hover:bg-zinc-500/20 active:scale-95 transition cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              {/* Center Tactile OK Puck */}
              <button
                type="button"
                onClick={() => void pressKey(23)}
                className="w-16 h-16 rounded-full font-black text-xs tracking-wider shadow-lg active:scale-95 transition flex items-center justify-center cursor-pointer border-2 border-orange-500/60 bg-gradient-to-b from-orange-500 to-orange-600 text-white"
              >
                OK
              </button>
            </div>
          </div>

          {/* Back / Home / Menu Navigation Trio */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void pressKey(4)}
              className="deck-module deck-module-interactive py-2.5 rounded-2xl flex flex-col items-center gap-1 text-[10px] font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              GERİ
            </button>
            <button
              type="button"
              onClick={() => void pressKey(3)}
              className="deck-module deck-module-interactive py-2.5 rounded-2xl flex flex-col items-center gap-1 text-[10px] font-bold border-emerald-500/30 text-emerald-500 cursor-pointer"
            >
              <Home className="w-4 h-4" />
              ANA EKRAN
            </button>
            <button
              type="button"
              onClick={() => void pressKey(82)}
              className="deck-module deck-module-interactive py-2.5 rounded-2xl flex flex-col items-center gap-1 text-[10px] font-bold cursor-pointer"
            >
              <Menu className="w-4 h-4" />
              MENÜ
            </button>
          </div>

          {/* Media Transport + Volume Precision Strip */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void pressKey(88)}
              className="deck-module deck-module-interactive py-2 rounded-xl flex items-center justify-center cursor-pointer"
              title="Önceki"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void pressKey(85)}
              className="deck-module deck-module-interactive py-2 rounded-xl flex items-center justify-center text-orange-500 cursor-pointer"
              title="Oynat / Duraklat"
            >
              <Play className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void pressKey(87)}
              className="deck-module deck-module-interactive py-2 rounded-xl flex items-center justify-center cursor-pointer"
              title="Sonraki"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="deck-module p-2.5 rounded-2xl space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <button
                type="button"
                onClick={() => void pressKey(25)}
                className="px-2 py-1 rounded-lg hover:bg-zinc-500/20 cursor-pointer mono-metric"
              >
                SES -
              </button>
              <button
                type="button"
                onClick={() => void pressKey(164)}
                className="flex items-center gap-1 text-xs hover:text-orange-500 cursor-pointer"
                title="Sessize Al"
              >
                {vol.current === 0 ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-500" />}
                <span className="mono-metric text-[11px]">
                  {vol.current}/{vol.max}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void pressKey(24)}
                className="px-2 py-1 rounded-lg hover:bg-zinc-500/20 cursor-pointer mono-metric"
              >
                SES +
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={vol.max || 15}
              value={vol.current}
              onChange={(e) => void handleVolumeSlider(Number(e.target.value))}
              className="w-full accent-emerald-500 h-1.5 cursor-pointer"
            />
          </div>

          {/* Expandable Pro TV Keys (Color Teletext + Channel + Subtitles + Settings) */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setExtraPadOpen((v) => !v)}
              className="w-full deck-module deck-module-interactive px-3 py-1.5 rounded-xl flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider cursor-pointer"
              style={{ color: "var(--ink-2)" }}
            >
              <span>TV Renk, Kanal & Altyazı Tuşları</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${extraPadOpen ? "rotate-180" : ""}`} />
            </button>

            {extraPadOpen && (
              <div className="deck-module p-2.5 rounded-2xl space-y-2">
                {/* 4 Broadcast Color Buttons */}
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void pressKey(183)}
                    className="h-6 rounded-lg bg-rose-600 hover:bg-rose-500 text-[10px] font-black text-white cursor-pointer"
                    title="Kırmızı Tuş (PROG_RED)"
                  >
                    R
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(184)}
                    className="h-6 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-black text-white cursor-pointer"
                    title="Yeşil Tuş (PROG_GREEN)"
                  >
                    G
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(185)}
                    className="h-6 rounded-lg bg-amber-500 hover:bg-amber-400 text-[10px] font-black text-zinc-950 cursor-pointer"
                    title="Sarı Tuş (PROG_YELLOW)"
                  >
                    Y
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(186)}
                    className="h-6 rounded-lg bg-sky-600 hover:bg-sky-500 text-[10px] font-black text-white cursor-pointer"
                    title="Mavi Tuş (PROG_BLUE)"
                  >
                    B
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => void pressKey(166)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 cursor-pointer"
                  >
                    KANAL +
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(167)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 cursor-pointer"
                  >
                    KANAL -
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(175)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Subtitles className="w-3 h-3 text-orange-500" />
                    Altyazı
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(176)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Settings className="w-3 h-3 text-emerald-500" />
                    TV Ayarları
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(222)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 cursor-pointer"
                  >
                    Ses İzi
                  </button>
                  <button
                    type="button"
                    onClick={() => void pressKey(187)}
                    className="px-2 py-1.5 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Layers className="w-3 h-3" />
                    Son Açılanlar
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Dedicated App Hotkeys */}
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider mb-1.5 px-1" style={{ color: "var(--ink-3)" }}>
              Hızlı Başlatıcı Tuşları
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {QUICK_LAUNCHERS.map((item) => (
                <button
                  key={item.pkg}
                  type="button"
                  onClick={async () => {
                    if (!connection.connected) return setConnectModalOpen(true);
                    pulseIr();
                    try {
                      await window.mibox.launchApp(item.pkg);
                      notify("success", `${item.label} başlatıldı`);
                    } catch (err) {
                      notify("error", err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className={`deck-module deck-module-interactive px-2.5 py-1.5 rounded-xl text-[11px] font-bold truncate border cursor-pointer ${item.accent}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CENTER WING: 16:9 Interactive TV Monitor + Scrcpy Engine + Beam Bar */}
      <section className="lg:col-span-6 space-y-4">
        <div className="deck-panel p-4 space-y-3.5">
          {/* Monitor Top Control Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  liveLoop ? "bg-rose-500 animate-ping" : connection.connected ? "bg-emerald-500" : "bg-zinc-500"
                }`}
              />
              <span className="text-xs font-extrabold uppercase tracking-wider">CANLI TV SAHNESİ</span>
              {overview?.resolution && (
                <span className="mono-metric text-[11px] px-2 py-0.5 rounded-md bg-zinc-500/15" style={{ color: "var(--ink-2)" }}>
                  {overview.resolution}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void grabFrame(false)}
                disabled={!connection.connected || capturing}
                className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${capturing ? "animate-spin text-emerald-500" : ""}`} />
                Kare Çek
              </button>

              <button
                type="button"
                onClick={() => setLiveLoop((v) => !v)}
                disabled={!connection.connected}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition disabled:opacity-45 cursor-pointer ${
                  liveLoop
                    ? "bg-emerald-500 text-white border-emerald-500"
                    : "deck-module deck-module-interactive"
                }`}
              >
                {liveLoop ? "Canlı Akış: AÇIK" : "Canlı Akış"}
              </button>

              <button
                type="button"
                onClick={() => void handleSavePng()}
                disabled={!connection.connected}
                className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                title="Ekran Görüntüsü Kaydet (PNG)"
              >
                <Camera className="w-3.5 h-3.5 text-emerald-500" />
                PNG
              </button>

              <button
                type="button"
                onClick={() => void handleToggleRecord()}
                disabled={!connection.connected}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 border transition disabled:opacity-45 cursor-pointer ${
                  recording
                    ? "bg-rose-600 text-white border-rose-500 animate-pulse"
                    : "deck-module deck-module-interactive"
                }`}
              >
                <Video className="w-3.5 h-3.5 text-rose-500" />
                {recording ? "Kaydı Bitir" : "MP4"}
              </button>
            </div>
          </div>

          {/* 16:9 Cinema Bezel Viewport */}
          <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-zinc-950 border border-white/10 shadow-2xl flex items-center justify-center">
            {!connection.connected ? (
              <div className="text-center p-6 max-w-sm space-y-4">
                <div className="relative mx-auto w-16 h-16 rounded-2xl bg-orange-500/12 border border-orange-500/30 flex items-center justify-center text-orange-500">
                  <Tv className="w-8 h-8" />
                  <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-orange-500 animate-ping" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-white tracking-tight">Mi Box Sinyal Bekleniyor</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Wi-Fi üzerinden aynı ağdaki Android TV veya Mi Box cihazınızı otomatik tarayın ya da IP ile anında bağlanın.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold tracking-wide inline-flex items-center gap-2 shadow-lg shadow-orange-500/25 transition cursor-pointer"
                >
                  <Radio className="w-4 h-4" />
                  CİHAZ BAĞLA · RADAR TARAMASI
                </button>
              </div>
            ) : frameUrl ? (
              <>
                <img
                  ref={imgRef}
                  src={frameUrl}
                  alt="Canlı Android TV Ekranı"
                  draggable={false}
                  onPointerDown={handleScreenPointerDown}
                  onPointerUp={(e) => void handleScreenPointerUp(e)}
                  className="w-full h-full object-contain cursor-crosshair select-none"
                />
                <div className="pointer-events-none absolute bottom-2.5 left-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md text-[10px] text-zinc-300 mono-metric border border-white/10">
                  Dokun = Tıkla · Sürükle = Kaydır
                </div>
              </>
            ) : (
              <div className="text-center space-y-2 text-zinc-400">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-emerald-500" />
                <div className="text-xs font-semibold">TV ekran karesi alınıyor...</div>
              </div>
            )}
          </div>

          {/* Scrcpy Hardware Mirror Strip */}
          <div className="deck-module p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-500 shrink-0">
                <MonitorPlay className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold flex items-center gap-2">
                  <span>60 FPS Scrcpy Donanım Yansıtma</span>
                  <span
                    className={`mono-metric text-[10px] px-1.5 py-0.5 rounded ${
                      scrcpyInstalled ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"
                    }`}
                  >
                    {scrcpyInstalled ? "HAZIR" : "OTO-İNDİR"}
                  </span>
                </div>
                <div className="text-[11px]" style={{ color: "var(--ink-3)" }}>
                  Sıfır gecikmeli H.264 penceresi açar; ilk kullanımda resmi Genymobile sürümünü indirir.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "weak_wifi", label: "720p Wi-Fi" },
                  { id: "smooth", label: "1080p Akıcı" },
                  { id: "quality", label: "4K Kalite" }
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void updateConfig({ scrcpyProfile: p.id })}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                    config.scrcpyProfile === p.id
                      ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-950"
                      : "hover:bg-zinc-500/15 opacity-70"
                  }`}
                >
                  {p.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => void handleLaunchScrcpy()}
                disabled={scrcpyBusy}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition disabled:opacity-50 cursor-pointer"
              >
                {scrcpyBusy ? "Hazırlanıyor..." : "Başlat"}
              </button>
            </div>
          </div>

          {downloadProgress && downloadProgress.taskId === "scrcpy" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] mono-metric">
                <span>{downloadProgress.label}</span>
                <span>%{downloadProgress.percent}</span>
              </div>
              <div className="h-1.5 rounded-full bg-zinc-500/20 overflow-hidden">
                <div className="h-full bg-orange-500 transition-all" style={{ width: `${downloadProgress.percent}%` }} />
              </div>
            </div>
          )}
        </div>

        {/* Text & URL Beam Bar */}
        <form onSubmit={(e) => void handleBeamSubmit(e)} className="deck-panel p-3 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <ExternalLink className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={beamInput}
            onChange={(e) => setBeamInput(e.target.value)}
            placeholder="TV'ye metin ışınla veya https:// bağlantı yapıştırıp anında aç..."
            className="deck-input flex-1 px-3.5 py-2 text-xs font-medium"
          />
          <button
            type="button"
            disabled={beamBusy}
            onClick={() => void handlePasteAndBeam()}
            title="Bilgisayar panosundaki metni/linki doğrudan TV'ye gönder"
            className="deck-module deck-module-interactive px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-emerald-500" />
            Panodan Gönder
          </button>
          <button
            type="submit"
            disabled={beamBusy || !beamInput.trim()}
            className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-45 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            IŞINLA
          </button>
        </form>

        {/* Programmable Smart Macro Sequences Deck */}
        <div className="deck-panel p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Workflow className="w-4 h-4 text-orange-500" />
              <span className="text-xs font-extrabold uppercase tracking-wider">Akıllı Kumanda Makroları</span>
            </div>
            <button
              type="button"
              onClick={() => setMacroCreatorOpen((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-zinc-500/15 hover:bg-zinc-500/25 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-emerald-500" />
              Yeni Makro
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
              className="deck-module p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newMacroName}
                  onChange={(e) => setNewMacroName(e.target.value)}
                  placeholder="Makro adı (ör. Akşam Maç Modu)"
                  className="deck-input px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={newMacroApp}
                  onChange={(e) => setNewMacroApp(e.target.value)}
                  placeholder="Açılacak paket (opsiyonel)"
                  className="deck-input px-2.5 py-1.5 text-xs mono-metric"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={newMacroVol}
                    onChange={(e) => setNewMacroVol(e.target.value)}
                    placeholder="Ses"
                    className="deck-input w-16 px-2 py-1.5 text-xs mono-metric"
                    title="Ses Seviyesi"
                  />
                  <label className="text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newMacroSweep}
                      onChange={(e) => setNewMacroSweep(e.target.checked)}
                    />
                    RAM Süpür
                  </label>
                  <button
                    type="submit"
                    className="ml-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Kaydet
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="flex flex-wrap gap-2">
            {(config.macros || []).map((mac) => (
              <div
                key={mac.id}
                className="deck-module deck-module-interactive px-3 py-2 rounded-xl flex items-center gap-2"
              >
                <button
                  type="button"
                  disabled={macroBusyId !== null}
                  onClick={async () => {
                    if (!connection.connected) return setConnectModalOpen(true);
                    setMacroBusyId(mac.id);
                    pulseIr();
                    try {
                      await window.mibox.runMacro(mac);
                      await refreshOverview();
                      notify("success", `"${mac.name}" makrosu tamamlandı`);
                    } catch (err) {
                      notify("error", err instanceof Error ? err.message : String(err));
                    } finally {
                      setMacroBusyId(null);
                    }
                  }}
                  className="flex items-center gap-1.5 text-xs font-extrabold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{macroBusyId === mac.id ? "Çalışıyor..." : mac.name}</span>
                  <span className="mono-metric text-[10px] opacity-60">({mac.steps.length} adım)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateConfig({
                      macros: (config.macros || []).filter((x) => x.id !== mac.id)
                    })
                  }
                  className="opacity-50 hover:opacity-100 hover:text-rose-500 cursor-pointer"
                  title="Makroyu Sil"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* RIGHT WING: Segmented Hardware Telemetry & Turbo Deck */}
      <section className="lg:col-span-3 space-y-4">
        <div className="deck-panel p-4 space-y-4">
          {/* Device Identity Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-orange-500 mono-metric">
                DONANIM TELEMETRİSİ
              </div>
              <h2 className="text-sm font-extrabold tracking-tight mt-0.5">
                {connection.connected
                  ? `${overview?.brand || connection.brand || "Android"} ${overview?.model || connection.model || "TV"}`
                  : "Çevrimdışı Güverte"}
              </h2>
              <div className="mono-metric text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                {overview
                  ? `Android ${overview.androidVersion} (SDK ${overview.sdk}) · ${overview.abi}`
                  : connection.adbAvailable
                    ? connection.adbVersion
                    : "ADB motoru aranıyor"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshOverview()}
              disabled={!connection.connected || overviewLoading}
              className="deck-module deck-module-interactive p-2 rounded-xl disabled:opacity-40 cursor-pointer"
              title="Telemetriyi Yenile"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? "animate-spin text-emerald-500" : ""}`} />
            </button>
          </div>

          {/* RAM LED Gauge */}
          <div className="deck-module p-3 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-emerald-500" />
                RAM Bellek
              </span>
              <span className="mono-metric font-bold text-[11px]">
                {overview ? `${overview.ramUsedMb}/${overview.ramTotalMb} MB (%${overview.ramPercent})` : "—"}
              </span>
            </div>
            <SegmentedLedBar percent={overview?.ramPercent ?? 0} tone="emerald" />
          </div>

          {/* NAND Storage LED Gauge */}
          <div className="deck-module p-3 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-orange-500" />
                Dahili NAND (/data)
              </span>
              <span className="mono-metric font-bold text-[11px]">
                {overview ? `${overview.storageFreeGb} GB BOŞ` : "—"}
              </span>
            </div>
            <SegmentedLedBar percent={overview?.storagePercent ?? 0} tone="orange" />
            {overview && (
              <div className="mono-metric text-[10px] pt-1" style={{ color: "var(--ink-3)" }}>
                Kullanılan: {overview.storageUsedGb} GB / Toplam: {overview.storageTotalGb} GB
              </div>
            )}
          </div>

          {/* SoC, Thermal & Network Readout */}
          <div className="grid grid-cols-2 gap-2">
            <div className="deck-module p-2.5">
              <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--ink-3)" }}>
                <Cpu className="w-3 h-3 text-emerald-500" />
                İşlemci / Isı
              </div>
              <div className="mono-metric text-xs font-extrabold mt-1 truncate">
                {overview ? `${overview.cpuCores} Çekirdek` : "—"}
              </div>
              <div className="mono-metric text-[11px] text-orange-400 font-semibold flex items-center gap-1 mt-0.5">
                <Flame className="w-3 h-3" />
                {overview?.temperatureC != null ? `${overview.temperatureC}°C` : "Sensör Yok"}
              </div>
            </div>

            <div className="deck-module p-2.5">
              <div className="text-[10px] font-bold uppercase flex items-center gap-1" style={{ color: "var(--ink-3)" }}>
                <Wifi className="w-3 h-3 text-emerald-500" />
                Ağ & DNS
              </div>
              <div className="mono-metric text-xs font-extrabold mt-1 truncate">
                {overview?.wifiSsid || overview?.ipAddress || "—"}
              </div>
              <div className="mono-metric text-[10px] text-emerald-500 font-semibold flex items-center gap-1 mt-0.5 truncate">
                <ShieldCheck className="w-3 h-3 shrink-0" />
                {overview?.privateDnsMode === "hostname"
                  ? overview.privateDnsHost
                  : overview?.privateDnsMode || "Standart DNS"}
              </div>
            </div>
          </div>

          {/* 3-Way Hardware Turbo Animation Switch */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-orange-500" />
                Arayüz Animasyon Hızı
              </span>
              <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                Şu an: {activeScale}x
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl" style={{ backgroundColor: "var(--field)" }}>
              {(
                [
                  { scale: "0", label: "0x TURBO" },
                  { scale: "0.5", label: "0.5x AKICI" },
                  { scale: "1", label: "1x STOK" }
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
                    onClick={() => void handleAnimScale(opt.scale)}
                    className={`py-1.5 rounded-lg text-[11px] font-extrabold mono-metric transition cursor-pointer ${
                      active
                        ? "bg-orange-500 text-white shadow"
                        : "hover:bg-zinc-500/15 opacity-75"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stay-Awake & Sleep Timeout Switch */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-500" />
                Ekran Uyku Zamanlayıcı
              </span>
              <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                {sleepState.stayAwake
                  ? "Uyanık"
                  : `${Math.round(sleepState.screenOffTimeoutMs / 60000)} dk`}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl" style={{ backgroundColor: "var(--field)" }}>
              {(
                [
                  { label: "15 dk", stay: false, ms: 900000 },
                  { label: "30 dk", stay: false, ms: 1800000 },
                  { label: "1 Saat", stay: false, ms: 3600000 },
                  { label: "UYANIK", stay: true, ms: 3600000 }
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
                    onClick={() => void handleSetSleepPreset(preset.stay, preset.ms, preset.label)}
                    className={`py-1.5 rounded-lg text-[10px] font-extrabold mono-metric transition cursor-pointer ${
                      active
                        ? "bg-emerald-600 text-white shadow"
                        : "hover:bg-zinc-500/15 opacity-75"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1-Tap Hardware Deck Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={deckBusy !== null}
              onClick={() => void handleRamSweep()}
              className="w-full deck-module deck-module-interactive p-2.5 rounded-xl flex items-center justify-between border border-emerald-500/30 cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                  <Zap className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-xs font-extrabold">RAM Turbo Süpürge</div>
                  <div className="text-[10px]" style={{ color: "var(--ink-3)" }}>
                    Arka plan uygulamalarını kapatıp belleği boşaltır
                  </div>
                </div>
              </div>
              <span className="mono-metric text-[10px] font-bold text-emerald-500">
                {deckBusy === "ramsweep" ? "..." : "BAŞLAT"}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={deckBusy !== null}
                onClick={() => void handleTrimCache()}
                className="deck-module deck-module-interactive p-2.5 rounded-xl text-left space-y-1 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-emerald-500" />
                <div className="text-xs font-bold">Önbellek Süpür</div>
                <div className="text-[10px]" style={{ color: "var(--ink-3)" }}>
                  pm trim-caches
                </div>
              </button>

              <button
                type="button"
                disabled={deckBusy !== null}
                onClick={() => void handleQuickSnapshot()}
                className="deck-module deck-module-interactive p-2.5 rounded-xl text-left space-y-1 cursor-pointer"
              >
                <Archive className="w-4 h-4 text-orange-500" />
                <div className="text-xs font-bold">Durum Yedeği</div>
                <div className="text-[10px]" style={{ color: "var(--ink-3)" }}>
                  Anlık Snapshot
                </div>
              </button>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setRebootMenu((v) => !v)}
                className="w-full deck-module deck-module-interactive px-3 py-2.5 rounded-xl flex items-center justify-between text-xs font-bold text-rose-500 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Power className="w-4 h-4" />
                  Cihazı Yeniden Başlat
                </span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {rebootMenu && (
                <div className="mt-1.5 deck-panel p-1.5 space-y-1 border border-rose-500/30">
                  <button
                    type="button"
                    onClick={() => void handleReboot("normal")}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-zinc-500/15 cursor-pointer"
                  >
                    Normal Yeniden Başlat
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReboot("recovery")}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                  >
                    Recovery Kurtarma Modu
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReboot("bootloader")}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    Fastboot / Bootloader Modu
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
