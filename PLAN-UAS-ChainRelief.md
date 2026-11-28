# Rencana Realisasi Proyek UAS: ChainRelief dApp

Dokumen ini memetakan rencana teknis untuk merealisasikan rancangan konseptual [AF3-ChainRelief.md](./AF3-ChainRelief.md) menjadi **Decentralized Application (dApp) & Smart Contract fungsional** sesuai instruksi dan rubrik Penilaian Sumatif (UAS), termasuk strategi untuk komponen bonus **Opsi C: Manuskrip Karya Ilmiah (+15%)**.

---

## 1. Keputusan Arsitektur Jaringan & Tradeoff (Perlu Konfirmasi Tim)

Pada rancangan AF3, ChainRelief dirancang sebagai *Permissioned Consortium* dengan konsensus **PBFT** dan secara eksplisit menyebut contoh implementasi **`Hyperledger Besu (QBFT / IBFT 2.0)`** serta **`Hyperledger Fabric (SmartBFT)`**. Instruksi UAS mengizinkan tiga pilihan jaringan: **Ethereum Testnet**, **Solana Devnet**, atau **Hyperledger**.

Berikut 3 opsi realisasi beserta *tradeoff*-nya:

| Opsi Platform | Kelebihan terhadap Rubrik UAS | Kekurangan / Tantangan | Kesesuaian Opsi C (Jurnal +15%) |
| :--- | :--- | :--- | :--- |
| **Opsi A (Rekomendasi Utama): EVM Solidity — Deploy di Ethereum Sepolia Testnet (+ Opsional Lokal Hyperledger Besu QBFT)** | - Kontrak Solidity 100% jalan di **Sepolia Testnet** (mudah didemokan *live* via MetaMask + link publik Etherscan untuk dosen).<br>- Karena **Hyperledger Besu** berbasis EVM, kontrak yang **sama persis** juga kompatibel dengan jaringan konsorsium BFT sesuai naskah AF3.<br>- Kuorum `5-of-7` validator, kuota sektor `≤ 2`, dan verifikasi lapangan `2-of-3` ditegakkan langsung di kode Smart Contract. | Perlu penjelasan transparan di `README.md` & jurnal bahwa konsensus dasar Sepolia adalah PoS, sedangkan aturan konsorsium PBFT `5/7` ditegakkan pada *application/governance contract layer* (atau diuji ganda di lokal Besu QBFT). | **Sangat Kuat:** Menghasilkan data riil *Gas Fee* (wei/gwei/IDR), latensi konfirmasi blok nyata di Sepolia, dan bukti transaksi publik yang terverifikasi. |
| **Opsi B: Murni Hyperledger Besu Lokal (Docker 4–7 Node QBFT)** | - 100% identik dengan klaim konsensus BFT tanpa gas publik di AF3.<br>- Bisa mendemokan matikan 2 container Docker validator dan jaringan tetap *commit* blok. | Dosen tidak bisa mencoba *live link* publik tanpa menjalankan Docker; butuh RAM cukup besar (8–16 GB) untuk menjalankan 7 node lokal saat rekaman demo. | **Kuat untuk uji latensi & BFT fault tolerance**, tetapi `gasPrice = 0` pada jaringan privat (analisis biaya berupa *gas used* komputasi, bukan biaya koin). |
| **Opsi C: Hyperledger Fabric (Go/TS Chaincode)** | - Memiliki MSP/PKI X.509 dan *channel* bawaan sesuai ilustrasi onboarding AF3. | Setup jaringan 7-organisasi di Windows/WSL paling rumit & rawan kendala environment antar-4 anggota; tidak ada metrik *gas fee*. | Lebih fokus ke *throughput/latency* (Caliper), waktu pengerjaan kode jauh lebih panjang. |

> **Rekomendasi Strategi Paling Efisien (*Simplicity First*):**
> Bangun menggunakan **Hardhat + Solidity (EVM) + Frontend Web Modern (React/Vite + TypeScript + `viem`)** dan deploy utama ke **Ethereum Sepolia Testnet**. Seluruh aturan khas AF3 (7 Validator lintas 5 sektor, kuota maks `2/sektor`, kuorum pencairan `5/7`, verifikasi bukti `2/3`, dan audit *real-time* BPK) dikodekan secara ketat di dalam Smart Contract. *(Jika tim punya waktu luang di akhir, kontrak yang sama bisa dijalankan di jaringan lokal Besu QBFT 4/7-node khusus untuk bahan eksperimen tambahan di paper Opsi C).*

