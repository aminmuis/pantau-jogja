# Arsitektur & Panduan — Public CCTV Live

Aplikasi web **Public CCTV Live** dirancang sebagai *static site* multi-kota yang ringan, cepat, *mobile-first*, hemat kuota, dan tidak memerlukan backend maupun database pada tahap MVP.

---

## 1. Struktur Folder

```text
city-cctv/
├── index.html          # Halaman utama (header, filter, daftar, peta, modal video)
├── css/
│   └── style.css       # Styling mobile-first (CSS Variables, dark mode default)
├── js/
│   ├── app.js          # State aplikasi, filter bertingkat, pencarian, favorit, localStorage
│   ├── player.js       # Modul pemutar HLS (hls.js + fallback native Safari/iOS)
│   └── map.js          # Integrasi peta interaktif (Leaflet.js + OpenStreetMap)
├── data/
│   ├── cities.json     # Daftar provinsi & kabupaten/kota beserta titik tengah peta
│   └── cameras.json    # Daftar titik kamera CCTV dan URL stream .m3u8
├── test.html           # Alat bantu mandiri untuk menguji satu URL .m3u8
└── ARCHITECTURE.md     # Dokumentasi arsitektur dan panduan penambahan data
```

---

## 2. Alur Kerja & Prinsip Teknis

1. **Lazy Loading & 1 Stream Aktif:**
   Saat halaman dibuka, aplikasi **hanya** mengunduh `data/cities.json` dan `data/cameras.json`. Tidak ada stream video yang dimuat di latar belakang. Stream HLS baru dimuat ketika pengguna mengklik kartu kamera atau tombol **"Tonton Live"** di popup peta.
2. **Manajemen Memori (`hls.destroy()`):**
   Setiap kali modal video ditutup atau pengguna berpindah ke kamera lain, `CCTVPlayer.destroy()` segera menghancurkan instance `hls.js` sebelumnya (`hls.destroy()`), menghentikan `<video>`, menghapus atribut `src`, dan memanggil `video.load()` agar kuota dan RAM tidak terus terpakai.
3. **Utuh untuk Query Parameter:**
   URL `.m3u8` yang mengandung *query string* (misal `?token=abc&sig=123`) diteruskan apa adanya ke `hls.loadSource(url)` atau `video.src = url` tanpa dipotong atau dimodifikasi.
4. **Dukungan Lintas Browser (Safari/iOS):**
   Browser modern (Chrome, Firefox, Edge, Android) menggunakan `hls.js`. Safari/iOS yang mendukung HLS secara *native* otomatis menggunakan fallback `video.canPlayType('application/vnd.apple.mpegurl')`.
5. **Penyimpanan Lokal (`localStorage`):**
   - `cctv_favorites`: Menyimpan array ID kamera yang ditandai bintang.
   - `cctv_last_location`: Menyimpan provinsi dan kabupaten/kota terakhir yang dipilih pengguna.

---

## 3. Cara Menambah Kota / Kabupaten Baru

Buka file `data/cities.json` lalu tambahkan objek baru ke dalam array JSON:

```json
{
  "id": "semarang",
  "name": "Kota Semarang",
  "province": "Jawa Tengah",
  "center": [-6.9667, 110.4167],
  "zoom": 13,
  "enabled": true
}
```

**Penjelasan field:**
- `id`: Identifier unik huruf kecil tanpa spasi (digunakan sebagai referensi `cityId` di `cameras.json`).
- `name`: Nama kabupaten/kota yang tampil pada chip pemilih kota.
- `province`: Nama provinsi untuk pengelompokan **filter bertingkat** (Provinsi → Kabupaten/Kota).
- `center`: Koordinat `[latitude, longitude]` titik tengah peta kota tersebut.
- `zoom`: Tingkat pembesaran awal peta Leaflet (umumnya `12`–`14`).
- `enabled`: *(Opsional, default `true`)* Ubah menjadi `false` untuk menyembunyikan kota (beserta seluruh kameranya dan provinsinya jika tidak ada kota aktif lain) tanpa menghapus datanya.

---

## 4. Cara Menambah Kamera CCTV Baru (`.m3u8`)

Buka file `data/cameras.json` lalu tambahkan objek kamera baru:

```json
{
  "id": "smg-simpang-lima",
  "cityId": "semarang",
  "name": "Simpang Lima Semarang",
  "area": "Semarang Tengah",
  "description": "Pantauan arus lalu lintas bundaran Simpang Lima arah Jl. Pandanaran.",
  "thumbnail": "",
  "lat": -6.9904,
  "lng": 110.4229,
  "type": "hls",
  "url": "https://contoh-server-resmi.go.id/hls/simpanglima.m3u8?token=xyz",
  "source": "Diskominfo Kota Semarang",
  "enabled": true
}
```

**Penjelasan field:**
- `id`: ID unik kamera (jangan duplikat agar fitur Favorit akurat).
- `cityId`: Harus cocok dengan `id` di `data/cities.json`.
- `name`: Nama simpang/jalan utama.
- `area`: Nama kecamatan atau kawasan.
- `description`: Ringkasan singkat yang muncul di popup peta.
- `thumbnail`: *(Opsional)* URL gambar statis/snapshot rasio 16:9 untuk popup peta. Biarkan `""` jika tidak ada—aplikasi akan menampilkan *placeholder* landscape ringan tanpa memutar stream.
- `lat`, `lng`: Koordinat lokasi kamera pada peta.
- `type`: `"hls"` (format utama `.m3u8`).
- `url`: URL lengkap `.m3u8` asli (boleh menyertakan *query string* `?key=...`).
- `source`: Nama instansi/layanan publik resmi penyedia stream untuk atribusi.
- `enabled`: *(Opsional, default `true`)* Ubah menjadi `false` untuk menyembunyikan kamera yang sedang maintenance dari daftar, pencarian, jumlah kamera, dan peta tanpa menghapus datanya.

---

## 5. Batasan Teknis & Catatan Deploy

- **CORS (Cross-Origin Resource Sharing):**
  Jika server CCTV asli tidak mengirimkan header `Access-Control-Allow-Origin`, browser akan memblokir pemutaran di `hls.js`. Aplikasi akan menampilkan pesan error yang jelas beserta tombol **Coba Lagi**. Untuk sumber tanpa CORS di masa depan, diperlukan *reverse proxy* ringan (misalnya Cloudflare Workers).
- **Mixed Content (HTTP vs HTTPS):**
  Jika situs ini di-host di HTTPS (seperti GitHub Pages atau Cloudflare Pages), browser akan memblokir stream yang masih memakai `http://` (tanpa `s`). Pastikan URL `.m3u8` menggunakan `https://`.
- **Menjalankan Secara Lokal:**
  Karena aplikasi memuat file JSON menggunakan `fetch()`, buka melalui web server lokal seperti **VS Code Live Server** (bukan klik ganda `file://`).
- **Deploy Static Site:**
  Langsung push seluruh isi folder ini ke repositori GitHub lalu aktifkan **GitHub Pages** atau hubungkan ke **Cloudflare Pages** (tanpa perintah build, output directory `/`).
