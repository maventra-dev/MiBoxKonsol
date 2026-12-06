// src-tauri/src/debloat_db.rs — Curated Android TV / Xiaomi Mi Box Debloat DB & 6 Profiles
use crate::models::DebloatProfile;
use crate::paths::{ensure_storage_dirs, DATA_ROOT};
use crate::sanitize::is_valid_package_name;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DebloatEntry {
    pub pkg: String,
    pub name: String,
    pub desc: String,
}

pub struct PackageMetaLookup {
    pub category: Option<String>,
    pub name: String,
    pub desc: String,
    pub uad_removal: String,
    pub uad_list: String,
    pub needed_by: Vec<String>,
}

fn e(pkg: &str, name: &str, desc: &str) -> DebloatEntry {
    DebloatEntry {
        pkg: pkg.into(),
        name: name.into(),
        desc: desc.into(),
    }
}

pub static GUVENLI_LIST: Lazy<Vec<DebloatEntry>> = Lazy::new(|| {
    vec![
        e("com.google.android.tvrecommendations", "TV Öneriler Satırı", "Ana ekrandaki sponsorlu öneri satırlarını kaldırır, arayüzü belirgin şekilde hızlandırır."),
        e("com.google.android.apps.tv.launcherx.playnext", "Google TV Sırada Ne Var", "Google TV ana ekranındaki sponsorlu içerik ve öneri akışı."),
        e("com.xm.webcontent", "Xiaomi Web Reklam Servisi", "Xiaomi arayüzündeki reklam ve sponsorlu web önerilerini çeker. Güvenle kapatılabilir."),
        e("com.xiaomi.statistic", "Xiaomi Telemetri", "Arka planda kullanım istatistiklerini gönderir; kapatılması RAM ve CPU kazandırır."),
        e("com.miui.tv.analytics", "MIUI TV Analitik", "Xiaomi TV kullanıcı davranış analitiği servisi."),
        e("com.miui.analytics", "Mi Analitik", "Xiaomi sistem analitik toplayıcısı."),
        e("com.android.adservices.api", "Android Reklam Servisleri", "Reklam kimliği ve izleme API bileşeni."),
        e("com.mitv.tvhome.mitvplus", "Mi TV Plus", "Ücretsiz reklamlı kanal satırları sunar. Kullanılmıyorsa kaldırılabilir."),
        e("com.mitv.tvhome.michannel", "Mi Kanal Entegrasyonu", "Xiaomi canlı kanal öneri entegrasyonu."),
        e("com.mitv.tvhome.oemtab", "Mi TV OEM Sekmesi", "Ana ekrandaki üretici tanıtım sekmesi."),
        e("com.xiaomi.mitv.pay", "Mi Ödeme TV", "Xiaomi TV içi ödeme servisi."),
        e("com.xiaomo.tv.milegal", "Xiaomi Yasal Şartlar", "İlk kurulum sonrası gereksiz yasal bildirim servisi."),
        e("com.mitv.gallery", "Mi Galeri", "Ön yüklü Xiaomi fotoğraf galerisi."),
        e("com.xiaomi.mimusic2", "Mi Müzik", "Ön yüklü Xiaomi müzik uygulaması."),
        e("com.xiaomi.android.tvsetup.partnercustomizer", "Xiaomi Partner Özelleştirici", "İlk kurulum bölge/operatör özelleştirme artığı."),
        e("com.xiaomi.tvqs.overseas", "Xiaomi Yurt Dışı Telemetri", "Bölgesel telemetri ve hızlı ayar artığı."),
        e("com.xiaomi.mitv.updateservice", "Xiaomi TV Güncelleme Servisi", "Üretici ek uygulama güncelleme servisi."),
        e("com.google.android.feedback", "Google Geri Bildirim", "Hata raporlama aracı; TV kullanımında gereksiz."),
        e("com.google.android.feedbacktv", "TV Geri Bildirim", "Android TV hata bildirme servisi."),
        e("com.google.android.setupwizard", "Kurulum Sihirbazı", "İlk kurulum tamamlandıktan sonra gereksizdir."),
        e("com.google.android.onetimeinitializer", "İlk Kurulum Başlatıcı", "Kurulum sonrası çalışmasına gerek olmayan servis."),
        e("com.google.android.partnersetup", "Partner Kurulum", "Üretici/operatör ortaklık yapılandırması."),
        e("com.android.tungsten.setupwraith", "Kurulum Artık Servisi", "Eski Android TV kurulum yardımcısı."),
        e("com.google.android.tungsten.setupwraith", "Google TV Kurulum Hayaleti", "Özel başlatıcı seçimini kilitleyebilen kurulum servisi."),
        e("com.android.printspooler", "Yazdırma Biriktiricisi", "TV cihazlarında yazıcı kuyruğu gereksizdir."),
        e("com.android.bips", "Dahili Yazdırma Servisi", "Ağ yazıcısı tarama servisi; arka plan belleği tüketir."),
        e("com.google.android.printservice.recommendation", "Yazıcı Öneri Servisi", "Ağda sürekli yazıcı arayan arka plan servisi."),
        e("com.android.stk", "SIM Araç Takımı", "TV kutularında SIM kart bulunmaz."),
        e("com.android.cellbroadcastreceiver", "Hücre Yayını Alıcısı", "Mobil şebeke acil durum mesaj alıcısı; TV'de gereksiz."),
        e("com.google.android.cellbroadcastreceiver", "Google Hücre Yayını", "Mobil baz istasyonu uyarı servisi; TV'de gereksiz."),
        e("com.android.smspush", "WAP SMS Push", "Mobil SMS tetikleme servisi; TV'de gereksiz."),
        e("com.google.android.emergencyassist", "Acil Durum Yardımı", "Telefonlar için tasarlanmış acil yardım bileşeni."),
        e("com.android.companiondevicemanager", "Refakatçi Cihaz Yöneticisi", "Akıllı saat/bileklik eşleştirme servisi."),
        e("com.google.android.projection.gearhead", "Android Auto", "Araç içi ekran yansıtma bileşeni."),
        e("com.google.ar.lens", "Google Lens", "Kamera tabanlı görsel arama."),
        e("com.google.android.apps.maps", "Google Haritalar", "TV'de kullanılmayan harita servisi."),
        e("com.google.android.apps.translate", "Google Çeviri", "TV'de kullanılmayan çeviri uygulaması."),
        e("com.google.android.apps.wellbeing", "Dijital Denge", "Ekran süresi takip servisi."),
        e("com.google.android.apps.docs", "Google Dokümanlar", "Ofis uygulaması."),
        e("com.google.android.apps.drive", "Google Drive", "Bulut depolama istemcisi."),
        e("com.google.android.apps.calendar", "Google Takvim", "Takvim uygulaması."),
        e("com.google.android.syncadapters.calendar", "Takvim Senkronizasyonu", "Arka plan takvim eşitleme servisi."),
        e("com.google.android.syncadapters.contacts", "Kişi Senkronizasyonu", "Arka plan rehber eşitleme servisi."),
        e("com.google.android.contacts", "Google Kişiler", "Telefon rehberi uygulaması."),
        e("com.google.android.apps.gmail", "Gmail", "E-posta istemcisi."),
        e("com.google.android.apps.messaging", "Mesajlar", "SMS istemcisi."),
        e("com.google.android.apps.dialer", "Telefon Çevirici", "Sesli arama istemcisi."),
        e("com.google.android.videos", "Google TV Filmler", "Film kiralama mağaza uygulaması."),
        e("com.google.android.music", "Play Müzik (Eski)", "Kullanımdan kalkmış müzik uygulaması."),
        e("com.google.android.books", "Play Kitaplar", "E-kitap okuyucu."),
        e("com.google.android.play.games", "Play Oyunlar", "Google oyun profili servisi; kullanılmıyorsa kapatılabilir."),
        e("com.google.android.apps.games.tv", "Oyunlar TV", "TV oyun vitrini."),
        e("com.google.android.apps.photos.tv", "Fotoğraflar TV", "TV fotoğraf galerisi."),
        e("com.google.android.backuptransport", "Bulut Yedek Taşıyıcı", "Google bulut yedekleme servisi."),
        e("com.google.android.gms.supervision", "Ebeveyn Denetimi", "Family Link denetim modülü."),
        e("com.google.android.apps.kids.familylink", "Family Link", "Çocuk hesabı denetimi."),
        e("com.android.dreams.basic", "Temel Ekran Koruyucu", "Klasik renkli ekran koruyucu."),
        e("com.android.dreams.phototable", "Fotoğraf Masası", "Slayt ekran koruyucu."),
        e("com.android.wallpaper.livepicker", "Canlı Duvar Kağıdı Seçici", "Hareketli arka plan seçici."),
        e("com.android.wallpaperbackup", "Duvar Kağıdı Yedeği", "Duvar kağıdı bulut yedekleme birimi."),
        e("com.android.bookmarkprovider", "Yer İmi Sağlayıcısı", "Tarayıcı yer imi tablosu."),
        e("com.facebook.system", "Facebook Sistem Servisi", "Ön yüklü Facebook arka plan yükleyicisi."),
        e("com.facebook.appmanager", "Facebook Uygulama Yöneticisi", "Ön yüklü Facebook güncelleyicisi."),
        e("com.facebook.services", "Facebook Arka Plan Servisi", "Ön yüklü Facebook bildirim servisi."),
        e("fusion.android.tv.demo", "Mağaza Demo Modu", "Teşhir ürünü tanıtım videosu döngüsü."),
        e("com.tcl.exhibit", "TCL Mağaza Modu", "TCL teşhir vitrini."),
        e("com.tcl.ocean.instructions", "TCL Kullanım Kılavuzu", "Yerleşik kılavuz uygulaması."),
        e("org.droidtv.eum", "Philips EUM Sözleşme", "Üretici sözleşme ekranı."),
        e("org.droidtv.android.fitness", "Fitness TV", "Ön yüklü egzersiz uygulaması."),
        e("com.netflix.ninja", "Netflix (Android TV)", "Ön yüklü Netflix istemcisi; kullanmıyorsanız kapatılabilir."),
        e("com.amazon.amazonvideo.livingroom", "Prime Video TV", "Ön yüklü Prime Video istemcisi; isteğe bağlı."),
        e("com.disney.disneyplus", "Disney+", "Ön yüklü Disney+ istemcisi; isteğe bağlı."),
        e("com.spotify.tv.android", "Spotify TV", "Ön yüklü Spotify istemcisi; isteğe bağlı."),
        e("com.spotify.tv", "Spotify TV (Eski)", "Ön yüklü Spotify paketi."),
        e("com.google.android.youtube.tvmusic", "YouTube Music TV", "Ön yüklü YouTube Music vitrini."),
        e("com.google.android.apps.youtube.kids.tv", "YouTube Kids TV", "Çocuklar için YouTube uygulaması."),
    ]
});

