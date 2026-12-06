// electron/services/catalogService.ts — Curated Android TV App Store & Verified APK Downloader
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import AdmZip from "adm-zip";
import type { CatalogItem, DownloadProgressEvent } from "../../src/types/ipc";
import { DOWNLOAD_DIR, ensureStorageDirs } from "./paths";

export const TV_CATEGORIES = [
  "Tümü",
  "Medya & Video",
  "TV Başlatıcı",
  "Dosya & Araçlar",
  "Oyun & Akış",
  "TV Mağazası"
];

export const TV_CATALOG: CatalogItem[] = [
  {
    id: "smarttube_stable",
    name: "SmartTube (Kararlı)",
    category: "Medya & Video",
    badge: "★ En Popüler",
    icon: "▶",
    package: "org.smarttube.stable",
    altPackages: ["com.teamsmart.videomanager.tv", "com.liskovsoft.videomanager"],
    author: "Yuliskov · Açık Kaynak",
    description: "Android TV için reklamsız, SponsorBlock içerik atlama ve 4K 60fps HDR destekli gelişmiş video istemcisi.",
    type: "apk",
    url: "https://github.com/yuliskov/SmartTube/releases/download/latest/smarttube_stable.apk",
    website: "https://github.com/yuliskov/SmartTube"
  },
  {
    id: "smarttube_beta",
    name: "SmartTube (Beta)",
    category: "Medya & Video",
    badge: "Önizleme",
    icon: "⚡",
    package: "org.smarttube.beta",
    altPackages: ["com.liskovsoft.smarttubetv.beta"],
    author: "Yuliskov · Açık Kaynak",
    description: "En yeni SmartTube özelliklerini ve erken düzeltmeleri içeren test sürümü.",
    type: "apk",
    url: "https://github.com/yuliskov/SmartTube/releases/download/latest/smarttube_beta.apk",
    website: "https://github.com/yuliskov/SmartTube"
  },
  {
    id: "projectivy_launcher",
    name: "Projectivy Launcher",
    category: "TV Başlatıcı",
    badge: "★ Önerilen",
    icon: "⊞",
    package: "com.spocky.projengmenu",
    author: "Spocky",
    description: "Reklamsız, hızlı ve modern Android TV ana ekran başlatıcısı. Sponsorlu satırları ortadan kaldırır.",
    type: "apk",
    url: "https://github.com/spocky/miproja1/releases/download/4.72/ProjectivyLauncher-4.72-c97-xda-release.apk",
    sha256: "a312935837b7cf323880455c322f4c98060e3e37e8c6187963fb2c4764534aae",
    website: "https://github.com/spocky/miproja1"
  },
  {
    id: "flauncher",
    name: "FLauncher",
    category: "TV Başlatıcı",
    badge: "Ultra Hafif",
    icon: "🚀",
    package: "me.efdev.flauncher",
    author: "EtienneP · Açık Kaynak",
    description: "Sıfır reklam ve çok düşük bellek tüketimi sunan minimalist açık kaynak TV başlatıcısı.",
    type: "apk",
    url: "https://gitlab.com/flauncher/flauncher/-/releases/0.18.0/downloads/flauncher-0.18.0.apk",
    website: "https://gitlab.com/flauncher/flauncher"
  },
  {
    id: "stremio_tv",
    name: "Stremio Android TV",
    category: "Medya & Video",
    badge: "★ Çok Popüler",
    icon: "📺",
    package: "com.stremio.one",
    author: "Stremio · Açık Kaynak",
    description: "Film, dizi ve medya eklentilerini tek bir modern TV arayüzünde birleştiren medya merkezi.",
    type: "apk",
    url: "https://dl.strem.io/android/v1.10.4-androidTV/com.stremio.one-1.10.4-31048580-armeabi-v7a.apk",
    website: "https://stremio.com"
  },
  {
    id: "jellyfin_tv",
    name: "Jellyfin Android TV",
    category: "Medya & Video",
    badge: "Açık Kaynak",
    icon: "🍇",
    package: "org.jellyfin.androidtv",
    author: "Jellyfin Team",
    description: "Kendi kişisel medya sunucunuzdaki içerikleri TV ekranında reklamsız izlemenizi sağlayan istemci.",
    type: "apk",
    url: "https://github.com/jellyfin/jellyfin-androidtv/releases/download/v0.19.10/jellyfin-androidtv-v0.19.10-release.apk",
    website: "https://jellyfin.org"
  },
  {
    id: "kodi_tv",
    name: "Kodi Media Center",
    category: "Medya & Video",
    badge: "Ev Sineması",
    icon: "🍿",
    package: "org.xbmc.kodi",
    author: "Kodi Foundation",
    description: "Yerel disk, SMB/NFS ağ paylaşımları ve zengin eklenti desteğiyle kapsamlı ev sinema merkezi.",
    type: "apk",
    url: "https://mirrors.kodi.tv/releases/android/arm/kodi-21.0-Omega-armeabi-v7a.apk",
    website: "https://kodi.tv"
  },
  {
    id: "vlc_tv",
    name: "VLC for Android TV",
    category: "Medya & Video",
    badge: "Evrensel",
    icon: "🎬",
    package: "org.videolan.vlc",
    author: "VideoLAN · Açık Kaynak",
    description: "Tüm ses/video kodeklerini ve yerel ağ (SMB/UPnP) paylaşımlarını destekleyen medya oynatıcı.",
    type: "apk",
    url: "https://get.videolan.org/vlc-android/3.5.4/VLC-Android-3.5.4-arm64-v8a.apk",
    website: "https://videolan.org"
  },
  {
    id: "nova_player",
    name: "Nova Video Player",
    category: "Medya & Video",
    badge: "Açık Kaynak",
    icon: "🌟",
    package: "org.courville.nova",
    author: "Nova Team",
    description: "Otomatik afiş, özet ve altyazı eşleştirme özelliğine sahip Android TV video oynatıcısı.",
    type: "apk",
    url: "https://github.com/nova-video-player/aos-AVP/releases/download/v6.5.5/org.courville.nova-2672099-6.5.5-20261009.2113-universal-release.apk",
    sha256: "f252631680328916ed847c8c0d6711d6a9922373e54f939178c428a9b3c3e1a5",
    website: "https://github.com/nova-video-player/aos-AVP"
  },
  {
    id: "moonlight_tv",
    name: "Moonlight Game Streaming",
    category: "Oyun & Akış",
    badge: "4K 60/120Hz",
    icon: "🕹",
    package: "com.limelight",
    author: "Moonlight Stream",
    description: "Bilgisayarınızdaki oyunları (Sunshine / Gamestream) ultra düşük gecikmeyle TV'ye aktarır.",
    type: "apk",
    url: "https://github.com/moonlight-stream/moonlight-android/releases/latest/download/app-nonRoot-release.apk",
    website: "https://moonlight-stream.org"
  },
  {
    id: "anexplorer_tv",
    name: "AnExplorer TV File Manager",
    category: "Dosya & Araçlar",
    badge: "Dosya Yöneticisi",
    icon: "📁",
    package: "dev.dworks.apps.anexplorer",
    author: "DWorks",
    description: "Kumanda uyumlu çift panelli TV dosya, USB bellek ve ağ paylaşımı yöneticisi.",
    type: "apk",
    url: "https://raw.githubusercontent.com/1hakr/data/master/apps/files/otherTelevisionFree-release.apk",
    website: "https://anexplorer.io/download/tv"
  },
  {
    id: "button_mapper",
    name: "Button Mapper",
    category: "Dosya & Araçlar",
    badge: "Play Store",
    icon: "🎮",
    package: "flar2.homebutton",
    author: "flar2",
    description: "Kumanda üzerindeki kısayol tuşlarını istediğiniz uygulamaya yeniden atamanızı sağlar.",
    type: "store",
    storeUrl: "https://play.google.com/store/apps/details?id=flar2.homebutton",
    website: "https://buttonmapper.com"
  },
  {
    id: "sftv",
    name: "Send Files to TV",
    category: "Dosya & Araçlar",
    badge: "Play Store",
    icon: "📨",
    package: "com.yablio.sendfilestotv",
    author: "Yablio",
    description: "Telefon ile TV arasında aynı Wi-Fi üzerinden kablosuz dosya gönderimi sağlar.",
    type: "store",
    storeUrl: "https://play.google.com/store/apps/details?id=com.yablio.sendfilestotv",
    website: "https://play.google.com/store/apps/details?id=com.yablio.sendfilestotv"
  },
  {
    id: "aurora_store",
    name: "Aurora Store",
    category: "TV Mağazası",
    badge: "Açık Kaynak",
    icon: "🏪",
    package: "com.aurora.store",
    author: "Aurora OSS",
    description: "Açık kaynak alternatif uygulama mağazası istemcisi.",
    type: "apk",
    url: "https://gitlab.com/-/project/6922885/uploads/245eec8867a47057cbc54535f73b32ee/AuroraStore-4.8.4.apk",
    website: "https://auroraoss.com"
  }
];

