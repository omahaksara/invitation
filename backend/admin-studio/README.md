# Admin Studio — deployment terpisah

Folder ini adalah paket sumber untuk **proyek Google Apps Script Admin Studio yang baru dan terpisah**. Jangan memasukkan file ini ke proyek Apps Script RSVP/buku tamu yang sudah melayani undangan.

## Cara memasang

1. Buat proyek baru di Google Apps Script.
2. Tambahkan file `Code.gs` dan file HTML bernama `Index`; salin isi dari folder ini.
3. Di Project Settings, aktifkan tampilan `appsscript.json`, lalu salin manifest pada folder ini.
4. Pada Project Settings → Script Properties, isi:
   - `OA_ADMIN_PASSWORD_SETUP_ONCE`: password admin unik, minimal 12 karakter. Hanya sementara.
   - `OA_GITHUB_TOKEN`: fine-grained Personal Access Token.
   - `OA_GITHUB_OWNER`: `omahaksara` (opsional; default ini).
   - `OA_GITHUB_REPO`: `invitation` (opsional; default ini).
5. Token GitHub harus dibatasi hanya ke repositori `omahaksara/invitation`, dengan izin minimum `Contents: Read and write` dan `Metadata: Read`. Tidak perlu izin Pull Requests. Jangan gunakan classic token yang memiliki akses semua repositori.
6. Jalankan fungsi `setupAdminPasswordHash` sekali dari editor Apps Script dan setujui izin. Fungsi mengubah password sementara menjadi hash bersalt lalu menghapus property plaintext.
7. Pastikan `OA_ADMIN_PASSWORD_SETUP_ONCE` sudah tidak ada. Jangan kirim password atau token ke chat, issue, atau repository.
8. Deploy → New deployment → Web app. Jalankan sebagai akun pemilik/deployer dan batasi akses ke **Only myself**. Manifest juga menetapkan `USER_DEPLOYING` dan `MYSELF`.
9. Buka URL deployment. Login memakai password yang disimpan dalam Script Properties.

Folder draft Google Drive dibuat otomatis saat draft pertama disimpan dan tetap privat pada akun pemilik. ID folder disimpan otomatis di Script Properties `OA_ADMIN_DRAFTS_FOLDER_ID`.

## Alur penggunaan

- **Simpan draft privat** menyimpan `data.json` dan foto/audio ke Google Drive privat. Tidak ada file yang ditulis ke repositori publik.
- Draft tersimpan bisa dipilih kembali dari daftar dan dimuat; data formulir serta file media dipulihkan dari Drive.
- **Terbitkan ke undangan** adalah tindakan terpisah dengan konfirmasi eksplisit. Server memvalidasi slug, schema V2, tema aktif, tanggal acara, endpoint API, nomor WhatsApp bila RSVP aktif, serta seluruh referensi aset.
- Saat publikasi, media disalin ke `clients/<slug>/assets/` pada repositori `omahaksara/invitation`, lalu `data.json` berstatus `published` ditulis terakhir. Ini membuat undangan aktif pada GitHub Pages.
- Slug yang sudah ada di repositori ditolak; backend ini belum mengedit atau menimpa undangan lama.
- Jika proses publikasi gagal sebelum `data.json` dibuat, backend mencoba menghapus aset yang sempat diunggah. Jika respons akhir tidak pasti, backend memeriksa status file sebelum melakukan rollback. Tetap periksa repositori setelah kegagalan jaringan.

## Batasan saat ini

- Pratinjau tema pada panel memakai konten demo katalog, bukan seluruh data draft yang sedang diisi. Pratinjau data personal secara privat perlu tahap pengembangan berikutnya.
- Musik katalog hanya menawarkan track dengan `customerUse: true` dan `licenseStatus: user-confirmed`.
- Maksimal 40 file dan total 25 MB per penyimpanan/publikasi; foto maksimal 6 MB per file, audio maksimal 12 MB.
- Panel belum mengedit slug klien lama, belum menghapus undangan, dan belum memiliki rollback satu-klik.
- Publikasi membuat commit langsung ke branch `main` setelah konfirmasi. Pastikan backup tersedia dan jangan menekan Terbitkan sebelum pemeriksaan final.
- RSVP/buku tamu tetap memakai endpoint lama yang diisikan ke form; file ini tidak mengubah backend produksi.

## Keamanan

- Deployment harus tetap **Only myself**; password admin adalah lapisan tambahan, bukan pengganti pembatasan akses deployment.
- Jangan menaruh token, password, ID spreadsheet, atau URL privat di file publik.
- Token GitHub hanya disimpan pada Script Properties proyek Admin Studio.
- Draft Drive bersifat privat; foto baru menjadi publik ketika tombol publikasi dijalankan.
- Periksa perubahan dan URL live setelah publikasi.
