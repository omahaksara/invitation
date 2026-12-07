# Admin Studio — deployment terpisah

Folder ini adalah paket sumber untuk **proyek Google Apps Script Admin Studio yang baru dan terpisah**. Jangan memasukkan file ini ke proyek Apps Script RSVP/buku tamu yang sudah melayani undangan.

## Cara memasang

1. Buat proyek baru di Google Apps Script.
2. Tambahkan file `Code.gs` dan file HTML bernama `Index`; salin isi dari folder ini.
3. Di Project Settings, aktifkan tampilan `appsscript.json`, lalu salin manifest pada folder ini.
4. Pada Project Settings → Script Properties, isi:
   - `OA_ADMIN_PASSWORD_SETUP_ONCE`: password admin unik, minimal 12 karakter. Hanya sementara.
   - `OA_GITHUB_TOKEN`: fine-grained Personal Access Token.
   - `OA_ADMIN_SPREADSHEET_ID`: ID dari Google Sheet Omah Aksara yang sudah dipakai sekarang. Admin Studio hanya membuat/mengelola tab baru berawalan `Admin_` (`Admin_Drafts`, `Admin_Orders`, `Admin_PublishLog`); tab produksi yang sudah ada tidak diubah. Password dan token tetap tidak disimpan di Sheet.
   - `OA_GITHUB_OWNER`: `omahaksara` (opsional; default ini).
   - `OA_GITHUB_REPO`: `invitation` (opsional; default ini).
   - `OA_INVITATION_API_URL`: opsional, hanya untuk mengganti endpoint default. Tanpa property ini, Admin Studio memakai URL backend bersama yang saat ini dipakai data klien published (`budi-ani` dan `venni-rama`). Jangan buat deployment backend baru untuk setiap pesanan.
   - `OA_DEFAULT_TIMEZONE`: `Asia/Makassar` (opsional).
5. Token GitHub harus dibatasi hanya ke repositori `omahaksara/invitation`, dengan izin minimum `Contents: Read and write` dan `Metadata: Read`. Tidak perlu izin Pull Requests. Jangan gunakan classic token yang memiliki akses semua repositori.
6. Jalankan fungsi `setupAdminPasswordHash` sekali dari editor Apps Script dan setujui izin. Fungsi membuat hash PBKDF2-HMAC-SHA256 bersalt (50.000 iterasi), lalu menghapus property plaintext.
7. Jalankan `setupAdminWorkspace` sekali dari editor Apps Script setelah ID Sheet diatur. Periksa bahwa tiga tab `Admin_` muncul di spreadsheet lama; tab lain tidak disentuh.
8. Pastikan `OA_ADMIN_PASSWORD_SETUP_ONCE` sudah tidak ada. Jangan kirim password atau token ke chat, issue, atau repository.
9. Deploy → New deployment → Web app. Jalankan sebagai akun pemilik/deployer dan batasi akses ke **Only myself**. Manifest juga menetapkan `USER_DEPLOYING` dan `MYSELF`.
10. Buka URL deployment. Login memakai password yang disimpan dalam Script Properties.

**Penting tentang login:** akses `MYSELF` berarti browser harus masuk ke akun Google pemilik/deployer, lalu memasukkan password Admin Studio. Jadi ini bukan halaman anonim yang hanya mengandalkan password. Pembatasan akun Google dipertahankan karena aplikasi memiliki izin Drive/Sheet dan dapat menerbitkan undangan ke repositori publik.

Folder draft dan aset biner Google Drive tetap privat pada akun pemilik. Google Sheet lama menjadi indeks administrasi: `Admin_Drafts` mencatat status/tema/pasangan/folder Drive, `Admin_Orders` disiapkan untuk CRM pesanan, dan `Admin_PublishLog` mencatat hasil publikasi. JSON lengkap serta media tetap di Drive agar tidak terkena batas ukuran sel dan agar file biner tidak dimasukkan ke spreadsheet. ID folder disimpan otomatis di Script Properties `OA_ADMIN_DRAFTS_FOLDER_ID`.

## Deploy dengan bantuan CLI (opsional)

Untuk komputer yang memiliki Node.js dan akses terminal:

1. Pasang Google Apps Script CLI: `npm install -g @google/clasp`.
2. Jalankan `clasp login` dan pilih akun Google pemilik Admin Studio.
3. Buat proyek Apps Script baru di `https://script.google.com/home/start`. Jangan pilih atau mengedit proyek backend RSVP/buku tamu.
4. Salin Script ID dari URL editor, yaitu bagian setelah `/projects/` dan sebelum `/edit`.
5. Dari root repository, jalankan `bash scripts/deploy-admin-studio.sh SCRIPT_ID`. Script hanya mengunggah `Code.gs`, `Index.html`, dan `appsscript.json` ke proyek baru tersebut.
6. Setelah upload, buka proyek Apps Script dan lengkapi Script Properties serta jalankan dua fungsi setup sesuai bagian “Cara memasang” di atas.
7. Deploy sebagai Web app dengan **Execute as: Me** dan **Who has access: Only myself**. Simpan URL Web app yang dihasilkan.

Untuk deployment berikutnya, gunakan `bash scripts/deploy-admin-studio.sh SCRIPT_ID DEPLOYMENT_ID` agar deployment yang sama diperbarui, bukan membuat URL deployment baru. Jangan jalankan script dengan Script ID proyek RSVP/buku tamu produksi.

