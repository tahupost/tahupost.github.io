# SIAKAD Presisi — Aplikasi Desktop Windows (Electron)

Dokumen ini menjelaskan arsitektur, proses build Windows (`.exe`), deployment frontend remote, mekanisme pembaruan terpisah (Frontend vs Desktop Runtime), serta mekanisme cache lokal, validasi integritas, rollback, dan fallback offline untuk **SIAKAD Presisi**.

---

## 1. Arsitektur Aplikasi

Aplikasi desktop membungkus web application **SIAKAD Presisi** (React 19 + TypeScript + Vite + Tailwind CSS + Firebase Auth/Firestore + Render API) ke dalam runtime **Electron** dengan pola **Two-Package Structure**:

```text
.
├── src/                                  # Frontend React + TypeScript + Vite (utuh, tidak ditulis ulang)
│   ├── types/desktop.d.ts                # Kontrak tipe window.siakadDesktop
│   ├── utils/desktopBridge.ts            # Deteksi runtime desktop & guard input aktif
│   └── components/DesktopUpdateBanner.tsx# Notifikasi update aman (Frontend, Fallback, Runtime)
├── vite.config.ts                        # Plugin generate-desktop-manifest (emisi desktop-manifest.json + SHA-256)
├── electron/                             # Paket Electron terpisah (lean, tidak membebani build GitHub Pages/Render)
│   ├── package.json                      # Hanya dependency desktop (electron, electron-builder, electron-updater)
│   ├── config.json                       # Konfigurasi terpusat URL remote, domain terpercaya, timeout, update
│   ├── electron-builder.yml              # Konfigurasi Windows NSIS Installer (.exe) & Portable (.exe)
│   ├── build-resources/
│   │   ├── icon.ico                      # Ikon Windows multi-resolusi (16..256px)
│   │   └── icon.png                      # Ikon sumber 512x512
│   ├── shared/types.ts                   # Tipe IPC & skema manifest bersama
│   ├── main/
│   │   ├── index.ts                      # Lifecycle Electron, single-instance lock, native window Windows
│   │   ├── config.ts                     # Loader konfigurasi terpusat (bundled + user override + env)
│   │   ├── security.ts                   # Navigation guard, OAuth popup allowlist, CSP, UA hygiene, IPC origin check
│   │   ├── frontendCache.ts              # Cache lokal atomik berbasis SHA-256 + staging + rollback previous
│   │   ├── frontendManager.ts            # Pemuatan remote HTTPS, fallback lokal same-origin, dan offline UI
│   │   ├── runtimeUpdater.ts             # Electron auto-updater khusus runtime/installer (.exe)
│   │   ├── windowState.ts                # Persistensi ukuran, posisi, & status maximize jendela
│   │   └── ipc.ts                        # Handler IPC minimal & tervalidasi
│   ├── preload/index.ts                  # Context-isolated, sandboxed preload (contextBridge -> window.siakadDesktop)
│   ├── offline/                          # Halaman offline mandiri (CSP-strict, tanpa CDN eksternal)
│   └── tests/                            # Unit test keamanan/cache + E2E live Electron
└── release/                              # Output build installer (.exe), portable (.exe), dan latest.yml
```

### Mengapa Menggunakan Struktur Dua `package.json` (`electron/package.json`)?
- Build web di **GitHub Pages** (`.github/workflows/deploy.yml`) dan backend API di **Render** (`render.yaml`) tidak ikut mengunduh biner Electron (~100 MB).
- Paket `app.asar` di dalam installer Windows hanya berisi kode Main Process, Preload, Offline UI, dan `electron-updater` — tanpa membundel dependensi server (`express`, `cloudinary`, `@google/genai`, dll).

---

## 2. Konfigurasi Terpusat Remote Frontend

Seluruh alamat server frontend dan daftar domain terpercaya dipusatkan di `electron/config.json`:

```json
{
  "appId": "net.tahupost.siakad.presisi",
  "appName": "SIAKAD Presisi",
  "publisher": "TahuPost",
  "remoteUrl": "https://guru.tahupost.net",
  "fallbackRemoteUrls": ["https://tahupost.github.io"],
  "manifestPath": "/desktop-manifest.json"
}
```

