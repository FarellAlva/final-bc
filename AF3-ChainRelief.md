# Dokumentasi Proyek Sebelumnya (AF3 / UTS): ChainRelief

> Sumber aplikasi presentasi interaktif AF3: https://sawitria.my.id/

## 1. Identitas Proyek & Kelompok

| Atribut | Detail |
| :--- | :--- |
| **Judul Proyek** | **ChainRelief: Donasi Bencana Transparan** |
| **Subjudul Arsitektur** | Arsitektur Blockchain Consortium dengan Konsensus PBFT |
| **Nama Kelompok** | KELOMPOK 04: NEON LEDGER |
| **Mata Kuliah** | Distributed Ledger / Blockchain (AF3 / UTS) |
| **Dosen Pengampu** | Refgiufi Patria Avrianto, S.Kom., M.Kom. |

### Anggota Kelompok
1. **Muhammad Sulthan Arif Rizky Prasetyo** (`2310101001`) — Blockchain Architect
2. **Mickhael Niklas** (`2310101003`) — Blockchain Architect
3. **Farell Alvaro Theriono** (`2310101007`) — Blockchain Architect
4. **Andrew Jatzen Lay** (`2310101010`) — Blockchain Architect

---

## 2. Latar Belakang, Studi Kasus & Kritik Sosial

### Konteks Kemanusiaan & Tata Kelola
Penanggulangan bencana di Indonesia melibatkan banyak institusi independen (BNPB, Kemensos, BAZNAS, perbankan, NGO/PMI, hingga auditor BPK) yang memiliki mandat berbeda dan **tidak saling percaya penuh (*low-trust multi-stakeholder environment*)**. Tidak ada satu pun instansi tunggal yang netral untuk memegang database terpusat sendirian.

Selain merujuk pada konteks pemulihan bencana di lapangan (banjir Jakarta, pascabencana gempa-tsunami Palu, serta studi kasus koordinasi bantuan **WFP Building Blocks**), rancangan AF3 ini juga mengangkat kritik tata kelola dana darurat (termasuk pelajaran dari kasus dugaan korupsi pengadaan pada Dana Siap Pakai/DSP kebencanaan):

1. **Buka Konflik Kepentingan (Afiliasi Vendor):** Identifikasi pemilik manfaat (*beneficial owner*) vendor, ungkap relasi dengan pejabat pengambil keputusan, dan keluarkan pihak terafiliasi dari proses persetujuan.
2. **Pisahkan Kewenangan (*Separation of Duties*):** Pengusul kebutuhan, pemeriksa bukti lapangan, dan pemberi persetujuan pencairan harus berasal dari pihak independen (banyak tanda tangan tidak otomatis berarti independen jika berasal dari satu kendali).
3. **Jejak Dana Sampai Penerima:** Rekonsiliasi antara kontrak pengadaan, pencairan rekening escrow, dan bukti serah terima di lokasi terdampak.

> **Batasan Sistem yang Ditegaskan pada AF3:** Ledger konsorsium menjaga integritas jejak persetujuan dan mencegah pengubahan catatan secara sepihak, namun tidak secara otomatis membuktikan keaslian fisik barang/foto tanpa mekanisme verifikasi lapangan lintas pihak.

---

## 3. Permasalahan Utama & Solusi End-to-End

### Tiga Masalah Donasi Konvensional ("3 Monster")
1. **Gelap & Tidak Transparan:** Donatur tidak dapat melacak posisi uang maupun logistik setelah transfer dilakukan; laporan publik bersifat klaim sepihak yang rawan dimanipulasi.
   - *Solusi ChainRelief:* Pelacakan transaksi secara terbuka oleh donatur melalui *public block explorer* berbasis *transaction hash*.
2. **Penyaluran Lambat & Berlapis:** Dana melewati banyak perantara birokrasi, membuat pencairan ke vendor lambat serta rawan potongan tidak resmi.
   - *Solusi ChainRelief:* *Escrow smart contract* mencairkan dana secara otomatis begitu syarat verifikasi dan kuorum terpenuhi.
3. **Penyelewengan & Audit Terlambat:** Risiko donasi fiktif dan *mark-up* harga pengadaan tinggi, sementara audit konvensional baru dilakukan berbulan-bulan pascabencana.
   - *Solusi ChainRelief:* Bukti lapangan di-*hash* (`SHA-256`) secara *on-chain* dan BPK mengaudit setiap blok pencairan secara *real-time* sebagai validator.

