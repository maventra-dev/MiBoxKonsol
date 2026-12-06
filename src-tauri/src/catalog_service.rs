// src-tauri/src/catalog_service.rs — Curated Android TV Store & Verified HTTPS APK Downloader
use crate::models::{CatalogItem, DownloadProgressEvent};
use crate::paths::{download_dir, ensure_storage_dirs};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use zip::ZipArchive;

const MAX_APK_BYTES: u64 = 512 * 1024 * 1024;

pub fn tv_categories() -> Vec<String> {
    vec![
        "Tümü",
        "Medya & Video",
        "TV Başlatıcı",
        "Dosya & Araçlar",
        "Oyun & Akış",
        "TV Mağazası",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

pub fn tv_catalog() -> Vec<CatalogItem> {
    vec![
        CatalogItem {
            id: "smarttube_stable".into(),
            name: "SmartTube (Kararlı)".into(),
            category: "Medya & Video".into(),
            badge: "★ En Popüler".into(),
            icon: "▶".into(),
            package: "org.smarttube.stable".into(),
            alt_packages: Some(vec!["com.teamsmart.videomanager.tv".into(), "com.liskovsoft.videomanager".into()]),
            author: "Yuliskov · Açık Kaynak".into(),
            description: "Android TV için reklamsız, SponsorBlock içerik atlama ve 4K 60fps HDR destekli gelişmiş video istemcisi.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/yuliskov/SmartTube/releases/download/latest/smarttube_stable.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://github.com/yuliskov/SmartTube".into(),
        },
        CatalogItem {
            id: "smarttube_beta".into(),
            name: "SmartTube (Beta)".into(),
            category: "Medya & Video".into(),
            badge: "Önizleme".into(),
            icon: "⚡".into(),
            package: "org.smarttube.beta".into(),
            alt_packages: Some(vec!["com.liskovsoft.smarttubetv.beta".into()]),
            author: "Yuliskov · Açık Kaynak".into(),
            description: "En yeni SmartTube özelliklerini ve erken düzeltmeleri içeren test sürümü.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/yuliskov/SmartTube/releases/download/latest/smarttube_beta.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://github.com/yuliskov/SmartTube".into(),
        },
        CatalogItem {
            id: "projectivy_launcher".into(),
            name: "Projectivy Launcher".into(),
            category: "TV Başlatıcı".into(),
            badge: "★ Önerilen".into(),
            icon: "⊞".into(),
            package: "com.spocky.projengmenu".into(),
            alt_packages: None,
            author: "Spocky".into(),
            description: "Reklamsız, hızlı ve modern Android TV ana ekran başlatıcısı. Sponsorlu satırları ortadan kaldırır.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/spocky/miproja1/releases/download/4.72/ProjectivyLauncher-4.72-c97-xda-release.apk".into()),
            sha256: Some("a312935837b7cf323880455c322f4c98060e3e37e8c6187963fb2c4764534aae".into()),
            store_url: None,
            website: "https://github.com/spocky/miproja1".into(),
        },
        CatalogItem {
            id: "flauncher".into(),
            name: "FLauncher".into(),
            category: "TV Başlatıcı".into(),
            badge: "Ultra Hafif".into(),
            icon: "🚀".into(),
            package: "me.efdev.flauncher".into(),
            alt_packages: None,
            author: "EtienneP · Açık Kaynak".into(),
            description: "Sıfır reklam ve çok düşük bellek tüketimi sunan minimalist açık kaynak TV başlatıcısı.".into(),
            item_type: "apk".into(),
            url: Some("https://gitlab.com/flauncher/flauncher/-/releases/0.18.0/downloads/flauncher-0.18.0.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://gitlab.com/flauncher/flauncher".into(),
        },
        CatalogItem {
            id: "stremio_tv".into(),
            name: "Stremio Android TV".into(),
            category: "Medya & Video".into(),
            badge: "★ Çok Popüler".into(),
            icon: "📺".into(),
            package: "com.stremio.one".into(),
            alt_packages: None,
            author: "Stremio · Açık Kaynak".into(),
            description: "Film, dizi ve medya eklentilerini tek bir modern TV arayüzünde birleştiren medya merkezi.".into(),
            item_type: "apk".into(),
            url: Some("https://dl.strem.io/android/v1.10.4-androidTV/com.stremio.one-1.10.4-31048580-armeabi-v7a.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://stremio.com".into(),
        },
        CatalogItem {
            id: "jellyfin_tv".into(),
            name: "Jellyfin Android TV".into(),
            category: "Medya & Video".into(),
            badge: "Açık Kaynak".into(),
            icon: "🍇".into(),
            package: "org.jellyfin.androidtv".into(),
            alt_packages: None,
            author: "Jellyfin Team".into(),
            description: "Kendi kişisel medya sunucunuzdaki içerikleri TV ekranında reklamsız izlemenizi sağlayan istemci.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/jellyfin/jellyfin-androidtv/releases/download/v0.19.10/jellyfin-androidtv-v0.19.10-release.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://jellyfin.org".into(),
        },
        CatalogItem {
            id: "kodi_tv".into(),
            name: "Kodi Media Center".into(),
            category: "Medya & Video".into(),
            badge: "Ev Sineması".into(),
            icon: "🍿".into(),
            package: "org.xbmc.kodi".into(),
            alt_packages: None,
            author: "Kodi Foundation".into(),
            description: "Yerel disk, SMB/NFS ağ paylaşımları ve zengin eklenti desteğiyle kapsamlı ev sinema merkezi.".into(),
            item_type: "apk".into(),
            url: Some("https://mirrors.kodi.tv/releases/android/arm/kodi-21.0-Omega-armeabi-v7a.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://kodi.tv".into(),
        },
        CatalogItem {
            id: "vlc_tv".into(),
            name: "VLC for Android TV".into(),
            category: "Medya & Video".into(),
            badge: "Evrensel".into(),
            icon: "🎬".into(),
            package: "org.videolan.vlc".into(),
            alt_packages: None,
            author: "VideoLAN · Açık Kaynak".into(),
            description: "Tüm ses/video kodeklerini ve yerel ağ (SMB/UPnP) paylaşımlarını destekleyen medya oynatıcı.".into(),
            item_type: "apk".into(),
            url: Some("https://get.videolan.org/vlc-android/3.5.4/VLC-Android-3.5.4-arm64-v8a.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://videolan.org".into(),
        },
        CatalogItem {
            id: "nova_player".into(),
            name: "Nova Video Player".into(),
            category: "Medya & Video".into(),
            badge: "Açık Kaynak".into(),
            icon: "🌟".into(),
            package: "org.courville.nova".into(),
            alt_packages: None,
            author: "Nova Team".into(),
            description: "Otomatik afiş, özet ve altyazı eşleştirme özelliğine sahip Android TV video oynatıcısı.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/nova-video-player/aos-AVP/releases/download/v6.5.5/org.courville.nova-2672099-6.5.5-20261009.2113-universal-release.apk".into()),
            sha256: Some("f252631680328916ed847c8c0d6711d6a9922373e54f939178c428a9b3c3e1a5".into()),
            store_url: None,
            website: "https://github.com/nova-video-player/aos-AVP".into(),
        },
        CatalogItem {
            id: "moonlight_tv".into(),
            name: "Moonlight Game Streaming".into(),
            category: "Oyun & Akış".into(),
            badge: "4K 60/120Hz".into(),
            icon: "🕹".into(),
            package: "com.limelight".into(),
            alt_packages: None,
            author: "Moonlight Stream".into(),
            description: "Bilgisayarınızdaki oyunları (Sunshine / Gamestream) ultra düşük gecikmeyle TV'ye aktarır.".into(),
            item_type: "apk".into(),
            url: Some("https://github.com/moonlight-stream/moonlight-android/releases/latest/download/app-nonRoot-release.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://moonlight-stream.org".into(),
        },
        CatalogItem {
            id: "anexplorer_tv".into(),
            name: "AnExplorer TV File Manager".into(),
            category: "Dosya & Araçlar".into(),
            badge: "Dosya Yöneticisi".into(),
            icon: "📁".into(),
            package: "dev.dworks.apps.anexplorer".into(),
            alt_packages: None,
            author: "DWorks".into(),
            description: "Kumanda uyumlu çift panelli TV dosya, USB bellek ve ağ paylaşımı yöneticisi.".into(),
            item_type: "apk".into(),
            url: Some("https://raw.githubusercontent.com/1hakr/data/master/apps/files/otherTelevisionFree-release.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://anexplorer.io/download/tv".into(),
        },
        CatalogItem {
            id: "button_mapper".into(),
            name: "Button Mapper".into(),
            category: "Dosya & Araçlar".into(),
            badge: "Play Store".into(),
            icon: "🎮".into(),
            package: "flar2.homebutton".into(),
            alt_packages: None,
            author: "flar2".into(),
            description: "Kumanda üzerindeki kısayol tuşlarını istediğiniz uygulamaya yeniden atamanızı sağlar.".into(),
            item_type: "store".into(),
            url: None,
            sha256: None,
            store_url: Some("https://play.google.com/store/apps/details?id=flar2.homebutton".into()),
            website: "https://buttonmapper.com".into(),
        },
        CatalogItem {
            id: "sftv".into(),
            name: "Send Files to TV".into(),
            category: "Dosya & Araçlar".into(),
            badge: "Play Store".into(),
            icon: "📨".into(),
            package: "com.yablio.sendfilestotv".into(),
            alt_packages: None,
            author: "Yablio".into(),
            description: "Telefon ile TV arasında aynı Wi-Fi üzerinden kablosuz dosya gönderimi sağlar.".into(),
            item_type: "store".into(),
            url: None,
            sha256: None,
            store_url: Some("https://play.google.com/store/apps/details?id=com.yablio.sendfilestotv".into()),
            website: "https://play.google.com/store/apps/details?id=com.yablio.sendfilestotv".into(),
        },
        CatalogItem {
            id: "aurora_store".into(),
            name: "Aurora Store".into(),
            category: "TV Mağazası".into(),
            badge: "Açık Kaynak".into(),
            icon: "🏪".into(),
            package: "com.aurora.store".into(),
            alt_packages: None,
            author: "Aurora OSS".into(),
            description: "Açık kaynak alternatif uygulama mağazası istemcisi.".into(),
            item_type: "apk".into(),
            url: Some("https://gitlab.com/-/project/6922885/uploads/245eec8867a47057cbc54535f73b32ee/AuroraStore-4.8.4.apk".into()),
            sha256: None,
            store_url: None,
            website: "https://auroraoss.com".into(),
        },
    ]
}

pub async fn download_https_verified<F>(
    url: &str,
    dest: &PathBuf,
    task_id: &str,
    label: &str,
    on_progress: F,
) -> Result<String, String>
where
    F: Fn(DownloadProgressEvent),
{
    if !url.trim().to_lowercase().starts_with("https://") {
        return Err("Güvenlik nedeniyle yalnızca HTTPS bağlantılarından indirme yapılabilir.".into());
    }

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) MiBoxKonsol/3.0")
        .redirect(reqwest::redirect::Policy::limited(6))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("İndirme başarısız oldu (HTTP {}).", resp.status()));
    }

    let total = resp.content_length().unwrap_or(0);
    if total > MAX_APK_BYTES {
        return Err("APK boyutu izin verilen sınırı (512 MB) aşıyor.".into());
    }

    let mut file = File::create(dest).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        if downloaded > MAX_APK_BYTES {
            return Err("APK boyutu 512 MB sınırını aştı.".into());
        }
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        let pct = if total > 0 { (downloaded * 100) / total } else { 50 };
        on_progress(DownloadProgressEvent {
            task_id: task_id.to_string(),
            label: label.to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total,
            percent: pct,
        });
    }
    file.flush().map_err(|e| e.to_string())?;
    let hex_digest = format!("{:x}", hasher.finalize());
    Ok(hex_digest)
}

fn verify_apk_or_bundle_zip(path: &PathBuf) -> Result<(), String> {
    let f = File::open(path).map_err(|_| "İndirilen paket açılamadı.".to_string())?;
    let mut archive = ZipArchive::new(f).map_err(|_| "İndirilen dosya geçerli bir ZIP/APK arşivi değil.".to_string())?;
    let mut valid = false;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let nm = entry.name().to_lowercase();
            if (entry.name() == "AndroidManifest.xml" && entry.size() > 0) || nm.ends_with(".apk") {
                valid = true;
                break;
            }
        }
    }
    if !valid {
        return Err("İndirilen dosya geçerli bir Android APK veya Split-APK paketi değil.".into());
    }
    Ok(())
}

