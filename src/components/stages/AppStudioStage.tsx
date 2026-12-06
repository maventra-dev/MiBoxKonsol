// src/components/stages/AppStudioStage.tsx — Visual App Tile Grid, Debloat Cartridges & Time-Machine Snapshots
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Check,
  Download,
  FileSpreadsheet,
  FolderOpen,
  History,
  Home,
  Lock,
  Microscope,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  X
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import type {
  DebloatCategory,
  DebloatProfile,
  LauncherEntry,
  PackageInfo,
  PackageInspectDetail,
  SnapshotDiffItem,
  SnapshotSummary
} from "../../types/ipc";

type StudioSubMode = "grid" | "debloat" | "launchers" | "snapshots";
type GridFilter = "all" | "user" | "system" | "disabled" | DebloatCategory;

const CATEGORY_META: Record<
  DebloatCategory,
  { label: string; badgeClass: string; desc: string }
> = {
  guvenli: {
    label: "Güvenli Temizlik",
    badgeClass: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
    desc: "Telemetri, reklam ve gereksiz üretici servisleri"
  },
  opsiyonel: {
    label: "Opsiyonel",
    badgeClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    desc: "Kullanmıyorsanız devre dışı bırakılabilir"
  },
  riskli: {
    label: "Dikkat / İleri",
    badgeClass: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    desc: "Sesli asistan, Cast veya Play özelliklerini etkileyebilir"
  },
  dokunma: {
    label: "Kritik Sistem",
    badgeClass: "bg-rose-500/15 text-rose-500 border-rose-500/30",
    desc: "Kilitli çekirdek servis — kaldırılması engellenir"
  },
  favoriler: {
    label: "Kişisel Liste",
    badgeClass: "bg-orange-500/15 text-orange-500 border-orange-500/30",
    desc: "Kendi işaretlediğiniz paketler"
  }
};