### Alur Transaksi Utama ChainRelief
```text
Uang Donasi Masuk → Escrow Smart Contract → Pencairan ke Vendor Terverifikasi → Distribusi & Verifikasi Penerima
```

### Perbandingan Database Terpusat vs Blockchain Consortium (ChainRelief)

| Kriteria | Database Terpusat | Blockchain Consortium (ChainRelief) |
| :--- | :--- | :--- |
| **1. Pemegang kontrol data** | Satu admin / satu instansi pengelola server | Bersama oleh 7 lembaga independen lewat kuorum PBFT |
| **2. Risiko manipulasi admin** | **Tinggi:** admin *root* dapat melakukan `UPDATE`/`DELETE` log diam-diam | **Rendah:** *append-only* dan terikat hash blok sebelumnya |
| **3. Single Point of Failure (SPOF)** | **Ya:** server utama tumbang/diretas, seluruh pelacakan lumpuh | **Tidak:** ledger direplikasi; hingga 2 dari 7 validator mati sistem tetap berjalan |
| **4. Kepercayaan antar-lembaga** | Harus percaya penuh pada satu instansi pemegang server | Cukup percaya pada kriptografi & aturan konsensus |
| **5. Jejak audit (*immutability*)** | Rawan diedit sebelum diaudit; audit bersifat *post-factum* | Tidak dapat diubah diam-diam; BPK mengaudit *real-time* sebagai validator |
| **6. Transparansi publik** | Ringkasan PDF/web yang diunggah manual | Publik & donatur memverifikasi *hash* transaksi dari uang masuk hingga bukti serah terima |

---

## 4. Arsitektur Jaringan & Pemilihan Algoritma Konsensus

### Spesifikasi Pilihan
- **Tipe Jaringan:** *Permissioned Consortium Blockchain* (akses tulis/validasi terkontrol via PKI, akses baca transparansi publik via *read-only explorer*).
- **Algoritma Konsensus:** **PBFT (*Practical Byzantine Fault Tolerance*)** — referensi implementasi industri: **Hyperledger Fabric (`SmartBFT`)** dan **Hyperledger Besu (`QBFT` / `IBFT 2.0`)**.

### Perbandingan 5 Algoritma Konsensus (AF3)

| Kriteria | PoW | PoS | DPoS | ★ PBFT (Pilihan) | Raft |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Kecepatan / Finality** | Lambat (±10 mnt), probabilistik, bisa *fork* | Blok ±12 dtk, finality ±13 mnt (Ethereum) | Cepat (detik), rawan kartel delegasi | **Cepat (detik), finality deterministik, tanpa *fork*** | Sangat cepat, tanpa *fork* |
| **2. Konsumsi Energi** | Sangat boros (*mining*) | Rendah | Rendah | **Hemat:** murni pertukaran pesan jaringan | Hemat |
| **3. Toleransi Node Jahat (*Byzantine*)** | Ya (mayoritas *hash power* jujur) | Ya ($< 1/3$ *stake* jahat) | Ya, terbatas pada *witness* | **Ya:** tahan $f = \lfloor(n-1)/3\rfloor$ node berbohong/berkolusi | **Tidak:** hanya *crash fault tolerant* (gagal jika *leader* berbohong) |
| **4. Kecocokan Jaringan** | Publik *permissionless* | Publik / *hybrid* | Publik / *consortium* | **Consortium *permissioned* (puluhan node)** | Internal 1 organisasi yang saling percaya |
| **5. Identitas Node** | Anonim | Pseudonim (*stake*) | Pseudonim / terdaftar | **Wajib teridentifikasi (sertifikat PKI lembaga)** | Teridentifikasi |

### Lima Alasan Teknis Memilih PBFT
1. **Finality instan tanpa *fork*:** Begitu kuorum *commit* tercapai, blok bersifat final dan mutasi donasi tidak dapat dibatalkan lewat reorganisasi rantai.
2. **Tanpa *mining* & hemat energi:** Tidak membutuhkan koin spekulatif maupun perangkat *mining*, sehingga biaya operasional stabil dan efisien.
3. **Tahan node *Byzantine* (bukan sekadar mati):** Berbeda dengan Raft (*Crash Fault Tolerant*), PBFT tetap aman walau hingga $f = 2$ lembaga diretas atau mencoba memanipulasi data.
4. **Skala konsorsium cocok dengan kompleksitas $O(n^2)$:** Dengan 7 validator aktif (dan node biasa tidak ikut *voting*), *overhead* komunikasi antar-validator tetap ringan dan cepat.
5. **Akuntabilitas identitas hukum:** Seluruh validator wajib memiliki identitas PKI/X.509 resmi sehingga setiap tanda tangan blok dapat dipertanggungjawabkan secara hukum.

