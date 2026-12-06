// electron/services/debloatDb.ts — Curated Android TV / Xiaomi Mi Box Debloat DB & Profiles
import fs from "node:fs";
import path from "node:path";
import type { DebloatCategory, DebloatProfile, UadRemovalTier, UadVendorList } from "../../src/types/ipc";
import { DATA_ROOT, ensureStorageDirs } from "./paths";
import { isValidPackageName } from "./sanitize";

export interface DebloatEntry {
  pkg: string;
  name: string;
  desc: string;
}

const USER_FAVORITES_FILE = path.join(DATA_ROOT, "debloat-favorites.json");

export const DEBLOAT_DB: Record<Exclude<DebloatCategory, "favoriler">, DebloatEntry[]> = {
  guvenli: [
    { pkg: "com.google.android.tvrecommendations", name: "TV Öneriler Satırı", desc: "Ana ekrandaki sponsorlu öneri satırlarını kaldırır, arayüzü belirgin şekilde hızlandırır." },
    { pkg: "com.google.android.apps.tv.launcherx.playnext", name: "Google TV Sırada Ne Var", desc: "Google TV ana ekranındaki sponsorlu içerik ve öneri akışı." },
    { pkg: "com.xm.webcontent", name: "Xiaomi Web Reklam Servisi", desc: "Xiaomi arayüzündeki reklam ve sponsorlu web önerilerini çeker. Güvenle kapatılabilir." },
    { pkg: "com.xiaomi.statistic", name: "Xiaomi Telemetri", desc: "Arka planda kullanım istatistiklerini gönderir; kapatılması RAM ve CPU kazandırır." },
    { pkg: "com.miui.tv.analytics", name: "MIUI TV Analitik", desc: "Xiaomi TV kullanıcı davranış analitiği servisi." },
    { pkg: "com.miui.analytics", name: "Mi Analitik", desc: "Xiaomi sistem analitik toplayıcısı." },
    { pkg: "com.android.adservices.api", name: "Android Reklam Servisleri", desc: "Reklam kimliği ve izleme API bileşeni." },
    { pkg: "com.mitv.tvhome.mitvplus", name: "Mi TV Plus", desc: "Ücretsiz reklamlı kanal satırları sunar. Kullanılmıyorsa kaldırılabilir." },
    { pkg: "com.mitv.tvhome.michannel", name: "Mi Kanal Entegrasyonu", desc: "Xiaomi canlı kanal öneri entegrasyonu." },
    { pkg: "com.mitv.tvhome.oemtab", name: "Mi TV OEM Sekmesi", desc: "Ana ekrandaki üretici tanıtım sekmesi." },
    { pkg: "com.xiaomi.mitv.pay", name: "Mi Ödeme TV", desc: "Xiaomi TV içi ödeme servisi." },
    { pkg: "com.xiaomo.tv.milegal", name: "Xiaomi Yasal Şartlar", desc: "İlk kurulum sonrası gereksiz yasal bildirim servisi." },
    { pkg: "com.mitv.gallery", name: "Mi Galeri", desc: "Ön yüklü Xiaomi fotoğraf galerisi." },
    { pkg: "com.xiaomi.mimusic2", name: "Mi Müzik", desc: "Ön yüklü Xiaomi müzik uygulaması." },
    { pkg: "com.xiaomi.android.tvsetup.partnercustomizer", name: "Xiaomi Partner Özelleştirici", desc: "İlk kurulum bölge/operatör özelleştirme artığı." },
    { pkg: "com.xiaomi.tvqs.overseas", name: "Xiaomi Yurt Dışı Telemetri", desc: "Bölgesel telemetri ve hızlı ayar artığı." },
    { pkg: "com.xiaomi.mitv.updateservice", name: "Xiaomi TV Güncelleme Servisi", desc: "Üretici ek uygulama güncelleme servisi." },
    { pkg: "com.google.android.feedback", name: "Google Geri Bildirim", desc: "Hata raporlama aracı; TV kullanımında gereksiz." },
    { pkg: "com.google.android.feedbacktv", name: "TV Geri Bildirim", desc: "Android TV hata bildirme servisi." },
    { pkg: "com.google.android.setupwizard", name: "Kurulum Sihirbazı", desc: "İlk kurulum tamamlandıktan sonra gereksizdir." },
    { pkg: "com.google.android.onetimeinitializer", name: "İlk Kurulum Başlatıcı", desc: "Kurulum sonrası çalışmasına gerek olmayan servis." },
    { pkg: "com.google.android.partnersetup", name: "Partner Kurulum", desc: "Üretici/operatör ortaklık yapılandırması." },
    { pkg: "com.android.tungsten.setupwraith", name: "Kurulum Artık Servisi", desc: "Eski Android TV kurulum yardımcısı." },
    { pkg: "com.google.android.tungsten.setupwraith", name: "Google TV Kurulum Hayaleti", desc: "Özel başlatıcı (launcher) seçimini kilitleyebilen kurulum servisi." },
    { pkg: "com.android.printspooler", name: "Yazdırma Biriktiricisi", desc: "TV cihazlarında yazıcı kuyruğu gereksizdir." },
    { pkg: "com.android.bips", name: "Dahili Yazdırma Servisi", desc: "Ağ yazıcısı tarama servisi; arka plan belleği tüketir." },
    { pkg: "com.google.android.printservice.recommendation", name: "Yazıcı Öneri Servisi", desc: "Ağda sürekli yazıcı arayan arka plan servisi." },
    { pkg: "com.android.stk", name: "SIM Araç Takımı", desc: "TV kutularında SIM kart bulunmaz." },
    { pkg: "com.android.cellbroadcastreceiver", name: "Hücre Yayını Alıcısı", desc: "Mobil şebeke acil durum mesaj alıcısı; TV'de gereksiz." },
    { pkg: "com.google.android.cellbroadcastreceiver", name: "Google Hücre Yayını", desc: "Mobil baz istasyonu uyarı servisi; TV'de gereksiz." },
    { pkg: "com.android.smspush", name: "WAP SMS Push", desc: "Mobil SMS tetikleme servisi; TV'de gereksiz." },
    { pkg: "com.google.android.emergencyassist", name: "Acil Durum Yardımı", desc: "Telefonlar için tasarlanmış acil yardım bileşeni." },
    { pkg: "com.android.companiondevicemanager", name: "Refakatçi Cihaz Yöneticisi", desc: "Akıllı saat/bileklik eşleştirme servisi." },
    { pkg: "com.google.android.projection.gearhead", name: "Android Auto", desc: "Araç içi ekran yansıtma bileşeni." },
    { pkg: "com.google.ar.lens", name: "Google Lens", desc: "Kamera tabanlı görsel arama." },
    { pkg: "com.google.android.apps.maps", name: "Google Haritalar", desc: "TV'de kullanılmayan harita servisi." },
    { pkg: "com.google.android.apps.translate", name: "Google Çeviri", desc: "TV'de kullanılmayan çeviri uygulaması." },
    { pkg: "com.google.android.apps.wellbeing", name: "Dijital Denge", desc: "Ekran süresi takip servisi." },
    { pkg: "com.google.android.apps.docs", name: "Google Dokümanlar", desc: "Ofis uygulaması." },
    { pkg: "com.google.android.apps.drive", name: "Google Drive", desc: "Bulut depolama istemcisi." },
    { pkg: "com.google.android.apps.calendar", name: "Google Takvim", desc: "Takvim uygulaması." },
    { pkg: "com.google.android.syncadapters.calendar", name: "Takvim Senkronizasyonu", desc: "Arka plan takvim eşitleme servisi." },
    { pkg: "com.google.android.syncadapters.contacts", name: "Kişi Senkronizasyonu", desc: "Arka plan rehber eşitleme servisi." },
    { pkg: "com.google.android.contacts", name: "Google Kişiler", desc: "Telefon rehberi uygulaması." },
    { pkg: "com.google.android.apps.gmail", name: "Gmail", desc: "E-posta istemcisi." },
    { pkg: "com.google.android.apps.messaging", name: "Mesajlar", desc: "SMS istemcisi." },
    { pkg: "com.google.android.apps.dialer", name: "Telefon Çevirici", desc: "Sesli arama istemcisi." },
    { pkg: "com.google.android.videos", name: "Google TV Filmler", desc: "Film kiralama mağaza uygulaması." },
    { pkg: "com.google.android.music", name: "Play Müzik (Eski)", desc: "Kullanımdan kalkmış müzik uygulaması." },
    { pkg: "com.google.android.books", name: "Play Kitaplar", desc: "E-kitap okuyucu." },
    { pkg: "com.google.android.play.games", name: "Play Oyunlar", desc: "Google oyun profili servisi; kullanılmıyorsa kapatılabilir." },
    { pkg: "com.google.android.apps.games.tv", name: "Oyunlar TV", desc: "TV oyun vitrini." },
    { pkg: "com.google.android.apps.photos.tv", name: "Fotoğraflar TV", desc: "TV fotoğraf galerisi." },
    { pkg: "com.google.android.backuptransport", name: "Bulut Yedek Taşıyıcı", desc: "Google bulut yedekleme servisi." },
    { pkg: "com.google.android.gms.supervision", name: "Ebeveyn Denetimi", desc: "Family Link denetim modülü." },
    { pkg: "com.google.android.apps.kids.familylink", name: "Family Link", desc: "Çocuk hesabı denetimi." },
    { pkg: "com.android.dreams.basic", name: "Temel Ekran Koruyucu", desc: "Klasik renkli ekran koruyucu." },
    { pkg: "com.android.dreams.phototable", name: "Fotoğraf Masası", desc: "Slayt ekran koruyucu." },
    { pkg: "com.android.wallpaper.livepicker", name: "Canlı Duvar Kağıdı Seçici", desc: "Hareketli arka plan seçici." },
    { pkg: "com.android.wallpaperbackup", name: "Duvar Kağıdı Yedeği", desc: "Duvar kağıdı bulut yedekleme birimi." },
    { pkg: "com.android.bookmarkprovider", name: "Yer İmi Sağlayıcısı", desc: "Tarayıcı yer imi tablosu." },
    { pkg: "com.facebook.system", name: "Facebook Sistem Servisi", desc: "Ön yüklü Facebook arka plan yükleyicisi." },
    { pkg: "com.facebook.appmanager", name: "Facebook Uygulama Yöneticisi", desc: "Ön yüklü Facebook güncelleyicisi." },
    { pkg: "com.facebook.services", name: "Facebook Arka Plan Servisi", desc: "Ön yüklü Facebook bildirim servisi." },
    { pkg: "fusion.android.tv.demo", name: "Mağaza Demo Modu", desc: "Teşhir ürünü tanıtım videosu döngüsü." },
    { pkg: "com.tcl.exhibit", name: "TCL Mağaza Modu", desc: "TCL teşhir vitrini." },
    { pkg: "com.tcl.ocean.instructions", name: "TCL Kullanım Kılavuzu", desc: "Yerleşik kılavuz uygulaması." },
    { pkg: "org.droidtv.eum", name: "Philips EUM Sözleşme", desc: "Üretici sözleşme ekranı." },
    { pkg: "org.droidtv.android.fitness", name: "Fitness TV", desc: "Ön yüklü egzersiz uygulaması." },
    { pkg: "com.netflix.ninja", name: "Netflix (Android TV)", desc: "Ön yüklü Netflix istemcisi; kullanmıyorsanız kapatılabilir." },
    { pkg: "com.amazon.amazonvideo.livingroom", name: "Prime Video TV", desc: "Ön yüklü Prime Video istemcisi; isteğe bağlı." },
    { pkg: "com.disney.disneyplus", name: "Disney+", desc: "Ön yüklü Disney+ istemcisi; isteğe bağlı." },
    { pkg: "com.spotify.tv.android", name: "Spotify TV", desc: "Ön yüklü Spotify istemcisi; isteğe bağlı." },
    { pkg: "com.spotify.tv", name: "Spotify TV (Eski)", desc: "Ön yüklü Spotify paketi." },
    { pkg: "com.google.android.youtube.tvmusic", name: "YouTube Music TV", desc: "Ön yüklü YouTube Music vitrini." },
    { pkg: "com.google.android.apps.youtube.kids.tv", name: "YouTube Kids TV", desc: "Çocuklar için YouTube uygulaması." }
  ],
  opsiyonel: [
    { pkg: "com.google.android.apps.mediashell", name: "Chromecast Alıcısı (Cast)", desc: "Telefondan TV'ye ekran/video yansıtma servisi. Cast kullanıyorsanız KAPATMAYIN." },
    { pkg: "com.google.android.katniss", name: "Google Asistan (Sesli Arama)", desc: "Kumandadaki mikrofon tuşu ile sesli komut servisi." },
    { pkg: "com.google.android.tvlauncher", name: "Android TV Ana Ekran (Launcher)", desc: "Sadece Projectivy veya FLauncher gibi alternatif bir başlatıcı kurduktan sonra devre dışı bırakın!" },
    { pkg: "com.google.android.apps.tv.launcherx", name: "Google TV Ana Ekran (LauncherX)", desc: "Sadece alternatif bir başlatıcı kuruluysa kapatın!" },
    { pkg: "com.google.android.leanbacklauncher", name: "Leanback Başlatıcı", desc: "Klasik arayüz başlatıcısı; alternatif kuruluysa kapatılabilir." },
    { pkg: "com.google.android.webview", name: "Android System WebView", desc: "Bazı giriş ekranları ve web tabanlı uygulamalar buna ihtiyaç duyar." },
    { pkg: "com.google.android.tv.inputmethod", name: "Android TV Ekran Klavyesi", desc: "Alternatif klavye kurulu değilse devre dışı bırakmayın." },
    { pkg: "com.google.android.inputmethod.latin", name: "Gboard Klavye", desc: "Google ekran klavyesi." },
    { pkg: "com.google.android.tts", name: "Google Metin Okuma (TTS)", desc: "Sesli okuma motoru." },
    { pkg: "com.google.android.marvin.talkback", name: "TalkBack Ekran Okuyucu", desc: "Erişilebilirlik ekran okuyucusu." },
    { pkg: "com.mitv.videoplayer", name: "Mi Video Oynatıcı", desc: "VLC veya Kodi kullanıyorsanız kapatılabilir." },
    { pkg: "com.xiaomi.mitv.mediaexplorer", name: "Mi Medya Tarayıcı", desc: "Alternatif dosya yöneticisi varsa kapatılabilir." },
    { pkg: "com.xiaomi.mitv.smartshare", name: "Mi Smart Share", desc: "Xiaomi Miracast ekran paylaşımı." },
    { pkg: "com.google.android.apps.tv.dreamx", name: "Google TV Амbiyans Ekranı", desc: "Fotoğraf/saat ekran koruyucu." },
    { pkg: "com.google.android.gms.location.history", name: "Google Konum Geçmişi", desc: "Konum tarihçesi modülü." },
    { pkg: "com.google.android.captiveportallogin", name: "Otel/Kafe Ağ Girişi", desc: "Şifreli portal Wi-Fi ağlarına giriş ekranı." }
  ],
  riskli: [
    { pkg: "com.google.android.gms", name: "Google Play Servisleri", desc: "KRİTİK: YouTube, Play Store ve oturum açma işlemleri buna bağlıdır." },
    { pkg: "com.android.vending", name: "Google Play Store", desc: "Resmi uygulama mağazası ve lisans doğrulayıcı." },
    { pkg: "com.google.android.gsf", name: "Google Servis Çerçevesi", desc: "Google hesap kimlik doğrulama altyapısı." },
    { pkg: "com.google.android.tv", name: "Android TV Çekirdek Servisi", desc: "Sistem TV kanal ve giriş altyapısı." },
    { pkg: "com.google.android.tv.remote.service", name: "Android TV Telefon Kumanda Servisi", desc: "Google TV telefon kumandası bağlantısını sağlar." },
    { pkg: "com.android.settings", name: "Sistem Ayarları", desc: "Wi-Fi, Bluetooth ve cihaz ayar menüsü." },
    { pkg: "com.android.systemui", name: "Sistem Arayüzü (SystemUI)", desc: "Ses çubuğu, bildirimler ve ekran katmanı." },
    { pkg: "com.google.android.networkstack", name: "Ağ Yığını (NetworkStack)", desc: "Wi-Fi ve Ethernet IP bağlantısını yönetir." }
  ],
  dokunma: [
    { pkg: "com.android.shell", name: "ADB Kabuk Servisi", desc: "ASLA KALDIRMAYIN: Bilgisayar ADB bağlantısını tamamen keser!" },
    { pkg: "com.android.bluetooth", name: "Bluetooth Servisi", desc: "ASLA KALDIRMAYIN: Bluetooth Mi Box kumandasını devre dışı bırakır!" },
    { pkg: "com.dolby.android.audio.service", name: "Dolby Ses İşlemcisi", desc: "ASLA KALDIRMAYIN: HDMI ses çıkışını tamamen bozabilir!" },
    { pkg: "com.droidlogic", name: "Amlogic / Droidlogic Donanım Sürücüsü", desc: "ASLA KALDIRMAYIN: Video çözücü ve işlemci güç yönetimini sağlar!" },
    { pkg: "com.android.providers.settings", name: "Sistem Ayar Veritabanı", desc: "ASLA KALDIRMAYIN: Cihazın açılışta takılmasına (bootloop) yol açar!" }
  ]
};