### Urutan Prioritas Konfigurasi URL Remote
1. **Environment Variable** `SIAKAD_REMOTE_URL` (khusus HTTPS pada build rilis; `http://localhost`/`127.0.0.1` hanya diizinkan pada mode development).
2. **File Override Perangkat** `%APPDATA%\SIAKAD Presisi\desktop-config.json` — memungkinkan sekolah/admin mengarahkan aplikasi ke mirror Cloudflare Pages atau domain HTTPS lain **tanpa membangun ulang file `.exe`**:
   ```json
   {
     "remoteUrl": "https://siakad.sekolah.sch.id",
     "fallbackRemoteUrls": ["https://guru.tahupost.net"]
   }
   ```
3. **Konfigurasi Bawaan** `electron/config.json` (`https://guru.tahupost.net`).

---

## 3. Deployment Frontend (Tanpa Rebuild `.exe`)

Setiap kali Anda mengubah UI/fitur web dan menjalankan build/deploy frontend:

1. Jalankan `npm run build` (atau push ke branch `main` agar `.github/workflows/deploy.yml` berjalan otomatis ke GitHub Pages / Cloudflare Pages).
2. Plugin Vite `generate-desktop-manifest` di `vite.config.ts` otomatis membuat `dist/desktop-manifest.json` berisi:
   - `version` deterministik (`<packageVersion>-<12-char-sha256>`)
   - `buildHash` (SHA-256 gabungan seluruh aset)
   - `builtAt` (timestamp ISO)
   - `files[]` berisi `path`, `sha256`, dan `size` (byte) untuk seluruh aset statis web (mengecualikan file kontrol host seperti `.nojekyll`, `CNAME`, dan file Service Worker PWA).
3. Workflow `.github/workflows/deploy.yml` memverifikasi keberadaan `dist/desktop-manifest.json` sebelum men-deploy ke GitHub Pages (`https://guru.tahupost.net`).
4. Aplikasi desktop Windows yang sudah terinstal di komputer guru/admin akan **otomatis mendeteksi versi baru tersebut** pada saat dibuka maupun saat pemeriksaan berkala — **tanpa perlu mengunduh atau menginstal ulang `.exe`**.

### Kompatibilitas Cloudflare Pages / Hosting Statis Lain
- Cukup jalankan `npm run build` dengan environment variable `VITE_FIREBASE_*` dan `VITE_API_BASE_URL` yang sama, lalu publikasikan direktori `dist/`.
- Pastikan `desktop-manifest.json` disajikan dengan header `Cache-Control: no-cache` (atau biarkan Electron menambahkan query cache-buster `?t=<timestamp>` dan header `Cache-Control: no-store`).
- Pastikan domain baru ditambahkan ke `ALLOWED_ORIGINS` pada backend Render serta ke `allowedNavigationOrigins` / `desktop-config.json`.

---

## 4. Mekanisme Pembaruan Terpisah (Frontend vs Desktop Runtime)

Pembaruan frontend dan pembaruan runtime desktop dipisahkan secara tegas:

### A. Pembaruan Frontend (Otomatis Mengikuti Server)
- **Kapan diperiksa**: saat aplikasi dibuka, saat jendela kembali fokus (throttled 1 menit), saat jaringan kembali online, dan berkala setiap 5 menit (`frontendUpdateCheckIntervalMs`).
- **Cara kerja**:
  1. Main Process mengambil `desktop-manifest.json` langsung dari server (`cache: 'no-store'`).
  2. Jika `version` berbeda dari versi yang sedang aktif di layar:
     - Seluruh berkas versi baru diunduh ke direktori `staging` di latar belakang (berkas yang SHA-256-nya tidak berubah disalin ulang secara lokal agar hemat bandwidth).
     - Setiap berkas diverifikasi ukuran byte dan hash **SHA-256**-nya.
     - Setelah 100% valid, snapshot baru dipromosikan secara atomik ke `active` dan snapshot lama dipindahkan ke `previous`.
  3. **Tidak pernah me-reload paksa saat pengguna sedang bekerja**:
     - Aplikasi menampilkan notifikasi non-intrusif **"Versi Tampilan Baru Tersedia"** (`DesktopUpdateBanner`).
     - Jika ada antrean tulis Firestore yang belum selesai (`hasPendingWrites`), tombol muat ulang otomatis ditahan sampai sinkronisasi selesai.
     - Jika fokus pengguna sedang berada pada kolom input/form, aplikasi memberi peringatan agar pengisian diselesaikan terlebih dahulu.
     - Saat pengguna mengklik **Terapkan Sekarang** (atau saat aplikasi dibuka kembali di lain waktu), Chromium HTTP disk cache dibersihkan (`session.clearCache()` — tanpa menyentuh `localStorage`, `IndexedDB`, atau sesi login Firebase) dan frontend terbaru dimuat bersih.

