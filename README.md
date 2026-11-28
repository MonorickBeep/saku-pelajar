# Saku — Keuangan Pelajar

Aplikasi pencatat uang saku & target tabungan untuk pelajar. Mobile-first (dioptimalkan untuk Android),
bisa dipakai sebagai **PWA** dan dibuild jadi **APK** dengan Capacitor. Tanpa framework dan tanpa dependensi runtime.

## Fitur
- **Beranda**: sapaan, total saldo (bisa disembunyikan, angka berhitung naik/turun saat berubah), aksi cepat,
  **jatah harian**, ringkasan bulan, **wawasan** otomatis, transaksi terbaru, ringkasan target.
- **Jatah harian**: "aman dipakai hari ini" = sisa anggaran bulanan (atau pemasukan bulan ini jika belum ada anggaran)
  dibagi sisa hari, dikurangi pengeluaran hari ini. Menabung ke target tidak dihitung sebagai pengeluaran.
- **Anggaran**: batas total bulanan + batas per kategori; bar biru → kuning (≥80%) → merah (>100%) di Laporan.
- **Wawasan**: kategori paling boros, perbandingan dengan bulan lalu, rata-rata harian, rasio menabung, pengeluaran terbesar.
  Ketuk kartu kategori untuk langsung melihat transaksinya.
- **Transaksi (CRUD penuh)**: tambah, edit semua field pada data yang sama, hapus dengan konfirmasi; pencarian, filter jenis/bulan/kategori.
  Saat menambah ada chip **"Sering dipakai"** (isi otomatis dari kebiasaanmu) dan tombol nominal cepat (5rb…100rb).
- **Target tabungan (CRUD penuh)**: buat, edit, tambah tabungan, hapus dengan konfirmasi, progress & persen,
  **tenggat opsional** dengan saran "sisihkan ± Rp…/minggu", dan konfeti saat target tercapai.
- **Input Rupiah pintar**: `15`→Rp15.000, `150`→Rp150.000, `1jt`→Rp1.000.000, `1.5jt`→Rp1.500.000, `500k`→Rp500.000,
  `25000`→Rp25.000. Juga `25.000`, `1,5jt`, `500rb`, `2juta`. Awali `Rp` untuk nominal persis (`Rp500` = Rp500).
- **Laporan**: saldo & total, anggaran, perbandingan 6 bulan, pengeluaran harian (rata-rata & puncak), donut per kategori
  (ketuk untuk drill-down), pilih bulan.
- **Cadangan & pulihkan** data (file atau salin teks) di Pengaturan (ketuk avatar).
- **Animasi** (otomatis mati jika perangkat memakai "kurangi gerakan"): kartu muncul bertahap, saldo berhitung,
  baris baru berkedip, baris yang dihapus bergeser keluar, bar/donut tumbuh, dialog membuka dan menutup halus, konfeti.
- Tombol back Android menutup dialog lebih dulu.

## Data & keamanan data
- Tetap memakai `localStorage` dengan key **`saku-pelajar-v1`** dan struktur lama (`transactions`, `goals`).
  Hanya ditambah field opsional (`note`, `goalId`, `deadline`, `budgets`, `version`).
- Saat pertama dibuka, data lama divalidasi/dimigrasi otomatis. **Salinan asli** disimpan di key `saku-pelajar-v1-backup`
  (tidak pernah ditimpa). Catatan yang rusak (jenis/nominal tidak valid) dilewati, bukan dihapus dari cadangan.
- Preferensi (nama panggilan, sembunyikan saldo) disimpan terpisah di key `saku-prefs`.
- Memulihkan cadangan mengganti data, tetapi data sebelumnya disalin dulu ke `saku-pelajar-v1-prerestore`.

## Struktur proyek
```
index.html            kerangka halaman, dialog (bottom sheet)
style.css             seluruh tampilan (font sistem, tanpa CDN → aman offline)
js/utils.js           parser/format Rupiah, tanggal
js/store.js           penyimpanan, migrasi, validasi, CRUD, perhitungan
js/ui.js              ikon, toast, bottom sheet, dialog konfirmasi
js/app.js             render halaman + event
sw.js                 service worker (network-first, cache offline)
manifest.webmanifest  PWA     |  icons/  ikon app
capacitor.config.json Capacitor (tidak diubah)
.github/workflows/build-apk.yml  build APK
```

## Cara mencoba (web)
```bash
python3 -m http.server 8080   # lalu buka http://localhost:8080
```
Buka di Chrome → mode perangkat Android (F12 → Toggle device toolbar) untuk melihat tampilan mobile.

## Build APK tanpa PC (GitHub Actions)
1. Upload **isi** folder ini ke repository GitHub (branch `main`), bukan file ZIP-nya.
2. Buka tab **Actions** → workflow **Build Saku APK** (jalan otomatis setiap push ke `main`, atau klik *Run workflow*).
3. Setelah hijau, download artifact `Saku-Android-APK` → install `app-debug.apk`.

Workflow menyalin `index.html style.css manifest.webmanifest sw.js` plus folder `js/` dan `icons/` ke `www/`.
`appId` tetap `com.hafiz.saku`, jadi APK baru bisa dipasang di atas versi lama dan data lokal tetap ada.

## Build lokal dengan Capacitor
```bash
mkdir -p www && cp index.html style.css manifest.webmanifest sw.js www/ && cp -r js icons www/
npm init -y && npm install @capacitor/core @capacitor/android && npm install -D @capacitor/cli
npx cap add android && npx cap sync android
cd android && ./gradlew assembleDebug
```

## Catatan
- Data disimpan lokal di perangkat. Menghapus data aplikasi / uninstall dapat menghapus catatan.
- Aplikasi ini bukan bank dan tidak terhubung ke rekening atau dompet digital.
- APK hasil workflow adalah debug APK untuk pengujian pribadi, bukan release untuk Play Store.