---

## 2. Arsitektur Smart Contract & Keselarasan dengan AF3

Agar terhindar dari kesan *template crowdfunding dasar* (Kriteria Orisinalitas 15% & Keselarasan AF3 30%), logika kontrak dirancang spesifik menerjemahkan fitur unik ChainRelief:

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         ChainRelief Smart Contracts                       │
├───────────────────────┬───────────────────────────┬───────────────────────┤
│ 1. ConsortiumGov.sol  │ 2. ReliefEscrow.sol       │ 3. FieldProof.sol     │
│ - 7 Validator Slots   │ - Disaster Campaign       │ - SHA-256 Proof Hash  │
│ - 5 Sektor Independen │ - Donasi Masuk & Tracking │ - Pseudonymized Recip │
│ - Hard-cap <=2/sektor │ - Procurement Proposal    │ - 2-of-3 Attestation  │
│ - Role Non-Voting     │ - Conflict-of-Interest    │   (NGO + BPBD + Vend) │
│ - Revoke/Rotate (CRL) │   & Separation of Duties  │ - Real-time BPK Flag  │
│   via 5/7 Quorum      │ - Auto-Release 5/7 Quorum │   & Dispute Freeze    │
└───────────────────────┴───────────────────────────┴───────────────────────┘
```

### A. Pemetaan Aktor Dunia Nyata ke RBAC Smart Contract

| Aktor pada AF3 | Role / Struktur di Smart Contract | Hak Eksekusi Fungsi (*On-Chain*) |
| :--- | :--- | :--- |
| **7 Validator Konsorsium** (BNPB, Kemensos, BAZNAS, BPK, OJK, Bank BUMN, NGO/PMI) | `ValidatorInfo { address account; Sector sector; string orgName; bool active; }` + `VALIDATOR_ROLE` | `approveCampaign()`, `voteProposal()` (kuorum `5/7`), `voteRevokeValidator()` (CRL saat kunci bocor/curang). |
| **BPK (Auditor Independen)** | Validator Sektor `AUDITOR` + `AUDITOR_ROLE` | Seluruh hak validator + `flagDispute(proposalId, reasonHash)` untuk menahan pencairan mencurigakan sebelum dana keluar. |
| **NGO & Yayasan Penyalur** | `NGO_PROPOSER_ROLE` | `createProcurementProposal()`, `attestFieldDelivery()` (pihak 1 dari 3). |
| **Pemda / BPBD Daerah** | `BPBD_POSKO_ROLE` | `registerPoskoNeed()`, `attestFieldDelivery()` (pihak 2 dari 3). |
| **Vendor Logistik** | `VENDOR_ROLE` (wajib terverifikasi & tidak terafiliasi) | `submitShipmentManifest()` (hash resi & batch QR — pihak 3 dari 3), menerima transfer dana otomatis dari Escrow. |
| **Donatur & Platform Crowdfunding** | Publik (*permissionless deposit*) / `CROWDFUND_ROLE` | `donate(campaignId, message)` — menyetor dana ke escrow kampanye & menerima event resi *on-chain* yang bisa dilacak via *tx hash*. |
| **Universitas, Jurnalis & Publik** | *Read-only* RPC / Event Indexer | Memanggil seluruh *view functions* & memantau log event mutasi dana, voting validator, dan hash bukti tanpa perlu akun khusus. |

### B. Implementasi Mitigasi Keamanan AF3 di Level Kode (30% Bobot)

1. **Mitigasi Boss 1 (Anti-Kolusi Lintas Sektor):**
   - Enum `Sector { GOVERNMENT, PHILANTHROPY, AUDITOR, FINANCE, CIVIL_SOCIETY }`.
   - Saat mendaftarkan/mengganti validator, kontrak memeriksa `sectorCount[sector] < 2` (bahkan `<= 1` untuk sektor tunggal bila ingin persis tabel AF3: Pemerintah 2, Filantropi 1, Auditor 1, Keuangan 2, Sipil 1). Percobaan menambah validator ke-3 pada satu sektor otomatis `revert SectorQuotaExceeded()`.
2. **Mitigasi Kritik Sosial AF3 (*Separation of Duties* & Konflik Kepentingan):**
   - Pengusul (`proposer` NGO), `vendor` tujuan pencairan, dan alamat `validator` yang memberi suara wajib berbeda (`require(msg.sender != proposal.vendor && msg.sender != proposal.proposer)`).
   - Pencairan dibagi atau dikunci hingga kuorum `5 dari 7` validator menyetujui (`QUORUM = 5`).
3. **Mitigasi Boss 2 (*Liveness* / Ketahanan Gangguan & *Reentrancy*):**
   - Tidak bergantung pada 1 alamat admin tunggal untuk menyetujui pencairan: walau 2 dari 7 validator tidak aktif/mati, 5 validator sisanya tetap dapat meloloskan pencairan darurat.
   - Menggunakan pola `Checks-Effects-Interactions` + `ReentrancyGuard` saat mentransfer dana keluar dari kontrak Escrow ke Vendor.
4. **Mitigasi Boss 3 (Anti-Data Sampah `2-of-3` & Pencabutan Kunci Bocor):**
   - **Client-side Hashing & UU PDP:** Foto serah terima, manifes QR paket, dan daftar penerima di-*hash* (`SHA-256`) di browser; hanya *hash* dan kode posko/batch yang disimpan *on-chain* (nol data NIK/PII di blockchain).
   - **Multi-Party Field Oracle (`2-of-3`):** Bukti distribusi ke penerima baru berstatus `DELIVERY_VERIFIED` (dan membuka pencairan tahap akhir/pelunasan vendor) setelah minimal **2 dari 3 aktor lapangan berbeda** (`Vendor`, `NGO`, `BPBD`) menandatangani kecocokan *hash* bukti yang sama.
   - **Key Compromise Recovery (CRL On-Chain):** Jika kunci salah satu lembaga bocor, kuorum validator sehat dapat memanggil `replaceValidator(compromisedAddr, newAddr)` tanpa menghentikan kampanye yang sedang berjalan.

---

## 3. Desain Antarmuka Web dApp (Frontend)

Dibangun mengikuti panduan `.agents/skills/modern-web-guidance` (HTML semantik, `<dialog>` native, dark mode konsisten dengan identitas visual ChainRelief, responsif, aksesibel) dengan **4 tampilan utama**:

1. **Public Transparency & Donation Portal (Tanpa Login Wallet Bisa Lacak):**
   - Daftar kampanye bencana aktif, bar progres dana terkumpul vs tersalurkan, form donasi via MetaMask, serta **End-to-End Tx Tracker** (`Donasi Masuk → Escrow → Voting 5/7 Validator → Pencairan Vendor → Bukti Lapangan 2/3 + Verifikasi Hash File`).
   - Fitur **Verifikasi Keaslian Foto/Dokumen Publik:** pengunjung/jurnalis dapat memilih file bukti lokal, aplikasi menghitung `SHA-256` di browser dan mencocokkannya langsung dengan *hash* yang tercatat di *on-chain* (ubah 1 piksel → langsung terdeteksi tidak cocok!).
2. **Consortium Validator Room (7 Lembaga):**
   - Visualisasi kuota sektor (`2/2 Pemerintah`, `2/2 Keuangan`, `1/1 BPK`, `1/1 BAZNAS`, `1/1 NGO/PMI`), daftar proposal pengadaan menunggu voting (`x / 5` suara), serta panel rotasi validator jika kunci bocor.
3. **Field Operations Desk (NGO, BPBD, Vendor):**
   - Form pembuatan proposal pengadaan (NGO), upload manifest & generator QR batch bantuan (Vendor), serta panel tanda tangan bukti lapangan `2-of-3` (NGO, BPBD, Vendor).
4. **Real-Time Audit Console (BPK, Universitas & Jurnalis):**
   - Arus kas *real-time* seluruh blok/event, indikator kepatuhan *Separation of Duties*, dan tombol `Flag / Freeze Proposal` khusus peran Auditor BPK.

---

## 4. Pembagian Modul Spesifik 4 Anggota Tim

Sesuai ketentuan wajib UAS (*"setiap mahasiswa wajib mencantumkan pembagian modul/fitur yang spesifik serta membuktikan kontribusi kode masing-masing secara jelas"*), alur kerja menggunakan **Git Feature Branches + Pull Request per anggota**:

| Anggota Kelompok | Modul Smart Contract / Backend | Modul Frontend / Pengujian / Dokumen | Branch Git Utama |
| :--- | :--- | :--- | :--- |
| **1. Muhammad Sulthan Arif Rizky Prasetyo** (`2310101001`) | **`ConsortiumGovernance.sol`**: Struktur 7 validator lintas 5 sektor, *hard-cap* kuota `≤ 2` per sektor, registrasi role non-voting (NGO, BPBD, Vendor), dan mekanisme kuorum pencabutan/rotasi validator (CRL). | Halaman **Consortium Validator Room** (panel status 7 validator, kuota sektor, & manajemen anggota konsorsium) + Bab Arsitektur & Konsensus pada paper. | `feat/governance-rbac` |
| **2. Mickhael Niklas** (`2310101003`) | **`DisasterCampaignEscrow.sol`**: Siklus kampanye bencana, fungsi `donate()`, pengajuan `ProcurementProposal`, validasi *Separation of Duties* & anti-konflik kepentingan, serta pencairan otomatis saat kuorum `5/7` tercapai. | Halaman **Public Donation Portal** (katalog kampanye, koneksi wallet donasi, & voting pencairan proposal) + Bab Pendahuluan & Tinjauan Pustaka pada paper. | `feat/campaign-escrow` |
| **3. Farell Alvaro Theriono** (`2310101007`) | **`FieldProofVerification.sol` & Web3 Integration**: Penyimpanan *hash* bukti lapangan patuh UU PDP, logika verifikasi multi-pihak `2-of-3` (NGO, BPBD, Vendor), fitur `flagDispute()` Auditor, serta script deploy Sepolia. | Halaman **Field Operations Desk & End-to-End Hash Verifier** (client-side `SHA-256` file checker, generator QR paket, timeline jejak dana) + Integrasi ABI Frontend. | `feat/field-proof-ui` |
| **4. Andrew Jatzen Lay** (`2310101010`) | **Test Suite, Security Simulation & Benchmark (`test/`)**: Unit & integration test lengkap, skenario serangan Boss 1–3, serta script perekam metrik *Gas Fee* & latensi transaksi otomatis untuk data riset. | Halaman **Real-Time Audit Console (BPK & Watchdog)** + penyusunan `README.md` lengkap + Bab Hasil Pengujian & Analisis Keamanan pada paper Opsi C. | `feat/audit-security-tests` |

---

## 5. Tahapan Pelaksanaan & Kriteria Verifikasi (*Goal-Driven Plan*)

Mengikuti prinsip *Goal-Driven Execution*, setiap tahap memiliki kriteria verifikasi yang konkret sebelum lanjut ke tahap berikutnya:

1. **Tahap 1 — Setup Monorepo & Kerangka Kontrak (`packages/contracts` & `packages/web`)**
   - *Aktivitas:* Inisialisasi Git, struktur folder kontrak (Hardhat + OpenZeppelin minimal bila diperlukan atau kontrak modular bersih) dan frontend (Vite + React + TypeScript + `viem`), aturan `.gitignore`, dan konfigurasi akun uji 7 validator.
   - *Verify:* `npm run build` di kedua paket berjalan bersih tanpa error kompilasi.
2. **Tahap 2 — Implementasi 3 Modul Smart Contract Inti**
   - *Aktivitas:* Implementasi `ConsortiumGovernance`, `DisasterCampaignEscrow`, dan `FieldProofVerification` (atau terintegrasi bersih dalam `ChainRelief.sol` yang mewarisi modul-modul per anggota agar mudah diverifikasi di Etherscan namun file sumber tetap terpisah per kontributor!).
   - *Verify:* Seluruh alur positif (`Kampanye → Donasi → Proposal → 5/7 Vote → Pencairan Tahap 1 → 2/3 Bukti Lapangan → Pelunasan`) lulus uji lokal.
3. **Tahap 3 — Pengujian Skenario Mitigasi Keamanan AF3 & Pengambilan Data Metrik**
   - *Aktivitas:* Tulis & jalankan *automated test* yang membuktikan:
     - Pendaftaran validator ke-3 di sektor yang sama ditolak (`Boss 1`).
     - Pencairan dengan hanya 4 suara (`< 5` kuorum) ditolak; dengan 5 suara (walau 2 node diam/mati) tetap berhasil (`Boss 1 & Boss 2`).
     - Pengusul yang menunjuk alamat sendiri sebagai vendor ditolak (*Separation of Duties*).
     - Bukti lapangan yang diubah 1 byte atau baru ditandatangani 1 pihak belum mencairkan pelunasan (`Boss 3`).
     - Pencabutan kunci validator bocor & penggantian alamat berjalan mulus (`Boss 3`).
   - *Verify:* `npx hardhat test` lulus 100% + menghasilkan tabel otomatis *Gas Used* per fungsi (`donate`, `createProposal`, `voteProposal`, `submitProof`, `attestDelivery`, `flagDispute`).
4. **Tahap 4 — Deployment ke Testnet & Eksekusi Transaksi Nyata**
   - *Aktivitas:* Deploy kontrak ke **Ethereum Sepolia Testnet**, verifikasi kode sumber di Sepolia Etherscan, dan jalankan minimal 1 siklus skenario bencana penuh secara *on-chain* untuk merekam *tx hash* nyata dan latensi konfirmasi.
   - *Verify:* Tautan kontrak di Sepolia Etherscan berstatus *Verified* dan memiliki riwayat transaksi lengkap untuk tiap aktor.
5. **Tahap 5 — Implementasi Frontend Web dApp & Integrasi Wallet**
   - *Aktivitas:* Bangun 4 tampilan berbasis peran + fitur *Read-Only Demo Mode* (agar penguji yang belum memasang wallet tetap bisa mengeksplorasi seluruh jejak *tx hash* dan memverifikasi *hash* file bukti di browser, sementara mode MetaMask aktif untuk transaksi *live*).
   - *Verify:* Uji alur *end-to-end* di browser berjalan mulus tanpa *console error* dan responsif.
6. **Tahap 6 — Finalisasi Luaran Wajib & Bonus Karya Ilmiah (Opsi C +15%)**
   - *Aktivitas:*
     - Penyusunan `README.md` lengkap (arsitektur AF3, pemetaan RBAC, alasan jaringan/konsensus, tabel kontribusi 4 anggota, panduan instalasi & cara pakai).
     - Pembuatan naskah & perekaman **Video Live Demo** (ringkasan AF3 2 menit + live demo dApp dari donasi masuk hingga audit BPK & uji penolakan manipulasi 5–6 menit).
     - *(Bonus Opsi C)* Penyusunan **Draft Artikel Ilmiah 6–8 Halaman standar SINTA** lengkap dengan tabel *Gas Fee*, grafik latensi transaksi Sepolia, hasil uji matriks skenario serangan Boss 1–3, dan tangkapan layar eksekusi.
   - *Verify:* Seluruh 4 poin *Deliverables* LMS tersedia dan teruji dari repositori bersih (`git clone` → `npm install` → jalan).

---

## 6. Pertanyaan Klarifikasi Sebelum Mulai Coding

Sebelum saya mulai menyiapkan kerangka kode proyek di folder `d:\blockchain\uas-bc`, mohon konfirmasi 3 hal singkat berikut:

1. **Pilihan Jaringan Utama:** Apakah Anda setuju menggunakan **Opsi A (Ethereum Sepolia Testnet dengan Solidity + Frontend Web React/Vite)** sebagai target utama? *(Atau ingin sekalian disiapkan `docker-compose` lokal Hyperledger Besu QBFT, atau justru memilih Hyperledger Fabric / Solana Devnet?)*
2. **Komponen Bonus Opsi C (+15% Karya Ilmiah):** Apakah kelompok Anda juga mengambil **Opsi C (Draft Jurnal SINTA 6–8 halaman)** sehingga script pengujian *gas fee* & latensi langsung saya rancang untuk menghasilkan tabel/data siap masuk jurnal?
3. **Skema Pembagian Kontribusi Tim:** Apakah pembagian tugas 4 anggota pada **Bagian 4** di atas sudah cocok, atau ada penyesuaian peran khusus (misalnya siapa yang fokus Smart Contract vs Frontend vs Paper)?