export const DEPENDENCIES: Record<string, string[]> = {
  "com.google.android.tvlauncher": ["com.google.android.tv"],
  "com.google.android.apps.tv.launcherx": ["com.google.android.tv"],
  "com.google.android.leanbacklauncher": ["com.google.android.tv"],
  "com.google.android.gsf": ["com.google.android.gms"]
};

const NEEDED_BY: Record<string, string[]> = {};
for (const [dep, parents] of Object.entries(DEPENDENCIES)) {
  for (const p of parents) {
    if (!NEEDED_BY[p]) NEEDED_BY[p] = [];
    NEEDED_BY[p].push(dep);
  }
}

const FAST_INDEX = new Map<string, { category: Exclude<DebloatCategory, "favoriler">; name: string; desc: string }>();
for (const [cat, list] of Object.entries(DEBLOAT_DB) as Array<[Exclude<DebloatCategory, "favoriler">, DebloatEntry[]]>) {
  for (const item of list) {
    FAST_INDEX.set(item.pkg, { category: cat, name: item.name, desc: item.desc });
  }
}

export const DEBLOAT_PROFILES: DebloatProfile[] = [
  {
    key: "minimal",
    label: "Minimal Güvenli Temizlik",
    desc: "Sponsorlu öneriler, demo modu, yazıcı kuyruğu ve telefon/SIM artıklarını temizler. Günlük TV deneyimini etkilemez.",
    method: "smart",
    pkgs: [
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
      "com.android.bookmarkprovider"
    ]
  },
  {
    key: "xiaomi_ultra",
    label: "Xiaomi Mi Box & Stick Ultra Temizlik",
    desc: "Xiaomi telemetrisi, web reklam motoru, Mi TV Plus, Mi Kanal, OEM sekmeleri ve gereksiz üretici servislerini kapatır.",
    method: "smart",
    pkgs: [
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
      "com.xiaomi.tvqs.overseas"
    ]
  },
  {
    key: "low_ram",
    label: "Maksimum RAM & Akıcılık (1GB / 2GB Cihazlar)",
    desc: "Düşük bellekli TV kutularında arka plan reklam, telemetri, yazdırma ve Facebook servislerini kapatarak RAM boşaltır.",
    method: "smart",
    pkgs: [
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
      "com.mitv.tvhome.oemtab"
    ]
  },
  {
    key: "google_clean",
    label: "Google TV Reklam & Öneri Kalkanı",
    desc: "Ana ekrandaki sponsorlu satırları, partner kurulumlarını ve reklam izleme servislerini kaldırır.",
    method: "smart",
    pkgs: [
      "com.google.android.tvrecommendations",
      "com.google.android.apps.tv.launcherx.playnext",
      "com.android.adservices.api",
      "com.google.android.partnersetup",
      "com.google.android.onetimeinitializer",
      "com.google.android.feedback",
      "com.google.android.feedbacktv"
    ]
  },
  {
    key: "privacy",
    label: "Gizlilik Kalkanı",
    desc: "Kullanım analitiği, geri bildirim, konum geçmişi ve Facebook arka plan servislerini devre dışı bırakır.",
    method: "disable",
    pkgs: [
      "com.miui.analytics",
      "com.miui.tv.analytics",
      "com.xiaomi.statistic",
      "com.google.android.feedback",
      "com.google.android.feedbacktv",
      "com.google.android.gms.location.history",
      "com.google.android.gms.supervision",
      "com.facebook.system",
      "com.facebook.appmanager",
      "com.facebook.services"
    ]
  },
  {
    key: "gaming_mode",
    label: "Oyun & Akış Modu (Moonlight / Emülatör)",
    desc: "Arka plan servislerini en aza indirerek işlemci ve ağ önceliğini oyun akışına ayırır.",
    method: "smart",
    pkgs: [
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
      "com.android.dreams.phototable"
    ]
  }
];