export const AppStudioStage: React.FC = () => {
  const { connection, config, updateConfig, setConnectModalOpen, setActiveTab, notify } = useApp();

  const [subMode, setSubMode] = useState<StudioSubMode>("grid");
  const [packages, setPackages] = useState<PackageInfo[]>([]);
  const [profiles, setProfiles] = useState<DebloatProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GridFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Custom favorite adder
  const [favPkg, setFavPkg] = useState("");
  const [favName, setFavName] = useState("");

  // Snapshots, Launchers & X-Ray Inspector state
  const [launchers, setLaunchers] = useState<LauncherEntry[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [xrayDetail, setXrayDetail] = useState<PackageInspectDetail | null>(null);
  const [xrayBusyPkg, setXrayBusyPkg] = useState<string | null>(null);
  const [customLabelInput, setCustomLabelInput] = useState("");
  const [snapLabel, setSnapLabel] = useState("");
  const [activeSnapFile, setActiveSnapFile] = useState<string | null>(null);
  const [snapDiff, setSnapDiff] = useState<SnapshotDiffItem[]>([]);

  const loadStudioData = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, snaps] = await Promise.all([
        window.mibox.getDebloatMetadata(),
        window.mibox.listSnapshots()
      ]);
      setProfiles(meta.profiles);
      setSnapshots(snaps);
      if (connection.connected) {
        const [list, lnch] = await Promise.all([
          window.mibox.listPackages(),
          window.mibox.listLaunchers().catch(() => [] as LauncherEntry[])
        ]);
        setPackages(list);
        setLaunchers(lnch);
      } else {
        setPackages([]);
        setLaunchers([]);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connection.connected, notify]);

  useEffect(() => {
    void loadStudioData();
  }, [loadStudioData]);

  const filteredPackages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return packages.filter((p) => {
      if (subMode === "debloat" && filter === "all" && !p.category) return false;
      if (filter === "user" && p.isSystem) return false;
      if (filter === "system" && !p.isSystem) return false;
      if (filter === "disabled" && (p.enabled || !p.installedUser0)) return false;
      if (
        (filter === "guvenli" ||
          filter === "opsiyonel" ||
          filter === "riskli" ||
          filter === "dokunma" ||
          filter === "favoriler") &&
        p.category !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.pkg.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [packages, query, filter, subMode]);

  const toggleSelect = (pkg: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  };

  const selectAllVisibleSafe = () => {
    const next = new Set<string>();
    for (const p of filteredPackages) {
      if (!p.isProtected && p.category !== "dokunma") next.add(p.pkg);
    }
    setSelected(next);
  };

  const runBatchOperation = async (
    label: string,
    fn: (pkg: string) => Promise<unknown>
  ) => {
    if (!connection.connected) return setConnectModalOpen(true);
    const list = Array.from(selected);
    if (list.length === 0) return;
    setBusyAction(label);
    let ok = 0;
    let fail = 0;
    for (const pkg of list) {
      try {
        await fn(pkg);
        ok++;
      } catch {
        fail++;
      }
    }
    setBusyAction(null);
    setSelected(new Set());
    await loadStudioData();
    notify(
      fail === 0 ? "success" : "info",
      `${label}: ${ok} başarılı${fail > 0 ? `, ${fail} atlandı/hatalı` : ""}`
    );
  };

  const handleApplyCartridge = async (profile: DebloatProfile) => {
    if (!connection.connected) return setConnectModalOpen(true);
    setBusyAction(profile.key);
    try {
      const res = await window.mibox.runDebloatProfile(profile.key);
      await loadStudioData();
      notify(
        "success",
        `${profile.label}: ${res.applied} paket optimize edildi (${res.skipped} zaten temiz/yok)`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    if (filteredPackages.length === 0) return;
    const header = "Paket,Ad,Durum,Sistem,Kategori,UAD\n";
    const rows = filteredPackages
      .map((p) => {
        const status = !p.installedUser0 ? "Kaldirildi" : p.enabled ? "Etkin" : "DevreDisi";
        return `"${p.pkg}","${p.name.replace(/"/g, '""')}","${status}","${p.isSystem}","${p.category || ""}","${p.uadRemoval}"`;
      })
      .join("\n");
    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mibox-paketler-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify("success", `${filteredPackages.length} paket CSV olarak dışa aktarıldı`);
  };

  const handleCaptureSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connection.connected) return setConnectModalOpen(true);
    setBusyAction("snap-create");
    try {
      const title = snapLabel.trim() || `Yedek ${new Date().toLocaleString("tr-TR")}`;
      await window.mibox.captureSnapshot(title);
      setSnapLabel("");
      const snaps = await window.mibox.listSnapshots();
      setSnapshots(snaps);
      notify("success", "Zaman kapsülü yedeği oluşturuldu");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectSnapshot = async (fileName: string) => {
    setActiveSnapFile(fileName);
    if (!connection.connected) {
      setSnapDiff([]);
      return;
    }
    try {
      const diff = await window.mibox.previewSnapshotDiff(fileName);
      setSnapDiff(diff);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleRestoreSnapshot = async (fileName: string) => {
    if (!connection.connected) return setConnectModalOpen(true);
    setBusyAction("snap-apply");
    try {
      const res = await window.mibox.applySnapshot(fileName);
      await loadStudioData();
      await handleInspectSnapshot(fileName);
      notify("success", `Durum geri yüklendi (${res.applied} paket eşitlendi)`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Studio Mode Header + Search */}
      <div className="deck-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl" style={{ backgroundColor: "var(--field)" }}>
          {(
            [
              { id: "grid", label: "Uygulama Izgarası" },
              { id: "debloat", label: "Debloat Kartuşları & Röntgen" },
              { id: "launchers", label: "Ana Ekran Başlatıcı" },
              { id: "snapshots", label: `Zaman Kapsülü (${snapshots.length})` }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubMode(tab.id);
                if (tab.id === "debloat" && filter === "all") setFilter("guvenli");
                if (tab.id === "grid" && (filter === "guvenli" || filter === "opsiyonel")) setFilter("all");
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                subMode === tab.id
                  ? "bg-orange-500 text-white shadow"
                  : "hover:bg-zinc-500/15 opacity-75"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {subMode !== "snapshots" && subMode !== "launchers" && (
          <div className="flex flex-wrap items-center gap-2 flex-1 max-w-xl justify-end">
            <div className="relative flex-1 min-w-[210px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Uygulama adı, paket kimliği veya işlev ara..."
                className="deck-input w-full pl-9 pr-3 py-2 text-xs font-medium"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={filteredPackages.length === 0}
              className="deck-module deck-module-interactive px-3 py-2 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              title="CSV Olarak İndir"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => void window.mibox.openStorageFolder("backups")}
              className="deck-module deck-module-interactive px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="APK Yedek Klasörünü Aç"
            >
              <FolderOpen className="w-3.5 h-3.5 text-orange-500" />
              Yedekler
            </button>

            <button
              type="button"
              onClick={() => void loadStudioData()}
              disabled={loading}
              className="deck-module deck-module-interactive p-2 rounded-xl cursor-pointer"
              title="Paket Listesini Yenile"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-emerald-500" : ""}`} />
            </button>
          </div>
        )}
      </div>

      {/* Automated Debloat Hardware Cartridges */}
      {subMode === "debloat" && profiles.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {profiles.map((prof) => (
            <div key={prof.key} className="deck-panel p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-orange-500" />
                    {prof.label}
                  </span>
                  <span className="mono-metric text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-bold">
                    {prof.pkgs.length} HEDEF
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: "var(--ink-2)" }}>
                  {prof.desc}
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleApplyCartridge(prof)}
                className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition disabled:opacity-50 cursor-pointer"
              >
                {busyAction === prof.key ? "Kartuş Uygulanıyor..." : "Kartuşu Uygula (Önce Otomatik Yedekler)"}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* CUSTOM LAUNCHER MANAGER VIEW */}
      {subMode === "launchers" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 deck-panel p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold flex items-center gap-2">
                  <Home className="w-4 h-4 text-orange-500" />
                  Reklamsız Ana Ekran Başlatıcı (Launcher) Yöneticisi
                </h3>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--ink-2)" }}>
                  Google TV / Android TV stok başlatıcısındaki tam ekran sponsorlu reklamları dondurup Projectivy veya FLauncher gibi hafif başlatıcıları güvenli kilit kontrolüyle varsayılan yapar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadStudioData()}
                className="deck-module deck-module-interactive p-2 rounded-xl cursor-pointer"
                title="Yenile"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-emerald-500" : ""}`} />
              </button>
            </div>

            {!connection.connected ? (
              <div className="deck-module p-8 text-center space-y-3">
                <div className="text-xs font-bold">Başlatıcıları tespit etmek için Mi Box cihazınıza bağlanın.</div>
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  Cihaz Bağla
                </button>
              </div>
            ) : launchers.length === 0 ? (
              <div className="deck-module p-8 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                Cihaz üzerinde başlatıcı paketi okunamadı.
              </div>
            ) : (
              <div className="space-y-2.5">
                {launchers.map((ln) => (
                  <div key={ln.pkg} className="deck-module p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold">{ln.name}</span>
                        <span
                          className={`mono-metric text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            ln.isStock ? "bg-zinc-500/20 text-zinc-300" : "bg-emerald-500/15 text-emerald-500"
                          }`}
                        >
                          {ln.isStock ? "STOK BAŞLATICI" : "ÖZEL BAŞLATICI"}
                        </span>
                        {ln.isDefault && (
                          <span className="mono-metric text-[10px] px-2 py-0.5 rounded-full bg-orange-500 text-white font-bold">
                            VARSAYILAN
                          </span>
                        )}
                      </div>
                      <div className="mono-metric text-[11px]" style={{ color: "var(--ink-3)" }}>
                        {ln.pkg} · {ln.enabled ? "Etkin" : "Dondurulmuş"}
                      </div>
                    </div>

                    {!ln.isStock && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction(`ln-${ln.pkg}`);
                          try {
                            await window.mibox.activateCustomLauncher(ln.pkg);
                            await loadStudioData();
                            notify("success", `${ln.name} varsayılan TV ana ekranı yapıldı!`);
                          } catch (err) {
                            notify("error", err instanceof Error ? err.message : String(err));
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                      >
                        Varsayılan Ana Ekran Yap
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 deck-panel p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-500 text-xs font-extrabold">
                <ShieldCheck className="w-4 h-4" />
                Siyah Ekran Koruma Kilidi Aktif
              </div>
              <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
                MiBox Konsol, TV'nizde en az bir çalışır özel başlatıcı (Projectivy, FLauncher, ATV Launcher vb.) kurulu ve etkin olduğunu doğrulamadan stok Google TV başlatıcısını asla devre dışı bırakmaz.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("discover")}
                className="w-full deck-module deck-module-interactive p-3 text-left flex items-center justify-between text-xs font-extrabold text-orange-500 cursor-pointer"
              >
                <span>Mağazadan Projectivy / FLauncher Kur</span>
                <span>→</span>
              </button>
            </div>

            <button
              type="button"
              disabled={!connection.connected || busyAction !== null}
              onClick={async () => {
                setBusyAction("ln-restore");
                try {
                  await window.mibox.restoreStockLauncher();
                  await loadStudioData();
                  notify("success", "Stok Google TV / Android TV başlatıcısı geri yüklendi");
                } catch (err) {
                  notify("error", err instanceof Error ? err.message : String(err));
                } finally {
                  setBusyAction(null);
                }
              }}
              className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-orange-500" />
              Orijinal Stok TV Başlatıcısına Geri Dön
            </button>
          </div>
        </div>
      ) : subMode === "snapshots" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 deck-panel p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold flex items-center gap-2">
                  <Archive className="w-4 h-4 text-orange-500" />
                  Zaman Kapsülü Yedekleri
                </h3>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                  Cihazdaki tüm paket durumlarını kaydedin ve tek tıkla o ana geri dönün.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void window.mibox.openStorageFolder("snapshots")}
                className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold cursor-pointer"
              >
                Klasör
              </button>
            </div>

            <form onSubmit={(e) => void handleCaptureSnapshot(e)} className="flex gap-2">
              <input
                type="text"
                value={snapLabel}
                onChange={(e) => setSnapLabel(e.target.value)}
                placeholder="Yedek etiketi (ör. Debloat Öncesi Stok)..."
                className="deck-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold shrink-0 cursor-pointer"
              >
                Kaydet
              </button>
            </form>

            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {snapshots.length === 0 ? (
                <div className="deck-module p-6 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                  Henüz alınmış bir zaman kapsülü yedeği bulunmuyor.
                </div>
              ) : (
                snapshots.map((s) => (
                  <div
                    key={s.fileName}
                    onClick={() => void handleInspectSnapshot(s.fileName)}
                    className={`deck-module deck-module-interactive p-3 cursor-pointer flex items-center justify-between gap-2 ${
                      activeSnapFile === s.fileName ? "border-orange-500" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">{s.label}</div>
                      <div className="mono-metric text-[10px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                        {new Date(s.created).toLocaleString("tr-TR")} · {s.packageCount} paket
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRestoreSnapshot(s.fileName);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Yükle
                      </button>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await window.mibox.deleteSnapshot(s.fileName);
                          if (activeSnapFile === s.fileName) {
                            setActiveSnapFile(null);
                            setSnapDiff([]);
                          }
                          setSnapshots(await window.mibox.listSnapshots());
                        }}
                        className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                        title="Sil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7 deck-panel p-4 space-y-3">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-500" />
              Canlı Cihaz ile Fark Analizi (Diff)
            </h3>
            {!activeSnapFile ? (
              <div className="deck-module p-8 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                Karşılaştırmak için soldan bir zaman kapsülü seçin.
              </div>
            ) : !connection.connected ? (
              <div className="deck-module p-8 text-center text-xs" style={{ color: "var(--ink-3)" }}>
                Canlı fark analizi için Mi Box cihazınıza bağlanın.
              </div>
            ) : snapDiff.length === 0 ? (
              <div className="deck-module p-8 text-center text-xs text-emerald-500 font-bold">
                Harika! Seçili yedek ile TV üzerindeki mevcut paket durumu birebir aynı.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[450px] overflow-y-auto pr-1">
                {snapDiff.map((d) => (
                  <div key={d.pkg} className="deck-module p-3 space-y-1">
                    <div className="text-xs font-extrabold truncate">{d.name}</div>
                    <div className="mono-metric text-[10px] truncate" style={{ color: "var(--ink-3)" }}>
                      {d.pkg}
                    </div>
                    <div className="text-[11px] font-bold text-orange-400 pt-1">
                      {d.fromState} → {d.toState}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* VISUAL APP CARD GRID + FILTER CHIPS */
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "Tümü" },
                  { id: "user", label: "Kullanıcı" },
                  { id: "system", label: "Sistem" },
                  { id: "disabled", label: "Devre Dışı / Kaldırılan" },
                  { id: "guvenli", label: "Güvenli Debloat" },
                  { id: "opsiyonel", label: "Opsiyonel" },
                  { id: "riskli", label: "Dikkat" },
                  { id: "dokunma", label: "Kilitli Çekirdek" },
                  { id: "favoriler", label: "Kişisel Liste" }
                ] as Array<{ id: GridFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                    filter === pill.id
                      ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 border-transparent"
                      : "deck-module deck-module-interactive"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="mono-metric text-[11px]" style={{ color: "var(--ink-3)" }}>
                {filteredPackages.length} kart
              </span>
              {filteredPackages.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllVisibleSafe}
                  className="text-[11px] font-bold text-emerald-500 hover:underline cursor-pointer"
                >
                  Güvenli Olanları Seç
                </button>
              )}
            </div>
          </div>

          {filter === "favoriler" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!favPkg.trim()) return;
                await window.mibox.addDebloatFavorite(
                  favPkg.trim(),
                  favName.trim() || favPkg.trim(),
                  "Kullanıcı özel paketi"
                );
                setFavPkg("");
                setFavName("");
                await loadStudioData();
                notify("success", "Paket kişisel listeye eklendi");
              }}
              className="deck-panel p-3 flex flex-wrap items-center gap-2"
            >
              <Star className="w-4 h-4 text-orange-500 ml-1" />
              <input
                type="text"
                value={favPkg}
                onChange={(e) => setFavPkg(e.target.value)}
                placeholder="com.ornek.paket"
                className="deck-input px-3 py-1.5 text-xs mono-metric flex-1 min-w-[180px]"
              />
              <input
                type="text"
                value={favName}
                onChange={(e) => setFavName(e.target.value)}
                placeholder="Görünen ad (opsiyonel)"
                className="deck-input px-3 py-1.5 text-xs flex-1 min-w-[160px]"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ekle
              </button>
            </form>
          )}

          {!connection.connected ? (
            <div className="deck-panel p-10 text-center space-y-3">
              <ShieldCheck className="w-10 h-10 text-orange-500 mx-auto" />
              <div className="text-sm font-extrabold">Uygulama Izgarası İçin TV Bağlantısı Gerekli</div>
              <p className="text-xs max-w-md mx-auto" style={{ color: "var(--ink-2)" }}>
                Bağlandığınızda cihazınızdaki tüm uygulamalar UAD güvenlik derecesi, bağımlılık uyarıları ve görsel kartlarla burada listelenir.
              </p>
              <button
                type="button"
                onClick={() => setConnectModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-extrabold cursor-pointer"
              >
                Cihaz Bağla
              </button>
            </div>
          ) : filteredPackages.length === 0 ? (
            <div className="deck-panel p-10 text-center text-xs" style={{ color: "var(--ink-3)" }}>
              Seçili filtreyle eşleşen uygulama bulunamadı.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredPackages.map((item) => {
                const isSel = selected.has(item.pkg);
                const locked = item.isProtected || item.category === "dokunma";
                const catMeta = item.category ? CATEGORY_META[item.category] : null;
                const monogram = item.name.slice(0, 2).toUpperCase();

                return (
                  <div
                    key={item.pkg}
                    onClick={() => {
                      if (!locked) toggleSelect(item.pkg);
                    }}
                    className={`deck-panel p-3.5 flex flex-col justify-between gap-3 transition cursor-pointer border ${
                      isSel
                        ? "border-orange-500 ring-2 ring-orange-500/25"
                        : "hover:border-zinc-400/35"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-xs shrink-0 border ${
                              isSel
                                ? "bg-orange-500 text-white border-orange-400"
                                : item.enabled && item.installedUser0
                                  ? "bg-emerald-500/12 text-emerald-500 border-emerald-500/25"
                                  : "bg-zinc-500/15 text-zinc-400 border-zinc-500/20"
                            }`}
                          >
                            {isSel ? <Check className="w-4 h-4" /> : monogram}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold truncate flex items-center gap-1.5">
                              <span className="truncate">{item.name}</span>
                              {locked && <Lock className="w-3 h-3 text-rose-500 shrink-0" />}
                            </div>
                            <div className="mono-metric text-[10px] truncate" style={{ color: "var(--ink-3)" }}>
                              {item.pkg}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`mono-metric text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                            !item.installedUser0
                              ? "bg-rose-500/15 text-rose-400"
                              : item.enabled
                                ? "bg-emerald-500/15 text-emerald-500"
                                : "bg-amber-500/15 text-amber-500"
                          }`}
                        >
                          {!item.installedUser0 ? "KALDIRILDI" : item.enabled ? "AKTİF" : "PASİF"}
                        </span>
                      </div>

                      {item.description && (
                        <p className="text-[11px] line-clamp-2 leading-relaxed" style={{ color: "var(--ink-2)" }}>
                          {item.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {catMeta && (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${catMeta.badgeClass}`}>
                            {catMeta.label}
                          </span>
                        )}
                        <span className="mono-metric text-[10px] px-2 py-0.5 rounded-md bg-zinc-500/12" style={{ color: "var(--ink-2)" }}>
                          {item.isSystem ? "Sistem" : "Kullanıcı"} · {item.uadRemoval}
                        </span>
                        {item.neededBy.length > 0 && (
                          <span
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 flex items-center gap-1"
                            title={`Bağımlı: ${item.neededBy.join(", ")}`}
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Bağımlılıklı
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Card Quick Individual Footer Actions */}
                    <div
                      className="flex items-center justify-between pt-2 border-t"
                      style={{ borderColor: "var(--line)" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await window.mibox.launchApp(item.pkg);
                              notify("success", `${item.name} açıldı`);
                            } catch (err) {
                              notify("error", err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-emerald-500/15 text-emerald-500 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Aç
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await window.mibox.forceStopApp(item.pkg);
                              notify("info", `${item.name} durduruldu`);
                            } catch (err) {
                              notify("error", err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-zinc-500/15 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          style={{ color: "var(--ink-2)" }}
                        >
                          <Square className="w-3 h-3" />
                          Durdur
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const dest = await window.mibox.backupApk(item.pkg);
                              notify("success", `APK yedeklendi: ${dest}`);
                            } catch (err) {
                              notify("error", err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-zinc-500/15 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          style={{ color: "var(--ink-2)" }}
                        >
                          <Download className="w-3 h-3" />
                          APK
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setXrayBusyPkg(item.pkg);
                            try {
                              const detail = await window.mibox.inspectPackage(item.pkg);
                              setXrayDetail(detail);
                              setCustomLabelInput(config.customLabels[item.pkg] || detail.name);
                            } catch (err) {
                              notify("error", err instanceof Error ? err.message : String(err));
                            } finally {
                              setXrayBusyPkg(null);
                            }
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-orange-500/15 text-orange-500 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          title="Paket Röntgeni & İzinleri İncele"
                        >
                          <Microscope className="w-3 h-3" />
                          {xrayBusyPkg === item.pkg ? "..." : "Röntgen"}
                        </button>
                      </div>

                      {item.category === "favoriler" && (
                        <button
                          type="button"
                          onClick={async () => {
                            await window.mibox.removeDebloatFavorite(item.pkg);
                            await loadStudioData();
                          }}
                          className="p-1 rounded-lg text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                          title="Kişisel listeden çıkar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Package X-Ray Inspector Glass Modal */}
      {xrayDetail && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setXrayDetail(null)}
        >
          <div
            className="deck-panel w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-orange-500 mono-metric">
                  PAKET RÖNTGENİ // DUMPSYS ANALİZİ
                </div>
                <h3 className="text-base font-extrabold mt-0.5">{xrayDetail.name}</h3>
                <div className="mono-metric text-xs" style={{ color: "var(--ink-3)" }}>
                  {xrayDetail.pkg}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setXrayDetail(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-500/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={customLabelInput}
                onChange={(e) => setCustomLabelInput(e.target.value)}
                placeholder="Özel görünen ad ata..."
                className="deck-input flex-1 min-w-[200px] px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  const next = { ...config.customLabels };
                  if (customLabelInput.trim()) next[xrayDetail.pkg] = customLabelInput.trim();
                  else delete next[xrayDetail.pkg];
                  await updateConfig({ customLabels: next });
                  await loadStudioData();
                  notify("success", "Uygulama etiketi kaydedildi");
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
              >
                Etiketi Kaydet
              </button>
              <button
                type="button"
                onClick={async () => {
                  await window.mibox.openTvAppSettings(xrayDetail.pkg);
                  notify("info", "Uygulama ayarları TV ekranında açıldı");
                }}
                className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                TV'de Ayarları Aç
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="deck-module p-2.5">
                <div className="text-[10px] uppercase font-bold" style={{ color: "var(--ink-3)" }}>
                  Sürüm
                </div>
                <div className="mono-metric text-xs font-extrabold mt-0.5 truncate">
                  {xrayDetail.versionName} ({xrayDetail.versionCode})
                </div>
              </div>
              <div className="deck-module p-2.5">
                <div className="text-[10px] uppercase font-bold" style={{ color: "var(--ink-3)" }}>
                  APK Boyutu
                </div>
                <div className="mono-metric text-xs font-extrabold mt-0.5 text-emerald-500">
                  {xrayDetail.apkSizeMb != null ? `${xrayDetail.apkSizeMb} MB` : "—"}
                </div>
              </div>
              <div className="deck-module p-2.5">
                <div className="text-[10px] uppercase font-bold" style={{ color: "var(--ink-3)" }}>
                  SDK (Min / Hedef)
                </div>
                <div className="mono-metric text-xs font-extrabold mt-0.5">
                  {xrayDetail.minSdk} → {xrayDetail.targetSdk}
                </div>
              </div>
              <div className="deck-module p-2.5">
                <div className="text-[10px] uppercase font-bold" style={{ color: "var(--ink-3)" }}>
                  Kurulum Kaynağı
                </div>
                <div className="mono-metric text-xs font-extrabold mt-0.5 truncate">
                  {xrayDetail.installer}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-extrabold">APK Dosya Yolları ({xrayDetail.apkPaths.length})</div>
              <div className="deck-module p-2.5 mono-metric text-[11px] space-y-1 break-all">
                {xrayDetail.apkPaths.map((p) => (
                  <div key={p}>{p}</div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="text-xs font-extrabold text-emerald-500">
                  Verilen İzinler ({xrayDetail.grantedPermissions.length})
                </div>
                <div className="deck-module p-2.5 max-h-40 overflow-y-auto mono-metric text-[10px] space-y-1">
                  {xrayDetail.grantedPermissions.length === 0 ? (
                    <span className="opacity-60">Çalışma zamanı izni yok</span>
                  ) : (
                    xrayDetail.grantedPermissions.map((perm) => (
                      <div key={perm} className="truncate" title={perm}>
                        {perm.replace("android.permission.", "")}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-extrabold text-amber-500">
                  Reddedilen / Pasif İzinler ({xrayDetail.deniedPermissions.length})
                </div>
                <div className="deck-module p-2.5 max-h-40 overflow-y-auto mono-metric text-[10px] space-y-1">
                  {xrayDetail.deniedPermissions.length === 0 ? (
                    <span className="opacity-60">Kayıt yok</span>
                  ) : (
                    xrayDetail.deniedPermissions.map((perm) => (
                      <div key={perm} className="truncate" title={perm}>
                        {perm.replace("android.permission.", "")}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Multi-Select Island (Appears cleanly above the Bottom Dock) */}
      {selected.size > 0 && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 w-[94%] max-w-4xl deck-dock rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 border border-orange-500/45">
          <div className="flex items-center gap-2.5 pl-1">
            <span className="px-2.5 py-1 rounded-lg bg-orange-500 text-white mono-metric text-xs font-black">
              {selected.size} SEÇİLİ
            </span>
            <span className="text-xs font-bold hidden sm:inline">Toplu Paket Operasyonu</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchOperation("Zorla Durdur", (pkg) => window.mibox.forceStopApp(pkg))}
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold cursor-pointer"
            >
              Durdur
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchOperation("APK Yedekle", (pkg) => window.mibox.backupApk(pkg))}
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold cursor-pointer"
            >
              APK Yedekle
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runBatchOperation("Devre Dışı Bırak", (pkg) => window.mibox.setPackageEnabled(pkg, false))
              }
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 text-amber-500 border border-amber-500/35 text-[11px] font-extrabold cursor-pointer"
            >
              Devre Dışı
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runBatchOperation("Etkinleştir", (pkg) => window.mibox.setPackageEnabled(pkg, true))
              }
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-500 border border-emerald-500/35 text-[11px] font-extrabold cursor-pointer"
            >
              Etkinleştir
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchOperation("Veriyi Temizle", (pkg) => window.mibox.clearAppData(pkg))}
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold cursor-pointer"
            >
              Veriyi Sil
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runBatchOperation("Kaldır (User 0)", (pkg) => window.mibox.uninstallUser0(pkg))
              }
              className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Kaldır
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runBatchOperation("Geri Yükle", (pkg) => window.mibox.restorePackage(pkg))
              }
              className="deck-module deck-module-interactive px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Geri Yükle
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="p-1.5 rounded-lg hover:bg-zinc-500/20 cursor-pointer"
              title="Seçimi Temizle"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