### Parameter Matematis Konsensus ChainRelief
$$n \ge 3f + 1 \quad \Longrightarrow \quad f = \left\lfloor \frac{n - 1}{3} \right\rfloor, \quad \text{Kuorum} = 2f + 1$$

- Total validator ($n$) = **7 node**
- Toleransi maksimum node jahat/mati ($f$) = $\lfloor(7 - 1)/3\rfloor =$ **2 node**
- Suara jujur minimum agar blok sah & final ($\text{Kuorum}$) = $2(2) + 1 =$ **5 dari 7 validator**
- Tahapan protokol: **`1. PRE-PREPARE`** (*Leader broadcast*) → **`2. PREPARE`** (*All-to-all verify*) → **`3. COMMIT`** (*Quorum finality*), dilengkapi **`VIEW CHANGE`** otomatis ($\text{primary} = \text{view} \bmod n$) apabila *leader* mati atau mengirim proposal tidak valid.

---

## 5. Pemetaan Aktor & Tata Kelola Hak Akses (RBAC)

### Prinsip Anti-Kolusi Lintas Sektor
Validator dipilih dari 5 pilar/kelompok sektor independen dengan **batas kuota maksimal 2 validator per kelompok kepentingan ($\le f = 2$)**. Dengan aturan ini, satu sektor tunggal tidak pernah bisa mencapai ambang kolusi $f + 1 = 3$ sendirian.

### Zona 1 — 7 Validator Konsorsium (`PROPOSE + VOTE`)

| No | Aktor Lembaga | Kelompok Sektor (Kuota) | Hak Akses Ledger | Peran Bisnis pada ChainRelief |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **BNPB** | Pemerintah Pusat (1/2) | Propose block, voting PBFT, eksekusi smart contract | Koordinator bencana nasional; memvalidasi status bencana & kebutuhan logistik posko. |
| 2 | **Kemensos** | Pemerintah Pusat (2/2) | Propose block, voting PBFT | Memverifikasi data kesejahteraan sosial penerima & izin pengumpulan donasi (PUB). |
| 3 | **BAZNAS** | Lembaga Zakat & Filantropi (1/1) | Propose block, voting PBFT | Mengelola dan memvalidasi penyaluran dana zakat, infak, dan sedekah kebencanaan. |
| 4 | **BPK (Auditor)** | Auditor Independen (1/1) | Propose block, voting PBFT, akses audit penuh | Mengaudit setiap blok pencairan dana secara *real-time* tanpa menunggu bencana selesai. |
| 5 | **OJK** | Sektor Keuangan (1/2) | Propose block, voting PBFT | Mengawasi kepatuhan arus dana perbankan/escrow serta mencegah pencucian uang & penggalangan ilegal. |
| 6 | **Bank Penyalur (BUMN)** | Sektor Keuangan (2/2) | Propose block, voting PBFT, *settlement* | Menyediakan rekening escrow terintegrasi API untuk mengeksekusi pencairan saat smart contract sah. |
| 7 | **Konsorsium NGO / PMI** | Masyarakat Sipil (1/1) | Propose block, voting PBFT | Mewakili organisasi kemanusiaan independen guna menyeimbangkan suara pemerintah. |

### Zona 2 — 6 Kategori Node Biasa & Akses Publik (`NON-VOTING`)

| No | Aktor / Entitas | Kategori Jaringan | Hak Akses Ledger | Peran Operasional |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Pemda / BPBD Daerah** | Node biasa (*non-voting*) | Salinan ledger + input data posko | Melaporkan titik pengungsian lokal & memverifikasi kecocokan distribusi wilayah. |
| 2 | **NGO & Yayasan Penyalur** | Node biasa (*non-voting*) | Salinan ledger + ajukan proposal | Mengajukan kebutuhan barang ke smart contract & memindai QR bukti penyerahan bantuan. |
| 3 | **Vendor Logistik** | Node biasa (*non-voting*) | Baca ledger + input resi pengiriman | Menerima pesanan smart contract, mencetak QR paket bantuan, dan menerima pencairan escrow. |
| 4 | **Platform Crowdfunding** | Node biasa (*non-voting*) | Salinan ledger + integrasi API | Menghimpun donasi masyarakat dan meneruskan transaksi masuk ke ledger ChainRelief. |
| 5 | **Universitas & Jurnalis** | Pengawas publik (*watchdog*) | Replika *read-only* penuh | Menyimpan salinan utuh ledger untuk memverifikasi integritas blok dan mendeteksi anomali. |
| 6 | **Donatur & Masyarakat** | Akses publik (*explorer*) | *Block explorer read-only* (web/mobile) | Mengecek status donasi kapan saja lewat *hash* transaksi tanpa perlu menjalankan node. |