export function loadUserFavorites(): DebloatEntry[] {
  try {
    if (!fs.existsSync(USER_FAVORITES_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(USER_FAVORITES_FILE, "utf-8"));
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && isValidPackageName(x.pkg))
      .map((x) => ({
        pkg: String(x.pkg).trim(),
        name: String(x.name || x.pkg).trim().slice(0, 100),
        desc: String(x.desc || "").trim().slice(0, 300)
      }));
  } catch {
    return [];
  }
}

export function addUserFavorite(pkg: string, name: string, desc: string): boolean {
  if (!isValidPackageName(pkg)) {
    throw new Error("Geçerli bir Android paket adı girin.");
  }
  const cleanPkg = pkg.trim();
  if (FAST_INDEX.has(cleanPkg)) return false;
  const current = loadUserFavorites();
  if (current.some((x) => x.pkg === cleanPkg)) return false;

  const updated = [
    ...current,
    {
      pkg: cleanPkg,
      name: (name || cleanPkg).trim().slice(0, 100),
      desc: (desc || "Kullanıcı tanımlı paket").trim().slice(0, 300)
    }
  ];
  ensureStorageDirs();
  fs.writeFileSync(USER_FAVORITES_FILE, JSON.stringify(updated, null, 2), "utf-8");
  return true;
}

