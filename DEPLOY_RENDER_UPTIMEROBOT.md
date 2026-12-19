# Panduan Setup Deploy Render & UptimeRobot (SIAKAD Presisi)

Panduan ini membantu Anda menjalankan SIAKAD Presisi di **Render (paket gratis)** agar seluruh fitur server-side—termasuk **penyimpanan privat Cloudinary** dan **dekompresi GZIP otomatis**—aktif penuh, lalu menjaganya tetap responsif menggunakan **UptimeRobot**.

---

## Bagian 1: Deploy ke Render (Otomatis via Blueprint `render.yaml`)

1. Pastikan seluruh kode terbaru (termasuk file `render.yaml` dan endpoint `/api/health`) sudah di-push ke repositori GitHub Anda.
2. Buka [https://dashboard.render.com](https://dashboard.render.com) lalu masuk menggunakan akun GitHub Anda.
3. Klik tombol **New +** → pilih **Blueprint**.
4. Pilih repositori GitHub SIAKAD Presisi Anda. Render akan otomatis mendeteksi file `render.yaml` dengan pengaturan:
   - **Region:** Singapore (latensi terendah untuk Indonesia)
   - **Plan:** Free
   - **Build Command:** `npm install --include=dev --legacy-peer-deps && npm run build`
   - **Start Command:** `npx tsx server.ts`
   - **Health Check Path:** `/api/health`
5. Isi seluruh **Environment Variables** yang diminta Render:

   **A. Konfigurasi Firebase Web (ambil dari Firebase Console → Project Settings → Your apps):**
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_FIRESTORE_DATABASE_ID` (isi ID database Firestore Anda, misalnya `ai-studio-...` atau `(default)`)

   **B. Kredensial Cloudinary Privat (ambil dari Cloudinary Dashboard — JANGAN diberi awalan `VITE_`):**
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`

6. Klik **Apply** dan tunggu proses build selesai hingga status berubah menjadi **Live**. Salin URL aplikasi Anda, misalnya:
   `https://siakad-presisi.onrender.com`

### Penting: Daftarkan Domain Render ke Firebase Auth
Agar tombol **Masuk dengan Google** bekerja di domain Render:
1. Buka **Firebase Console** → **Authentication** → **Settings** → **Authorized domains**.
2. Klik **Add domain**, lalu masukkan domain Render Anda (contoh: `siakad-presisi.onrender.com`, tanpa `https://`). Jika menggunakan domain kustom, tambahkan juga domain kustom tersebut.

---

## Bagian 2: Setup UptimeRobot (Keep-Alive Anti-Sleep)

Paket gratis Render menidurkan server jika tidak ada trafik selama **15 menit** (kuota gratis Render adalah **750 jam/bulan**, cukup untuk 1 layanan aktif penuh sepanjang bulan yang berdurasi 720–744 jam).

Gunakan endpoint ringan `/api/health` yang tidak memakan kuota Firestore maupun kredit Cloudinary sama sekali:

1. Buat akun gratis di [https://uptimerobot.com](https://uptimerobot.com).
2. Di dashboard UptimeRobot, klik **+ Add New Monitor**.
3. Isi konfigurasi monitor sebagai berikut:
   - **Monitor Type:** `HTTP(s)` (atau `HTTP(s) - Keyword` jika ingin memastikan respons berisi `"ok"`)
   - **Friendly Name:** `SIAKAD Presisi (Render)`
   - **URL (or IP):** `https://<nama-service-anda>.onrender.com/api/health`
   - **Monitoring Interval:** `5 minutes` (atau `10 minutes` — keduanya aman di bawah batas sleep 15 menit Render)
   - **HTTP Method:** `GET` atau `HEAD` (keduanya didukung `/api/health`)
4. Klik **Create Monitor**.

> **Tips Kuota Render:** Jika Anda menjalankan lebih dari satu layanan gratis pada akun Render yang sama, kuota 750 jam/bulan dibagi bersama untuk seluruh layanan gratis tersebut. Untuk 1 aplikasi SIAKAD saja, 750 jam/bulan mencukupi 24 jam sehari penuh.

---

## Bagian 3: Verifikasi Setelah Deploy

1. Buka `https://<nama-service-anda>.onrender.com/api/health` di browser — pastikan muncul:
   ```json
   {"status":"ok","service":"siakad-presisi","timestamp":"..."}
   ```
2. Login sebagai Administrator di aplikasi, lalu buka menu **Monitor Database & Efisiensi Storage**.
3. Pada kartu **Patokan Kuota Object Storage Cloudinary**, pastikan badge status menampilkan **Cloudinary Privat Aktif**.
4. Coba unggah 1 foto atau dokumen pada aktivitas pembelajaran, lalu cek di Console Cloudinary → **Media Library** (folder `siakad-docs`) dan pastikan file muncul secara privat serta pratinjau langsung di aplikasi berjalan lancar.

---

## Bagian 4: Menghubungkan Domain GitHub Pages ke Server Render

Jika pengguna mengakses SIAKAD melalui domain GitHub Pages (misalnya `https://guru.tahupost.net` atau `https://<username>.github.io`) dan Render digunakan khusus sebagai sisi server API/Cloudinary:

1. **Di GitHub Repository** (agar frontend GitHub Pages mengarahkan seluruh `/api/*` ke server Render):
   - Buka **Settings** → **Secrets and variables** → **Actions** → tab **Variables** (atau **Secrets**).
   - Tambahkan variabel baru:
     - **Name:** `VITE_API_BASE_URL`
     - **Value:** `https://<nama-service-anda>.onrender.com` *(tanpa garis miring `/` di akhir)*
   - Jalankan ulang workflow **Deploy to GitHub Pages** (push commit atau klik **Run workflow** di tab **Actions**).
2. **Di Render Dashboard** (izin akses lintas-domain / CORS):
   - Domain kustom pada file `CNAME` (`https://guru.tahupost.net`) **sudah otomatis diizinkan** oleh server.
   - Jika Anda juga mengakses lewat URL bawaan `https://<username>.github.io`, tambahkan Environment Variable di Render:
     - **Key:** `ALLOWED_ORIGINS`
     - **Value:** `https://guru.tahupost.net,https://<username>.github.io`
   - Klik **Save Changes** agar Render memuat ulang konfigurasi.

