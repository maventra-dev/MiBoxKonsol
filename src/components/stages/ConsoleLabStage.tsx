// src/components/stages/ConsoleLabStage.tsx — Split Hacker Console (Logcat + Shell), Display/AppOps Lab & Shield Vault
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ClipboardCopy,
  Cpu,
  History,
  Lock,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Square,
  Terminal,
  Trash2,
  X,
  Zap
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import type { BackgroundAppEntry, HistoryRecord, RunningProcessEntry } from "../../types/ipc";

type LabMode = "terminal" | "processes" | "display" | "shield";

const SHELL_MACROS = [
  { label: "getprop Özeti", cmd: "getprop | grep -E 'model|version|abi|hardware'" },
  { label: "RAM Dökümü", cmd: "cat /proc/meminfo | head -n 12" },
  { label: "Disk Alanı", cmd: "df -h /data" },
  { label: "Ekran Boyutu", cmd: "wm size && wm density" },
  { label: "Kullanıcı Paketleri", cmd: "pm list packages -3" },
  { label: "Ağ Arayüzleri", cmd: "ip -4 addr show wlan0" }
];

export const ConsoleLabStage: React.FC = () => {
  const {
    connection,
    overview,
    refreshOverview,
    config,
    updateConfig,
    setConnectModalOpen,
    notify
  } = useApp();

  const [mode, setMode] = useState<LabMode>("terminal");

  // 1. Live Logcat + ADB Shell State
  const [logcatRunning, setLogcatRunning] = useState(false);
  const [logcatLines, setLogcatLines] = useState<string[]>([]);
  const [logcatFilter, setLogcatFilter] = useState("");
  const [logcatSeverity, setLogcatSeverity] = useState<"ALL" | "E" | "W" | "I">("ALL");
  const logcatBoxRef = useRef<HTMLDivElement | null>(null);

  const [shellInput, setShellInput] = useState("");
  const [shellBusy, setShellBusy] = useState(false);
  const [shellHistory, setShellHistory] = useState<Array<{ cmd: string; out: string; code: number }>>([]);

  // 2. Display Calibration & Background AppOps State
  const [customRes, setCustomRes] = useState("");
  const [customDpi, setCustomDpi] = useState("");
  const [overscan, setOverscan] = useState({ l: 0, t: 0, r: 0, b: 0 });
  const [bgApps, setBgApps] = useState<BackgroundAppEntry[]>([]);
  const [bgLoading, setBgLoading] = useState(false);

  // 3. Shield & Audit History State
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [newProtectedPkg, setNewProtectedPkg] = useState("");
  const [diagReport, setDiagReport] = useState("");

  // 4. Live RAM & Process Radar State
  const [processes, setProcesses] = useState<RunningProcessEntry[]>([]);
  const [procLoading, setProcLoading] = useState(false);

  useEffect(() => {
    const unsub = window.mibox.onLogcatLines((incoming) => {
      setLogcatLines((prev) => [...prev.slice(-500), ...incoming]);
    });
    return () => {
      unsub();
      void window.mibox.stopLogcat().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!connection.connected && logcatRunning) {
      setLogcatRunning(false);
    }
  }, [connection.connected, logcatRunning]);

  useEffect(() => {
    if (logcatRunning && logcatBoxRef.current) {
      logcatBoxRef.current.scrollTop = logcatBoxRef.current.scrollHeight;
    }
  }, [logcatLines, logcatRunning]);

  const loadBgApps = useCallback(async () => {
    if (!connection.connected) return;
    setBgLoading(true);
    try {
      const list = await window.mibox.listBackgroundApps();
      setBgApps(list);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBgLoading(false);
    }
  }, [connection.connected, notify]);

  const loadShieldData = useCallback(async () => {
    try {
      const [h, diag] = await Promise.all([
        window.mibox.getHistory(),
        window.mibox.getDiagnosticsSummary(true)
      ]);
      setHistory(h);
      setDiagReport(diag);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  }, [notify]);

  const loadProcesses = useCallback(async () => {
    if (!connection.connected) return;
    setProcLoading(true);
    try {
      const list = await window.mibox.listProcesses();
      setProcesses(list);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setProcLoading(false);
    }
  }, [connection.connected, notify]);

  useEffect(() => {
    if (mode === "processes" && connection.connected) void loadProcesses();
    if (mode === "display" && connection.connected) void loadBgApps();
    if (mode === "shield") void loadShieldData();
  }, [mode, connection.connected, loadProcesses, loadBgApps, loadShieldData]);

  const toggleLogcat = async () => {
    if (!connection.connected) return setConnectModalOpen(true);
    try {
      if (logcatRunning) {
        await window.mibox.stopLogcat();
        setLogcatRunning(false);
      } else {
        await window.mibox.startLogcat();
        setLogcatRunning(true);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const executeShell = async (cmdToRun: string) => {
    const trimmed = cmdToRun.trim();
    if (!trimmed) return;
    if (!connection.connected) return setConnectModalOpen(true);
    setShellBusy(true);
    try {
      const res = await window.mibox.runShellCommand(trimmed);
      const combined = [res.stdout, res.stderr].filter(Boolean).join("\n").trim() || "(çıktı yok)";
      setShellHistory((prev) => [...prev.slice(-25), { cmd: trimmed, out: combined, code: res.code }]);
      setShellInput("");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setShellBusy(false);
    }
  };

  const visibleLogcat = useMemo(() => {
    const q = logcatFilter.trim().toLowerCase();
    return logcatLines.filter((line) => {
      if (logcatSeverity !== "ALL" && !line.includes(` ${logcatSeverity}/`) && !line.includes(` ${logcatSeverity} `)) {
        return false;
      }
      if (!q) return true;
      return line.toLowerCase().includes(q);
    });
  }, [logcatLines, logcatFilter, logcatSeverity]);

  const handleUndoRecord = async (rec: HistoryRecord) => {
    if (!connection.connected || !rec.pkg || !rec.undoAction) return setConnectModalOpen(true);
    try {
      if (rec.undoAction === "enable") await window.mibox.setPackageEnabled(rec.pkg, true);
      else if (rec.undoAction === "disable") await window.mibox.setPackageEnabled(rec.pkg, false);
      else if (rec.undoAction === "restore") await window.mibox.restorePackage(rec.pkg);
      await loadShieldData();
      notify("success", `${rec.pkg} için işlem geri alındı`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-5">
      {/* Top 3-Way Hardware Segment Header */}
      <div className="deck-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl" style={{ backgroundColor: "var(--field)" }}>
          {(
            [
              { id: "terminal", label: "Canlı Logcat & ADB Kabuğu", icon: <Terminal className="w-3.5 h-3.5" /> },
              { id: "processes", label: "Canlı RAM & Süreç Radarı", icon: <Zap className="w-3.5 h-3.5" /> },
              { id: "display", label: "Ekran & Arka Plan Kalibrasyonu", icon: <Monitor className="w-3.5 h-3.5" /> },
              { id: "shield", label: "Koruma Kalkanı & İşlem Geçmişi", icon: <Shield className="w-3.5 h-3.5" /> }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold flex items-center gap-2 transition cursor-pointer ${
                mode === tab.id ? "bg-orange-500 text-white shadow" : "hover:bg-zinc-500/15 opacity-75"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* SUB-MODE 1: SPLIT HACKER CONSOLE (LOGCAT + INTERACTIVE SHELL) */}
      {mode === "terminal" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Live Logcat Stream Pane */}
          <section className="lg:col-span-6 deck-panel p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${logcatRunning ? "bg-emerald-500 animate-ping" : "bg-zinc-500"}`} />
                <h2 className="text-xs font-extrabold uppercase tracking-wider">Canlı Logcat Akışı</h2>
              </div>

              <div className="flex items-center gap-1.5">
                {(["ALL", "E", "W", "I"] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setLogcatSeverity(sev)}
                    className={`mono-metric px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                      logcatSeverity === sev ? "bg-orange-500 text-white" : "deck-module opacity-70"
                    }`}
                  >
                    {sev}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void toggleLogcat()}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer ${
                    logcatRunning ? "bg-amber-500 text-zinc-950" : "bg-emerald-600 text-white"
                  }`}
                >
                  {logcatRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {logcatRunning ? "Duraklat" : "Başlat"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setLogcatLines([]);
                    if (connection.connected) await window.mibox.clearLogcat().catch(() => undefined);
                  }}
                  className="deck-module deck-module-interactive p-1.5 rounded-xl cursor-pointer"
                  title="Logcat Tamponunu Temizle"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                </button>
              </div>
            </div>

            <input
              type="text"
              value={logcatFilter}
              onChange={(e) => setLogcatFilter(e.target.value)}
              placeholder="Paket etiketi, hata kodu veya anahtar kelime filtrele..."
              className="deck-input px-3 py-1.5 text-xs mono-metric"
            />

            <div
              ref={logcatBoxRef}
              className="h-[390px] rounded-xl bg-zinc-950 border border-white/10 p-3 overflow-y-auto mono-metric text-[11px] space-y-0.5 text-zinc-300"
            >
              {visibleLogcat.length === 0 ? (
                <div className="text-zinc-500 py-14 text-center">
                  Gerçek zamanlı Android sistem günlüklerini izlemek için "Başlat" düğmesine basın.
                </div>
              ) : (
                visibleLogcat.map((ln, idx) => (
                  <div
                    key={idx}
                    className={`whitespace-pre-wrap break-all leading-relaxed ${
                      ln.includes(" E/") || ln.includes(" E ")
                        ? "text-rose-400"
                        : ln.includes(" W/") || ln.includes(" W ")
                          ? "text-amber-300"
                          : "text-zinc-300"
                    }`}
                  >
                    {ln}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Interactive ADB Shell Pane */}
          <section className="lg:col-span-6 deck-panel p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-orange-500" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider">Etkileşimli ADB Shell</h2>
              </div>
              <button
                type="button"
                onClick={() => setShellHistory([])}
                className="text-[11px] font-bold opacity-70 hover:opacity-100 cursor-pointer"
              >
                Ekranı Temizle
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SHELL_MACROS.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => void executeShell(m.cmd)}
                  className="deck-module deck-module-interactive px-2.5 py-1 rounded-lg text-[11px] font-bold text-emerald-500 cursor-pointer"
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="h-[345px] rounded-xl bg-zinc-950 border border-white/10 p-3 overflow-y-auto mono-metric text-[11px] space-y-3 text-zinc-200">
              {shellHistory.length === 0 ? (
                <div className="text-zinc-500 py-14 text-center">
                  Üstteki hazır teşhis makrolarına tıklayın veya aşağıdan doğrudan kabuk komutu gönderin.
                </div>
              ) : (
                shellHistory.map((item, i) => (
                  <div key={i} className="space-y-1">
                    <div className="text-orange-400 font-bold flex items-center justify-between">
                      <span>mibox:/ $ {item.cmd}</span>
                      <span className="text-[10px] text-zinc-500">exit={item.code}</span>
                    </div>
                    <pre className="whitespace-pre-wrap break-words text-emerald-300/90 pl-2 border-l border-emerald-500/30">
                      {item.out}
                    </pre>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeShell(shellInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={shellInput}
                onChange={(e) => setShellInput(e.target.value)}
                placeholder="ör. dumpsys window | grep mCurrentFocus"
                className="deck-input flex-1 px-3 py-2 text-xs mono-metric"
              />
              <button
                type="submit"
                disabled={shellBusy || !shellInput.trim()}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Çalıştır
              </button>
            </form>
          </section>
        </div>
      )}

      {/* SUB-MODE 1.5: LIVE RAM & PROCESS RADAR (TASK MANAGER) */}
      {mode === "processes" && (
        <div className="deck-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-500" />
                Canlı Bellek (RSS) & Çalışan Süreç Radarı
              </h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--ink-2)" }}>
                TV belleğinde o an çalışan uygulama süreçlerini bellek tüketimine göre sıralar; tek tıkla arka planı süpürün.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!connection.connected || procLoading}
                onClick={async () => {
                  setProcLoading(true);
                  try {
                    const res = await window.mibox.sweepRam();
                    await refreshOverview();
                    await loadProcesses();
                    notify(
                      "success",
                      `${res.stoppedCount} arka plan uygulaması kapatıldı (+${res.freedMb} MB RAM açıldı)`
                    );
                  } catch (err) {
                    notify("error", err instanceof Error ? err.message : String(err));
                  } finally {
                    setProcLoading(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                Tüm Arka Planı Süpür
              </button>

              <button
                type="button"
                disabled={!connection.connected || procLoading}
                onClick={() => void loadProcesses()}
                className="deck-module deck-module-interactive p-2 rounded-xl cursor-pointer"
                title="Süreç Listesini Yenile"
              >
                <RefreshCw className={`w-4 h-4 ${procLoading ? "animate-spin text-emerald-500" : ""}`} />
              </button>
            </div>
          </div>

          {!connection.connected ? (
            <div className="deck-module p-10 text-center space-y-3">
              <div className="text-xs font-bold">Canlı görev yöneticisini görmek için Mi Box'a bağlanın.</div>
              <button
                type="button"
                onClick={() => setConnectModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
              >
                Cihaz Bağla
              </button>
            </div>
          ) : processes.length === 0 ? (
            <div className="deck-module p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
              {procLoading ? "Canlı süreç tablosu okunuyor..." : "Aktif paket süreci bulunamadı."}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {processes.map((proc) => (
                <div key={`${proc.pid}-${proc.pkg}`} className="deck-module p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold truncate">{proc.name}</span>
                      <span
                        className={`mono-metric text-[10px] px-1.5 py-0.2 rounded font-bold shrink-0 ${
                          proc.rssMb >= 180
                            ? "bg-rose-500/20 text-rose-400"
                            : proc.rssMb >= 90
                              ? "bg-orange-500/20 text-orange-400"
                              : "bg-emerald-500/15 text-emerald-500"
                        }`}
                      >
                        {proc.rssMb} MB
                      </span>
                    </div>
                    <div className="mono-metric text-[10px] truncate" style={{ color: "var(--ink-3)" }}>
                      PID {proc.pid} · {proc.pkg}
                    </div>
                  </div>

                  {!proc.isProtected && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await window.mibox.forceStopApp(proc.pkg);
                          await loadProcesses();
                          await refreshOverview();
                          notify("info", `${proc.name} durduruldu`);
                        } catch (err) {
                          notify("error", err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      Kapat
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-MODE 2: DISPLAY GEOMETRY & BACKGROUND APPOPS RAM BLOCKER */}
      {mode === "display" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Resolution, DPI & Overscan Calibrator */}
          <section className="lg:col-span-5 deck-panel p-4 space-y-4">
            <div>
              <h2 className="text-sm font-extrabold flex items-center gap-2">
                <Monitor className="w-4 h-4 text-orange-500" />
                Çözünürlük, DPI & Overscan Kalibrasyonu
              </h2>
              <p className="text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                Mevcut: {overview?.resolution || "—"} · Yoğunluk: {overview?.density || "—"} dpi
              </p>
            </div>

            {/* Resolution Presets */}
            <div className="space-y-2">
              <div className="text-xs font-bold">Çözünürlük (wm size)</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: "720p Hız", val: "1280x720" },
                  { label: "1080p FHD", val: "1920x1080" },
                  { label: "4K UHD", val: "3840x2160" },
                  { label: "Sıfırla", val: "reset" }
                ].map((r) => (
                  <button
                    key={r.val}
                    type="button"
                    onClick={async () => {
                      if (!connection.connected) return setConnectModalOpen(true);
                      await window.mibox.setDisplaySize(r.val);
                      await refreshOverview();
                      notify("success", `Çözünürlük: ${r.label}`);
                    }}
                    className="deck-module deck-module-interactive py-2 text-[11px] font-extrabold cursor-pointer"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customRes}
                  onChange={(e) => setCustomRes(e.target.value)}
                  placeholder="Özel (ör. 2560x1440)"
                  className="deck-input flex-1 px-3 py-1.5 text-xs mono-metric"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!customRes.trim()) return;
                    await window.mibox.setDisplaySize(customRes.trim());
                    await refreshOverview();
                    notify("success", "Özel çözünürlük uygulandı");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  Ayarla
                </button>
              </div>
            </div>

            {/* Density Presets */}
            <div className="space-y-2">
              <div className="text-xs font-bold">Piksel Yoğunluğu / Ölçek (wm density)</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: "240 Geniş", val: "240" },
                  { label: "320 Standart", val: "320" },
                  { label: "480 Büyük", val: "480" },
                  { label: "Sıfırla", val: "reset" }
                ].map((d) => (
                  <button
                    key={d.val}
                    type="button"
                    onClick={async () => {
                      if (!connection.connected) return setConnectModalOpen(true);
                      await window.mibox.setDisplayDensity(d.val);
                      await refreshOverview();
                      notify("success", `DPI: ${d.label}`);
                    }}
                    className="deck-module deck-module-interactive py-2 text-[11px] font-extrabold cursor-pointer"
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customDpi}
                  onChange={(e) => setCustomDpi(e.target.value)}
                  placeholder="Özel DPI (120 - 640)"
                  className="deck-input flex-1 px-3 py-1.5 text-xs mono-metric"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!customDpi.trim()) return;
                    await window.mibox.setDisplayDensity(customDpi.trim());
                    await refreshOverview();
                    notify("success", "Özel DPI uygulandı");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  Ayarla
                </button>
              </div>
            </div>

            {/* 4-Edge Overscan */}
            <div className="space-y-2 pt-1 border-t" style={{ borderColor: "var(--line)" }}>
              <div className="text-xs font-bold">Kenar Taşması Kalibrasyonu (wm overscan)</div>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { key: "l", label: "Sol" },
                    { key: "t", label: "Üst" },
                    { key: "r", label: "Sağ" },
                    { key: "b", label: "Alt" }
                  ] as const
                ).map((edge) => (
                  <div key={edge.key}>
                    <label className="text-[10px] font-bold block mb-1" style={{ color: "var(--ink-3)" }}>
                      {edge.label}
                    </label>
                    <input
                      type="number"
                      value={overscan[edge.key]}
                      onChange={(e) => setOverscan((prev) => ({ ...prev, [edge.key]: Number(e.target.value) }))}
                      className="deck-input w-full px-2 py-1.5 text-xs mono-metric"
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!connection.connected) return setConnectModalOpen(true);
                    await window.mibox.setOverscan(overscan.l, overscan.t, overscan.r, overscan.b);
                    notify("success", "Overscan kenar boşlukları güncellendi");
                  }}
                  className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
                >
                  Overscan Uygula
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setOverscan({ l: 0, t: 0, r: 0, b: 0 });
                    if (connection.connected) await window.mibox.setOverscan(0, 0, 0, 0);
                    notify("info", "Overscan sıfırlandı");
                  }}
                  className="deck-module deck-module-interactive px-3 py-2 text-xs font-bold cursor-pointer"
                >
                  0,0,0,0
                </button>
              </div>
            </div>
          </section>

          {/* Right: Background RUN_IN_BACKGROUND AppOps Controller */}
          <section className="lg:col-span-7 deck-panel p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-emerald-500" />
                  Arka Plan RAM Kısıtlayıcı (AppOps)
                </h2>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                  Uygulamayı silmeden arka planda RAM tüketmesini engeller (RUN_IN_BACKGROUND).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadBgApps()}
                disabled={!connection.connected || bgLoading}
                className="deck-module deck-module-interactive p-2 rounded-xl cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${bgLoading ? "animate-spin text-emerald-500" : ""}`} />
              </button>
            </div>

            {!connection.connected ? (
              <div className="deck-module p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                Arka plan izinlerini yönetmek için TV'ye bağlanın.
              </div>
            ) : bgApps.length === 0 ? (
              <div className="deck-module p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                {bgLoading ? "Uygulama AppOps izinleri taranıyor..." : "Kullanıcı uygulaması bulunamadı."}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[450px] overflow-y-auto pr-1">
                {bgApps.map((app) => {
                  const restricted = app.runInBackground === "ignore";
                  return (
                    <div key={app.pkg} className="deck-module p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold truncate">{app.name}</div>
                        <div className="mono-metric text-[10px] truncate" style={{ color: "var(--ink-3)" }}>
                          {app.pkg}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await window.mibox.setBackgroundApp(app.pkg, restricted);
                          await loadBgApps();
                          notify(
                            "success",
                            `${app.name}: ${restricted ? "Arka plan serbest" : "Arka plan kısıtlandı"}`
                          );
                        }}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer ${
                          restricted
                            ? "bg-orange-500/20 text-orange-500 border border-orange-500/35"
                            : "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                        }`}
                      >
                        {restricted ? "Kısıtlı (RAM Koruma)" : "Serbest"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-MODE 3: SHIELD LOCKLIST, UNDOABLE AUDIT HISTORY & DIAGNOSTICS */}
      {mode === "shield" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Undoable Audit History */}
          <section className="lg:col-span-7 deck-panel p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-orange-500" />
                <h2 className="text-sm font-extrabold">Geri Alınabilir İşlem Geçmişi</h2>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await window.mibox.clearHistory();
                    setHistory([]);
                  }}
                  className="text-xs font-bold text-rose-500 hover:underline cursor-pointer"
                >
                  Geçmişi Temizle
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="deck-module p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                Henüz kaydedilmiş bir paket veya sistem işlemi bulunmuyor.
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {history.map((rec) => (
                  <div key={rec.id} className="deck-module p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${rec.ok ? "bg-emerald-500" : "bg-rose-500"}`}
                        />
                        <span className="text-xs font-extrabold">{rec.action}</span>
                        <span className="mono-metric text-[10px]" style={{ color: "var(--ink-3)" }}>
                          {new Date(rec.ts).toLocaleString("tr-TR")}
                        </span>
                      </div>
                      <div className="mono-metric text-[11px] truncate mt-0.5" style={{ color: "var(--ink-2)" }}>
                        {rec.detail}
                      </div>
                    </div>

                    {rec.undoAction && rec.pkg && (
                      <button
                        type="button"
                        onClick={() => void handleUndoRecord(rec)}
                        className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-500 border border-orange-500/35 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Geri Al
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Right: Protected Locklist + App Preferences + Masked Diagnostics */}
          <section className="lg:col-span-5 space-y-4">
            <div className="deck-panel p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-rose-500" />
                <h3 className="text-sm font-extrabold">Korumalı Paket Kilit Listesi</h3>
              </div>
              <p className="text-[11px]" style={{ color: "var(--ink-3)" }}>
                Bu listedeki paketler toplu işlemlerde ve kartuşlarda asla kaldırılamaz veya devre dışı bırakılamaz.
              </p>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const pkg = newProtectedPkg.trim();
                  if (!pkg) return;
                  if (!config.protectedPackages.includes(pkg)) {
                    await updateConfig({ protectedPackages: [...config.protectedPackages, pkg] });
                  }
                  setNewProtectedPkg("");
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newProtectedPkg}
                  onChange={(e) => setNewProtectedPkg(e.target.value)}
                  placeholder="com.kritik.paket"
                  className="deck-input flex-1 px-3 py-1.5 text-xs mono-metric"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Kilitle
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {config.protectedPackages.map((pkg) => (
                  <span
                    key={pkg}
                    className="mono-metric text-[10px] px-2 py-1 rounded-lg bg-rose-500/12 text-rose-400 border border-rose-500/25 flex items-center gap-1.5"
                  >
                    {pkg}
                    <button
                      type="button"
                      onClick={() =>
                        void updateConfig({
                          protectedPackages: config.protectedPackages.filter((x) => x !== pkg)
                        })
                      }
                      className="hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="deck-panel p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold">Anonimleştirilmiş Tanılama Özeti</span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(diagReport);
                    notify("success", "Maskelenmiş tanılama raporu panoya kopyalandı");
                  }}
                  className="px-2.5 py-1 rounded-lg bg-orange-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ClipboardCopy className="w-3 h-3" />
                  Kopyala
                </button>
              </div>
              <pre className="deck-module p-3 text-[10px] mono-metric overflow-x-auto max-h-40 whitespace-pre-wrap">
                {diagReport || "Tanılama verisi hazırlanıyor..."}
              </pre>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