### B. Pembaruan Desktop Runtime (`electron-updater`)
- **Cakupan**: pembaruan versi Electron, modul native, perbaikan keamanan shell desktop, atau konfigurasi installer.
- **Mekanisme**: menggunakan `electron-updater` yang terhubung ke **GitHub Releases** (`tahupost/tahupost.github.io`, file metadata `latest.yml` + `.blockmap`).
- **Perilaku aman**:
  - `autoDownload: false` — menampilkan notifikasi terpisah **"Pembaruan Aplikasi Desktop vX.Y.Z"** sehingga pengguna dapat memilih kapan mengunduh dan kapan menginstal (`Pasang & Mulai Ulang`).
  - Pembaruan ditahan apabila masih terdapat data Firestore yang menunggu sinkronisasi.

---

## 5. Mekanisme Cache Lokal, Validasi Integritas, Rollback & Offline Fallback

Aplikasi **tidak bergantung pada cache HTTP browser biasa** sebagai jaminan ketersediaan offline.

### Struktur Direktori Cache Lokal
Lokasi di Windows: `%APPDATA%\SIAKAD Presisi\frontend-cache\`

```text
frontend-cache/
├── active/                 # Snapshot terakhir yang 100% terverifikasi SHA-256
│   ├── snapshot-meta.json
│   └── files/...
├── previous/               # Snapshot valid sebelumnya (cadangan rollback otomatis)
│   ├── snapshot-meta.json
│   └── files/...
└── staging/                # Direktori sementara saat mengunduh versi baru
```

### Alur Pemuatan & Fallback
1. **Online (Mode Remote)**:
   - Electron memuat langsung dari `https://guru.tahupost.net` menggunakan network stack Chromium native (tanpa proxy/intersepsi, sehingga Firebase Auth popup, Firestore long-polling, dan Cloudinary berjalan optimal).
   - Browser Service Worker PWA dinonaktifkan di dalam Electron (`src/utils/pwaControl.ts`) agar tidak terjadi konflik cache versi lama antara Workbox dan cache manager Electron.
   - Di latar belakang, `AtomicFrontendCache` memastikan snapshot `active/` selalu mutakhir dan terverifikasi SHA-256.
2. **Server Tidak Dapat Diakses (Mode Local Fallback)**:
   - Jika server remote gagal dijangkau (offline, DNS error, timeout, atau HTTP 5xx), Electron memverifikasi integritas SHA-256 dan ukuran seluruh berkas di `active/`.
   - Jika `active/` rusak/terkorupsi, Electron otomatis melakukan **rollback** ke `previous/` dan memverifikasi integritasnya.
   - Jika snapshot valid ditemukan, Main Process mengaktifkan handler protokol dinamis sementara pada origin yang sama (`https://guru.tahupost.net`) untuk menyajikan berkas dari snapshot lokal terverifikasi.
   - **Keuntungan Same-Origin Fallback**: seluruh aset relatif/absolut (`/assets/...`), sesi login **Firebase Authentication**, serta database offline **Cloud Firestore (IndexedDB)** tetap dapat diakses secara penuh karena origin tetap `https://guru.tahupost.net`.
   - Banner **"Mode Cache Lokal Terverifikasi"** muncul dengan tombol **Hubungkan ke Server**. Saat jaringan kembali normal dan pengguna terhubung ulang, handler fallback dilepas dan aplikasi kembali ke server live.
