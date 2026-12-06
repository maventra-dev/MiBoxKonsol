<div align="center">

<img src="docs/banner.png" alt="MiBox Konsol Deck 3.0 — Ultra Hafif Tauri v2 + Rust Android TV & Mi Box Donanım Güvertesi" width="100%">

<br>

[![Latest Release](https://img.shields.io/github/v/release/maventra-dev/MiBoxKonsol?style=flat-square&color=f97316&label=Release)](https://github.com/maventra-dev/MiBoxKonsol/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/maventra-dev/MiBoxKonsol/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/maventra-dev/MiBoxKonsol/actions/workflows/ci.yml)
[![Release Build](https://img.shields.io/github/actions/workflow/status/maventra-dev/MiBoxKonsol/release.yml?style=flat-square&label=Windows%20Build)](https://github.com/maventra-dev/MiBoxKonsol/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011%20(x64%20%C2%B7%20~6%20MB)-18181b?style=flat-square)](#indirme-ve-kurulum)

**Xiaomi Mi Box, Mi TV Stick, Google TV ve Android TV cihazlarınız için ultra hafif (~6 MB) uzamsal donanım güvertesi.**  
*Tauri v2 + Saf Rust + React 19 + Tailwind CSS v4 (`WebView2`) ile sıfırdan inşa edilmiş **MIBOX // DECK 3.0** mimarisi.*

[⬇️ Son Sürümü İndir](https://github.com/maventra-dev/MiBoxKonsol/releases/latest) &middot; [🐞 Hata Bildir](https://github.com/maventra-dev/MiBoxKonsol/issues/new) &middot; [✨ Özellik Öner](https://github.com/maventra-dev/MiBoxKonsol/issues/new)

</div>

---

## 5 Uzamsal Sahne (`Alt+1` .. `Alt+5`)

| Sahne | Yetenekler |
| :--- | :--- |
| **1 · Kokpit (`Alt+1`)** | 3 kanatlı canlı komuta sahnesi: fiziksel Mi Box kumanda silüeti (renk/kanal/altyazı çekmecesi + klavye yön tuşları), tıklanabilir/sürüklenebilir **16:9 Canlı TV Ekranı**, MP4/PNG kayıt, **60 FPS Scrcpy**, metin/URL/Pano ışınlama, **Programlanabilir Akıllı Kumanda Makroları**, segmentli LED RAM/NAND göstergeleri, **RAM Turbo Süpürge** ve **Ekran Uyku/Uyanık Tut** zamanlayıcısı |
| **2 · Uygulama Stüdyosu (`Alt+2`)** | Görsel uygulama kart ızgarası, **Paket Röntgeni (`dumpsys` sürüm/SDK/APK boyutu/izin inceleyici + özel etiket atama)**, 120+ paketlik UAD debloat veritabanı, **6 Debloat Kartuşu**, siyah ekran koruma kilitli **Ana Ekran Başlatıcı (Launcher) Değiştirici**, yüzer çoklu seçim adası ve **Zaman Kapsülü (Snapshots)** |
| **3 · Mağaza & APK Portalı (`Alt+3`)** | Gerçek yerel sürükle-bırak `.apk` / `.apks` / `.xapk` / `.apkm` / `.zip` Split-Bundle yükleme portalı (`install-multiple`), **Doğrudan HTTPS URL'den APK İndir & Kur** çubuğu ve SHA-256 doğrulamalı seçkin açık kaynak Android TV vitrini |
| **4 · Ağ & Dosya Köprüsü (`Alt+4`)** | Tek tık **Özel DNS & Reklam Kalkanı**, **Bluetooth Aksesuar & HDMI-CEC Güç Kalkanı**, TCP/IP `5555` kablosuz köprü, **Canlı ADB Gecikme (Ping) Ölçer** ve çoklu dosya sürükle-bırak + **Hızlı Önizleme (Quick-Look)** destekli `/sdcard` dosya gezgini |
| **5 · Konsol & Kalibrasyon (`Alt+5`)** | Yan yana bölünmüş canlı `adb logcat` + etkileşimli `adb shell` terminali, **Canlı RAM (RSS) & Çalışan Süreç Radarı**, çözünürlük/DPI/Overscan ekran kalibratörü, `RUN_IN_BACKGROUND` arka plan RAM kısıtlayıcı, geri alınabilir (*Undo*) işlem geçmişi ve kilitli paket kalkanı |

---

## İndirme ve Kurulum (~6 MB Gömülü ADB Dahil)

1. [**Releases**](https://github.com/maventra-dev/MiBoxKonsol/releases/latest) sayfasından `MiBoxKonsol-<sürüm>-win64-portable.zip` arşivini indirin (`SHA256SUMS.txt` ile bütünlüğünü doğrulayabilirsiniz).
2. ZIP arşivini bir klasöre çıkarın ve **`MiBoxKonsol.exe`** uygulamasını çalıştırın (resmî Google `adb.exe` + USB DLL dosyaları paketin içinde hazır gelir; Chromium şişkinliği taşımadan Windows yerleşik `WebView2` motoruyla anında açılır).
3. TV'de **Ayarlar → Cihaz Tercihleri → Hakkında → Derleme Numarası** üzerine 7 kez basarak **Geliştirici Seçenekleri** içinden **USB / Kablosuz Hata Ayıklama** ayarını etkinleştirin.
4. Üst HUD çubuğundaki **`CİHAZ BAĞLA · RADAR`** kapsülüne tıklayarak yerel ağdaki TV'nizi otomatik tarayın, Android 11+ 6 haneli kodla eşleştirin veya IP adresini girip bağlanın.

> **Hızlı Kısayollar:** `Alt + 1..5` Sahneler Arası Geçiş &middot; `Ctrl + K` Komut Başlatıcı &middot; `Ctrl + J` Canlı ADB Akışı

---

## Kaynaktan Çalıştırma ve Geliştirme

**Gereksinimler:** Node.js 20+, Rust (`stable`) ve `adb`.

```powershell
git clone https://github.com/maventra-dev/MiBoxKonsol.git
cd MiBoxKonsol
npm install
npm run build:exe
```

---

## Mimari

```text
MiBoxKonsol/
├── src-tauri/                   # Saf Rust + Tauri v2 yerel arka uç (~3.5 MB derlenmiş EXE)
│   ├── Cargo.toml               # LTO + opt-level="z" + strip boyut optimizasyonu
│   └── src/
│       ├── main.rs              # Tauri v2 pencere, CLI bayrakları ve #[tauri::command] yönlendirici
│       ├── adb_engine.rs        # Asenkron Tokio ADB motoru ve birim testli çıktı ayrıştırıcıları
│       ├── debloat_db.rs        # Android TV / Xiaomi debloat veritabanı ve 6 hazır kartuş
│       ├── catalog_service.rs   # TV vitrini ve SHA-256 / ZIP doğrulamalı HTTPS indirici
│       ├── snapshot_service.rs  # Zaman kapsülü paket durum yedeği ve diff motoru
│       ├── network_service.rs   # Eşzamanlı Tokio /24 LAN ADB radar tarayıcı
│       ├── scrcpy_service.rs    # Otomatik Scrcpy kurucu ve 720p/1080p/4K profil başlatıcı
│       ├── stream_service.rs    # Canlı Logcat ve MP4 ekran video kaydı yöneticisi
│       ├── config_store.rs      # Atomik JSON yapılandırma, makrolar ve işlem geçmişi
│       └── sanitize.rs          # IP, seri no ve kullanıcı adı maskeleme katmanı
└── src/                         # React 19 + Tailwind CSS v4 uzamsal güverte arayüzü
    ├── bridge/tauriBridge.ts    # Tam tipli Tauri IPC & yerel WebView2 sürükle-bırak köprüsü
    └── components/stages/       # 5 uzamsal sahne (Cockpit, AppStudio, StoreDrop, Bridge, ConsoleLab)
```

---

## Lisans

[MIT Lisansı](LICENSE) ile yayımlanmaktadır.