const MAX_APK_BYTES = 512 * 1024 * 1024;

function fetchHttpsWithRedirects(
  urlStr: string,
  destPath: string,
  onProgress: (downloaded: number, total: number) => void,
  redirectsLeft = 6
): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "https:") {
      reject(new Error("Güvenlik nedeniyle yalnızca HTTPS bağlantılarından indirme yapılabilir."));
      return;
    }

    const req = https.get(
      urlStr,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MiBoxKonsol/2.0"
        },
        timeout: 30000
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error("Çok fazla yönlendirme (redirect) tespit edildi."));
            return;
          }
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          fetchHttpsWithRedirects(nextUrl, destPath, onProgress, redirectsLeft - 1).then(resolve, reject);
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`İndirme başarısız oldu (HTTP ${status}).`));
          return;
        }

        const total = Number(res.headers["content-length"] || 0);
        if (total > MAX_APK_BYTES) {
          res.destroy();
          reject(new Error("APK boyutu izin verilen sınırı (512 MB) aşıyor."));
          return;
        }

        const hash = crypto.createHash("sha256");
        const out = fs.createWriteStream(destPath);
        let downloaded = 0;

        res.on("data", (chunk: Buffer) => {
          downloaded += chunk.length;
          if (downloaded > MAX_APK_BYTES) {
            res.destroy(new Error("APK boyutu 512 MB sınırını aştı."));
            return;
          }
          hash.update(chunk);
          onProgress(downloaded, total);
        });

        res.pipe(out);

        out.on("finish", () => {
          out.close(() => {
            if (total > 0 && downloaded !== total) {
              reject(new Error("İndirme eksik tamamlandı."));
              return;
            }
            resolve(hash.digest("hex"));
          });
        });

        res.on("error", (err) => {
          out.destroy();
          reject(err);
        });
        out.on("error", reject);
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("İndirme bağlantısı zaman aşımına uğradı."));
    });
    req.on("error", reject);
  });
}

