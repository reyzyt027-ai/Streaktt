# 🔥 TikTok Streak Keeper

Web app Next.js buat jaga streak DM TikTok otomatis. Bisa di-deploy ke Vercel, dan semua pengaturannya diatur lewat dashboard.

## Fitur

- **Dashboard** dengan login password
- **Ringkasan**: status kirim hari ini, hitungan streak per teman, riwayat 14 hari, tombol kirim/kirim ulang/reset per teman
- **Teman**: tambah/hapus/urutkan, toggle aktif, catatan, pesan khusus per teman, saran nama dari daftar chat
- **Pesan**: daftar pesan umum, mode acak/berurutan, variabel `{name}` `{streak}` `{date}` `{time}`, pratinjau
- **Jadwal**: pause, mode harian/per jam, jam kirim, jam acak (jitter), zona waktu, hari aktif, batas percobaan per hari
- **Akun TikTok**: login email/password + kode verifikasi, QR, layar remote (captcha), backup/restore sesi, tes sesi
- **Notifikasi**: Telegram dan Discord (sukses, gagal, sesi habis) + tombol tes
- **Log**: filter level, link screenshot saat error, hapus log
- **Lanjutan**: kecepatan ketik, jeda antar teman, User-Agent, retry, batas per run, mode cocok nama, export/import pengaturan

## Deploy ke Vercel

1. Push folder ini ke GitHub, lalu **Import Project** di Vercel.
2. **Node.js 20**: sudah diatur lewat `engines` di `package.json` dan `.nvmrc`. Cek juga di *Settings → General → Node.js Version* = **20.x**. Versi 22/24 membuat Chromium gagal jalan (`libnss3.so: cannot open shared object file`).
3. **Storage → Marketplace → Upstash (Redis)** → Create & Connect (tier gratis cukup).
4. **Settings → Environment Variables**: `ADMIN_PASSWORD` (password dashboard) dan `CRON_SECRET` (string acak panjang). Opsional: `NEXT_PUBLIC_APP_URL` (domainmu, dipakai di link notifikasi).
5. **Settings → Functions**: pastikan **Fluid Compute** aktif supaya function boleh jalan sampai 300 detik (dipakai login & layar remote).
6. Redeploy, buka domain, masuk, lalu buka tab **Akun TikTok**.

## Login TikTok (tanpa cookie manual)

Tab **Akun TikTok → Login TikTok & layar remote**:

- **Login (otomatis + kode)**: isi email/username + password. Kalau TikTok minta "Verifikasi identitas", bot memilih email/SMS, lalu kamu ketik kodenya di dashboard. Password tidak disimpan.
- **Captcha**: ketuk gambar layar untuk mengklik/menggeser. Ada kolom ketik + tombol Enter/Backspace/dll.
- **Login via QR**: scan dari app TikTok di HP.
- **Buka layar remote (sesi tersimpan)**: buka TikTok pakai sesi yang ada untuk menutup popup / menyelesaikan verifikasi, lalu "Selesai & simpan sesi".
- Sesi (cookie) diperbarui otomatis tiap bot jalan. **Backup/restore** file JSON ada di tab yang sama.

Satu sesi remote maksimal ±4,5 menit. Siapkan email/HP penerima kode sebelum menekan tombol login.

**Jangan klik login berulang-ulang.** Kalau muncul "Maximum number of attempts reached", berhenti beberapa jam sampai sehari.

## Jadwal

- **Mode Harian (default)**: Vercel Cron memanggil `/api/cron` sesuai `vercel.json`.
  `0 2 * * *` = 02:00 UTC = **09:00 WIB**. Ganti jadwalnya di `vercel.json` (format UTC). Plan Hobby cuma boleh 1x sehari.
- **Mode Per Jam**: pakai cron eksternal gratis seperti [cron-job.org](https://cron-job.org), setiap 15–60 menit ke
  `https://DOMAIN-KAMU/api/cron?key=CRON_SECRET`.
  Bot mengirim begitu lewat jam target, dan otomatis retry yang gagal di jam berikutnya (sampai batas percobaan).

## Development lokal

```bash
npm install
cp .env.example .env.local   # isi variabelnya
# arahkan ke Chrome di komputermu:
# CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
npm run dev
```

## Catatan penting

- TikTok **tidak punya API resmi untuk DM**, jadi bot ini pakai otomasi browser (Puppeteer + Chromium serverless).
  Kalau TikTok ganti tampilan web, selector di `lib/tiktok.js` mungkin perlu disesuaikan. Screenshot error di tab Log bantu buat debugging.
- Nama teman harus **sama dengan yang muncul di daftar chat** tiktok.com/messages. Pakai "Tes sesi" untuk melihat nama yang terdeteksi.
- TikTok bisa meminta verifikasi/captcha lagi dari IP server Vercel. Aktifkan notifikasi supaya tahu kapan harus membuka layar remote.
- Popup **"Jam tidur"** TikTok (malam hari) menutupi layar; bot menutupnya otomatis, tapi sebaiknya kirim di siang hari (default 09:00 WIB).
- Halaman pesan default: TikTok Business Suite (bisa diganti di tab Lanjutan).
- Otomasi seperti ini melanggar Ketentuan Layanan TikTok dan berisiko akun dibatasi. Gunakan untuk sedikit teman dengan jeda wajar, dan risikonya kamu tanggung sendiri.
- Cookie disimpan di database Redis kamu sendiri. Jangan bagikan `ADMIN_PASSWORD` atau akses database.

## Struktur

```
app/
  page.js              dashboard (semua tab)
  login/page.js        halaman login
  api/
    cron/              dipanggil Vercel Cron / cron eksternal
    run/               kirim manual
    settings/          GET/PUT pengaturan + cookie
    remote/            login, layar remote, kode verifikasi (polling via Redis)
    session/           unduh backup sesi
    session-test/      tes login + ambil daftar chat
    state/             riwayat & reset status harian
    logs/  shot/[id]/  notify-test/  login/  logout/
lib/
  tiktok.js            otomasi browser TikTok (popup, cookie, kirim pesan)
  remote.js            sesi login/layar remote
  runner.js            logika kirim streak, retry, streak counter
  store.js             Upstash Redis + default settings
  notify.js  time.js  auth.js
middleware.js          proteksi password
vercel.json            jadwal cron
```
