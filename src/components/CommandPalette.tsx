// src/components/CommandPalette.tsx — Spotlight Launcher (Ctrl+K)
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Compass,
  Cpu,
  FolderGit2,
  FolderOpen,
  Layers,
  PlaySquare,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  Tv,
  Zap
} from "lucide-react";
import { useApp } from "../context/AppContext";

interface CmdItem {
  id: string;
  label: string;
  tag: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

export const CommandPalette: React.FC = () => {
  const { paletteOpen, setPaletteOpen, setActiveTab, setConnectModalOpen, notify, refreshOverview } = useApp();
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items: CmdItem[] = useMemo(
    () => [
      {
        id: "st-cockpit",
        label: "Kokpit (Kumanda, Canlı TV & Telemetri)",
        tag: "ALT+1",
        icon: <Tv className="w-4 h-4 text-orange-500" />,
        run: () => setActiveTab("cockpit")
      },
      {
        id: "st-studio",
        label: "Uygulama Stüdyosu, Debloat & Durum Yedekleri",
        tag: "ALT+2",
        icon: <Layers className="w-4 h-4 text-emerald-500" />,
        run: () => setActiveTab("studio")
      },
      {
        id: "st-discover",
        label: "TV Mağazası & Sürükle-Bırak APK Yükleyici",
        tag: "ALT+3",
        icon: <Compass className="w-4 h-4 text-orange-500" />,
        run: () => setActiveTab("discover")
      },
      {
        id: "st-bridge",
        label: "Ağ & Dosya Köprüsü (/sdcard + Özel DNS)",
        tag: "ALT+4",
        icon: <FolderGit2 className="w-4 h-4 text-emerald-500" />,
        run: () => setActiveTab("bridge")
      },
      {
        id: "st-console",
        label: "Konsol, Canlı Logcat & Ekran Kalibrasyonu",
        tag: "ALT+5",
        icon: <Cpu className="w-4 h-4 text-orange-500" />,
        run: () => setActiveTab("console")
      },
      {
        id: "act-radar",
        label: "Cihaz Bağlantı & Wi-Fi Ağ Radarını Aç",
        tag: "BAĞLANTI",
        icon: <Radio className="w-4 h-4 text-emerald-500" />,
        run: () => setConnectModalOpen(true)
      },
      {
        id: "act-scrcpy",
        label: "Scrcpy Canlı Penceresini Başlat",
        tag: "EKRAN",
        icon: <PlaySquare className="w-4 h-4 text-emerald-500" />,
        run: async () => {
          await window.mibox.launchScrcpy("smooth");
          notify("success", "Scrcpy başlatıldı");
        }
      },
      {
        id: "act-shot",
        label: "TV Ekran Görüntüsü Kaydet (PNG)",
        tag: "ARAÇ",
        icon: <Camera className="w-4 h-4 text-orange-500" />,
        run: async () => {
          const r = await window.mibox.saveScreenshot();
          notify("success", `Kaydedildi: ${r.filePath.split(/[/\\]/).pop()}`);
        }
      },
      {
        id: "act-ramsweep",
        label: "RAM Turbo Süpürge (Arka Plan Süreçlerini Kapat)",
        tag: "TURBO",
        icon: <Zap className="w-4 h-4 text-emerald-500" />,
        run: async () => {
          const r = await window.mibox.sweepRam();
          notify("success", `${r.stoppedCount} süreç kapatıldı (+${r.freedMb} MB RAM)`);
          void refreshOverview();
        }
      },
      {
        id: "act-trim",
        label: "Önbellekleri Temizle (pm trim-caches)",
        tag: "TURBO",
        icon: <Sparkles className="w-4 h-4 text-emerald-500" />,
        run: async () => {
          const msg = await window.mibox.trimCaches();
          notify("success", msg);
          void refreshOverview();
        }
      },
      {
        id: "act-dir",
        label: "Yedek ve Veri Klasörünü Aç",
        tag: "DİSK",
        icon: <FolderOpen className="w-4 h-4 text-orange-500" />,
        run: () => window.mibox.openStorageFolder("root")
      },
      {
        id: "act-reboot",
        label: "TV Cihazını Yeniden Başlat",
        tag: "GÜÇ",
        icon: <RotateCcw className="w-4 h-4 text-rose-500" />,
        run: async () => {
          await window.mibox.rebootDevice("normal");
          notify("info", "TV yeniden başlatılıyor...");
        }
      }
    ],
    [notify, refreshOverview, setActiveTab, setConnectModalOpen]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.label.toLowerCase().includes(q) || i.tag.toLowerCase().includes(q));
  }, [items, query]);

  useEffect(() => {
    if (paletteOpen) {
      setQuery("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [paletteOpen]);

  if (!paletteOpen) return null;

  const exec = async (it: CmdItem) => {
    setPaletteOpen(false);
    try {
      await it.run();
    } catch (err) {
      notify("error", (err as Error).message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-20 px-4"
      onClick={() => setPaletteOpen(false)}
    >
      <div className="deck-panel w-full max-w-lg overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-4 py-3.5 border-b" style={{ borderColor: "var(--line)" }}>
          <Search className="w-4 h-4 text-orange-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPaletteOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((v) => Math.min(filtered.length - 1, v + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((v) => Math.max(0, v - 1));
              } else if (e.key === "Enter" && filtered[idx]) {
                e.preventDefault();
                void exec(filtered[idx]);
              }
            }}
            placeholder="Komut veya sahne ara..."
            className="w-full bg-transparent text-sm focus:outline-none"
          />
          <kbd className="mono-metric text-[10px] px-1.5 py-0.5 rounded bg-zinc-500/15">ESC</kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.map((it, i) => (
            <button
              key={it.id}
              type="button"
              onClick={() => void exec(it)}
              onMouseEnter={() => setIdx(i)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                i === idx ? "bg-emerald-500/15 text-emerald-500" : "hover:bg-zinc-500/10"
              }`}
            >
              <span className="flex items-center gap-3">
                {it.icon}
                <span>{it.label}</span>
              </span>
              <span className="mono-metric text-[10px] opacity-60">{it.tag}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
