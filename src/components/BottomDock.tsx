// src/components/BottomDock.tsx — Floating Spatial Bottom Glass Dock
import React from "react";
import { Compass, Cpu, FolderGit2, Layers, Tv } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { WorkspaceTab } from "../types/ipc";

const DOCK_STAGES: Array<{
  id: WorkspaceTab;
  title: string;
  keyHint: string;
  icon: React.ReactNode;
}> = [
  { id: "cockpit", title: "Kokpit", keyHint: "Alt+1", icon: <Tv className="w-4 h-4" /> },
  { id: "studio", title: "Uygulama Stüdyosu", keyHint: "Alt+2", icon: <Layers className="w-4 h-4" /> },
  { id: "discover", title: "Mağaza & APK", keyHint: "Alt+3", icon: <Compass className="w-4 h-4" /> },
  { id: "bridge", title: "Ağ & Dosya Köprüsü", keyHint: "Alt+4", icon: <FolderGit2 className="w-4 h-4" /> },
  { id: "console", title: "Konsol & Kalibrasyon", keyHint: "Alt+5", icon: <Cpu className="w-4 h-4" /> }
];

export const BottomDock: React.FC = () => {
  const { activeTab, setActiveTab } = useApp();

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
      <nav className="pointer-events-auto deck-dock px-2.5 py-2 rounded-2xl flex items-center gap-1.5">
        {DOCK_STAGES.map((stage) => {
          const active = activeTab === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setActiveTab(stage.id)}
              title={`${stage.title} (${stage.keyHint})`}
              className={`relative px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all duration-150 cursor-pointer ${
                active
                  ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-lg scale-[1.03]"
                  : "hover:bg-zinc-500/15 opacity-75 hover:opacity-100"
              }`}
            >
              <span className={active ? "text-orange-500" : ""}>{stage.icon}</span>
              <span>{stage.title}</span>
              {active && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-5 h-0.5 rounded-full bg-orange-500" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