pub static OPSIYONEL_LIST: Lazy<Vec<DebloatEntry>> = Lazy::new(|| {
    vec![
        e("com.google.android.apps.mediashell", "Chromecast Alıcısı (Cast)", "Telefondan TV'ye ekran/video yansıtma servisi. Cast kullanıyorsanız KAPATMAYIN."),
        e("com.google.android.katniss", "Google Asistan (Sesli Arama)", "Kumandadaki mikrofon tuşu ile sesli komut servisi."),
        e("com.google.android.tvlauncher", "Android TV Ana Ekran (Launcher)", "Sadece Projectivy veya FLauncher gibi alternatif bir başlatıcı kurduktan sonra devre dışı bırakın!"),
        e("com.google.android.apps.tv.launcherx", "Google TV Ana Ekran (LauncherX)", "Sadece alternatif bir başlatıcı kuruluysa kapatın!"),
        e("com.google.android.leanbacklauncher", "Leanback Başlatıcı", "Klasik arayüz başlatıcısı; alternatif kuruluysa kapatılabilir."),
        e("com.google.android.webview", "Android System WebView", "Bazı giriş ekranları ve web tabanlı uygulamalar buna ihtiyaç duyar."),
        e("com.google.android.tv.inputmethod", "Android TV Ekran Klavyesi", "Alternatif klavye kurulu değilse devre dışı bırakmayın."),
        e("com.google.android.inputmethod.latin", "Gboard Klavye", "Google ekran klavyesi."),
        e("com.google.android.tts", "Google Metin Okuma (TTS)", "Sesli okuma motoru."),
        e("com.google.android.marvin.talkback", "TalkBack Ekran Okuyucu", "Erişilebilirlik ekran okuyucusu."),
        e("com.mitv.videoplayer", "Mi Video Oynatıcı", "VLC veya Kodi kullanıyorsanız kapatılabilir."),
        e("com.xiaomi.mitv.mediaexplorer", "Mi Medya Tarayıcı", "Alternatif dosya yöneticisi varsa kapatılabilir."),
        e("com.xiaomi.mitv.smartshare", "Mi Smart Share", "Xiaomi Miracast ekran paylaşımı."),
        e("com.google.android.apps.tv.dreamx", "Google TV Ambiyans Ekranı", "Fotoğraf/saat ekran koruyucu."),
        e("com.google.android.gms.location.history", "Google Konum Geçmişi", "Konum tarihçesi modülü."),
        e("com.google.android.captiveportallogin", "Otel/Kafe Ağ Girişi", "Şifreli portal Wi-Fi ağlarına giriş ekranı."),
    ]
});

