// src/components/TopHud.tsx — Sade üst çubuk: marka, bağlantı, telemetri, pencere
import React, { useEffect, useState } from "react";
import { Command, Minus, Moon, Radio, Search, Square, Sun, X } from "lucide-react";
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

  const meta = [
    overview ? `RAM ${overview.ramPercent}%` : null,
    overview ? `${overview.storageFreeGb} GB boş` : null,
    overview ? overview.resolution : null,
    overview?.temperatureC != null ? `${overview.temperatureC}°C` : null,
    rttMs != null ? `${rttMs} ms` : null
  ].filter(Boolean) as string[];

  return (
    <header
      data-tauri-drag-region
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest(".app-no-drag, button, input")) return;
        if (e.buttons === 1) void window.mibox?.startWindowDrag();
      }}
      className="app-drag h-12 px-4 flex items-center justify-between gap-4 shrink-0 z-30"
      style={{ borderBottom: "1px solid var(--line)", backgroundColor: "var(--canvas)" }}
    >
      {/* Marka */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="w-6 h-6 rounded-md flex items-center justify-center font-bold text-[10px] tracking-tight shrink-0"
          style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
        >
          MK
        </div>
        <span className="text-[13px] font-semibold tracking-tight">MiBox Konsol</span>
        <span className="mono-metric text-[10px] hidden md:inline" style={{ color: "var(--ink-3)" }}>
          v3.0
        </span>
      </div>

      {/* Bağlantı + palet */}
      <div className="app-no-drag flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setConnectModalOpen(true)}
          className="flex items-center gap-2 h-8 pl-2.5 pr-3 rounded-full text-[11.5px] font-medium transition cursor-pointer"
          style={{
            backgroundColor: connection.connected ? "var(--ok-soft)" : "var(--module)",
            color: connection.connected ? "var(--ok)" : "var(--ink-2)"
          }}
        >
          <span className="dot" data-tone={connection.connected ? "ok" : undefined} data-live={connection.connected ? "true" : undefined} />
          <span className="mono-metric truncate max-w-[220px]">
            {connection.connected ? connection.model || "TV" : "Cihaz bağla"}
          </span>
          {connection.connected && connection.target && (
            <span className="mono-metric opacity-60 hidden lg:inline">{connection.target}</span>
          )}
          <Radio className="w-3 h-3 opacity-50" />
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title="Komut paleti (Ctrl+K)"
          className="btn btn-tile h-8 px-2.5"
        >
          <Command className="w-3.5 h-3.5" />
          <span className="mono-metric text-[10.5px] hidden sm:inline opacity-70">Ctrl K</span>
        </button>
      </div>

      {/* Telemetri + pencere */}
      <div className="app-no-drag flex items-center gap-1">
        {meta.length > 0 && (
          <div className="hidden xl:flex items-center gap-3 mr-2 mono-metric text-[10.5px]" style={{ color: "var(--ink-3)" }}>
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setLogDrawerOpen(!logDrawerOpen)}
          title="ADB akışı (Ctrl+J)"
          className="btn h-8 px-2"
          style={logDrawerOpen ? { color: "var(--accent)" } : undefined}
        >
          <Search className="w-3.5 h-3.5" />
          <span className="mono-metric text-[10.5px]">{logs.length}</span>
        </button>

        <button
          type="button"
          onClick={() => void updateConfig({ darkMode: !config.darkMode })}
          title={config.darkMode ? "Açık tema" : "Koyu tema"}
          className="btn h-8 w-8 px-0"
        >
          {config.darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <div className="w-px h-4 mx-1" style={{ backgroundColor: "var(--line)" }} />

        <button
          type="button"
          onClick={() => void window.mibox?.minimizeWindow()}
          className="btn h-8 w-8 px-0"
          title="Küçült"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.mibox?.toggleMaximizeWindow()}
          className="btn h-8 w-8 px-0"
          title="Tam ekran"
        >
          <Square className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => void window.mibox?.closeWindow()}
          className="btn btn-danger h-8 w-8 px-0"
          title="Kapat"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
