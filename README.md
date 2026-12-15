# Rasa — Restaurant OS

Prototipe antarmuka web untuk blueprint Enterprise Restaurant Management System.

## Menjalankan

- **Lokal:** buka `Buka RASA.bat` (menjalankan server di `http://127.0.0.1:8787`), atau buka `index.html` langsung di browser.
- **Online (Cloudflare Workers):** https://rasa-restaurant-os.rasa-os.workers.dev
- **Online (GitHub Pages):** https://radityarsw-glitch.github.io/rasa-restaurant-os/ — frontend yang sama, backend tetap Worker di atas.

## Mulai dari nol

Saat pertama kali dibuka, **semua data masih kosong** (penjualan Rp 0, pesanan, menu, reservasi, nama restoran, lokasi, dan profil). Panel **"Restoran Anda masih baru"** di Ringkasan menuntun langkah pertama.

Setiap data yang Anda isi **tersimpan otomatis** — dulu hanya di `localStorage` perangkat, sekarang **mengikuti email yang login**: masuk dengan email A di perangkat mana pun, data restoran yang sama muncul kembali; email lain tidak pernah melihat data Anda (workspace terpisah per restoran/email). Tombol **Reset Data** di Ringkasan mengembalikan semuanya ke kondisi kosong (tema warna tetap dipertahankan).

## Sinkronisasi mengikuti email

- **Masuk dengan email** (kode OTP 6 digit, berlaku 5 menit) → kode **dikirim ke alamat Gmail yang sedang login** dan **tidak pernah ditampilkan di layar** maupun dikembalikan oleh API. Bila pengiriman email gagal, permintaan ditolak dengan pesan jelas (kode tidak bocor ke klien). Setiap perubahan disimpan ke server di bawah `restaurant_id` milik email tersebut, lalu di-snapshot lokal dengan kunci `restaurant-os:snapshot:<restaurantId>`.
- **Perangkat baru / ganti perangkat:** snapshot diambil dari server lebih dulu, jadi data lama tidak menimpa data akun. Perangkat yang terakhir dipakai akun lain otomatis di-reset dulu supaya tidak ada bocor data antar akun.
- **Akun baru pertama kali di sebuah perangkat** (belum ada data di server): data lokal yang ada didorong ke server sebagai migrasi awal.
- **Mode lokal (tanpa login):** data hanya tersimpan di perangkat tersebut dan tidak tersambung ke akun mana pun.

## Tampilan, font, dan notifikasi

- **Font:** display **Fraunces** (judul, angka penting) + teks **Plus Jakarta Sans** via Google Fonts.
- **Color grading (6 pilihan):** Ambar Emas, Hutan Zamrud, Samudra Biru, Anggur Mawar, **Koral Laut** (nuansa restoran seafood, merah bata/coral), dan **Midnight Neon** (gelap). Dipilih lewat **Pengaturan → Color grading**, tersimpan otomatis.
- **Kontras aman di semua tema:** gradien puncak panel/kartu memakai variabel `--surface-hi` (di tema gelap menjadi gelap, bukan tetap putih), jadi judul dan angka terang tidak pernah jadi putih di atas putih. **Aturan tulisan tombol:** warna teks SELALU berlawanan dengan warna latarnya — latar terang (emas, hijau muda, cyan) → tulisan tinta gelap, latar gelap (biru laut, merah, maroon, anggur, coklat) → tulisan **putih**; nilainya diambil dari variabel `--primary-on` per tema. **Tombol staf** (Nonaktifkan/Aktifkan/Wewenang/Hapus) memakai latar solid + teks putih di semua tema. **Midnight Neon** memakai palet terang untuk teks, border, sidebar, serta badge agar mudah dibaca di latar gelap. Setiap color grading diuji otomatis: teks utama, caption, 11 jenis label tombol, badge status, dan sisi sidebar semuanya memenuhi rasio kontras **≥ 4.5 : 1 (WCAG AA)**.
- **Tombol Reset Data** (Ringkasan) ditetapkan ulang di blok CSS terakhir sehingga selalu tampil jelas: latar merah gelap + tulisan putih di setiap color grading.

- **Tombol LogOut** (Ringkasan): di bilah judul halaman **Ringkasan**, di samping *Segarkan* dan *Reset Data*, tersedia tombol **⏻ LogOut** agar setiap pengguna bebas keluar, masuk lagi, atau **mengganti email/Gmail** mereka. Tekan tombolnya → modal konfirmasi **“Keluar dari sesi?”** → `RasaAuth.logout()` menutup sesi di server lalu **gerbang masuk terbuka kembali**, sehingga email berbeda bisa langsung dipakai (atau email yang sama untuk melanjutkan). Bila pengguna belum masuk akun (mode lokal/tamu), tombol yang sama otomatis tampil sebagai **Masuk akun** yang membuka gerbang login. Setelah sesi ditutup, tombol di Dashboard langsung berubah menjadi *Masuk akun* dan halaman digambar ulang.

  **Tombol ini ada di SEMUA varian Ringkasan** — owner (dashboard umum), **Manager, Kasir, Kitchen, dan Waiter**. Dashboard per role dibuat terpisah di `core/roles.js` (`roleHeading()` / `dashKitchen()`) sehingga tidak ikut `dashboard()` milik owner; karena itu `postRender()` memasangnya kembali (dengan pemeriksaan agar tidak dobel) begitu halaman Ringkasan selesai digambar. Tanpa langkah ini, akun staf/undangan Gmail tidak melihat tombol LogOut sama sekali. **Halaman Ringkasan tidak pernah menampilkan papan KDS** — role Kitchen mendapat ikhtisar ringkasannya sendiri (`dashKitchen()`: antrean baru masuk, sedang dimasak, siap disajikan, terjadwal, plus pintu ke halaman **Dapur / KDS** yang tetap terpisah).
- **Tombol “Hari ini” dihapus:** bilah judul setiap halaman tidak lagi memuat tombol `▦ Hari ini⌄`. Tombol itu hanya menampilkan tanggal yang sudah tertera pada *eyebrow* judul dan tidak punya aksi apa pun (kliknya hanya memunculkan toast). Yang tersisa di `.heading-actions` hanya tombol aksi halaman: Segarkan, Reset Data, LogOut, dsb.
- **Notifikasi:** kartu notifikasi melayang di **pojok kanan atas** (maksimal 4, hilang otomatis ~8 detik) dan daftarnya bisa dibuka lewat tombol **🔔 lonceng** di bilah atas — **klik notifikasi untuk langsung menuju halaman tujuannya** (misal reservasi yang mendekat, stok menipis, pesanan baru).
- **Menu produk:** foto produk atau **inisial nama** agar daftar menu lebih rapi dan konsisten.
- **Reservasi v2:** form reservasi kini memuat **pilihan nomor meja** (kartu hijau = tersedia, merah = sudah dipesan/kapasitas kurang, non-klik), **pilihan menu** (kartu foto + stepper [+]/[−]), **rincian biaya** (subtotal, service charge, uang muka/DP, total estimasi), lalu **modal konfirmasi** sebelum tersimpan. Setiap jadwal menampilkan **hitung mundur live** “Dimulai dalam 02 Jam 15 Menit 30 Detik” yang berdetak tiap detik tanpa refresh — bila jadwal sudah lewat, tulisan berubah menjadi **merah** “Telah melewati tenggat waktu”.
- **Status nyata di kartu jadwal:** begitu jadwal punya pesanan yang terhubung (`order.resId`), kartu di *Jadwal reservasi* menampilkan **status penyajian sebenarnya dari dapur/pelayan** — *Pesanan sudah masuk ke dapur* → *sedang disiapkan di dapur* → *siap disajikan* → *sedang diantar ke meja* → *sudah disajikan* — lengkap dengan nomor pesanannya, **menggantikan hitung mundur / “Telah melewati tenggat waktu”**. Hitung mundur tetap dipakai untuk jadwal yang belum punya pesanan. Panel form reservasi dan daftar “berikutnya” memakai logika yang sama, jadi jadwal terlihat sesuai kenyataan.
- **Foto menu utuh:** foto yang diunggah ditampilkan dengan `object-fit: contain` (diberi jarak di dalam bingkai), bukan dipotong — di kartu produk *Menu & produk*, kartu foto pilihan menu pada form reservasi, dan thumbnail daftar, dengan ukuran kotak yang lebih besar (46 px / 96 px, 100 px di HP) supaya gambar terbaca seluruhnya.
- **Deteksi bentrok & kapasitas meja:** sistem memeriksa reservasi tersimpan — meja yang rentang waktunya bertabrakan ditandai **Sudah Dipesan** (merah, tidak bisa diklik), dan meja berkapasitas kecil otomatis dinonaktifkan bila jumlah tamu melebihi kapasitasnya. Status meja dihitung **langsung dari data reservasi**, bukan warna manual.
- **Riwayat, bukan penghapusan:** reservasi yang diubah dicatat riwayatnya; yang dibatalkan berubah status menjadi **Dibatalkan** dan tetap tampil di panel *Riwayat reservasi* — owner tetap bisa melihat historinya.

