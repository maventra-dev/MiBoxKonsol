<div align="center">

<img src="docs/banner.png" alt="MiBox Konsol Deck 2.1 — Uzamsal Android TV & Mi Box Donanım Güvertesi" width="100%">

<br>

[![Latest Release](https://img.shields.io/github/v/release/maventra-dev/MiBoxKonsol?style=flat-square&color=f97316&label=Release)](https://github.com/maventra-dev/MiBoxKonsol/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/maventra-dev/MiBoxKonsol/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/maventra-dev/MiBoxKonsol/actions/workflows/ci.yml)
[![Release Build](https://img.shields.io/github/actions/workflow/status/maventra-dev/MiBoxKonsol/release.yml?style=flat-square&label=Windows%20Build)](https://github.com/maventra-dev/MiBoxKonsol/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011%20(x64)-18181b?style=flat-square)](#indirme-ve-kurulum)

**Xiaomi Mi Box, Mi TV Stick, Google TV ve Android TV cihazlarınız için uzamsal donanım güvertesi.**  
*Electron 36 + TypeScript + React 19 + Tailwind CSS v4 ile sıfırdan tasarlanmış **MIBOX // DECK 2.1** mimarisi.*

[⬇️ Son Sürümü İndir](https://github.com/maventra-dev/MiBoxKonsol/releases/latest) &middot; [🐞 Hata Bildir](https://github.com/maventra-dev/MiBoxKonsol/issues/new) &middot; [✨ Özellik Öner](https://github.com/maventra-dev/MiBoxKonsol/issues/new)

</div>

---

## 5 Uzamsal Sahne (`Alt+1` .. `Alt+5`)

| Sahne | Yetenekler |
| :--- | :--- |
| **1 · Kokpit (`Alt+1`)** | 3 kanatlı canlı komuta sahnesi: solda fiziksel Mi Box kumanda silüeti (klavye yön tuşları, ses sürgüsü, renk/kanal/altyazı çekmecesi ve hızlı uygulama tuşları), ortada tıklanabilir/sürüklenebilir **16:9 Canlı TV Ekranı**, MP4/PNG kayıt, **60 FPS Scrcpy**, metin/URL ve **Pano Işınlama** çubuğu; sağda segmentli LED RAM/NAND göstergeleri, **RAM Turbo Süpürge**, **Ekran Uyku/Uyanık Tut** zamanlayıcısı ve `0x` Turbo animasyon anahtarı |
| **2 · Uygulama Stüdyosu (`Alt+2`)** | Görsel uygulama kart ızgarası, 120+ paketlik Android TV / Xiaomi UAD debloat veritabanı, tek tık **6 Debloat Kartuşu**, siyah ekran koruma kilitli **Ana Ekran Başlatıcı (Launcher) Değiştirici**, yüzer çoklu seçim adası, APK yedekleme ve canlı fark (*diff*) analizli **Zaman Kapsülü (Snapshots)** |
| **3 · Mağaza & APK Portalı (`Alt+3`)** | Gerçek sürükle-bırak `.apk` / `.apks` / `.xapk` / `.apkm` / `.zip` Split-Bundle yükleme portalı (`install-multiple`), **Doğrudan HTTPS URL'den APK İndir & Kur** çubuğu ve SHA-256 doğrulamalı seçkin açık kaynak Android TV vitrini |
| **4 · Ağ & Dosya Köprüsü (`Alt+4`)** | Tek tık **Özel DNS & Reklam Kalkanı** (*AdGuard*, *Cloudflare*, *Quad9*, özel DoT), TCP/IP `5555` kablosuz köprü, **Canlı ADB Hat Gecikme (Ping) Ölçer** ve çoklu dosya sürükle-bırak destekli `/sdcard` görsel dosya gezgini |
| **5 · Konsol & Kalibrasyon (`Alt+5`)** | Yan yana bölünmüş canlı `adb logcat` + etkileşimli `adb shell` terminali, **Canlı RAM (RSS) & Çalışan Süreç Radarı**, çözünürlük/DPI/Overscan ekran kalibratörü, `RUN_IN_BACKGROUND` arka plan RAM kısıtlayıcı, geri alınabilir (*Undo*) işlem geçmişi ve kilitli paket kalkanı |

---

## İndirme ve Kurulum

1. [**Releases**](https://github.com/maventra-dev/MiBoxKonsol/releases/latest) sayfasından `MiBoxKonsol-<sürüm>-win64-portable.zip` arşivini indirin (`SHA256SUMS.txt` ile bütünlüğünü doğrulayabilirsiniz).
2. ZIP arşivini bir klasöre çıkarın ve **`MiBoxKonsol.exe`** uygulamasını çalıştırın (resmî Google Android `adb.exe` paketin içinde hazır gelir; ek kurulum gerektirmez).
3. TV'de **Ayarlar → Cihaz Tercihleri → Hakkında → Derleme Numarası** üzerine 7 kez basarak **Geliştirici Seçenekleri** içinden **USB / Kablosuz Hata Ayıklama** ayarını etkinleştirin.
4. Üst HUD çubuğundaki **`CİHAZ BAĞLA · RADAR`** kapsülüne tıklayarak yerel ağdaki TV'nizi otomatik tarayın, Android 11+ 6 haneli kodla eşleştirin veya IP adresini girip bağlanın.

> **Hızlı Kısayollar:** `Alt + 1..5` Sahneler Arası Geçiş &middot; `Ctrl + K` Komut Başlatıcı &middot; `Ctrl + J` Canlı ADB Akışı

---

## Kaynaktan Çalıştırma ve Geliştirme

**Gereksinimler:** Node.js 20+ ve `adb` (Android Platform-Tools).

```powershell
git clone https://github.com/maventra-dev/MiBoxKonsol.git
cd MiBoxKonsol
npm install
npm start
```

### Doğrulama ve Paketleme Komutları

```powershell
npm run typecheck    # TypeScript (Renderer + Electron Main) tip denetimi
npm test             # Vitest birim testleri
npm run selftest     # Derleme + başsız (headless) başlangıç doğrulaması
npm run pack:dir     # Windows x64 masaüstü paketini release/ klasörüne üretir
```

---

## Mimari

```text
MiBoxKonsol/
├── electron/
│   ├── main.ts                  # Çerçevesiz pencere, CLI bayrakları ve IPC yönlendirici
│   ├── preload.ts               # İzole ve tam tipli contextBridge API (window.mibox)
│   └── services/
│       ├── adbEngine.ts         # Asenkron ADB motoru, Split-APK kurucu ve çıktı ayrıştırıcıları
│       ├── debloatDb.ts         # Android TV / Xiaomi debloat veritabanı ve 6 hazır kartuş
│       ├── catalogService.ts    # TV vitrini ve SHA-256 / ZIP doğrulamalı indirici
│       ├── snapshotService.ts   # Zaman kapsülü paket durum yedeği ve diff motoru
│       ├── networkService.ts    # Eşzamanlı /24 LAN ADB radar tarayıcı
│       ├── scrcpyService.ts     # Otomatik Scrcpy kurucu ve 720p/1080p/4K profil başlatıcı
│       ├── streamService.ts     # Canlı Logcat ve MP4 ekran video kaydı yöneticisi
│       ├── configStore.ts       # Atomik JSON yapılandırma ve geri alınabilir işlem geçmişi
│       └── sanitize.ts          # IP, seri no ve kullanıcı adı maskeleme katmanı
├── src/
│   ├── App.tsx                  # Uzamsal güverte kabuğu
│   ├── index.css                # Matte Carbon (#09090b) & Warm Ceramic (#f2f0eb) tasarım sistemi
│   ├── context/AppContext.tsx   # Reaktif cihaz ve telemetri durumu
│   └── components/
│       ├── TopHud.tsx           # Canlı telemetri şeridi ve manyetik bağlantı kapsülü
│       ├── ConnectModal.tsx     # Cam radar tarayıcı ve Android 11+ kablosuz eşleştirme
│       ├── BottomDock.tsx       # Yüzer uzamsal cam sahne rıhtımı
│       └── stages/              # 5 uzamsal sahne (Cockpit, AppStudio, StoreDrop, Bridge, ConsoleLab)
└── tests/                       # Vitest birim testleri
```

---

## Gizlilik ve Güvenlik

* Uygulama yalnızca yerel ağınızdaki veya USB üzerindeki ADB protokolüyle konuşur; **sıfır telemetri ve sıfır reklam** içerir.
* Canlı günlükler ve paylaşılabilir tanılama raporu yerel IP adreslerini, cihaz seri numaralarını ve bilgisayar kullanıcı adını otomatik maskeler.
* Kritik çekirdek paketler (`dokunma` sınıfı ve kilit listesi) toplu işlemlerde ve kartuşlarda donanımsal/yazılımsal kilit altındadır.

---

## Lisans

[MIT Lisansı](LICENSE) ile yayımlanmaktadır.