pub static RISKLI_LIST: Lazy<Vec<DebloatEntry>> = Lazy::new(|| {
    vec![
        e("com.google.android.gms", "Google Play Servisleri", "KRİTİK: YouTube, Play Store ve oturum açma işlemleri buna bağlıdır."),
        e("com.android.vending", "Google Play Store", "Resmi uygulama mağazası ve lisans doğrulayıcı."),
        e("com.google.android.gsf", "Google Servis Çerçevesi", "Google hesap kimlik doğrulama altyapısı."),
        e("com.google.android.tv", "Android TV Çekirdek Servisi", "Sistem TV kanal ve giriş altyapısı."),
        e("com.google.android.tv.remote.service", "Android TV Telefon Kumanda Servisi", "Google TV telefon kumandası bağlantısını sağlar."),
        e("com.android.settings", "Sistem Ayarları", "Wi-Fi, Bluetooth ve cihaz ayar menüsü."),
        e("com.android.systemui", "Sistem Arayüzü (SystemUI)", "Ses çubuğu, bildirimler ve ekran katmanı."),
        e("com.google.android.networkstack", "Ağ Yığını (NetworkStack)", "Wi-Fi ve Ethernet IP bağlantısını yönetir."),
    ]
});

pub static DOKUNMA_LIST: Lazy<Vec<DebloatEntry>> = Lazy::new(|| {
    vec![
        e("com.android.shell", "ADB Kabuk Servisi", "ASLA KALDIRMAYIN: Bilgisayar ADB bağlantısını tamamen keser!"),
        e("com.android.bluetooth", "Bluetooth Servisi", "ASLA KALDIRMAYIN: Bluetooth Mi Box kumandasını devre dışı bırakır!"),
        e("com.dolby.android.audio.service", "Dolby Ses İşlemcisi", "ASLA KALDIRMAYIN: HDMI ses çıkışını tamamen bozabilir!"),
        e("com.droidlogic", "Amlogic / Droidlogic Donanım Sürücüsü", "ASLA KALDIRMAYIN: Video çözücü ve işlemci güç yönetimini sağlar!"),
        e("com.android.providers.settings", "Sistem Ayar Veritabanı", "ASLA KALDIRMAYIN: Cihazın açılışta takılmasına (bootloop) yol açar!"),
    ]
});