export function removeUserFavorite(pkg: string): boolean {
  const current = loadUserFavorites();
  const next = current.filter((x) => x.pkg !== pkg);
  if (next.length === current.length) return false;
  ensureStorageDirs();
  fs.writeFileSync(USER_FAVORITES_FILE, JSON.stringify(next, null, 2), "utf-8");
  return true;
}

export function lookupPackageMeta(pkg: string): {
  category: DebloatCategory | null;
  name: string;
  desc: string;
  uadRemoval: UadRemovalTier;
  uadList: UadVendorList;
  neededBy: string[];
} {
  const hit = FAST_INDEX.get(pkg);
  let category: DebloatCategory | null = hit ? hit.category : null;
  let name = hit ? hit.name : "";
  let desc = hit ? hit.desc : "";

  if (!category) {
    const fav = loadUserFavorites().find((f) => f.pkg === pkg);
    if (fav) {
      category = "favoriler";
      name = fav.name;
      desc = fav.desc;
    }
  }

  const removalMap: Record<DebloatCategory, UadRemovalTier> = {
    guvenli: "Recommended",
    opsiyonel: "Advanced",
    riskli: "Expert",
    dokunma: "Unsafe",
    favoriler: "Advanced"
  };

  let uadList: UadVendorList = "Misc";
  if (pkg.startsWith("com.google.") || pkg === "com.android.chrome" || pkg === "com.android.vending") {
    uadList = "Google";
  } else if (/^(com\.xiaomi\.|com\.miui\.|com\.mitv\.|com\.xm\.|com\.tcl\.|com\.mediatek\.|org\.droidtv\.|com\.nvidia\.|fusion\.)/.test(pkg)) {
    uadList = "Oem";
  } else if (pkg.startsWith("com.android.")) {
    uadList = "Aosp";
  }

  if (!name) {
    const tail = pkg.split(".").pop() || pkg;
    name = tail.charAt(0).toUpperCase() + tail.slice(1);
  }

  return {
    category,
    name,
    desc,
    uadRemoval: category ? removalMap[category] : "Unlisted",
    uadList,
    neededBy: NEEDED_BY[pkg] ? [...NEEDED_BY[pkg]] : []
  };
}

export function validateProfileSafety(key: string): { valid: string[]; rejected: string[] } {
  const prof = DEBLOAT_PROFILES.find((p) => p.key === key);
  if (!prof) return { valid: [], rejected: [] };
  const valid: string[] = [];
  const rejected: string[] = [];
  for (const pkg of prof.pkgs) {
    const meta = lookupPackageMeta(pkg);
    if (meta.category === "dokunma" || meta.category === "riskli") {
      rejected.push(pkg);
    } else {
      valid.push(pkg);
    }
  }
  return { valid, rejected };
}
