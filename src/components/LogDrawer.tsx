// src/components/LogDrawer.tsx — Floating Right Telemetry Stream HUD
import React, { useState } from "react";
import { Copy, FolderOpen, Trash2, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { LogLevel } from "../types/ipc";

const BADGE: Record<LogLevel, string> = {
  INFO: "bg-emerald-500/15 text-emerald-500",
  ADB: "bg-orange-500/15 text-orange-500",
  WARN: "bg-amber-500/20 text-amber-500",
  ERROR: "bg-rose-500/20 text-rose-500"
};

export const LogDrawer: React.FC = () => {
  const { logs, clearLogs, logDrawerOpen, setLogDrawerOpen, notify } = useApp();
  const [filter, setFilter] = useState<LogLevel | "ALL">("ALL");

  if (!logDrawerOpen) return null;

  const list = filter === "ALL" ? logs : logs.filter((l) => l.level === filter);

  return (
    <aside className="fixed top-14 bottom-20 right-4 w-full max-w-md z-40 deck-panel shadow-2xl flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: "var(--line)" }}>
        <div>
          <div className="mono-metric text-[10px] font-bold text-orange-500 uppercase">TELEMETRY STREAM</div>
          <h3 className="text-sm font-extrabold">ADB İşlem Akışı</h3>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={async () => {
              const txt = list.map((l) => `[${l.ts}] [${l.level}] ${l.message}`).join("\n");
              await navigator.clipboard.writeText(txt);
              notify("success", "Maskeli günlük panoya kopyalandı");
            }}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 cursor-pointer"
            title="Kopyala"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void window.mibox.openStorageFolder("logs")}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 cursor-pointer"
            title="Log Klasörü"
          >
            <FolderOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void clearLogs()}
            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
            title="Temizle"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setLogDrawerOpen(false)}
            className="p-1.5 rounded-lg hover:bg-zinc-500/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="px-3 py-2 border-b flex gap-1" style={{ borderColor: "var(--line)" }}>
        {(["ALL", "INFO", "ADB", "WARN", "ERROR"] as const).map((lv) => (
          <button
            key={lv}
            type="button"
            onClick={() => setFilter(lv)}
            className={`px-2.5 py-1 rounded-lg mono-metric text-[10px] font-bold cursor-pointer ${
              filter === lv ? "bg-orange-500 text-white" : "hover:bg-zinc-500/15 opacity-70"
            }`}
          >
            {lv === "ALL" ? "TÜMÜ" : lv}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 mono-metric text-[11px] space-y-1.5">
        {list.length === 0 ? (
          <div className="text-center py-12 opacity-50">Kayıt yok.</div>
        ) : (
          list.map((l) => (
            <div key={l.id} className="flex items-start gap-2 break-all leading-relaxed">
              <span className="opacity-45 shrink-0">{l.ts}</span>
              <span className={`px-1.5 rounded text-[9px] font-bold shrink-0 ${BADGE[l.level]}`}>{l.level}</span>
              <span>{l.message}</span>
            </div>
          ))
        )}
      </div>
    </aside>
  );
};
