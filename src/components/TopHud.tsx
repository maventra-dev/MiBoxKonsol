// src/components/TopHud.tsx — Industrial Minimalist Top Telemetry HUD & Device Capsule
import React, { useEffect, useState } from "react";
import { Activity, Command, Minus, Moon, Radio, Square, Sun, X, Zap } from "lucide-react";
import { useApp } from "../context/AppContext";

export const TopHud: React.FC = () => {
  const {
    connection,
    overview,
    config,
    updateConfig,
    setConnectModalOpen,
    setPaletteOpen,
    logDrawerOpen,
    setLogDrawerOpen,
    logs
  } = useApp();

  const [rttMs, setRttMs] = useState<number | null>(null);

  useEffect(() => {
    if (!connection.connected) {
      setRttMs(null);
      return;
    }
    let cancelled = false;
    const measure = () => {
      void window.mibox
        ?.pingTv()
        .then((res) => {
          if (!cancelled) setRttMs(res.adbRttMs);
        })
        .catch(() => undefined);
    };
    measure();
    const timer = window.setInterval(measure, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connection.connected]);

  return (
    <header
      data-tauri-drag-region
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest(".app-no-drag, button, input")) return;
        if (e.buttons === 1) void window.mibox?.startWindowDrag();
      }}
      className="app-drag h-12 px-4 flex items-center justify-between border-b shrink-0 z-30"
      style={{ backgroundColor: "var(--panel)", borderColor: "var(--line)", backdropFilter: "blur(16px)" }}
    >
      {/* Left: Geometric Industrial Brand + Live Telemetry Ticker */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center font-black text-xs tracking-tighter"
            style={{ backgroundColor: "var(--ember)", color: "#ffffff" }}
          >
            MK
          </div>
          <div className="leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm tracking-tight uppercase">MIBOX</span>
              <span className="mono-metric text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-500">
                DECK 3.0 · TAURI
              </span>
            </div>
          </div>
        </div>

        {/* Live Telemetry Micro-Ticker when connected */}
        {connection.connected && overview && (
          <div
            className="hidden xl:flex items-center gap-3 pl-3 border-l mono-metric text-[11px]"
            style={{ borderColor: "var(--line)", color: "var(--ink-2)" }}
          >
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              RAM <strong style={{ color: "var(--ink)" }}>{overview.ramPercent}%</strong>
            </span>
            <span>·</span>
            <span>
              NAND <strong style={{ color: "var(--ink)" }}>{overview.storageFreeGb}G BOŞ</strong>
            </span>
            <span>·</span>
            <span>
              {overview.resolution} <strong style={{ color: "var(--ink)" }}>{overview.refreshRate}</strong>
            </span>
            {overview.temperatureC != null && (
              <>
                <span>·</span>
                <span className="text-orange-400 font-semibold">{overview.temperatureC}°C</span>
              </>
            )}
            {rttMs != null && (
              <>
                <span>·</span>
                <span className="flex items-center gap-0.5 text-emerald-500 font-semibold" title="Canlı ADB Gecikmesi">
                  <Zap className="w-3 h-3" />
                  {rttMs}ms
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Center: Magnetic Device Connection Capsule */}
      <div className="app-no-drag flex items-center gap-2">
        <button
          type="button"
          onClick={() => setConnectModalOpen(true)}
          className={`group flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
            connection.connected
              ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-500 hover:bg-emerald-500/20"
              : "bg-orange-500/12 border-orange-500/35 text-orange-500 hover:bg-orange-500/20"
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${connection.connected ? "animate-pulse" : ""}`} />
          <span className="mono-metric">
            {connection.connected
              ? `${connection.model || "TV"} // ${connection.target}`
              : "CİHAZ BAĞLA · RADAR"}
          </span>
          <span
            className="text-[10px] px-1.5 py-0.2 rounded-full uppercase tracking-wider"
            style={{ backgroundColor: "var(--line)" }}
          >
            {connection.connected ? "ONLINE" : "BAĞLAN"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title="Komut Başlatıcı (Ctrl+K)"
          className="deck-module deck-module-interactive px-2.5 py-1.5 text-xs flex items-center gap-1.5 cursor-pointer"
          style={{ color: "var(--ink-2)" }}
        >
          <Command className="w-3.5 h-3.5 text-orange-500" />
          <span className="mono-metric text-[11px] hidden sm:inline">Ctrl+K</span>
        </button>
      </div>

      {/* Right: System HUD Controls & Window Buttons */}
      <div className="app-no-drag flex items-center gap-1">
        <button
          type="button"
          onClick={() => setLogDrawerOpen(!logDrawerOpen)}
          title="ADB Komut Akışı (Ctrl+J)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
            logDrawerOpen ? "bg-orange-500 text-white" : "hover:bg-zinc-500/15"
          }`}
          style={!logDrawerOpen ? { color: "var(--ink-2)" } : undefined}
        >
          <Activity className="w-3.5 h-3.5" />
          <span className="mono-metric text-[11px]">{logs.length}</span>
        </button>

        <button
          type="button"
          onClick={() => void updateConfig({ darkMode: !config.darkMode })}
          title={config.darkMode ? "Seramik Açık Tema" : "Karbon Koyu Tema"}
          className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition cursor-pointer"
          style={{ color: "var(--ink-2)" }}
        >
          {config.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="w-px h-4 mx-1" style={{ backgroundColor: "var(--line-strong)" }} />

        <button
          type="button"
          onClick={() => void window.mibox?.minimizeWindow()}
          className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition cursor-pointer"
          style={{ color: "var(--ink-2)" }}
          title="Küçült"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => void window.mibox?.toggleMaximizeWindow()}
          className="p-1.5 rounded-lg hover:bg-zinc-500/15 transition cursor-pointer"
          style={{ color: "var(--ink-2)" }}
          title="Tam Ekran"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.mibox?.closeWindow()}
          className="p-1.5 rounded-lg hover:bg-rose-600 hover:text-white transition cursor-pointer"
          style={{ color: "var(--ink-2)" }}
          title="Kapat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