## Status Buka / Tutup

- Tombol status di bilah atas (`● Nama Restoran · BUKA/TUTUP`) bisa diklik untuk berpindah status, tersimpan otomatis.
- Panel **Pengaturan → Status restoran** menampilkan pratinjau, tombol ganti status, link status untuk pelanggan, dan tombol **Buka di Google Maps**.
- Karena website ini statis, status dikirim ke pelanggan lewat parameter link:

```
https://rasa-restaurant-os.rasa-os.workers.dev/?status=buka
https://rasa-restaurant-os.rasa-os.workers.dev/?status=tutup
```

Pelanggan yang membuka link langsung melihat banner **BUKA** atau **TUTUP** beserta lokasi restoran di Google Maps. Tempelkan link status pada kolom website/deskripsi Google Business Profile Anda.

## Tren penjualan

Grafik Ringkasan dihitung dari data pesanan **per jam (08.00–20.00)**, lengkap dengan garis rata-rata per jam, label sumbu-Y yang mengikuti nilai tertinggi, dan indikator tren (naik/turun). Grafik digambar ulang dengan animasi setiap kali data berubah.

## Tampilan HP (portrait)

Sidebar menjadi latar belakang yang bisa ditutup dengan sekali ketuk, foto profil di bilah atas tetap tampil dan bisa ditekan, serta seluruh tombol dibuat berukuran minimal ±38–44 px agar nyaman ditekan tanpa memutar layar. Grid pemilihan meja (3–2 kolom), kartu menu, stepper [−/+] reservasi, ringkasan biaya, dan modal konfirmasi semuanya menyesuaikan layar HP/tablet dengan target sentuh yang cukup besar.

- **Bilah tab bawah (5 tab: Ringkasan, Pesanan, Dapur, Menu, Lainnya)** selalu **sinkron** dengan halaman aktif maupun wewenang login: tab yang wewenangnya dicabut otomatis hilang (baik saat disegarkan maupun saat pencabutan terjadi di latar belakang), dan **satu tab selalu menyala** — halaman yang tidak punya tab sendiri (Reservasi, Persediaan, Pengaturan, …) menyorot tab **Lainnya**, sedangkan layar **“Anda tidak punya izin”** menyorot tab **Ringkasan**. Bilah ini memakai `flex` dengan `flex: 1`, sehingga ketika satu tab disembunyikan tab yang tersisa **langsung tersebar rata** mengisi seluruh lebar layar — tidak ada kolom kosong yang membuatnya terlihat miring/tidak rapi.

## Ruang kerja (sidebar)

Sidebar dikelompokkan per peran, bukan lagi daftar panjang satu tumpukan. Di layar laptop/pendek sidebar **bisa digulir (scroll)** — kartu bantuan dan profil di bawah tetap terjangkau walau menu panjang:

| Kelompok | Isi |
| --- | --- |
| **WORKSPACE** | Ringkasan |
| **KASIR** | Pesanan · Reservasi · Menu & produk (transaksi harian dalam satu tempat) |
| **KITCHEN** | **Dapur / KDS** — papan tampilan dapur untuk antrean masak |
| **PELAYAN** | Workspace **Antar Ke Meja** (acc & antar pesanan) |
| **OPERASIONAL** | Persediaan, Resep/BOM, Pengadaan, Keuangan, Laporan, Alert, Audit log, Pengaturan |

Kelompok yang tidak berhak diakses peran login akan disembunyikan otomatis; workspace **Antar Ke Meja** memakai modul izin sendiri — **Antar Ke Meja** (`antar`), sedangkan **Dapur / KDS** memakai modul izin **Kitchen Display** (`kitchen`).

## Izin & wewenang (permission)

Izin ditentukan dua lapis dan **dicek di setiap akses** (bukan hanya saat membuka halaman):

1. **Preset dasar per role** — 22 modul × aksi (baca/tambah/ubah/hapus/setujui/ekspor) untuk tiap peran (Owner, Manager, Kasir, Kitchen, Waiter), disimpan di server (`role_perms`) sebagai titik awal tiap staf. Panel matriks permission sudah **dihapus dari tampilan** — Owner tidak perlu menata izin satu per satu.
2. **Wewenang khusus per staf** — satu-satunya tempat Owner mengatur izin di UI: tombol **Wewenang** di setiap baris staf (bersama **Nonaktifkan** dan **Hapus**). Daftar modulnya kini **dipersempit dan dikelompokkan per bidang usaha** (Operasional harian · Dapur & menu · Stok & pengadaan · Laporan & tim · Selalu terbuka) sehingga tidak membingungkan: hanya **modul inti** yang bisa diberikan/dicabut per staf (POS, Pesanan, Reservasi, Meja, Antar Ke Meja, Kosongkan Meja, Kitchen Display, Menu & produk, Persediaan, Pengadaan, Laporan, Staf), sedangkan modul lanjutan (Accounting, Analytics, Audit log, Alert Center, Shift, Pelanggan, Resep/BOM, Permission) **ikut preset role** dan tidak diubah dari modal — override tersimpan untuk modul itu tetap dipertahankan apa adanya. Centang modal selalu mengikuti preset role (dipuat dari server saat modal dibuka). Mencabut/mengembalikan modul hanya menyangkut staf itu, disimpan di tabel `user_perms` sebagai selisih terhadap preset role (Owner selalu penuh). **Pengaturan selalu terbuka untuk semua staf tanpa perlu wewenang Owner** — centangnya dikunci di modal (seperti Ringkasan) dan `settings:read` dipaksa di lapis server maupun klien, sehingga setiap staf bisa membuka halaman Pengaturan (termasuk profil pribadinya) kapan pun.

Setiap centang **divalidasi ulang oleh server**: modul harus terdaftar dan aksi harus termasuk daftar aksi resmi — selain itu permintaan ditolak `400`, bukan diam-diam dibuang. Mengubah satu staf juga **tidak pernah menyentuh baris staf lain**.

Yang terjadi begitu Owner menyimpan perubahan — **tanpa staf perlu login ulang**:

