# ChainRelief — Sistem Donasi Bencana Transparan Berbasis Konsorsium PBFT Multi-Container & Smart Contract Solana

> **Proyek Penilaian Sumatif (UAS) — Mata Kuliah Distributed Ledger / Blockchain**  
> **Kelompok 04: NEON LEDGER** · Dosen Pengampu: *Refgiufi Patria Avrianto, S.Kom., M.Kom.*  
> Kelanjutan & Realisasi Teknis dari Rancangan AF3: [AF3-ChainRelief.md](./AF3-ChainRelief.md) (https://sawitria.my.id/)

---

## 1. Ringkasan Eksekutif & Keselarasan dengan AF3

**ChainRelief** menyelesaikan tiga masalah klasik tata kelola dana darurat bencana (**gelap/tidak transparan, penyaluran berlapis yang lambat, serta risiko penyelewengan/audit terlambat**) pada lingkungan lintas-lembaga yang tidak saling percaya penuh (*low-trust multi-stakeholder*).

Sistem ini merealisasikan rancangan konseptual AF3 ke dalam **arsitektur terdesentralisasi 2-lapis yang berjalan nyata**:

1. **Lapis Konsorsium Multi-Container Docker (`services/node/`):**  
   Satu *Docker image* ringan (`chainrelief-node:latest`) di-*spawn* menjadi **8 container node terisolasi** (`7 Container Validator` + `1 Container Watchdog Universitas/Jurnalis`) plus `1 Container Real-Time Gateway`. Setiap container memiliki **Docker Volume ledger berantai `SHA-256` sendiri** dan **kunci kriptografi Ed25519 Solana unik**, serta menjalankan protokol **PBFT (`PRE-PREPARE → PREPARE → COMMIT` + `VIEW CHANGE` otomatis)** secara *peer-to-peer*.
2. **Lapis Settlement Smart Contract Solana (`programs/chainrelief/`):**  
   Program pintar Rust SBF (`chainrelief.so`, Program ID: `DYUG3RznvF1f9BjX1f48AEkhzLUyxes82NFsnDbSpD8u`) yang menegakkan **Role-Based Access Control (RBAC)**, **kuota anti-kolusi maksimal 2 validator per sektor**, **pemisahan kewenangan (*Separation of Duties*)**, **pencairan dana Escrow otomatis saat kuorum `5/7` validator tercapai**, **intervensi pembekuan *real-time* oleh Auditor BPK**, serta **verifikasi bukti lapangan multi-pihak `2-of-3` berbasis *hash* `SHA-256` (patuh UU PDP)**.
3. **Real-Time Network & Ledger Observatory (`web/`):**  
   Antarmuka observasi *real-time* berbasis **WebSocket (`<20ms`) + High-Frequency Container Polling (`250ms–500ms`)** yang menampilkan detak hidup setiap container, animasi paket konsensus P2P, perbandingan isi blok ledger antar-container, deteksi manipulasi DB lokal dalam `< 1 detik`, dan pelacakan transaksi Solana.

---

## 2. Pembagian Modul & Kontribusi Anggota Kelompok

| Anggota Kelompok | NIM | Modul & File Kode Spesifik | Branch Fitur |
| :--- | :--- | :--- | :--- |
| **1. Muhammad Sulthan Arif Rizky Prasetyo** | `2310101001` | **Smart Contract Governance & RBAC** (`programs/chainrelief/src/governance.rs`, `programs/chainrelief/src/state.rs`): Struktur `ConsortiumConfig` PDA 7 validator lintas 5 sektor, *hard-cap* anti-kolusi `MAX_PER_SECTOR = 2`, manajemen peran aktor, dan rotasi/pencabutan kunci bocor (`RotateValidator` CRL kuorum 5/7). | `feat/solana-governance-rbac` |
| **2. Mickhael Niklas** | `2310101003` | **Smart Contract Escrow & Auditor Dispute** (`programs/chainrelief/src/escrow.rs`, `programs/chainrelief/src/lib.rs`): `Campaign` Vault PDA, fungsi `Donate`, `CreateProposal`, validasi *Separation of Duties* (`proposer ≠ vendor ≠ validator`), pencairan otomatis kuorum `5/7`, dan `FlagDispute` oleh BPK. | `feat/solana-escrow-proof` |
| **3. Farell Alvaro Theriono** | `2310101007` | **Multi-Container PBFT Engine, Proof Oracle & Solana Bridge** (`programs/chainrelief/src/proof.rs`, `services/node/src/pbft.ts`, `ledger.ts`, `solanaClient.ts`, `gateway.ts`, `docker-compose.yml`): Image `chainrelief-node`, protokol P2P PBFT & *View Change*, ledger `SHA-256` per volume Docker, Watchdog `400ms`, serta verifikasi bukti `2-of-3` patuh UU PDP. | `feat/docker-pbft-nodes` |
| **4. Andrew Jatzen Lay** | `2310101010` | **Real-Time Observatory Web UI, Security Tests & Benchmark** (`web/src/App.tsx`, `useRealtimeCluster.ts`, `styles.css`, `tests/security-and-pbft.test.mjs`, `tests/benchmark-devnet.mjs`): Topologi *live* container, inspektur ledger, kalkulator `SHA-256` bukti file di browser, koneksi Phantom Wallet, uji Boss 1–3, dan generator metrik SINTA. | `feat/realtime-observatory-ui` |

---

## 3. Pemetaan Aktor AF3 ke Struktur RBAC & Container

### Zona 1 — 7 Validator Konsorsium ($n = 7, f = 2, \text{Kuorum} = 5$)

| Container Docker | Lembaga Validator | Sektor (Batas Kuota `≤ 2`) | Port Host | Hak Akses On-Chain & Konsensus |
| :--- | :--- | :--- | :-: | :--- |
| `cr-val-0-bnpb` | **1. BNPB** | `GOVERNMENT` (1/2) | `4100` | Propose/Vote PBFT, `CreateCampaign`, `ApproveProposal` |
| `cr-val-1-kemensos` | **2. Kemensos** | `GOVERNMENT` (2/2) | `4101` | Propose/Vote PBFT, `ApproveProposal` |
| `cr-val-2-baznas` | **3. BAZNAS** | `PHILANTHROPY` (1/2) | `4102` | Propose/Vote PBFT, `ApproveProposal` |
| `cr-val-3-bpk` | **4. BPK (Auditor)** | `AUDITOR` (1/2) | `4103` | Propose/Vote PBFT, `ApproveProposal`, **`FlagDispute` (Freeze Real-Time)** |
| `cr-val-4-ojk` | **5. OJK** | `FINANCE` (1/2) | `4104` | Propose/Vote PBFT, `ApproveProposal` |
| `cr-val-5-bank` | **6. Bank Penyalur BUMN** | `FINANCE` (2/2) | `4105` | Propose/Vote PBFT, `ApproveProposal` (Settlement Escrow) |
| `cr-val-6-ngo` | **7. Konsorsium NGO / PMI** | `CIVIL_SOCIETY` (1/2) | `4106` | Propose/Vote PBFT, `ApproveProposal` |

### Zona 2 — Aktor Operasional, Watchdog & Akses Publik

| Entitas / Container | Identitas Kunci / Service | Peran & Hak Akses |
| :--- | :--- | :--- |
| **Watchdog Universitas & Jurnalis** | Container `cr-watchdog-univ` (`:4107`) | Replika *read-only* independen; memverifikasi keutuhan rantai `SHA-256` ke-7 container validator setiap `400ms` dan mendeteksi manipulasi DB lokal. |
| **NGO & Yayasan Penyalur** | `actor-ngo-proposer` | Mengajukan `CreateProposal` pengadaan logistik & menandatangani atestasi bukti lapangan (`Bit 1` dari `2-of-3`). |
| **Pemda / BPBD Daerah** | `actor-bpbd-posko` | Memverifikasi kecocokan distribusi di posko & menandatangani atestasi bukti lapangan (`Bit 2` dari `2-of-3`). |
| **Vendor Logistik Terverifikasi** | `actor-vendor-logistik` | Menerima pencairan dana otomatis dari PDA Escrow saat kuorum `5/7` tercapai & mengunggah hash manifes/QR (`Bit 0` dari `2-of-3`). |
| **Donatur & Masyarakat Publik** | Phantom/Solflare Wallet / Explorer UI (`:3000`) | Menyetor SOL ke PDA Escrow (`Donate`), melacak mutasi *end-to-end*, dan menguji keaslian file foto bantuan via `SHA-256` di browser tanpa mengekspos data pribadi penerima (**patuh UU PDP**). |

---

## 4. Mitigasi Keamanan Sesuai AF3 ("Boss 1–3" & Kritik Sosial)

- **Boss 1 — Anti-Kolusi Validator Lintas Sektor (`governance.rs`):** Pendaftaran maupun rotasi validator yang membuat satu sektor memiliki `> 2` node otomatis ditolak *on-chain* dengan `Custom(6005) SectorQuotaExceeded`.
- **Kritik Sosial — *Separation of Duties* & Anti-Konflik Kepentingan (`escrow.rs`):** Kontrak menolak transaksi apabila alamat Pengusul (`NGO`), penerima dana (`Vendor`), dan pemberi suara (`Validator`) saling beririsan (`Custom(6007) ConflictOfInterest`).
- **Boss 2 — Ketahanan *Crash* & *Byzantine* (`pbft.ts`):** Walau 2 dari 7 container mati (`docker stop`) atau disetel jahat (*Byzantine* mengirim tanda tangan palsu), jaringan melakukan **View Change** otomatis ke *leader* sehat berikutnya dan tetap mencapai kuorum `5/7`.
- **Boss 3 — Anti-Data Sampah `2-of-3`, Tamper Watchdog & Rotasi Kunci CRL (`proof.rs`, `pbft.ts`, `governance.rs`):**
  1. Bukti foto & QR hanya sah (`DELIVERY_FINALIZED`) jika minimal **2 dari 3 pihak lapangan independen** (`Vendor`, `NGO`, `BPBD`) mengirimkan *hash* `SHA-256` yang identik byte-per-byte (`Custom(6014) ProofHashMismatch` jika dimanipulasi 1 piksel pun).
  2. Jika admin salah satu instansi mengedit langsung file `/data/ledger-*.json` di dalam container-nya, `cr-watchdog-univ` membunyikan alarm `TAMPERED` dalam `< 1 detik` dan memulihkan rantai dari kuorum jujur.
  3. Jika kunci salah satu validator bocor, kuorum `5/7` validator sehat dapat mengeksekusi `RotateValidator` secara *on-chain* tanpa menghentikan kampanye.

---

## 5. Panduan Instalasi & Menjalankan Sistem

### Prasyarat
- **Docker Desktop** (v24+) dengan Docker Compose aktif
- **Node.js** (v20+ / v24+) & `npm` *(hanya untuk menjalankan skrip utilitas/pengujian di host; kompilasi Rust/Solana berjalan penuh di dalam Docker tanpa perlu instalasi Rust/Anchor manual di Windows)*

### Langkah 1 — Siapkan Kunci Konsorsium & Dependencies Host
```powershell
npm install
npm run keys:init
```

### Langkah 2 — Kompilasi Smart Contract Rust menjadi SBF Binary (`chainrelief.so`)
```powershell
npm run solana:build
```
Binary kontrak hasil optimasi tersimpan di `target/deploy/chainrelief.so` (~102 KB).

### Langkah 3 — Jalankan Seluruh Kluster Multi-Container (11 Container)
```powershell
npm run docker:up
```
Perintah ini menjalankan:
- `cr-solana-svm` (`http://localhost:8899`) — Kluster SVM lokal dengan kontrak `chainrelief.so` terpasang otomatis
- `cr-val-0-bnpb` s/d `cr-val-6-ngo` (`http://localhost:4100..4106`) — 7 Container Validator PBFT dengan 7 Docker Volume ledger terpisah
- `cr-watchdog-univ` (`http://localhost:4107`) — Container Watchdog pengawas publik
- `cr-realtime-gateway` (`http://localhost:4000`) — WebSocket (`/ws`), SSE (`/api/stream`), & Poller `250ms`
- `cr-web-ui` (**http://localhost:3000**) — Antarmuka Real-Time Observatory & dApp

Buka **http://localhost:3000** di browser Anda.

---

## 6. Deployment ke Public Solana Devnet (`api.devnet.solana.com`)

Kluster mendukung peralihan langsung ke **Public Solana Devnet**:

1. Lihat alamat `Deployer` Anda pada `keys/public-manifest.json` (atau pada baris atas UI `http://localhost:3000`).
2. Isi saldo uji gratis minimal **1 SOL Devnet** ke alamat Deployer tersebut melalui https://faucet.solana.com.
3. Jalankan satu perintah deploy melalui container Solana:
   ```powershell
   npm run solana:deploy
   ```
4. Klik tombol **`Switch to Solana Devnet`** di bagian atas UI `http://localhost:3000` (atau jalankan ulang dengan `$env:SOLANA_RPC_URL="https://api.devnet.solana.com"; docker compose up -d`). Seluruh tautan transaksi akan otomatis mengarah ke `https://explorer.solana.com/?cluster=devnet`.

---

## 7. Pengujian Otomatis, Simulasi Live Demo & Benchmark Jurnal (Opsi C)

### Menjalankan Suite Pengujian End-to-End & Mitigasi Serangan (8 Skenario)
```powershell
npm test
```
Menguji secara otomatis: bootstrap konsorsium, penolakan kolusi sektor `>2` (**Boss 1**), penolakan *self-dealing* NGO=Vendor, donasi ke PDA Escrow, ketahanan *View Change* saat *Leader* mati + 1 node *Byzantine* (`f = 2`, **Boss 2**), pencairan otomatis kuorum `5/7`, penolakan bukti foto palsu & verifikasi `2-of-3` (**Boss 3**), pembekuan *real-time* oleh Auditor BPK, deteksi manipulasi DB lokal oleh Watchdog, serta rotasi kunci bocor CRL `5/7`.

### Simulasi Mematikan Container Nyata Saat Presentasi Live Demo
Coba matikan langsung container BNPB (Leader awal) dari terminal sambil membuka `http://localhost:3000`:
```powershell
docker stop cr-val-0-bnpb
```
Dalam `< 300ms`, indikator `1. BNPB` di layar berubah `DOWN`, dan saat Anda menekan **`Jalankan PBFT 5/7 & Cairkan`**, 6 container yang tersisa otomatis memilih `2. Kemensos` sebagai *Leader* baru (*View Change*) dan tetap mencairkan dana Escrow secara sah! Untuk menghidupkannya kembali:
```powershell
docker start cr-val-0-bnpb
```

### Menghasilkan Laporan Benchmark untuk Manuskrip Ilmiah SINTA (Opsi C)
```powershell
npm run benchmark
```
Menghasilkan berkas `BENCHMARK-RESULTS.md` berisi tabel rata-rata biaya transaksi (*lamports* & SOL), latensi konfirmasi per instruksi, serta matriks bukti mitigasi keamanan Boss 1–3.
