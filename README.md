# RGC POS — EXE Windows Portable

Versi desktop Windows dari web POS RGC POS (kode web yang sama, dibungkus Electron).
RG Studio · creator @ryanreynaldy

## Cara build (GitHub Actions)
1. Push repo ini ke GitHub (branch `main`), atau jalankan workflow manual:
   tab **Actions** → **Build EXE Windows (portable)** → **Run workflow**.
2. Tunggu job `build-windows` selesai (runner `windows-latest`).
3. Unduh artifact **RGC-POS-beta-2.1.10-windows-exe** di halaman run tersebut.
4. Isinya satu file `RGC-POS-beta-2.1.10-portable.exe` (installer: `RGC-POS-beta-2.1.10-setup.exe`) — klik dua kali langsung jalan,
   tanpa install. Bisa disalin ke flashdisk/PC lain.

## Catatan jujur
- EXE belum ditandatangani (unsigned): Windows SmartScreen mungkin menampilkan
  peringatan "Windows protected your PC" → klik **More info** → **Run anyway**.
- Belum dites di Windows/printer asli sampai artifact pertama dijalankan di PC klien.
- Data tersimpan lokal di perangkat (localStorage Electron) + sinkron Firestore
  yang sama seperti versi web bila online.
- Update aplikasi = build artifact baru; tidak secepat refresh web.

## Struktur
- `main.js` — jendela Electron 1280×800, tanpa menu bar, webPreferences aman
  (nodeIntegration mati, contextIsolation + sandbox nyala).
- `app/` — salinan aset web (index.html, js/, manifest.json, icon.svg).
  Kode web asli di folder `rgc-demo` lokal (nama teknis lama dipertahankan supaya data/link tidak putus); salin ulang ke sini bila web berubah. Ikon: `build/icon.b64` (hijau gelap RGC putih garis emas POS, batch 2 no. 1) di-decode postinstall (npm install) jadi `build/icon.png` + `app/icon*.png`.
- `.github/workflows/build-exe.yml` — build portable EXE di GitHub Actions.