static FAST_INDEX: Lazy<HashMap<String, (String, String, String)>> = Lazy::new(|| {
    let mut map = HashMap::new();
    for (cat, list) in [
        ("guvenli", GUVENLI_LIST.iter()),
        ("opsiyonel", OPSIYONEL_LIST.iter()),
        ("riskli", RISKLI_LIST.iter()),
        ("dokunma", DOKUNMA_LIST.iter()),
    ] {
        for item in list {
            map.insert(
                item.pkg.clone(),
                (cat.to_string(), item.name.clone(), item.desc.clone()),
            );
        }
    }
    map
});

pub fn debloat_profiles() -> Vec<DebloatProfile> {
    vec![
        DebloatProfile {
            key: "minimal".into(),
            label: "Minimal Güvenli Temizlik".into(),
            desc: "Sponsorlu öneriler, demo modu, yazıcı kuyruğu ve telefon/SIM artıklarını temizler. Günlük TV deneyimini etkilemez.".into(),
            method: "smart".into(),
            pkgs: vec![
                "com.google.android.tvrecommendations",
                "fusion.android.tv.demo",
                "com.android.printspooler",
                "com.android.bips",
                "com.google.android.printservice.recommendation",
                "com.android.stk",
                "com.android.cellbroadcastreceiver",
                "com.android.smspush",
                "com.google.android.cellbroadcastreceiver",
                "com.google.android.emergencyassist",
                "com.android.bookmarkprovider",
            ].into_iter().map(String::from).collect(),
        },
        DebloatProfile {
            key: "xiaomi_ultra".into(),
            label: "Xiaomi Mi Box & Stick Ultra Temizlik".into(),
            desc: "Xiaomi telemetrisi, web reklam motoru, Mi TV Plus, Mi Kanal, OEM sekmeleri ve gereksiz üretici servislerini kapatır.".into(),
            method: "smart".into(),
            pkgs: vec![
                "com.xm.webcontent",
                "com.xiaomi.statistic",
                "com.miui.tv.analytics",
                "com.miui.analytics",
                "com.xiaomo.tv.milegal",
                "com.mitv.tvhome.mitvplus",
                "com.mitv.tvhome.michannel",
                "com.mitv.tvhome.oemtab",
                "com.mitv.gallery",
                "com.xiaomi.mimusic2",
                "com.xiaomi.mitv.pay",
                "com.xiaomi.android.tvsetup.partnercustomizer",
                "com.xiaomi.tvqs.overseas",
            ].into_iter().map(String::from).collect(),
        },
        DebloatProfile {
            key: "low_ram".into(),
            label: "Maksimum RAM & Akıcılık (1GB / 2GB Cihazlar)".into(),
            desc: "Düşük bellekli TV kutularında arka plan reklam, telemetri, yazdırma ve Facebook servislerini kapatarak RAM boşaltır.".into(),
            method: "smart".into(),
            pkgs: vec![
                "com.xm.webcontent",
                "com.xiaomi.statistic",
                "com.miui.tv.analytics",
                "com.android.adservices.api",
                "com.google.android.tvrecommendations",
                "com.google.android.apps.tv.launcherx.playnext",
                "com.android.printspooler",
                "com.android.bips",
                "com.google.android.printservice.recommendation",
                "com.android.stk",
                "com.google.android.backuptransport",
                "com.google.android.feedback",
                "com.google.android.feedbacktv",
                "com.facebook.system",
                "com.facebook.appmanager",
                "com.facebook.services",
                "com.mitv.tvhome.mitvplus",
                "com.mitv.tvhome.michannel",
                "com.mitv.tvhome.oemtab",
            ].into_iter().map(String::from).collect(),
        },
        DebloatProfile {
            key: "google_clean".into(),
            label: "Google TV Reklam & Öneri Kalkanı".into(),
            desc: "Ana ekrandaki sponsorlu satırları, partner kurulumlarını ve reklam izleme servislerini kaldırır.".into(),
            method: "smart".into(),
            pkgs: vec![
                "com.google.android.tvrecommendations",
                "com.google.android.apps.tv.launcherx.playnext",
                "com.android.adservices.api",
                "com.google.android.partnersetup",
                "com.google.android.onetimeinitializer",
                "com.google.android.feedback",
                "com.google.android.feedbacktv",
            ].into_iter().map(String::from).collect(),
        },
        DebloatProfile {
            key: "privacy".into(),
            label: "Gizlilik Kalkanı".into(),
            desc: "Kullanım analitiği, geri bildirim, konum geçmişi ve Facebook arka plan servislerini devre dışı bırakır.".into(),
            method: "disable".into(),
            pkgs: vec![
                "com.miui.analytics",
                "com.miui.tv.analytics",
                "com.xiaomi.statistic",
                "com.google.android.feedback",
                "com.google.android.feedbacktv",
                "com.google.android.gms.location.history",
                "com.google.android.gms.supervision",
                "com.facebook.system",
                "com.facebook.appmanager",
                "com.facebook.services",
            ].into_iter().map(String::from).collect(),
        },
        DebloatProfile {
            key: "gaming_mode".into(),
            label: "Oyun & Akış Modu (Moonlight / Emülatör)".into(),
            desc: "Arka plan servislerini en aza indirerek işlemci ve ağ önceliğini oyun akışına ayırır.".into(),
            method: "smart".into(),
            pkgs: vec![
                "com.xm.webcontent",
                "com.xiaomi.statistic",
                "com.miui.tv.analytics",
                "com.miui.analytics",
                "com.android.adservices.api",
                "com.google.android.tvrecommendations",
                "com.android.printspooler",
                "com.android.bips",
                "com.facebook.system",
                "com.facebook.services",
                "com.android.dreams.basic",
                "com.android.dreams.phototable",
            ].into_iter().map(String::from).collect(),
        },
    ]
}