- **Menu navigasi** modul yang dicabut langsung disembunyikan (termasuk label grupnya bila kosong).
- **Tautan langsung** (`/#reservations`, `/#inventory`, …) tidak bisa dipakai menyiasati: halaman diganti layar **“Anda tidak punya izin”** yang menjelaskan modul, peran, dan jumlah wewenang aktif, plus tombol kembali ke Ringkasan. Tautan yang tidak dikenal menampilkan layar 404 terpisah.
- **Data TIDAK PERNAH dihapus maupun dipotong.** Pencabutan wewenang hanya membatasi *akses*: seluruh data restoran tetap tersimpan utuh di server dan tetap ikut disinkron ke perangkat staf, jadi staf tidak “terputus” dari data Owner. Begitu wewenang dikembalikan, menu dan halaman langsung terbuka kembali tanpa kehilangan apa pun.
- **Tulis ditolak server:** `PUT /api/data` untuk modul tanpa izin `update` dikembalikan sebagai `denied` — klien hanya mengirim key yang memang boleh ditulis, jadi tidak ada toast penolakan yang tidak perlu. Key pesanan ditulis bila staf berwewenang **Pesanan** *atau* **Antar Ke Meja** (keduanya izin alternatif untuk aksi antar).
- **Alur pesan di Menu aktif mengikuti izin yang sama:** tombol **Pilih varian** / **Tambah ke keranjang**, membuka keranjang, dan **Bayar** memerlukan izin tulis **Pesanan** *atau* **Antar Ke Meja** — persis yang dibutuhkan server untuk menyimpan pesanan, jadi Kasir/Waiter memesan lancar dan staf yang pesanannya dicabut ditolak di depan dengan pesan jelas (bukan macet di tengah transaksi). Tombol yang tidak berhak dipakai **disembunyikan langsung** (Tambah menu, ✎ ubah kartu menu, Kosongkan pesanan, Reservasi baru, Acc/Ubah/Batal & Hapus riwayat reservasi, Reset Data) — tidak ada tombol yang tampil lalu selalu ditolak.
- **Preset kasir menyeluruh:** Kasir dapat `reservations: create + update` (bisa membuat *dan* memperbaiki/membatalkan jadwalnya sendiri) — tidak ada alur yang berhenti di tengah jalan karena izin “setengah jalan”.
- **API lain ikut dikunci:** `GET /api/permissions`, `GET/POST/PUT/DELETE /api/staff`, serta `GET/POST/DELETE /api/invitations` (undangan staf) menolak staf tanpa izin (403).
- **Dipantau terus:** klien membaca ulang izin dari `/api/auth/me` setiap 20 detik, saat jendela kembali aktif/fokus, dan saat menerima 403 — begitu izin berubah, menu dan layar izin menyesuaikan sendiri; perubahan juga muncul sebagai notifikasi “Owner mencabut wewenang … (data tetap tersimpan)”.

Izin yang sama tetap ditegakkan di backend (`server/permissions.js` + pemeriksaan di tiap endpoint), jadi menyembunyikan menu di sisi klien bukan satu-satunya pengaman.

## Undangan staf lewat email (Gmail)

Owner (dan manager dengan izin **Staf**) bisa mengundang calon staf lewat **alamat Gmail** tanpa membuat akun lebih dulu. Undangan disimpan di tabel `staff_invitations` berstatus `pending`, `accepted`, atau `rejected`. Selain undangan, panel **Staf & role** juga menyediakan tombol **Tambah staf** (penambahan langsung lewat `POST /api/staf`) untuk akun yang sudah punya email.

**Alur lengkap:**

1. **Owner mengundang** — di halaman **Pengaturan**, panel **Undangan staf (Gmail)**: isi alamat Gmail, pilih peran/jabatan (Owner, Manager, Kasir, Kitchen, Waiter), opsional catatan, lalu **Kirim undangan**. Bila `RESEND_API_KEY` terpasang, undangan juga dikirim sebagai email; tanpa itu undangan tetap tampil sebagai notifikasi di aplikasi.
2. **Calon staf melihat notifikasi** — begitu akun dengan alamat Gmail yang diundang masuk, aplikasi menampilkan notifikasi: *"Anda telah diundang untuk menjadi Staf di **[Nama Bisnis]** sebagai **[Nama Peran]**."* dengan tombol **Terima** dan **Tolak**. Undangan yang sama juga muncul di lonceng/Alert Center dan di halaman `#undangan`.
3. **Bila akun belum ada** — undangan **tetap tersimpan** (`pending`) dan otomatis tampil setelah calon staf mendaftar + masuk dengan email yang sama.
4. **Terima** — status menjadi `accepted`, akun langsung bergabung ke restoran pengundang dengan peran yang dipilih Owner (outlet utama, status aktif), izin mengikut sistem role/permission yang berlaku, dan wewenang khusus restoran lama tidak ikut terbawa. Sesi tidak perlu login ulang — izin dibaca ulang backend setiap request.
5. **Tolak** — status menjadi `rejected`; **tidak ada** keanggotaan atau akses yang dibuat.
6. **Batalkan** — Owner bisa membatalkan undangan `pending` (tercatat di audit log); undangan baru bisa dikirim ulang untuk email yang sama.

**Keamanan yang ditegakkan backend (`server/invites.js`):**

- Hanya pemilik alamat email undangan yang boleh menerima/menolak (email sesi harus cocok — selain itu `403`).
- Undangan yang sudah `accepted`/`rejected` tidak bisa diproses ulang (`409`) — klaim status memakai `UPDATE … WHERE status='pending'` dan dicek lewat jumlah baris yang berubah, jadi proses ganda tidak pernah menggandakan keanggotaan.
- Keanggotaan staf **tidak pernah dibuat sebelum** undangan diterima.
- Pembuatan/pembatalan undangan memakai izin modul `staff` (`create`/`read`/`delete`) yang sama dengan panel staf — dicek di `server/worker.js` dan divalidasi ulang tiap endpoint.
- Satu undangan `pending` per email per restoran (indeks unik parsial); undangan ke email yang sudah jadi staf ditolak `409`.
- Alamat email calon staf tidak pernah bocor ke akun lain: `GET /api/invitations/mine` hanya mengembalikan undangan yang cocok dengan email sesi aktif.
- Seluruh alur (`staff.invite.create/accept/reject/revoke/denied`) tercatat di **audit log**.

**Endpoint baru:** `POST /api/invitations`, `GET /api/invitations`, `DELETE /api/invitations/:id`, `GET /api/invitations/mine`, `POST /api/invitations/:id/accept`, `POST /api/invitations/:id/reject`.

## Identitas restoran vs profil pribadi (Owner-only)

Panel **Pengaturan** kini memisahkan dua hal yang dulu tercampur:

