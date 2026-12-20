// src/App.tsx — MiBox Konsol kabuğu
import React from "react";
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

      <main className="flex-1 overflow-y-auto px-5 pt-5 pb-24">
        <div className="max-w-[1520px] mx-auto">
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

      {/* Bildirimler — alt sağ, dock'un üstünde */}
      <div className="fixed bottom-20 right-5 z-50 flex flex-col gap-2 pointer-events-none max-w-[320px]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto deck-panel px-3 py-2 flex items-center gap-2.5 text-[11.5px] font-medium"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <span
              className="dot"
              data-tone={t.kind === "success" ? "ok" : t.kind === "error" ? "danger" : "accent"}
            />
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