pub async fn download_catalog_apk<F>(item: &CatalogItem, on_progress: F) -> Result<PathBuf, String>
where
    F: Fn(DownloadProgressEvent),
{
    let Some(url) = item.url.as_deref() else {
        return Err("Bu uygulama Play Store üzerinden açılır.".into());
    };
    ensure_storage_dirs();
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let part = download_dir().join(format!("{}-{}.apk.part", item.id, ts));
    let final_path = download_dir().join(format!("{}-{}.apk", item.id, ts));

    let res = async {
        let sha = download_https_verified(url, &part, &item.id, &item.name, on_progress).await?;
        if let Some(expected) = &item.sha256 {
            if !sha.eq_ignore_ascii_case(expected) {
                return Err("SHA-256 bütünlük doğrulaması eşleşmedi; kurulum iptal edildi.".into());
            }
        }
        verify_apk_or_bundle_zip(&part)?;
        fs::rename(&part, &final_path).map_err(|e| e.to_string())?;
        Ok(final_path)
    }
    .await;

    if res.is_err() {
        let _ = fs::remove_file(&part);
    }
    res
}

pub async fn download_custom_url_package<F>(raw_url: &str, on_progress: F) -> Result<PathBuf, String>
where
    F: Fn(DownloadProgressEvent),
{
    let clean = raw_url.trim();
    ensure_storage_dirs();
    let lower = clean.to_lowercase();
    let ext = [".apks", ".xapk", ".apkm", ".zip"]
        .into_iter()
        .find(|e| lower.ends_with(e))
        .unwrap_or(".apk");
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let label = clean.rsplit('/').next().unwrap_or("uzak-paket");
    let part = download_dir().join(format!("url-{}{}.part", ts, ext));
    let final_path = download_dir().join(format!("url-{}{}", ts, ext));

    let res = async {
        download_https_verified(clean, &part, "custom-url", label, on_progress).await?;
        verify_apk_or_bundle_zip(&part)?;
        fs::rename(&part, &final_path).map_err(|e| e.to_string())?;
        Ok(final_path)
    }
    .await;

    if res.is_err() {
        let _ = fs::remove_file(&part);
    }
    res
}