- **Identitas restoran** — logo, nama pemilik, nama restoran, identitas, kontak & media sosial, tema/tampilan, lokasi & Google Maps. **Hanya Owner** yang boleh mengubah; semua role lain melihatnya **read-only** (kolom disabled, tanpa tombol ganti foto/GPS/tempel peta, kartu tema terkunci, catatan “hanya Owner” + label `🔒 Owner only`). Penolakan tidak hanya di UI: `PUT /api/data` menolak key identitas (daftar `RESTAURANT_IDENTITY_KEYS` di `server/permissions.js`) untuk sesi non-Owner dengan alasan `owner_only`, dan `PUT /api/profile` menolak field identitas (`403`). Bila Owner mencoba menulis identitas dari sesi non-Owner di frontend, toast muncul persis: **“Identitas restoran hanya dapat diubah oleh Owner.”**
- **Profil pribadi** (panel **Profil pribadi Anda**) — foto profil, nama tampilan, telepon, dan keamanan (keluar dari semua perangkat). **Hanya pemilik sesi** yang bisa mengubah; perubahan foto/nama **tidak menyentuh** identitas restoran maupun staf lain. Role, izin, dan email **tidak bisa diedit sendiri** (email hanya lewat kebijakan Owner; role hanya lewat Owner di panel staf). Perubahan tersimpan **otomatis ±1 detik setelah mengetik** (juga seketika saat Enter/tinggalkan kolom) dan hanya berlaku bila nilainya benar-benar berbeda — **tanpa tombol simpan** (tombol "Simpan profil" dihapus karena redundan). Tersimpan di tabel `users` per `user_id` + `restaurant_id` (endpoint `GET/PUT /api/profile`, `POST /api/auth/logout-all`). **Tema tampilan pribadi sudah dihapus** dari panel ini: seluruh akun staf selalu mengikuti tema restoran yang dipilih Owner.

**Proteksi akun Owner** ditegakkan di 4 lapis (frontend, backend, API, DB): baris Owner tidak pernah menampilkan tombol Nonaktifkan/Hapus/Wewenang bagi siapa pun selain Owner, dan percobaan non-Owner (termasuk Manager dengan permission staf penuh) selalu ditolak dengan pesan persis **“Anda Tidak Memiliki Wewenang untuk Menonaktifkan Akun Owner.”** (paralel: pesan untuk mengubah role & menghapus akun Owner). Perubahan role/permission selalu divalidasi server.

## Staf & role: Akun Aktif / Akun Nonaktif

Panel **Staf & role** memakai dua tab dengan hitungan langsung dari database: **Akun Aktif** (tambah, ubah, ganti role, atur wewenang, nonaktifkan) dan **Akun Nonaktif** (nama, email, role terakhir, tanggal penonaktifkan, **Aktifkan** kembali, dan **Hapus permanen** — hanya Owner). Pencarian nama/email dan filter role berlaku di kedua tab. Tabel Akun Aktif kini memuat kolom **No Telepon** — nomor pribadi staf dari profilnya sendiri, jadi **otomatis terupdate** begitu staf mengganti nomor di **Profil pribadi** (baris ikut berubah seketika bila panel terbuka, dan disegarkan otomatis tiap 20 detik); Owner juga bisa mengubahnya lewat tombol **Ubah**.

- **Nonaktifkan** → status `inactive`, **semua sesi dicabut seketika** (login langsung hilang, token lama `401`), akun pindah ke tab Nonaktif, login ulang ditolak `403`, email tidak boleh diduplikat di restoran yang sama, dan **data operasional tetap utuh**. Waktu penonaktifan tersimpan di `users.deactivated_at`.
- **Aktifkan kembali** → role & wewenang pulih persis seperti sebelumnya (baris `user_perms` tidak pernah dihapus), sesi bisa login lagi, hitungan tab kembali.
- **Hapus permanen** → hanya Owner; membersihkan `user_perms` tetapi **riwayat audit log tetap ada**.
- **Tombol menyala di tab Akun Nonaktif** → **Aktifkan** (hijau) dan **Hapus** (merah) diberi efek *glow* berdenyut halus + sel aksi tidak ikut diredupkan, sehingga menonjol dan menarik perhatian dari baris data yang memang dibuat pudar. Warna latar solid + tulisan putih dipertahankan agar kontras WCAG tetap terpenuhi di keenam tema.
- Seluruh alur (`staff.create`, `staff.update`, `staff.deactivate`, `staff.activate`, `staff.delete`) tercatat di **audit log**. Status kanonik `active` | `inactive` (`suspended` legacy diperlakukan inactive).

## Alur penyajian: dapur → antar ke meja

Status pesanan kini berjalan: **Dibayar → Diproses → Siap → Tersaji** (tahap "sedang diantar" dihapus dari workspace **Antar Ke Meja** agar alur kerja lebih sederhana — data pesanan lama ber-status Diantar tetap aman dan bisa langsung ditandai Tersaji).

1. Dapur menandai pesanan **Siap** di workspace **Dapur / KDS** — pesanan langsung muncul di workspace **Antar Ke Meja**. Selama pesanan berada di kolom **Sedang disiapkan**, tiketnya memuat **takaran bahan per menu** hasil modul Resep/BOM (mis. `0,15 kg ≈ 150 g · Beras Uji`) — koki langsung tahu bahan & jumlahnya tanpa buka halaman lain; produk yang belum punya resep ditandai *takaran resep belum diisi*. Kolom lain sengaja tidak menampilkan takaran agar antrean tetap ringkas.
2. Pelayan menekan **Acc & antar ✓** (perlu izin modul **Antar Ke Meja** atau **Pesanan**) — satu langkah, pesanan langsung berstatus **Tersaji**.

Halaman **Antar Ke Meja** menampilkan dua kolom sederhana: *Siap diantar* dan *Selesai · tersaji*, plus statistik, status meja terisi (dihitung dari reservasi aktif), dan daftar reservasi berikutnya. Badge di sidebar menunjukkan jumlah yang menunggu Acc; Alert Center punya pintasan langsung ke workspace ini.

## Struk pelanggan (Customer Receipt)

Struk pembayaran untuk pelanggan, dibuka lewat modul `core/receipt.js` — **satu sumber kebenaran: data transaksi yang tersimpan** (`store.orders` / arsip) dan **profil restoran di Pengaturan**. Tidak ada tabel database baru, tidak ada data contoh/statistik, dan tidak ada rumus total yang berbeda dari POS, halaman Pesanan, maupun laporan keuangan.

**Isi struk (urutan):** identitas restoran (logo, nama, alamat, telp/WA, email, website, media sosial) → informasi transaksi (no. struk, tanggal, kasir, pelanggan, no. pesanan, nomor meja, jenis pesanan, channel, no. reservasi) → rincian pesanan (produk, varian, qty, harga satuan, subtotal, catatan) → ringkasan pembayaran (subtotal, diskon, pajak, service charge, biaya tambahan, **TOTAL PEMBAYARAN**) → informasi pembayaran (metode, status, uang dibayarkan, kembalian, no. referensi) → QR verifikasi, ucapan terima kasih, kontak, dan keterangan bukti pembayaran.

**Cara membuka struk:**

- Tombol **🧾 Struk** di kolom **Aksi** tabel riwayat (halaman **Pesanan** dan panel *Pesanan terbaru*),
- tombol **Lihat struk** pada layar *Pembayaran berhasil*, serta tombol Struk di panel **Pesanan saya**,
- tautan QR / `#struk=<id>` pada halaman yang sama (memuat detail transaksi asli; bila transaksi tidak ada di perangkat ini, tampil pesan *struk tidak ditemukan*).

**Aksi di dalam pratinjau:** **Cetak 80 mm**, **Cetak 58 mm** (thermal — hanya area struk yang ikut tercetak: sidebar, navbar, tombol, modal, dan chrome dashboard disembunyikan lewat `@media print`), **Unduh PDF** (penulis PDF mandiri, halaman selebar 80 mm, tanpa pustaka eksternal), **WhatsApp**, dan **Email**.

**QR verifikasi** dibuat dengan encoder mandiri (mode byte, EC level M, versi 1–10, GF(256), 8 mask dengan penalti standar) sehingga selalu tersedia tanpa layanan pihak ketiga; matriksnya identik dengan pustaka `qrcode` (Python) dan menunjuk ke `…/#struk=<id>`.

