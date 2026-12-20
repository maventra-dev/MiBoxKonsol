// src/components/BottomDock.tsx — Sade alt gezinme çubuğu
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
  { id: "studio", title: "Stüdyo", keyHint: "Alt+2", icon: <Layers className="w-4 h-4" /> },
  { id: "discover", title: "Mağaza", keyHint: "Alt+3", icon: <Compass className="w-4 h-4" /> },
  { id: "bridge", title: "Dosya Köprüsü", keyHint: "Alt+4", icon: <FolderGit2 className="w-4 h-4" /> },
  { id: "console", title: "Konsol", keyHint: "Alt+5", icon: <Cpu className="w-4 h-4" /> }
];

export const BottomDock: React.FC = () => {
  const { activeTab, setActiveTab } = useApp();

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
      <nav className="pointer-events-auto deck-dock px-1.5 py-1.5 flex items-center gap-0.5">
        {DOCK_STAGES.map((stage) => {
          const active = activeTab === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setActiveTab(stage.id)}
              title={`${stage.title} (${stage.keyHint})`}
              className="relative px-3 h-8 rounded-[10px] text-[11.5px] font-medium flex items-center gap-2 transition-colors cursor-pointer"
              style={
                active
                  ? { backgroundColor: "var(--accent-soft)", color: "var(--accent)" }
                  : { color: "var(--ink-3)" }
              }
              onMouseEnter={(e) => {
                if (!active) e.currentTarget.style.backgroundColor = "var(--module)";
              }}
              onMouseLeave={(e) => {
                if (!active) e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              {stage.icon}
              <span className={active ? "font-semibold" : ""}>{stage.title}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
