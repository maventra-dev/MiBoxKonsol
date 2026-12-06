// src/components/ConnectModal.tsx — Floating Glass Connection, LAN Radar & Wireless Pairing Hub
import React, { useEffect, useState } from "react";
import { Link2, PlugZap, Radar, RefreshCw, Unplug, Usb, Wifi, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { AdbDeviceEntry, LanHostResult } from "../types/ipc";

export const ConnectModal: React.FC = () => {
  const {
    connectModalOpen,
    setConnectModalOpen,
    connection,
    config,
    notify,
    refreshOverview
  } = useApp();

  const [mode, setMode] = useState<"connect" | "radar" | "pair">("connect");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("5555");
  const [busy, setBusy] = useState(false);
  const [usbDevices, setUsbDevices] = useState<AdbDeviceEntry[]>([]);

  // Radar
  const [subnet, setSubnet] = useState("192.168.1.");
  const [scanning, setScanning] = useState(false);
  const [radarHits, setRadarHits] = useState<LanHostResult[]>([]);

  // Pair
  const [pairHostPort, setPairHostPort] = useState("");
  const [pairCode, setPairCode] = useState("");

  useEffect(() => {
    if (!connectModalOpen) return;
    if (config.lastTarget) {
      if (config.lastTarget.includes(":")) {
        const [h, p] = config.lastTarget.split(":");
        setHost(h);
        setPort(p || "5555");
      } else {
        setHost(config.lastTarget);
      }
    }
    void window.mibox?.listDevices().then(setUsbDevices);
    void window.mibox?.getDefaultSubnet().then(setSubnet);
  }, [connectModalOpen, config.lastTarget]);

  if (!connectModalOpen) return null;

  const doConnect = async (targetOverride?: string, portOverride?: string) => {
    const h = (targetOverride ?? host).trim();
    const p = (portOverride ?? port).trim() || "5555";
    if (!h) {
      notify("info", "IP adresi girin veya Ağ Radarı sekmesinden tarama yapın.");
      return;
    }
    setBusy(true);
    try {
      const st = await window.mibox.connect(h, p);
      notify("success", `Bağlantı kuruldu: ${st.model || st.target}`);
      void refreshOverview();
      setConnectModalOpen(false);
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const runRadar = async () => {
    setScanning(true);
    try {
      const found = await window.mibox.scanLan(subnet, 1, 254, 5555);
      setRadarHits(found);
      if (found.length === 0) {
        notify("info", "Alt ağda açık 5555 portlu cihaz bulunamadı.");
      }
    } catch (err) {
      notify("error", (err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setConnectModalOpen(false)}
    >
      <div
        className="deck-panel w-full max-w-xl p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <div className="mono-metric text-[10px] font-bold uppercase tracking-widest text-orange-500">
              ADB TELEMETRY LINK
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">Cihaz Bağlantı &amp; Radar Merkezi</h2>
          </div>
          <button
            type="button"
            onClick={() => setConnectModalOpen(false)}
            className="deck-module deck-module-interactive p-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Device Banner if connected */}
        {connection.connected && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-emerald-500">
                AKTİF BAĞLANTI · {connection.model || "Android TV"}
              </div>
              <div className="mono-metric text-xs opacity-80">{connection.target}</div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await window.mibox.disconnect();
                notify("info", "Bağlantı sonlandırıldı");
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Unplug className="w-3.5 h-3.5" /> Kes
            </button>
          </div>
        )}

        {/* Mode Segmented Switch */}
        <div className="deck-module p-1 grid grid-cols-3 gap-1">
          {(
            [
              ["connect", "Doğrudan Bağlan", <PlugZap key="c" className="w-3.5 h-3.5" />],
              ["radar", "Wi-Fi Ağ Radarı", <Radar key="r" className="w-3.5 h-3.5" />],
              ["pair", "Android 11+ Eşleştir", <Link2 key="p" className="w-3.5 h-3.5" />]
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                mode === id ? "bg-emerald-600 text-white shadow" : "opacity-70 hover:opacity-100"
              }`}
            >
              {icon} <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Tab 1: Direct Connect + USB + Recent */}
        {mode === "connect" && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void doConnect()}
                placeholder="TV IP Adresi (örn. 192.168.1.40) veya Seri No"
                className="deck-input flex-1 px-3.5 py-2.5 text-xs mono-metric"
              />
              <input
                type="text"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                maxLength={5}
                placeholder="5555"
                className="deck-input w-20 px-2.5 py-2.5 text-xs mono-metric text-center"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void doConnect()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}
                <span>BAĞLAN</span>
              </button>
            </div>

            {/* Attached USB / Active ADB */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--ink-3)" }}>
                <span>Algılanan ADB Cihazları ({usbDevices.length})</span>
                <button
                  type="button"
                  onClick={() => void window.mibox.listDevices().then(setUsbDevices)}
                  className="text-orange-500 hover:underline cursor-pointer"
                >
                  Yenile
                </button>
              </div>
              {usbDevices.length === 0 ? (
                <div className="deck-module p-3 text-xs" style={{ color: "var(--ink-2)" }}>
                  Henüz bağlı cihaz yok. Aynı Wi-Fi ağındaysanız üstten <strong>Wi-Fi Ağ Radarı</strong> sekmesini açıp otomatik taratın.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {usbDevices.map((d) => (
                    <button
                      key={d.serial}
                      type="button"
                      onClick={() => {
                        if (d.serial.includes(":")) {
                          const [h, p] = d.serial.split(":");
                          void doConnect(h, p);
                        } else {
                          void doConnect(d.serial, "");
                        }
                      }}
                      className="deck-module deck-module-interactive p-3 text-left flex items-center justify-between cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="mono-metric text-xs font-bold truncate">{d.serial}</div>
                        <div className="text-[11px] truncate" style={{ color: "var(--ink-2)" }}>
                          {d.model || "ADB Cihazı"}
                        </div>
                      </div>
                      <Usb className="w-4 h-4 text-emerald-500 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {config.recentTargets.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--ink-3)" }}>
                  Son Bağlanılan TV&apos;ler
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {config.recentTargets.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        const [h, p] = t.includes(":") ? t.split(":") : [t, ""];
                        void doConnect(h, p);
                      }}
                      className="deck-module deck-module-interactive px-3 py-1.5 text-xs mono-metric flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wifi className="w-3 h-3 text-emerald-500" />
                      <span>{t}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: LAN Radar */}
        {mode === "radar" && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={subnet}
                onChange={(e) => setSubnet(e.target.value)}
                placeholder="192.168.1."
                className="deck-input flex-1 px-3.5 py-2.5 text-xs mono-metric"
              />
              <button
                type="button"
                disabled={scanning}
                onClick={() => void runRadar()}
                className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2 cursor-pointer"
              >
                <Radar className={`w-4 h-4 ${scanning ? "animate-spin" : ""}`} />
                <span>{scanning ? "TARANIYOR..." : "RADARI BAŞLAT"}</span>
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2">
              {radarHits.length === 0 ? (
                <div className="deck-module p-6 text-center text-xs" style={{ color: "var(--ink-2)" }}>
                  Yerel ağdaki açık 5555 portlu TV kutularını bulmak için <strong>RADARI BAŞLAT</strong> düğmesine basın.
                </div>
              ) : (
                radarHits.map((hit) => (
                  <div key={hit.ip} className="deck-module p-3 flex items-center justify-between">
                    <div>
                      <div className="mono-metric text-sm font-bold">
                        {hit.ip}:{hit.port}
                      </div>
                      <div className="mono-metric text-[11px] text-emerald-500">PING {hit.latencyMs} ms</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void doConnect(hit.ip, String(hit.port))}
                      className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Bağlan
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Android 11+ Wireless Pairing */}
        {mode === "pair" && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
              TV&apos;de <strong>Geliştirici Seçenekleri → Kablosuz Hata Ayıklama → Eşleştirme kodu ile cihaz eşleştir</strong>{" "}
              penceresini açın ve ekranda beliren geçici IP:Port ile 6 haneli kodu girin.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={pairHostPort}
                onChange={(e) => setPairHostPort(e.target.value)}
                placeholder="192.168.1.40:38912"
                className="deck-input flex-1 px-3.5 py-2.5 text-xs mono-metric"
              />
              <input
                type="text"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                maxLength={6}
                placeholder="000000"
                className="deck-input w-28 px-3 py-2.5 text-sm mono-metric font-bold text-center tracking-widest"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await window.mibox.pairDevice(pairHostPort, pairCode);
                    notify("success", "Eşleştirme başarılı! Şimdi Doğrudan Bağlan sekmesinden bağlanın.");
                    setMode("connect");
                  } catch (err) {
                    notify("error", (err as Error).message);
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
              >
                EŞLEŞTİR
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