**Kontak di struk** diisi lewat **Pengaturan → Kontak & media sosial restoran** (`restoAddress`, `restoPhone`, `restoEmail`, `restoWebsite`, `restoSocial`) — otomatis tersimpan saat diketik dan menjadi satu-satunya sumber identitas kontak pada struk.

**Data transaksi baru** (checkout POS) kini ikut menyimpan `cashier`, `orderType`, `table`, `discount`, `paid`, `change`, `ref`, `payStatus`, serta `variant` pada tiap item — jadi struk, POS, dan laporan memakai angka yang sama. Kolom diskon & uang diterima sudah dihapus dari modal pembayaran, sehingga pesanan baru selalu tersimpan `discount: 0`, `paid = total`, dan `change: 0`; transaksi lama yang memiliki nilai diskon/uang diterima tetap utuh dan tetap ditampilkan di struk.

## Modul yang tersedia

- Ringkasan penjualan, channel, pesanan, stok, dan jurnal (semuanya mengikuti data)
- Daftar pesanan (termasuk filter Diantar/Tersaji) dan Kitchen Display System — tiket **Sedang disiapkan** memuat takaran bahan per menu dari resep
- Workspace **Antar Ke Meja** (acc & antar pesanan)
- Reservasi meja: pilihan meja & menu, deteksi bentrok jadwal, kapasitas tamu, hitung mundur live, **status penyajian pesanan terhubung di kartu jadwal**, konfirmasi, dan riwayat pembatalan — plus tombol **▦ Kelola Meja** (tambah/hapus meja, kapasitas, **label fasilitas bebas teks** mis. VIP/VVIP, catatan fasilitas, dan **Biaya Tambahan Fasilitas** yang otomatis menambah tagihan reservasi)
- Katalog menu
- **Persediaan bahan baku**: daftar bahan lengkap (nama, kategori, stok, satuan, harga beli, nilai stok, status), stok minimum + peringatan menipis otomatis, tanggal kedaluwarsa & nomor batch, riwayat setiap perubahan stok beserta **sumber transaksinya** (pembelian, pemakaian resep, rusak/kedaluwarsa, koreksi, opname), dan stok opname massal — koreksi stok per bahan dilakukan lewat tombol **◎ Stok opname** di judul (tombol *Stok* & *Riwayat* per baris dihapus dari kolom Aksi)
- **Resep / BOM**: komposisi bahan per menu (termasuk **sub-resep** produk lain dan bahan khusus **varian**), jumlah porsi per batch (**yield** — takaran dibagi yield saat dipakai untuk jumlah porsi), **input cepat multi-baris** (satu baris per bahan: `Ayam Uji 100 g` — nama dicocokkan otomatis dengan Persediaan dan satuan dikonversi; baris yang gagal tetap tertulis agar bisa diperbaiki; **Simpan resep ikut mengunci baris di kotak ini** sehingga tidak ada yang hilang diam-diam — baris yang ditolak disebut di pesan), **simulator kebutuhan** untuk n porsi langsung di modal resep, HPP per porsi, laba kotor, food cost % berwarna, serta **riwayat resep** (komposisi, yield, penghapusan) — penjualan lama memakai **snapshot COGS per baris pesanan** sehingga tidak pernah dihitung ulang; harga beli berubah → HPP resep aktif ikut terbarui untuk transaksi berikutnya. Hasil resep langsung terpakai di **Dapur / KDS**: tiket *Sedang disiapkan* menampilkan takaran tiap menu. **Studio** tidak lagi menampilkan tombol **＋ Tambah Sub-Resep** maupun kontrol **Simulasi varian** di kartu *Produk & Yield* (sub-resep yang sudah ada tetap terpakai dan bisa diedit), dan **pill Margin Laba Kotor berwarna hijau selama laba kotor tidak minus — laba 0 pun hijau — serta merah hanya saat rugi** (berlaku juga di daftar resep, kartu menu, dan ringkasan BOM menu). **Food Cost & Margin lebih akurat**: satu helper `recipeEconomics()` menjadi satu-satunya sumber angka untuk **Simulasi Biaya & HPP (Real-time)** di Studio, kolom **HPP / Margin Laba Kotor / Food Cost** pada *Daftar Resep & Margin Produk*, serta chip **HPP & Margin** di kartu menu — jadi ketiganya selalu identik; **Food Cost disimpan & ditampilkan desimal penuh** (mis. `31,6%`, bukan `32%`) sehingga **margin + food cost selalu tepat 100%**, dan baris per varian memakai **filter bahan khusus varian + harga varian** yang sama dengan simulator.
- **Pengadaan**: pemasok + daftar harga per bahan → permintaan beli (PR) → persetujuan → purchase order → penerimaan barang (**sebagian** diperbolehkan, barang rusak dicatat sebagai penolakan dan **tidak** menambah stok) → invoice → status pembayaran (belum/bayar sebagian/lunas). **Stok hanya bertambah saat barang diterima**, tidak pernah saat PO dibuat; setiap keputusan menyimpan pelaku & waktunya
- **Keuangan**: pendapatan, HPP/COGS, beban operasional, laba bersih, saldo kas (1100) & bank/QRIS (1110), utang pemasok (2100) + pembayaran utang, jurnal double-entry (penjualan, HPP, penerimaan & pembayaran pengadaan tercatat otomatis; beban manual), filter tanggal/kategori/metode, dan ekspor CSV. Panel **Beban Operasional** (dulu "Beban per kategori") memakai **formulir Catat Beban tanpa kolom debit/kredit**: pengguna **mengetik sendiri nama beban** (mis. *Bayar listrik Desember*) beserta **nominalnya**, plus **Pengingat tanggal** dan **Keterangan** yang tampil **di bawah tiap baris beban** — totalnya berlabel **Total Jumlah Beban Rp …** dan ikut berubah real-time saat nominal diketik. Secara pembukuan tetap jurnal seimbang (debit 6500 Beban · kredit 1100 Kas), pengingat yang sudah lewat ditandai merah *jatuh tempo* dan dihitung di caption panel; tombol **＋ Entri jurnal** (double-entry debit/kredit) tetap tersedia terpisah.
- **Laporan**: Penjualan, Persediaan, HPP/Resep, Pengadaan, Keuangan — seluruh angka dihitung dari transaksi nyata dengan filter harian/mingguan/bulanan/tahunan/semua (atau rentang kustom), grafik batang, **drill-down** ke transaksi sumbernya, dan ekspor CSV
- **Struk pelanggan**: pratinjau, cetak thermal 58/80 mm, unduh PDF, bagikan WhatsApp/email, QR verifikasi, dan buka lagi dari riwayat pesanan

## Pesanan di Menu: pilih varian & pembayaran

- **Pilihan “Normal” selalu tersedia di modal *Pilih varian*.** Bila menu hanya menawarkan varian opsional — mis. `Nasi Goreng` yang varianya cuma `Spicy` — pengguna tetap bisa memesan **versi normal**: tombol **Normal** (harga dasar produk, tanpa varian) otomatis ditambahkan sebagai pilihan pertama sekaligus pilihan bawaan, jadi “Spicy” bisa dimatikan kembali. Penambahan ini tidak pernah mengganti atau menggandakan opsi yang sudah ada: nama varian dasar (`Normal`, `Biasa`, `Regular`, `Original`, `Standar`, `Standard`, `Polos`, `Basic`) dianggap sudah mewakili pilihan normal — mis. daftar `Regular, Large` tetap persis `Regular, Large`, dan `Biasa` pada menu lain tidak berubah. Memilih **Normal** menyimpan pesanan **tanpa varian** (`variant: ''`) dengan harga dasar, sehingga keranjang, struk, POS, dan laporan tetap memakai angka yang sama.