export async function downloadCatalogApk(
  item: CatalogItem,
  onProgress: (ev: DownloadProgressEvent) => void
): Promise<string> {
  if (item.type === "store" || !item.url) {
    throw new Error("Bu uygulama Play Store üzerinden açılır; doğrudan APK indirmesi yoktur.");
  }

  ensureStorageDirs();
  const partPath = path.join(DOWNLOAD_DIR, `${item.id}-${Date.now()}.apk.part`);
  const finalPath = partPath.slice(0, -5);

  try {
    const sha256 = await fetchHttpsWithRedirects(item.url, partPath, (downloaded, total) => {
      onProgress({
        taskId: item.id,
        label: item.name,
        downloadedBytes: downloaded,
        totalBytes: total,
        percent: total > 0 ? Math.round((downloaded / total) * 100) : 0
      });
    });

    if (item.sha256 && sha256.toLowerCase() !== item.sha256.toLowerCase()) {
      throw new Error("İndirilen dosyanın SHA-256 doğrulaması eşleşmedi; güvenlik için kurulum iptal edildi.");
    }

    // Validate APK archive contains AndroidManifest.xml
    const zip = new AdmZip(partPath);
    const manifest = zip.getEntry("AndroidManifest.xml");
    if (!manifest || manifest.header.size <= 0) {
      throw new Error("İndirilen dosya geçerli bir Android APK paketi değil (AndroidManifest.xml eksik).");
    }

    fs.renameSync(partPath, finalPath);
    return finalPath;
  } catch (err) {
    if (fs.existsSync(partPath)) {
      try { fs.unlinkSync(partPath); } catch { /* ignore */ }
    }
    throw err;
  }
}

export async function downloadCustomUrlPackage(
  rawUrl: string,
  onProgress: (ev: DownloadProgressEvent) => void
): Promise<string> {
  const cleanUrl = rawUrl.trim();
  const parsed = new URL(cleanUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("Güvenlik nedeniyle yalnızca HTTPS adreslerinden paket indirilebilir.");
  }

  ensureStorageDirs();
  const urlPathLower = parsed.pathname.toLowerCase();
  const ext = [".apks", ".xapk", ".apkm", ".zip"].find((e) => urlPathLower.endsWith(e)) || ".apk";
  const baseLabel = path.basename(parsed.pathname) || `uzak-paket${ext}`;
  const partPath = path.join(DOWNLOAD_DIR, `url-${Date.now()}${ext}.part`);
  const finalPath = partPath.slice(0, -5);

  try {
    await fetchHttpsWithRedirects(cleanUrl, partPath, (downloaded, total) => {
      onProgress({
        taskId: "custom-url",
        label: baseLabel,
        downloadedBytes: downloaded,
        totalBytes: total,
        percent: total > 0 ? Math.round((downloaded / total) * 100) : 50
      });
    });

    // Verify downloaded file is a valid APK or Split-APK ZIP archive
    const zip = new AdmZip(partPath);
    const entries = zip.getEntries();
    const hasManifest = entries.some((e) => e.entryName === "AndroidManifest.xml" && e.header.size > 0);
    const hasSplitApks = entries.some((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith(".apk"));
    if (!hasManifest && !hasSplitApks) {
      throw new Error("İndirilen bağlantı geçerli bir APK veya Split-APK paketi içermiyor.");
    }

    fs.renameSync(partPath, finalPath);
    return finalPath;
  } catch (err) {
    if (fs.existsSync(partPath)) {
      try { fs.unlinkSync(partPath); } catch { /* ignore */ }
    }
    throw err;
  }
}