pub fn load_user_favorites() -> Vec<DebloatEntry> {
    let f = DATA_ROOT.join("debloat-favorites.json");
    fs::read_to_string(f)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<DebloatEntry>>(&s).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|x| is_valid_package_name(&x.pkg))
        .collect()
}

pub fn add_user_favorite(pkg: &str, name: &str, desc: &str) -> Result<bool, String> {
    if !is_valid_package_name(pkg) {
        return Err("Geçerli bir Android paket adı girin.".into());
    }
    let clean = pkg.trim().to_string();
    if FAST_INDEX.contains_key(&clean) {
        return Ok(false);
    }
    let mut current = load_user_favorites();
    if current.iter().any(|x| x.pkg == clean) {
        return Ok(false);
    }
    current.push(DebloatEntry {
        pkg: clean.clone(),
        name: if name.trim().is_empty() { clean } else { name.trim().chars().take(100).collect() },
        desc: if desc.trim().is_empty() { "Kullanıcı tanımlı paket".into() } else { desc.trim().chars().take(300).collect() },
    });
    ensure_storage_dirs();
    if let Ok(json) = serde_json::to_string_pretty(&current) {
        let _ = fs::write(DATA_ROOT.join("debloat-favorites.json"), json);
    }
    Ok(true)
}

pub fn remove_user_favorite(pkg: &str) -> bool {
    let current = load_user_favorites();
    let len_before = current.len();
    let next: Vec<DebloatEntry> = current.into_iter().filter(|x| x.pkg != pkg).collect();
    if next.len() == len_before {
        return false;
    }
    ensure_storage_dirs();
    if let Ok(json) = serde_json::to_string_pretty(&next) {
        let _ = fs::write(DATA_ROOT.join("debloat-favorites.json"), json);
    }
    true
}

