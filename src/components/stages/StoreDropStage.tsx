// src/components/stages/StoreDropStage.tsx — True Drag-and-Drop APK/Split Portal & Curated TV App Showcase
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Link2,
  Play,
  Search,
  ShieldCheck,
  Tv,
  UploadCloud
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import type { CatalogItem } from "../../types/ipc";

export const StoreDropStage: React.FC = () => {
  const { connection, config, updateConfig, setConnectModalOpen, downloadProgress, notify } = useApp();

  // Drag & Drop Portal State
  const [dragActive, setDragActive] = useState(false);
  const [installingLocal, setInstallingLocal] = useState<string | null>(null);
  const [optReplace, setOptReplace] = useState(true);
  const [optDowngrade, setOptDowngrade] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [urlBusy, setUrlBusy] = useState(false);

  // Curated TV Store State
  const [categories, setCategories] = useState<string[]>(["Tümü"]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [installedSet, setInstalledSet] = useState<Set<string>>(new Set());
  const [activeCat, setActiveCat] = useState("Tümü");
  const [search, setSearch] = useState("");
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const loadCatalogAndInstalled = useCallback(async () => {
    try {
      const cat = await window.mibox.getCatalog();
      setCategories(cat.categories);
      setItems(cat.items);
      if (connection.connected) {
        const pkgs = await window.mibox.listPackages();
        setInstalledSet(new Set(pkgs.filter((p) => p.installedUser0).map((p) => p.pkg)));
      } else {
        setInstalledSet(new Set());
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    }
  }, [connection.connected, notify]);

  useEffect(() => {
    void loadCatalogAndInstalled();
  }, [loadCatalogAndInstalled]);

  useEffect(() => {
    const unsub = window.mibox.onNativeFileDrop((ev) => {
      if (ev.type === "over") setDragActive(true);
      else if (ev.type === "leave") setDragActive(false);
      else if (ev.type === "drop") {
        setDragActive(false);
        const first = ev.paths.find((p) => /\.(apk|apks|xapk|apkm|zip)$/i.test(p)) || ev.paths[0];
        if (first) void installFromLocalPath(first);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.connected, optReplace, optDowngrade, config.installGrantPermissions]);

  const installFromLocalPath = async (filePath: string) => {
    if (!connection.connected) {
      setConnectModalOpen(true);
      return;
    }
    const baseName = filePath.split(/[\\/]/).pop() || filePath;
    setInstallingLocal(baseName);
    try {
      await window.mibox.installPackageFile(filePath, {
        replace: optReplace,
        downgrade: optDowngrade,
        grant: config.installGrantPermissions
      });
      await loadCatalogAndInstalled();
      notify("success", `${baseName} başarıyla Mi Box'a kuruldu!`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingLocal(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const localPath = window.mibox.getPathForFile(file);
    if (!localPath) {
      notify("error", "Dosya yolu okunamadı; lütfen Dosya Seç düğmesini kullanın.");
      return;
    }
    void installFromLocalPath(localPath);
  };

  const handlePickFile = async () => {
    const picked = await window.mibox.pickLocalFile([
      { name: "Android Paketleri (.apk, .apks, .xapk, .apkm, .zip)", extensions: ["apk", "apks", "xapk", "apkm", "zip"] }
    ]);
    if (picked) {
      await installFromLocalPath(picked);
    }
  };

  const handleInstallRemoteUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = remoteUrl.trim();
    if (!trimmed) return;
    if (!connection.connected) return setConnectModalOpen(true);
    setUrlBusy(true);
    try {
      await window.mibox.installFromUrl(trimmed);
      setRemoteUrl("");
      await loadCatalogAndInstalled();
      notify("success", "Uzak HTTPS paketi indirildi, doğrulandı ve kuruldu!");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setUrlBusy(false);
    }
  };

  const handleInstallCatalog = async (item: CatalogItem) => {
    if (!connection.connected) return setConnectModalOpen(true);
    setBusyItemId(item.id);
    try {
      if (item.type === "store" && item.storeUrl) {
        await window.mibox.openUrlOnTv(item.storeUrl);
        notify("success", `${item.name} sayfası TV ekranında açıldı`);
      } else {
        await window.mibox.installCatalogApp(item.id);
        await loadCatalogAndInstalled();
        notify("success", `${item.name} indirildi, doğrulandı ve kuruldu!`);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyItemId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (activeCat !== "Tümü" && it.category !== activeCat) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        it.package.toLowerCase().includes(q)
      );
    });
  }, [items, activeCat, search]);

  return (
    <div className="space-y-5">
      {/* HERO DRAG & DROP APK / SPLIT-BUNDLE PORTAL */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`deck-panel p-6 transition-all border-2 border-dashed ${
          dragActive
            ? "border-orange-500 bg-orange-500/10 scale-[1.005]"
            : "border-zinc-500/30"
        }`}
      >
        <div className="flex flex-col lg:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-orange-500/15 border border-orange-500/35 text-orange-500 flex items-center justify-center shrink-0">
              <UploadCloud className={`w-7 h-7 ${installingLocal ? "animate-bounce" : ""}`} />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  APK & Split Paket Sürükle-Bırak Portalı
                </h2>
                <span className="mono-metric text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
                  .APK · .APKS · .XAPK · .APKM · .ZIP
                </span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
                {installingLocal
                  ? `"${installingLocal}" paketi ayrıştırılıyor ve Mi Box'a kuruluyor...`
                  : "İndirdiğiniz tekli APK veya çok parçalı Split Bundle arşivini doğrudan bu alana bırakın; install-multiple motoru otomatik kurar."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOptReplace((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                optReplace ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-500" : "deck-module opacity-65"
              }`}
              title="Mevcut uygulamanın verisini silmeden üzerine kur (-r)"
            >
              -r Güncelle
            </button>
            <button
              type="button"
              onClick={() => setOptDowngrade((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                optDowngrade ? "bg-amber-500/15 border-amber-500/35 text-amber-500" : "deck-module opacity-65"
              }`}
              title="Eski sürüme düşürmeye izin ver (-d)"
            >
              -d Sürüm Düşür
            </button>
            <button
              type="button"
              onClick={() => void updateConfig({ installGrantPermissions: !config.installGrantPermissions })}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                config.installGrantPermissions
                  ? "bg-orange-500/15 border-orange-500/35 text-orange-500"
                  : "deck-module opacity-65"
              }`}
              title="Çalışma zamanı izinlerini kurulumda otomatik ver (-g)"
            >
              -g İzinleri Ver
            </button>

            <button
              type="button"
              disabled={installingLocal !== null}
              onClick={() => void handlePickFile()}
              className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold flex items-center gap-2 shadow-lg shadow-orange-500/20 disabled:opacity-50 cursor-pointer"
            >
              <FileArchive className="w-4 h-4" />
              {installingLocal ? "Kuruluyor..." : "Bilgisayardan Paket Seç"}
            </button>
          </div>
        </div>

        {/* Direct HTTPS URL Sideloader Bar */}
        <form
          onSubmit={(e) => void handleInstallRemoteUrl(e)}
          className="mt-4 pt-4 border-t flex flex-wrap items-center gap-2.5"
          style={{ borderColor: "var(--line)" }}
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" />
          </div>
          <input
            type="url"
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            placeholder="Doğrudan HTTPS .apk / .apks bağlantısı yapıştırıp kur (GitHub Release, F-Droid, GitLab vb.)..."
            className="deck-input flex-1 min-w-[240px] px-3.5 py-2 text-xs mono-metric"
          />
          <button
            type="submit"
            disabled={urlBusy || !remoteUrl.trim()}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-45 cursor-pointer"
          >
            {urlBusy ? "İndiriliyor & Kuruluyor..." : "URL'den İndir & Kur"}
          </button>
        </form>
      </div>

      {/* Live Store Download Progress Banner */}
      {downloadProgress && downloadProgress.taskId !== "scrcpy" && (
        <div className="deck-panel p-3.5 space-y-1.5 border border-emerald-500/35">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>{downloadProgress.label} indiriliyor ve doğrulanıyor...</span>
            <span className="mono-metric text-emerald-500">%{downloadProgress.percent}</span>
          </div>
          <div className="h-2 rounded-full bg-zinc-500/20 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-200"
              style={{ width: `${downloadProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* CURATED ANDROID TV SHOWCASE FILTER BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer ${
                activeCat === cat
                  ? "bg-zinc-900 dark:bg-white text-white dark:text-zinc-950"
                  : "deck-module deck-module-interactive"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="TV mağazasında ara..."
              className="deck-input w-full pl-9 pr-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => void window.mibox.openStorageFolder("downloads")}
            className="deck-module deck-module-interactive p-2 rounded-xl cursor-pointer"
            title="İndirilen APK Klasörünü Aç"
          >
            <FolderOpen className="w-4 h-4 text-orange-500" />
          </button>
        </div>
      </div>

      {/* SHOWCASE CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {filteredItems.map((item) => {
          const isInstalled =
            installedSet.has(item.package) ||
            (item.altPackages?.some((alt) => installedSet.has(alt)) ?? false);
          const isBusy = busyItemId === item.id;

          return (
            <div key={item.id} className="deck-panel p-4 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-500/20 to-emerald-500/20 border border-white/10 flex items-center justify-center font-black text-xs text-orange-500 shrink-0">
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-extrabold truncate">{item.name}</h3>
                        {isInstalled && (
                          <span title="TV'de Kurulu" className="shrink-0 inline-flex">
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-semibold" style={{ color: "var(--ink-3)" }}>
                        {item.author} · {item.category}
                      </div>
                    </div>
                  </div>

                  <span className="mono-metric text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-500 shrink-0">
                    {item.badge}
                  </span>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
                  {item.description}
                </p>

                <div className="flex flex-wrap items-center gap-2 text-[10px] mono-metric" style={{ color: "var(--ink-3)" }}>
                  <span className="truncate">{item.package}</span>
                  {item.sha256 && (
                    <span className="inline-flex items-center gap-1 text-emerald-500 font-bold">
                      <ShieldCheck className="w-3 h-3" />
                      SHA-256
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: "var(--line)" }}>
                <button
                  type="button"
                  onClick={() => void window.mibox.openExternal(item.website)}
                  className="px-2.5 py-1.5 rounded-lg hover:bg-zinc-500/15 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  style={{ color: "var(--ink-2)" }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Kaynak
                </button>

                <div className="flex items-center gap-1.5">
                  {isInstalled && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await window.mibox.launchApp(item.package);
                          notify("success", `${item.name} TV'de başlatıldı`);
                        } catch (err) {
                          notify("error", err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-zinc-500/15 hover:bg-zinc-500/25 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 text-emerald-500" />
                      Aç
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleInstallCatalog(item)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer ${
                      item.type === "apk"
                        ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                        : "bg-orange-500 hover:bg-orange-600 text-white"
                    }`}
                  >
                    {item.type === "apk" ? (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        {isBusy ? "Kuruluyor..." : isInstalled ? "Güncelle" : "İndir & Kur"}
                      </>
                    ) : (
                      <>
                        <Tv className="w-3.5 h-3.5" />
                        TV Mağazasında Aç
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredItems.length === 0 && (
        <div className="deck-panel p-10 text-center space-y-2">
          <Compass className="w-8 h-8 text-orange-500 mx-auto" />
          <div className="text-xs font-bold">Aramanızla eşleşen vitrin uygulaması bulunamadı.</div>
        </div>
      )}
    </div>
  );
};