- **Kolom “Diskon (Rp)” & “Uang diterima (Rp)” dihapus dari modal *Keranjang & pembayaran*.** Total yang dibayar selalu total keranjang; pesanan baru selalu tersimpan dengan `discount: 0`, `paid = total`, dan `change: 0`. Struk dan laporan tetap menampilkan diskon/uang dibayarkan untuk transaksi lama yang memang memiliki nilai tersebut.

- **Biaya fasilitas meja ikut tercatat di modul Pesanan.** Begitu nomor meja yang diketik di kolom *Nomor meja* cocok dengan meja berfasilitas dari **Kelola Meja**, modal kasir langsung menampilkan hint “Meja 1 · VIP · Rp 10.000 akan ditambahkan ke total”, dan **total + tombol Bayar ikut menambah biayanya**. Pesanan tersimpan dengan `tableFee` & `tableFacility`, **kolom Channel** menampilkan badge `Meja VIP · +Rp 10.000`, totalnya sudah termasuk biaya (baik checkout POS/QR maupun pesanan yang dibuat dari Reservasi), dan **struk** memuat baris *Biaya fasilitas meja · VIP* sehingga subtotal + biaya = total selalu cocok.

## Persediaan: aturan stok yang dijaga

- **Semua perubahan stok melewati satu pintu (`pushStockLog`).** Setiap baris log menyimpan jenis, sumber transaksi (rujukan), stok **sebelum → sesudah**, nilai, pelaku, dan catatan; log bersifat **append-only** (maksimal 500 entri, 80 terakhir ditampilkan). Koreksi aman dilakukan dengan **menambah** baris `correction`, tidak pernah menimpa riwayat lama.
- **Stok tidak pernah negatif.** Pemakaian resep hanya memotong `min(kebutuhan, stok)` dan sisa kebutuhan dicatat sebagai catatan log (`Kurang 1,5 kg · dipakai sebersedia`); penyesuaian “keluar” melebihi stok ditolak dengan pratinjau yang menampilkan proyeksi minus; validasi yang sama dilakukan **server** saat sinkronisasi (`stok harus angka 0 ke atas`).
- **Pemotongan ganda dicegah** lewat penanda `bomApplied` pada pesanan (dan `restocked` saat pesanan dibatalkan), sehingga pembayaran dobel atau pembatalan berulang tidak pernah mengubah stok dua kali; pembatalan hanya mengembalikan jumlah yang memang sempat terpotong (snapshot `bomLines`).
- **Angka form memakai parser kanonik** `parseAmount` (koma = desimal, titik = ribuan bila polanya `1.234.567`) — menyimpan ulang form tanpa mengubah apa pun tidak lagi mengubah `2,4` menjadi `24`, dan pratinjau penyesuaian tidak lagi di-clamp ke 0.
- **Mengubah satuan mengonversi seluruh angka**: stok, stok minimum, harga beli, takaran resep, qty PR/PO (termasuk `recv`/`rej`), dan harga pemasok ikut dikonversi (kg↔g, liter↔ml, alias jumlah) sehingga jumlah fisik dan **nilai persediaan tetap sama**; satuan tak sebanding (mis. `ml` → `pcs`) ditolak selama masih ada stok/minimum atau dokumen yang memakai satuan lama. Konversi murni tercatat sebagai baris log **berjumlah 0** dengan catatan konversi, sehingga laporan “masuk” tidak membengkak.

## Deploy ke Cloudflare

```bat
:: sekali saja bila skema database berubah (mis. menambah tabel user_perms / staff_invitations)
:: kolom baru pada tabel users (phone/theme/deactivated_at) TIDAK perlu langkah ini:
:: server/migrate.js menambahkannya otomatis saat sesi dibuka (ALTER TABLE sekali per isolasi)
npx.cmd wrangler d1 execute rasa-restaurant-os-db --remote --file=server\schema.sql

:: WAJIB agar kode OTP login bisa dikirim ke email (tanpa ini permintaan OTP
:: di produksi ditolak 502 — kode tidak pernah ditampilkan di layar)
npx.cmd wrangler secret put RESEND_API_KEY

npx.cmd wrangler deploy
```

Kode OTP **selalu** dikirim ke email pemakai — tidak pernah ditampilkan di layar. Untuk pengembangan lokal, `wrangler dev` membaca `.dev.vars` (memuat `OTP_SCREEN_FALLBACK=1`) supaya skrip uji `.uji-*.ps1` tetap bisa membaca kode tanpa layanan email; **flag itu tidak dipasang di produksi**.

**Kanal email** (dipilih otomatis oleh `server/mailer.js`, urutan prioritas):

| # | Kondisi | Kanal | Catatan |
|---|---|---|---|
| 1 | `OTP_FROM` + `RESEND_API_KEY` | Resend domain terverifikasi | pengirim `RD CAFE <otp@domainanda.com>` |
| 2 | `SMTP_USER` + `SMTP_PASSWORD` | **SMTP generik** — Brevo/Gmail/provider apa pun (port 465 TLS / 587 STARTTLS) | tanpa domain & tanpa verifikasi DNS; host diatur `SMTP_HOST`/`SMTP_PORT`, pengirim terverifikasi `SMTP_FROM` (alias lama `GMAIL_USER`/`GMAIL_APP_PASSWORD` tetap didukung) |
| 3 | `RESEND_API_KEY` saja | Resend `onboarding@resend.dev` | mode uji: hanya sampai ke alamat email pemilik akun Resend |
| 4 | tidak ada | ditolak 502 `not_configured` | kode tidak pernah bocor |

```bat
:: kanal SMTP generik (tanpa domain) — mis. Brevo: smtp-relay.brevo.com
npx.cmd wrangler secret put SMTP_HOST       :: smtp-relay.brevo.com
npx.cmd wrangler secret put SMTP_PORT       :: 465 (TLS langsung) atau 587 (STARTTLS)
npx.cmd wrangler secret put SMTP_USER       :: Login Brevo (halaman SMTP & API)
npx.cmd wrangler secret put SMTP_PASSWORD   :: SMTP Key Brevo
npx.cmd wrangler secret put SMTP_FROM       :: alamat sender terverifikasi Brevo

:: kanal Resend domain terverifikasi (setelah DNS Verified di Resend)
npx.cmd wrangler secret put OTP_FROM        :: mis. RD CAFE <otp@domainanda.com>
npx.cmd wrangler secret put RESEND_API_KEY
```

Kegagalan satu kanal otomatis jatuh ke kanal berikutnya bila tersedia; bila semuanya gagal API menolak 502 dengan alasan spesifik (tanpa membocorkan kode): `not_configured`, `smtp_error` (SMTP), `provider_rejected` (401/403/422), atau `provider_error`.

**Asal notifikasi.** Email OTP dan undangan staf selalu memuat identitas pengirimnya:

- Nama restoran pemakai (bila sudah diisi lewat **Pengaturan → Nama restoran** atau saat mendaftar) tampil pada header `From`, subjek, dan blok **"Asal notifikasi"** (nama + alamat + telepon + website dari Pengaturan → Kontak).
- Bila restoran **belum diberi nama**, dipakai nama default **`RASA Restaurant`**.
- Logika yang sama dipakai di layar: langkah OTP dan toast menampilkan `Asal notifikasi: <nama restoran>`.