pub fn lookup_package_meta(pkg: &str) -> PackageMetaLookup {
    let mut category: Option<String> = None;
    let mut name = String::new();
    let mut desc = String::new();

    if let Some((cat, nm, ds)) = FAST_INDEX.get(pkg) {
        category = Some(cat.clone());
        name = nm.clone();
        desc = ds.clone();
    } else if let Some(fav) = load_user_favorites().into_iter().find(|f| f.pkg == pkg) {
        category = Some("favoriler".into());
        name = fav.name;
        desc = fav.desc;
    }

    let uad_removal = match category.as_deref() {
        Some("guvenli") => "Recommended",
        Some("opsiyonel") | Some("favoriler") => "Advanced",
        Some("riskli") => "Expert",
        Some("dokunma") => "Unsafe",
        _ => "Unlisted",
    }
    .to_string();

    let uad_list = if pkg.starts_with("com.google.") || pkg == "com.android.chrome" || pkg == "com.android.vending" {
        "Google"
    } else if pkg.starts_with("com.xiaomi.")
        || pkg.starts_with("com.miui.")
        || pkg.starts_with("com.mitv.")
        || pkg.starts_with("com.xm.")
        || pkg.starts_with("com.tcl.")
        || pkg.starts_with("org.droidtv.")
        || pkg.starts_with("fusion.")
    {
        "Oem"
    } else if pkg.starts_with("com.android.") {
        "Aosp"
    } else {
        "Misc"
    }
    .to_string();

    if name.is_empty() {
        let tail = pkg.rsplit('.').next().unwrap_or(pkg);
        let mut chars = tail.chars();
        name = match chars.next() {
            Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            None => pkg.to_string(),
        };
    }

    let needed_by = match pkg {
        "com.google.android.tv" => vec![
            "com.google.android.tvlauncher".into(),
            "com.google.android.apps.tv.launcherx".into(),
            "com.google.android.leanbacklauncher".into(),
        ],
        "com.google.android.gms" => vec!["com.google.android.gsf".into()],
        _ => Vec::new(),
    };

    PackageMetaLookup {
        category,
        name,
        desc,
        uad_removal,
        uad_list,
        needed_by,
    }
}

pub fn validate_profile_safety(key: &str) -> (Vec<String>, Vec<String>) {
    let Some(prof) = debloat_profiles().into_iter().find(|p| p.key == key) else {
        return (Vec::new(), Vec::new());
    };
    let mut valid = Vec::new();
    let mut rejected = Vec::new();
    for pkg in prof.pkgs {
        let meta = lookup_package_meta(&pkg);
        if matches!(meta.category.as_deref(), Some("dokunma") | Some("riskli")) {
            rejected.push(pkg);
        } else {
            valid.push(pkg);
        }
    }
    (valid, rejected)
}