Alternatif tanpa terminal: buat proyek baru di Apps Script, lalu salin isi tiga file sumber dari folder `backend/admin-studio/` ke file `Code.gs`, `Index.html`, dan manifest proyek tersebut. Lanjutkan konfigurasi Script Properties dan deployment seperti langkah di atas.

## Alur penggunaan

- **Simpan draft privat** menyiapkan media di folder staging Drive, lalu mengganti folder aset dan `data.json`. Jika proses sebelum data tersimpan gagal, sistem mencoba mengembalikan folder aset sebelumnya. Tidak ada file yang ditulis ke repositori publik.
- Tombol **Buat pesanan baru** mengosongkan formulir aktif tanpa menghapus draft lama. Draft tersimpan bisa dipilih kembali dari daftar dan dimuat; data formulir, catatan internal admin, serta file media dipulihkan dari Drive.
- Riwayat publikasi menampilkan undangan yang dibuat melalui Admin Studio, lengkap dengan tema dan tautan yang dapat disalin/dibuka; tersedia juga pesan siap salin untuk dikirim ke pelanggan.
- **Terbitkan ke undangan** adalah tindakan terpisah dengan konfirmasi eksplisit. Server memvalidasi slug, schema V2, tema aktif, tanggal acara, endpoint API, nomor WhatsApp bila RSVP aktif, serta seluruh referensi aset.
- Saat publikasi, seluruh media dan `data.json` dibuat sebagai satu Git tree dan satu Git commit. Branch `main` diperbarui satu kali dengan `force: false`; GitHub Pages tidak melihat keadaan setengah unggah. Slug diperiksa lagi terhadap commit dasar yang akan diterbitkan, dan publikasi bersaing yang mengubah `main` akan ditolak, bukan menimpa perubahan.
- Slug yang sudah ada di repositori ditolak; backend ini belum mengedit atau menimpa undangan lama.
- Jika panggilan GitHub gagal atau timeout, backend memeriksa SHA seluruh media dan `data.json` pada `main` untuk memastikan publikasi yang dimaksud benar-benar terjadi, bukan publikasi bersamaan dengan slug sama tetapi isi berbeda. Jika seluruh blob tidak terkonfirmasi, proses dilaporkan gagal dan tidak ada file klien parsial yang diterbitkan. Tetap periksa repositori sebelum mencoba ulang setelah kegagalan jaringan.

## Batasan saat ini

- Integrasi Sheet saat ini menyiapkan tab CRM pesanan dan mencatat indeks draft serta log publikasi. Panel **Pesanan** kini menyediakan form pembuatan pesanan, daftar pesanan, dan pembaruan status yang terhubung ke API `Admin_Orders`. Pengujian UI ini masih perlu dilakukan pada deployment Apps Script nyata sebelum dipakai untuk operasional.

- Pratinjau personal memakai HTML tema dan engine resmi, tetapi data draft serta media dipetakan secara lokal ke Blob URL di iframe. Mode preview mengaktifkan `demoMode` dan `view=portfolio` agar RSVP/buku tamu tidak mengirim data ke backend. Tetap wajib diuji pada runtime Apps Script dan beberapa tema sebelum rilis. Foto love story juga dapat diunggah sekaligus, dipasangkan berdasarkan urutan baris cerita, ditampilkan di pratinjau personal, dan dipulihkan saat draft dimuat kembali.
- Musik katalog hanya menawarkan track dengan `customerUse: true` dan `licenseStatus: user-confirmed`.
- Maksimal 40 file dan total 25 MB per penyimpanan/publikasi; foto maksimal 6 MB per file, audio maksimal 12 MB. Kompresi foto berjalan di browser: preset awal 2.400 px dan 90%, galeri dibatasi 1.800 px, kualitas bisa diubah. QRIS tidak dikompres lossy; file PNG/JPEG/WebP dipertahankan atau dioptimasi sebagai PNG bila terlalu besar. Form kini mendukung beberapa rekening/metode hadiah tambahan, URL video atau unggahan MP4 kecil (maksimal 20 MB), poster, teks ayat Arab, metadata SEO, dan koordinat peta terverifikasi. Untuk video panjang, gunakan hosting video eksternal agar repositori GitHub Pages tidak cepat membesar.
- Panel belum mengedit slug klien lama, belum menghapus undangan, dan belum memiliki rollback satu-klik.
- Publikasi membuat commit langsung ke branch `main` setelah konfirmasi. Pastikan backup tersedia dan jangan menekan Terbitkan sebelum pemeriksaan final.
- URL backend bersama dapat diatur sekali melalui `OA_INVITATION_API_URL` pada Script Properties Admin Studio dan otomatis diisikan ke form pesanan baru. Backend RSVP/buku tamu produksi tidak diubah. Slug published yang valid akan didaftarkan otomatis ke tab `Settings` saat permintaan RSVP/buku tamu pertama masuk; slug demo dan draft tetap ditolak.

## Keamanan

- Deployment harus tetap **Only myself**; password admin adalah lapisan tambahan, bukan pengganti pembatasan akses deployment.
- Jangan menaruh token, password, ID spreadsheet, atau URL privat di file publik.
- Token GitHub hanya disimpan pada Script Properties proyek Admin Studio.
- Draft Drive bersifat privat; foto baru menjadi publik ketika tombol publikasi dijalankan.
- Periksa perubahan dan URL live setelah publikasi.