**Bila pengiriman gagal**, API menolak 502 dengan alasan spesifik (tanpa membocorkan kode): `not_configured` (belum ada kanal email), `smtp_error` (SMTP), `provider_rejected` (API key ditolak 401 / alamat pengirim belum diverifikasi 403 / mode uji 422), atau `provider_error`.

> Catatan Resend: alamat bawaan `onboarding@resend.dev` hanya boleh mengirim ke alamat email pemilik akun Resend. Untuk mengirim ke alamat Gmail lain tanpa repot DNS, pakai kanal **SMTP generik** (`SMTP_USER` + `SMTP_PASSWORD`, mis. Brevo `smtp-relay.brevo.com`). Bila ingin pengirim domain sendiri, verifikasi domain di Resend lalu tetapkan `OTP_FROM` (secret) dengan domain itu, mis. `RASA <otp@domainanda.com>`.

Konfigurasi ada di `wrangler.jsonc`; file `.bat`, `README.md`, `*.ps1`, dan `wrangler.jsonc` tidak ikut ter-upload (lihat `.assetsignore`).

> Catatan: gunakan `npx.cmd` (bukan `npx`) bila dijalankan lewat PowerShell dengan execution policy default.

## Deploy ke GitHub Pages (github.io)

Frontend juga bisa dipublikasikan lewat GitHub Pages tanpa menyentuh backend. Yang di-push ke GitHub cukup isi folder ini, lalu GitHub Actions (`.github/workflows/pages.yml`) mem-build dan men-deploy **hanya** `index.html`, `app.js`, `style.css`, dan `core/*` ke https://radityarsw-glitch.github.io/rasa-restaurant-os/ (repo: https://github.com/radityarsw-glitch/rasa-restaurant-os).

- **Backend tetap di Cloudflare.** Login OTP, sinkronisasi per email, permission, dan D1 tetap dilayani Worker `https://rasa-restaurant-os.rasa-os.workers.dev` — Worker sudah mengirim `access-control-allow-origin: *` plus preflight `OPTIONS`, jadi pemanggilan lintas-origin dari github.io diterima.
- **Penunjuk API otomatis.** `core/api.js` menghitung `window.RasaAPIBase`: di `localhost` / `*.workers.dev` / `*.pages.dev` / `file://` tetap same-origin (relatif), di domain lain (termasuk `*.github.io`) diarahkan ke Worker. Untuk menimpa, tetapkan `window.RASA_API_BASE = 'https://…'` **sebelum** `core/api.js` dimuat.
- **Repo harus publik** (GitHub Pages gratis hanya untuk repo publik), dan **Settings → Pages → Source: GitHub Actions** harus dipilih sekali.

```bat
:: sekali saja di mesin ini
git remote add origin https://github.com/radityarsw-glitch/rasa-restaurant-os.git   :: sudah dilakukan

:: setelah tiap perubahan
git add .
git commit -m "perubahan"
git push -u origin main                 :: GitHub Actions otomatis build & deploy
```

### Pengujian otomatis

Empat belas skrip pengujian dijalankan terhadap `wrangler dev --port 8790 --local` (D1 lokal) — enam `.ps1` (PowerShell) dan delapan `.mjs` (Node + Chrome headless):

