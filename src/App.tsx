// src/App.tsx — MIBOX // DECK 2.0 Spatial Hardware Workspace Shell
import React from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { AppProvider, useApp } from "./context/AppContext";
import { TopHud } from "./components/TopHud";
import { BottomDock } from "./components/BottomDock";
import { ConnectModal } from "./components/ConnectModal";
import { CommandPalette } from "./components/CommandPalette";
import { LogDrawer } from "./components/LogDrawer";
import { CockpitStage } from "./components/stages/CockpitStage";
import { AppStudioStage } from "./components/stages/AppStudioStage";
import { StoreDropStage } from "./components/stages/StoreDropStage";
import { BridgeStage } from "./components/stages/BridgeStage";
import { ConsoleLabStage } from "./components/stages/ConsoleLabStage";

const DeckWorkspace: React.FC = () => {
  const { activeTab, toasts } = useApp();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col">
      <TopHud />

      {/* Spatial Canvas Stage — generous bottom clearance for the floating glass dock */}
      <main className="flex-1 overflow-y-auto px-5 pt-5 pb-28">
        <div className="max-w-[1640px] mx-auto">
          {activeTab === "cockpit" && <CockpitStage />}
          {activeTab === "studio" && <AppStudioStage />}
          {activeTab === "discover" && <StoreDropStage />}
          {activeTab === "bridge" && <BridgeStage />}
          {activeTab === "console" && <ConsoleLabStage />}
        </div>
      </main>

      <BottomDock />
      <ConnectModal />
      <CommandPalette />
      <LogDrawer />

      {/* Non-intrusive Top-Right Spatial Toasts */}
      <div className="fixed top-16 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto deck-dock px-3.5 py-2.5 rounded-xl flex items-center gap-2.5 text-xs font-bold shadow-xl"
          >
            {t.kind === "success" && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
            {t.kind === "error" && <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />}
            {t.kind === "info" && <Info className="w-4 h-4 text-orange-500 shrink-0" />}
            <span className="leading-snug">{t.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <DeckWorkspace />
  </AppProvider>
);

export default App;