3. **Server Tidak Terjangkau & Belum Ada Cache Lokal (Mode Offline)**:
   - Jika perangkat offline pada pemuatan paling pertama (belum pernah sinkronisasi cache lokal), Electron menampilkan halaman offline bawaan (`electron/offline/offline.html`) berisi informasi server target, status cache, detail error, tombol **Coba Hubungkan Ulang**, serta deteksi otomatis ketika koneksi jaringan kembali aktif.

---

## 6. Keamanan Electron

- **Isolasi Renderer Ketat**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, `webviewTag: false`.
- **IPC Terbatas & Tervalidasi**: Preload hanya mengekspos objek `Object.freeze(window.siakadDesktop)` dengan method spesifik. Seluruh handler di Main Process memverifikasi `event.senderFrame.url` berasal dari origin terpercaya atau halaman offline lokal sebelum memproses permintaan.
- **Pembatasan Navigasi & Popup**:
  - Navigasi top-level dibatasi hanya ke `allowedNavigationOrigins`.
  - Popup hanya diizinkan untuk host autentikasi Firebase/Google (`accounts.google.com`, `*.firebaseapp.com`, `*.web.app`, dll) pada child window terisolasi tanpa menu bar.
  - Tautan eksternal aman (`https://`, `mailto:`) dibuka melalui browser default OS (`shell.openExternal`); skema berbahaya (`file:`, `javascript:`, dll) diblokir.