- `.uji-permisi.ps1` — 13 skenario API permission: cabut/kembalikan wewenang per staf (tanpa menyentuh staf lain), validasi ketat modul & aksi, data tetap utuh, tulis & API permission ditolak, preset per role berlaku langsung, serta modul **Antar Ke Meja** (dipilih di Wewenang) sebagai izin alternatif menulis pesanan.
- `.uji-frontend.ps1` — uji headless Chrome: DOM badge status jadwal, foto `object-fit: contain`, menu/halaman ditolak saat wewenang dicabut, notifikasi pencabutan langsung saat halaman terbuka (poll izin 20 detik), serta data tetap terkirim ke staf yang dicabut.
- `.uji-kontras.ps1` — mengukur rasio kontras label tombol terhadap latarnya di 6 tema (66 pemeriksaan = 6 tema x 11 jenis tombol, ambang WCAG AA 4.5:1) sekaligus memastikan tulisan tombol selalu berlawanan dengan warna latarnya.
- `.uji-staf.ps1` — uji headless Chrome dengan sesi login sungguhan: panel Staf &amp; role tampil lengkap (Nonaktifkan, Wewenang, Hapus, Tambah staf) beserta **kolom No Telepon** yang menampilkan nomor staf, warna enam varian tombol staf (termasuk **Aktifkan**/**Hapus** menyala) diukur di 6 tema (36 pemeriksaan, ambang 4.5:1), serta modal **Wewenang** terbuka **terkelompok & dipersempit** (14 modul inti dalam 5 seksi, modul lanjutan tidak tampil) tetap memuat centang **Antar Ke Meja** sesuai preset role.
- `.uji-undangan.ps1` — 25+ pemeriksaan alur **undangan staf via Gmail**: undangan dibuat `pending` dengan peran benar, validasi email/role/duplikat, undangan orang lain tidak bocor di `/mine`, notifikasi tampil setelah calon staf mendaftar dengan email yang diundang, pemilik lain ditolak (403), **Terima** menjadikan staf aktif dengan izin role waiter, **Tolak** tanpa keanggotaan, proses ganda ditolak (409), pembatalan oleh owner, dan seluruh alur tercatat di audit log.
- `.uji-pesanan-staf.ps1` — 25 pemeriksaan **pemesanan menu oleh staf** (API + headless Chrome): preset `kasir` (`orders:update`, `pos:create`, `reservations:update`, `menu` read-only), Kasir memesan produk **bervarian** dari Menu aktif — pilih varian Large → keranjang → bayar — tanpa satu pun toast “tidak punya izin” (dulu seluruh produk bervarian terblokir), struk memakai harga varian, pesanan tercatat di server dan terlihat oleh Owner, tombol mati (Tambah menu, ✎, Kosongkan) tersembunyi, serta uji negatif: staf tanpa izin Pesanan/Antar ditolak di depan dengan pesan jelas.
- `.uji-operasional.mjs` — 30 pemeriksaan **modul operasional** (API + Chrome headless): validasi ketat kunci baru (`inventory` expiry/batch, `recipes` yield/varian, `suppliers`, `purchaseRequests`, `purchaseOrders`, `recipeLog`) — data rusak ditolak server, kasir **ditolak** menulis kunci pengadaan, **stok tetap 10 setelah PO dibuat** (belum diterima), lalu alur nyata di UI: tambah pemasok → ajukan PR → setujui → jadi PO → terima barang → **stok bertambah tepat 5**; plus halaman Keuangan (Utang pemasok, kartu Kas/Bank) dan Laporan (5 jenis laporan, bebas angka contoh statis) ikut terverifikasi render.
- `.uji-inventory.mjs` — 58 pemeriksaan **modul Persediaan** (API + Chrome headless): skenario bahan uji (beras 10 kg, ayam 2 kg/min 5, bumbu 3 kg, sayur 2 kg, minyak 5 liter), status **Rendah** + kartu "Stok menipis" + peringatan otomatis di Alert Center, matematika stok (potong resep berurutan), setiap baris riwayat punya pelaku & `sebelum + jumlah = sesudah`, opname fisik + **penolakan** hasil hitung negatif, konversi liter→ml (angka, minimum, harga, takaran resep, nilai persediaan tetap), parsing desimal + regresi simpan-ulang, pembayaran POS memotong resep bergaris minus, stok kurang → berhenti di 0 dengan catatan selisih, pemotongan ganda ditolak `bomApplied`, satuan tak sebanding (ml→pcs) ditolak, server menolak stok negatif, dan kasir ditolak menulis inventory.
- `.uji-bom.mjs` — 79 pemeriksaan **modul Resep/BOM** (API + Chrome headless) pada skenario **Nasi Ayam Bakar Rp 25.000** (beras 150 g, ayam 100 g, bumbu 20 g, sayur 50 g per porsi): HPP/laba/food cost dihitung dari **harga beli persediaan nyata** (Rp 7.900 / 17.100 / 31,6% — **desimal penuh**), simulator kebutuhan untuk 10 porsi (1,5 · 1 · 0,2 · 0,5 kg), **akurasi daftar resep vs simulator**: HPP, Food Cost dan Margin daftar resep **identik** dengan angka *Simulasi Biaya & HPP (Real-time)*, dan **margin + food cost = 100%** tanpa pembulatan, parsing desimal ("1,5" ≠ 15), pemotongan stok saat bayar + **snapshot COGS per pesanan**, harga beli naik → HPP baru hanya untuk transaksi baru (lama tetap 7.900), ubah resep → riwayat tercatat & transaksi lama tak tersentuh, laporan HPP memakai snapshot (7.900 → 15.900 → 8.000), pembatalan pesanan mengembalikan stok **tepat tanpa dobel** (guard `restocked`), resep multi-porsi yield 4 (1 porsi = ¼ batch), sub-resep (yield induk & sub), bahan khusus **varian** (Pedas/Original), perubahan yield tercatat di riwayat, `recipeLog` field `yield` divalidasi server (0 ditolak), dan kasir **ditolak** menulis resep.
- `.uji-bom-kds.mjs` — 24 pemeriksaan **input cepat resep + BOM di dapur** (Chrome headless): satu kotak multi-baris di modal "Buat resep" (`Beras Uji 0,15`, `Ayam Uji 100 g`, …) → 4 baris bahan terbentuk dengan angka tersinkron (100 g → 0,1 kg lewat konversi satuan), 2 baris salah **tetap tertulis** di kotak dengan pesan jumlah penolakan, resep tersimpan + riwayat "Membuat resep baru"; lalu tiket pesanan di kolom **Sedang disiapkan** Kitchen Display memuat takaran per menu (`0,15 kg ≈ 150 g · Beras Uji`), kolom **Baru masuk** tidak menampilkan takaran, dan produk tanpa resep ditandai *takaran resep belum diisi*.
- `.uji-resep-simpan.mjs` — 17 pemeriksaan **"Simpan resep" tidak pernah hilang diam-diam** (Chrome headless): mengetik di kotak input cepat lalu langsung Simpan (tanpa tombol Tambah) → resep **tersimpan** + riwayat + baris tabel berubah dari "Belum ada resep"; resep baru tanpa bahan → Simpan **ditahan** dengan pesan, modal tetap terbuka (dulu tertutup diam-diam); campuran baris valid + ditolak → yang valid tersimpan dan baris yang tidak ikut disebut di toast; semua baris ditolak → tidak ada yang tersimpan, baris tetap utuh di kotak, lalu berhasil setelah diperbaiki; mengosongkan seluruh baris resep yang ada → tetap menjadi jalur sah "Menghapus resep" yang tercatat.
- `.uji-biaya-meja.mjs` — 15 pemeriksaan **biaya fasilitas meja di modul Pesanan** (API + Chrome headless): input *Nomor meja* di kasir menampilkan hint “Meja 1 · VIP · Rp 10.000 akan ditambahkan ke total” hanya untuk meja berfasilitas (meja biasa tetap tanpa hint), total & tombol **Bayar** ikut menambah biayanya, pesanan tersimpan `tableFee`/`tableFacility` dengan total sudah termasuk, **kolom Channel** menampilkan badge `Meja VIP · +Rp 10.000`, struk memuat baris *Biaya fasilitas meja · VIP* (subtotal + biaya = total) beserta “Nomor meja 1 · VIP”, pesanan dari **Reservasi** ikut memakai biaya yang sama, dan pesanan terkirim ke server.
- `.uji-beban.mjs` — 26 pemeriksaan **Beban Operasional di modul Keuangan** (API + Chrome headless): judul panel **Beban per kategori → Beban Operasional**, tombol **`＋ Catat beban`** membuka formulir *Tanggal, Pengingat tanggal, Nama beban, Nominal, Keterangan* **tanpa kolom debit/kredit**, footer **`Total Jumlah Beban Rp …`** real-time, nama & nominal ditulis sendiri pengguna (validasi kosong ditolak), tiap baris menampilkan **pengingat tanggal + keterangan** di bawahnya (jatuh tempo ditandai `is-due`), stat/Jurnal umum diperbarui, tombol **`＋ Entri jurnal`** (double-entry) tetap utuh, data tersimpan seimbang di server (`expense` + debit=kredit).
- `.uji-beban-aksi.mjs` — 14 pemeriksaan **aksi Beban Operasional** (Chrome headless): tombol **`－ Hilangkan beban`** di samping `＋ Catat beban`; pilih beban dari daftar → konfirmasi → entri jurnal dihapus & total/laba bersih diperbarui; baris jatuh tempo menampilkan tombol **`✓ Sudah dibayar/dibaca`** → modal konfirmasi (opsional isi **pengingat jatuh tempo berikutnya**) → pengingat disembunyikan, dan muncul lagi saat jatuh tempo berikutnya; konfirmasi tanpa tanggal berikutnya menandai "sudah dikonfirmasi".
- `.uji-e2e.mjs`, `.uji-settings.mjs`, `.uji-ui.mjs` — regresi API & UI: penonaktifan staf (sesi dicabut), profil pribadi tersimpan, modul Pengaturan selalu terbuka bagi staf, serta tombol staff glow & kolom No Telepon.

Folder aset yang disajikan `wrangler dev` bisa dioverride lewat variabel lingkungan `RASA_ASSETS` (default: `%TEMP%\rasa-assets`).

Selain skrip di atas, struk pelanggan juga diuji otomatis terhadap frontend statis: matriks QR dibandingkan byte-per-byte dengan pustaka `qrcode` (Python) untuk versi 3/5/7/10, PDF struk divalidasi dengan `pypdf` (halaman 80 mm, isi & margin), serta uji headless Chrome 55 pemeriksaan (buka struk dari riwayat, isi struk = data transaksi, cetak 58/80 mm, `@media print`, PDF, kontak Pengaturan, alur bayar tanpa kolom diskon & uang diterima — keduanya dihapus dari modal pembayaran, tampilan 390 px, nol exception JavaScript).

## Batasan

Login memakai email + kode OTP, dan data tersimpan di D1 (Cloudflare) mengikuti restoran milik email tersebut — bukan sekadar `localStorage`. Integrasi PostgreSQL/Redis, payment gateway, push notification, dan PWA offline belum dikonfigurasi. Penautan sosial (Google/Apple) masih berupa panel tautan, bukan OAuth 2.0 penuh.

Penjualan yang dibuat staf **tercatat penuh di server sebagai pesanan**, tetapi pengurangan stok/terjual produk (BOM) hanya berlaku di perangkat staf — key `products` termasuk modul **Menu & produk** yang read-only bagi Kasir/Waiter/Kitchen, jadi angka stok server baru diperbarui saat Owner/Manager berjualan atau mengubah menu. Perataan stok terpusat (misal server menghitung BOM sendiri saat pesanan dibayar) belum diimplementasikan.