### Alur Onboarding & Privasi Data
- **Permissioned Onboarding:** (1) Verifikasi legalitas lembaga oleh konsorsium → (2) Penerbitan sertifikat PKI/MSP X.509 unik → (3) Koneksi *channel* via mTLS & ACL → (4) Akses publik *read-only* melalui explorer.
- **Kepatuhan UU PDP:** Data pribadi penerima bantuan (NIK, nama lengkap, alamat detail) **tidak disimpan *on-chain***. Ledger hanya menyimpan *hash* kriptografis dan ID samaran (*pseudonymized ID*), sedangkan data asli dienkripsi secara *off-chain*.

---

## 6. Analisis Risiko & Strategi Mitigasi Keamanan

### Tiga Skenario Serangan Utama ("Boss Fight" AF3)

1. **Boss 1 — Kolusi Validator ($\ge 3$ dari 7 Node / Setara Serangan 33%–51% pada PBFT)**
   - *Ancaman:* Jika minimal $f + 1 = 3$ validator bersekongkol, mereka dapat memboikot kuorum (*liveness*) atau meloloskan pencairan fiktif.
   - *Mitigasi:* Diversifikasi 5 pilar sektor, kuota maksimal 2 validator per sektor ($< 3$), tata kelola rotasi/pencabutan sertifikat validator curang lewat voting konsorsium, serta replika *watchdog* publik di tangan universitas & jurnalis.
2. **Boss 2 — Serangan DoS / DDoS pada Leader (Primary Node)**
   - *Ancaman:* Membanjiri trafik ke *leader* agar gagal menyiarkan `PRE-PREPARE` sehingga jaringan macet.
   - *Mitigasi:* Protokol *View Change* otomatis saat *timeout* habis, isolasi jaringan validator menggunakan VPN privat + mTLS, *rate limiting* & WAF pada API Gateway publik, serta redundansi *multi-region*.
3. **Boss 3 — Data Sampah (*Oracle Problem*) & Kebocoran *Private Key***
   - *Ancaman:* Petugas mengunggah foto dokumentasi palsu (*garbage in, garbage out*) atau *private key* validator dicuri.
   - *Mitigasi:* **Verifikasi lapangan multi-pihak (minimal 2 dari 3 tanda tangan: NGO, BPBD, dan QR penerima + geotag)**, pencatatan *hash* `SHA-256` bukti di *on-chain*, penyimpanan kunci di dalam HSM, *multi-signature* untuk pencairan dana, dan pencabutan sertifikat instan (*Certificate Revocation List* / CRL) bila kunci bocor.

### Arsitektur Pertahanan Berlapis (*4-Layer Defense-in-Depth*)
- **Lapis 1 (Jaringan):** Validator di dalam VPN privat + mTLS, terlindung firewall & anti-DDoS gateway.
- **Lapis 2 (Kriptografi):** *Private key* tersimpan di HSM; pencairan dana wajib *multi-signature*.
- **Lapis 3 (Konsensus):** Kuorum `5/7` PBFT dan *view change* otomatis bila *leader* gagal atau menyensor transaksi.
- **Lapis 4 (Tata Kelola):** Kuota maks 2 node per sektor + pengawasan replika publik oleh universitas dan jurnalis.

---

## 7. Ringkasan Komponen Aplikasi Web AF3 (`sawitria.my.id`)

Pada tahap AF3, sistem dipresentasikan sebagai aplikasi web interaktif bertema *retro arcade* (16:9 horizontal slide deck) tanpa dependensi framework eksternal, mencakup:
- Visualisasi interaktif perbandingan *Single Server SPOF* vs *7-Node Consortium Mesh*.
- **Simulator PBFT Interaktif (`n = 4..13`):** Mendemonstrasikan fase `PRE-PREPARE → PREPARE → COMMIT`, injeksi node *Byzantine* (jahat) & *crash* (mati), kegagalan kuorum saat node jahat $> f$, serta pergantian *leader* otomatis (*View Change*).
- Inspektur peran & hak akses interaktif untuk ke-7 Validator dan 6 kategori Node Biasa/Publik.
- Simulasi interaktif mitigasi 3 Boss Risiko dan panel 5 Q&A Penguji.