- **User-Agent Compatibility**: token `Electron/x.y.z` dihapus dari User-Agent session agar Google OAuth (`signInWithPopup`) tidak memblokir login dengan error `403 disallowed_useragent`.
- **Content Security Policy (CSP)**: diterapkan di level session untuk origin aplikasi (`object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, allowlist eksplisit Firebase, Google Fonts, Cloudinary, dan Render API).
- **Zero Secrets**: tidak ada API key rahasia server atau kredensial yang disimpan di kode frontend maupun paket Electron.

---

## 7. Proses Build Windows (`.exe`) — `npm run build:win`

### Prasyarat
- Node.js 22+
- Di Windows: langsung menjalankan `electron-builder` secara native.
- Di Linux (cross-build ke Windows): membutuhkan `wine` + `wine32:i386` (untuk stub NSIS dan penyisipan ikon `.ico` + metadata Windows).

### Perintah Build Terpisah
Perintah `npm run build:win` (dijalankan melalui `scripts/build-win.mjs`) **hanya melakukan proses build** tanpa mengunggah apa pun ke GitHub:

```bash
npm run build:win
```

Yang dilakukan otomatis oleh `npm run build:win`:
1. Membaca `version` dari root `package.json` dan menyelaraskannya ke `electron/package.json` agar nama file `.exe`, `latest.yml`, dan tag rilis selalu konsisten.
2. Memastikan folder `release/` terdaftar pada `.gitignore` agar file `.exe` tidak pernah ikut ter-commit ke repository utama.
3. Menjalankan pemeriksaan TypeScript Electron (`electron/tsconfig.json`), mengompilasi Main & Preload Process, lalu menjalankan `electron-builder` untuk menghasilkan:
   - `release/SIAKAD-Presisi-Setup-<version>-x64.exe` — **Windows NSIS Installer** (pilihan folder instalasi, shortcut Desktop & Start Menu, uninstaller bersih, dukungan auto-update).
   - `release/SIAKAD-Presisi-Portable-<version>-x64.exe` — **Windows Portable Executable** (langsung dijalankan tanpa instalasi).
   - `release/latest.yml` & `release/SIAKAD-Presisi-Setup-<version>-x64.exe.blockmap` — metadata untuk `electron-updater`.
   - `release/SHA256SUMS-<version>.txt` & `release/build-metadata-<version>.json` — checksum integritas SHA-256 seluruh aset build.

Perintah pendukung pengembangan & pengujian lokal:
```bash
npm run desktop:install         # Instal dependensi di electron/
npm run desktop:dev             # Jalankan Electron secara lokal
npm run desktop:lint            # Typecheck TypeScript Electron
npm run desktop:test            # Uji unit keamanan, cache SHA-256, dan E2E Electron
npm run desktop:dist:nsis       # Build khusus NSIS Installer (.exe)
npm run desktop:dist:portable   # Build khusus Portable Executable (.exe)
```

---

## 8. Publikasi ke GitHub Releases — `npm run release:github`

Publikasi dipisahkan sepenuhnya dari proses build agar hasil `.exe` dapat diverifikasi dan disetujui terlebih dahulu sebelum dirilis ke publik.

### Prasyarat Autentikasi Aman
- **Tidak ada GitHub Personal Access Token (PAT) yang disimpan di dalam source code.**
- Autentikasi dilakukan melalui **GitHub CLI (`gh`)**:
  - Secara lokal: jalankan `gh auth login` (cukup sekali), atau ekspor environment variable `GH_TOKEN` saat sesi berjalan.
  - Pada lingkungan CI/Cloud: gunakan token sementara yang diinjeksi aman (`GITHUB_TOKEN` / plugin GitHub terhubung).

### Langkah Publikasi Aman
1. **Pastikan build sudah selesai untuk versi terbaru** (`version` pada `package.json`):
   ```bash
   npm run build:win
   ```
2. **Pastikan seluruh perubahan kode sudah di-commit & di-push** (tanpa folder `release/`):
   ```bash
   git status
   git push origin main
   ```
3. **Jalankan pemeriksaan pra-publikasi (Dry-Run)** tanpa membuat tag atau release:
   ```bash
   npm run release:github -- --dry-run
   ```
4. **Publikasikan ke GitHub Releases** (script akan menampilkan ringkasan repository, tag `v<version>`, judul, serta daftar aset lalu meminta konfirmasi interaktif `[y/N]`):
   ```bash
   npm run release:github
   ```
   Opsi tambahan:
   - `--draft` — buat GitHub Release dalam status **Draft** agar dapat ditinjau di web GitHub sebelum dipublikasikan.
   - `--prerelease` — tandai rilis sebagai **Pre-release**.
   - `--allow-existing-tag` — izinkan penggunaan tag Git yang sudah ada (tetap **menolak** jika GitHub Release untuk tag tersebut sudah ada).
   - `--yes` — lewati prompt interaktif (hanya untuk CI atau setelah persetujuan eksplisit).

### Validasi Keamanan Otomatis pada `scripts/release-github.mjs`
Sebelum mengunggah satu byte pun ke GitHub, script secara otomatis memverifikasi:
1. Folder `release/` masuk `.gitignore` dan tidak ada file `.exe` yang ter-track di Git.
2. Seluruh file installer `.exe` dan `latest.yml` untuk versi `package.json` tersedia di `release/` serta lolos verifikasi ulang **SHA-256** terhadap `build-metadata-<version>.json`.
3. Repository GitHub target diambil otomatis dari `git remote get-url origin`.
4. Sesi `gh auth status` aktif dan akun memiliki izin `push`/`maintain`/`admin` pada repository tujuan.
5. Commit `HEAD` sudah ter-push ke remote sehingga tag versi menunjuk ke commit yang valid.
6. **Anti-Timpa**: menolak berjalan apabila GitHub Release untuk tag `v<version>` sudah ada (tidak pernah menghapus atau menimpa rilis lama) maupun apabila tag versi sudah terpakai tanpa persetujuan.

### Pembuatan Versi Rilis Berikutnya
Untuk merilis pembaruan desktop runtime berikutnya (misalnya `1.0.1`):
1. Ubah `"version"` pada root `package.json` menjadi `"1.0.1"` (commit & push ke `main`).
2. Jalankan `npm run build:win` (versi `electron/package.json` ikut tersinkronisasi otomatis ke `1.0.1`).
3. Jalankan `npm run release:github -- --dry-run`, lalu `npm run release:github`.

### Build & Publikasi Otomatis via GitHub Actions
Workflow `.github/workflows/build-desktop.yml` berjalan di runner `windows-latest`:
- **Manual build tanpa publikasi**: jalankan *Actions -> Build Windows Desktop App -> Run workflow* (`publish_release: false`), lalu unduh artefak `siakad-presisi-windows-x64`.
- **Publikasi otomatis dari Windows runner**: naikkan `version` di `package.json`, commit & push ke `main`, lalu buat dan push tag yang sesuai (`git tag v1.0.1 && git push origin v1.0.1`).

