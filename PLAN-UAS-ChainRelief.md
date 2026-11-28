# Rencana Realisasi Proyek UAS: ChainRelief (Solana Devnet + Multi-Container Docker Nodes + Real-Time Observatory)

Dokumen ini merinci arsitektur realisasi dari rancangan [AF3-ChainRelief.md](./AF3-ChainRelief.md) menjadi sistem terdesentralisasi yang menggabungkan:
1. **Smart Contract (Anchor/Rust) di Solana Devnet** untuk *escrow* dana nyata, RBAC aktor, anti-kolusi lintas sektor, dan verifikasi bukti lapangan `2-of-3`.
2. **Jaringan Multi-Container Docker (`1 Docker Image → Banyak Container Node`)** di mana setiap lembaga validator & node pengawas berjalan sebagai *container* terpisah yang memiliki *keypair* Ed25519 dan *local ledger* sendiri serta menjalankan protokol PBFT nyata antar-*container*.
3. **Antarmuka Real-Time Network & Ledger Observatory** (bukan slide presentasi seperti AF3 dan bukan CRUD tabel statis), melainkan pemantau *live* berbasis **WebSocket / SSE + High-Frequency Node Polling + Solana `onLogs`/`onAccountChange` WebSocket** yang menampilkan detak tiap *container*, paket konsensus, isi ledger tiap node, dan transaksi Solana Devnet secara *real-time*.

---

## 1. Catatan Teknis Penting & Alasan Arsitektur Hybrid (Transparansi Desain)

Sebelum implementasi, penting untuk menyamakan satu fakta teknis agar klaim sistem akurat saat diuji dosen maupun ditulis di jurnal:
- **Solana Devnet** adalah jaringan publik milik kluster Solana (menggunakan konsensus *Proof of History + Tower BFT* di server publik Solana, bukan dijalankan sebagai 7 validator Solana di dalam Docker laptop karena 1 validator Solana asli membutuhkan RAM 64–256 GB).
- Agar **100% sesuai rancangan PBFT 7-Lembaga AF3** sekaligus **100% berjalan di Solana Devnet** dan ringan di laptop tim, kita menerapkan **Arsitektur Hybrid 2-Lapis (*Consortium BFT Node Containers + Solana Devnet Settlement Layer*)** — pola yang sama dengan jaringan *guardian/oracle* modern seperti Wormhole atau Pyth:
  - **Lapis Off-Chain Konsorsium (Docker Multi-Container):** 1 *Docker image* ringan (`chainrelief-node`, Node.js/TypeScript ~40 MB RAM per container) di-*spawn* menjadi **banyak container independen** (7 container Validator + container Node Pengawas/Aggregator). Tiap container menyimpan **salinan ledger lokal berantai SHA-256 di Docker Volume masing-masing**, memegang *keypair* Solana unik lembaga tersebut, dan menjalankan **komunikasi P2P PBFT (`PRE-PREPARE → PREPARE → COMMIT` + `VIEW CHANGE`)** antar-container.
  - **Lapis On-Chain Settlement (Solana Devnet — Anchor Rust Program):** Begitu container validator mencapai konsensus, mereka menandatangani instruksi ke **Anchor Smart Contract di Solana Devnet** yang kembali memvalidasi RBAC, kuota sektor `≤ 2`, kuorum `5-of-7`, dan mencairkan dana **SOL Devnet** secara atomik dari PDA Escrow ke dompet Vendor.

---

## 2. Topologi Docker Multi-Container & Alur Real-Time

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│                     Docker Network: chainrelief-consortium                       │
│  (Satu Docker Image `chainrelief-node:latest` -> Banyak Container Independen)    │
│                                                                                  │
│  [val-0-bnpb]     [val-1-kemensos]  [val-2-baznas]   [val-3-bpk]                 │
│   Vol: ledger-0    Vol: ledger-1     Vol: ledger-2    Vol: ledger-3              │
│   Key: Ed25519     Key: Ed25519      Key: Ed25519     Key: Ed25519               │
│        ▲                 ▲                ▲                ▲                     │
│        └─────────┬───────┴────────┬───────┴────────┬───────┘                     │
│                  │  P2P PBFT HTTP/WS (Pre-Prepare / Prepare / Commit / ViewChg)  │
│        ┌─────────┴───────┬────────┴───────┬────────┴───────┐                     │
│        ▼                 ▼                ▼                ▼                     │
│  [val-4-ojk]      [val-5-bank]      [val-6-ngo]      [watchdog-univ]             │
│   Vol: ledger-4    Vol: ledger-5     Vol: ledger-6    Vol: ledger-ro (Read-Only) │
│   Key: Ed25519     Key: Ed25519      Key: Ed25519     Auto Tamper/Fork Detector  │
└────────┬─────────────────┬────────────────┬────────────────┬─────────────────────┘
         │                 │                │                │
         ▼                 ▼                ▼                ▼
   ┌───────────────────────────────────────────────────────────────┐
   │  Real-Time Aggregator / Stream Hub (`realtime-gateway`)       │
   │  - Fast Polling (250ms) + WS/SSE Event Bus dari tiap node     │
   │  - Deteksi instan jika 1 container di-`docker stop` / tamper  │
   └──────────────────────────────┬────────────────────────────────┘
                                  │
          WebSocket / SSE (<100ms)│        Solana RPC + WSS (`onLogs`, `onAccountChange`)
                                  ▼                                  ▼
   ┌──────────────────────────────────────────┐       ┌────────────────────────────┐
   │  Live Observatory & dApp Web (`web-ui`)  │◄─────►│   SOLANA DEVNET            │
   │  - Phantom / Solflare Wallet (Donatur)   │       │   Anchor Program (Rust):   │
   │  - Live Topology 8+ Container Nodes      │       │   - ConsortiumConfig PDA   │
   │  - Side-by-Side Per-Node Ledger Diff     │       │   - CampaignEscrow Vault   │
   │  - Live PBFT Stream + Chaos Controls     │       │   - ProcurementProposal    │
   │  - Portal NGO / BPBD / Vendor / BPK      │       │   - FieldProof (2-of-3)    │
   └──────────────────────────────────────────┘       └────────────────────────────┘
```

### Daftar Container pada `docker-compose.yml`
Dari **1 image `chainrelief-node`** yang dikonfigurasi lewat *environment variables* dan *volume* terpisah:
1. `val-0-bnpb` — Validator Pemerintah Pusat (1/2)
2. `val-1-kemensos` — Validator Pemerintah Pusat (2/2)
3. `val-2-baznas` — Validator Filantropi (1/1)
4. `val-3-bpk` — Validator Auditor Independen (1/1)
5. `val-4-ojk` — Validator Sektor Keuangan (1/2)
6. `val-5-bank` — Validator Sektor Keuangan (2/2)
7. `val-6-ngo` — Validator Masyarakat Sipil (1/1)
8. `watchdog-univ` — Container Node Biasa (*Read-Only Replica* milik Universitas/Jurnalis yang terus-menerus membandingkan hash ledger seluruh validator untuk mendeteksi manipulasi/fork).
9. `realtime-gateway` — Aggregator WebSocket & *high-frequency health/ledger poller* ke seluruh container.
10. `web-ui` — Antarmuka aplikasi web interaktif *real-time*.

> **Keunggulan saat Live Demo:** Saat Anda menjalankan `docker stop val-0-bnpb` di terminal, dalam `< 300ms` antarmuka langsung menampilkan node BNPB *offline*, memicu animasi & log **PBFT View Change** ke `val-1-kemensos`, membuktikan kuorum `5/7` tetap jalan walau 2 container mati, dan mencatat transaksi pencairan sungguhan di **Solana Explorer Devnet**!

---

## 3. Desain Smart Contract di Solana Devnet (Anchor / Rust)

Program Anchor `chainrelief` menggunakan **PDA (*Program Derived Addresses*)** untuk menegakkan aturan AF3 secara *on-chain*:

### A. Struktur Akun (State PDAs)
1. **`ConsortiumConfig` (`seeds = [b"consortium"]`):**
   - Menyimpan daftar 7 `ValidatorSlot { pubkey: Pubkey, sector: Sector, active: bool }`.
   - Menyimpan `sector_counts: [u8; 5]` dengan validasi ketat `MAX_PER_SECTOR = 2` (menolak pendaftaran validator ke-3 dari sektor yang sama → mitigasi **Boss 1: Kolusi Validator**).
   - Menyimpan daftar `ActorRole` untuk `NGO_PROPOSER`, `BPBD_POSKO`, `VERIFIED_VENDOR`, dan `BPK_AUDITOR`.
2. **`Campaign` (`seeds = [b"campaign", campaign_id]`):**
   - Menyimpan metadata bencana, target dana, saldo vault *escrow* (`lamports` SOL Devnet), `total_donated`, `total_disbursed`, dan status aktif.
3. **`ProcurementProposal` (`seeds = [b"proposal", campaign_key, proposal_id]`):**
   - Dibuat oleh `NGO_PROPOSER`; menyimpan `vendor: Pubkey`, `amount_lamports: u64`, `manifest_sha256: [u8; 32]`, `approvals_bitmap: u8` (bitmask 7 validator), `disputed_by_auditor: bool`, dan `stage: ProposalStage`.
   - **Separation of Duties (Kritik Sosial AF3):** Program menolak instruksi bila `proposer == vendor` atau `validator == vendor` atau `validator == proposer`.
   - Pencairan otomatis dari `Campaign` PDA ke akun `Vendor` dieksekusi tepat saat jumlah bit pada `approvals_bitmap >= 5` (kuorum PBFT `2f + 1`) dan `disputed_by_auditor == false`.
4. **`FieldProof` (`seeds = [b"proof", proposal_key]`):**
   - Menyimpan `photo_sha256: [u8; 32]`, `qr_batch_sha256: [u8; 32]`, `geotag_and_pseudonym_hash: [u8; 32]` (**patuh UU PDP**: nol data pribadi/NIK di on-chain).
   - Menyimpan `attestation_bitmap: u8` untuk 3 pihak lapangan (`Bit 0: Vendor`, `Bit 1: NGO`, `Bit 2: BPBD`). Status distribusi baru berubah menjadi `FINAL_VERIFIED` saat minimal **2 dari 3 pihak** menandatangani hash bukti yang identik (**Mitigasi Boss 3: Anti-Data Sampah**).

### B. Instruksi Utama Smart Contract
- `initialize_consortium(...)` — Inisialisasi 7 validator & validasi kuota lintas sektor.
- `register_actor(pubkey, role)` & `rotate_validator(old_pubkey, new_pubkey)` — Onboarding & pencabutan kunci bocor (CRL via kuorum 5/7).
- `create_campaign(...)` & `donate(amount_lamports, donor_note_hash)` — Donasi publik langsung dari wallet Solana (Phantom/Solflare) ke PDA Escrow.
- `create_proposal(...)` — Pengajuan pengadaan bantuan oleh NGO untuk Vendor terverifikasi.
- `approve_proposal()` — Dipanggil oleh container Validator setelah lolos konsensus PBFT; saat suara ke-5 masuk, dana Escrow otomatis cair ke Vendor.
- `flag_dispute(reason_hash)` — Hak intervensi *real-time* BPK (Auditor) untuk membekukan proposal mencurigakan sebelum cair.
- `submit_and_attest_proof(proof_hashes)` — Pencatatan & atestasi bukti lapangan `2-of-3` oleh Vendor, NGO, dan BPBD.

---

## 4. Desain Antarmuka Real-Time (Bukan Slide & Bukan Dashboard Tabel Biasa)

Dibangun menggunakan **React + Vite + TypeScript + `@solana/web3.js`**, dikombinasikan dengan **WebSocket stream + fast polling (`250ms`)** ke container Docker serta **Solana WebSocket (`onAccountChange` & `onLogs`)**:

1. **Live Container Mesh & PBFT Telemetry Canvas:**
   - Menampilkan ke-8 container Docker (`7 Validator + 1 Watchdog`) secara *live* lengkap dengan *uptime*, *latency ping*, *view number*, siapa *Leader* saat ini, dan animasi aliran paket `PRE-PREPARE → PREPARE → COMMIT` asli dari trafik antar-container.
   - Menampilkan status instan ketika container dimatikan (`OFFLINE`), disetel *Byzantine* (`MALICIOUS`), atau ketika Watchdog mendeteksi *ledger hash mismatch*.
2. **Multi-Node Ledger Explorer (Perbandingan Ledger Tiap Container + Solana Devnet):**
   - Menampilkan isi blok lokal yang tersimpan di masing-masing container (`Block #`, `PrevHash`, `StateHash`, `PBFT Signatures 5/7`) bersandingan langsung dengan status finalitas & tautan **Solana Explorer Devnet** (`tx signature`, *slot*, *fee lamports*).
   - Dilengkapi tombol uji integritas: modifikasi 1 record di DB lokal satu container → Watchdog & UI langsung menyalakan alarm merah *Tampered Node Detected* dan mengisolasi node tersebut!
3. **Live Action & Chaos Control Console (Multi-Aktor):**
   - **Tab Donatur Publik:** Koneksi Phantom/Solflare Wallet untuk donasi SOL Devnet nyata + pelacak jejak dana *end-to-end* & alat cek keaslian file foto (`SHA-256` di browser).
   - **Tab Operasional (NGO, BPBD, Vendor):** Ajukan proposal logistik, terbitkan batch QR, unggah bukti lapangan, dan tanda tangani verifikasi `2-of-3`.
   - **Tab Konsorsium & BPK Audit:** Pantau kuorum, jalankan *freeze/dispute* BPK, rotasi kunci validator bocor, serta tombol simulasi **Boss 1 (Uji Kolusi Sektor)**, **Boss 2 (Kill Leader / View Change)**, dan **Boss 3 (Injeksi Bukti Palsu)**.

---

## 5. Pembagian Modul Spesifik 4 Anggota Tim (Bukti Kontribusi Git Jelas)

| Anggota Kelompok | Tanggung Jawab Kode Utama | Branch Git |
| :--- | :--- | :--- |
| **1. Muhammad Sulthan Arif Rizky Prasetyo** (`2310101001`) | **Anchor Smart Contract — Governance & RBAC (`programs/chainrelief/src/governance.rs`)**: `ConsortiumConfig` PDA, validasi kuota `≤ 2/sektor`, manajemen role aktor, dan instruksi rotasi/pencabutan kunci validator (CRL) + Bab Arsitektur & Konsensus (jika ambil Opsi C). | `feat/solana-governance-rbac` |
| **2. Mickhael Niklas** (`2310101003`) | **Anchor Smart Contract — Escrow & Verification (`programs/chainrelief/src/escrow.rs` & `proof.rs`)**: `Campaign` vault SOL, `donate`, `ProcurementProposal`, *Separation of Duties*, auto-release kuorum `5/7`, `flag_dispute` BPK, serta verifikasi bukti lapangan `2-of-3`. | `feat/solana-escrow-proof` |
| **3. Farell Alvaro Theriono** (`2310101007`) | **Docker Multi-Container PBFT Engine & Real-Time Gateway (`services/node/` & `docker-compose.yml`)**: Pembuatan Docker image `chainrelief-node`, protokol P2P PBFT (`Pre-Prepare/Prepare/Commit/View-Change`), penyimpanan local ledger per volume container, `watchdog-univ`, serta WebSocket + Fast-Polling Gateway & jembatan signer ke Solana Devnet. | `feat/docker-pbft-nodes` |
| **4. Andrew Jatzen Lay** (`2310101010`) | **Real-Time Observatory Web UI, Test Suite & Dokumentasi (`web/` & `tests/`)**: Visualisasi *live* topologi container & ledger diff, integrasi wallet Solana Devnet, halaman operasional & verifikasi file `SHA-256`, pengujian skenario Boss 1–3, benchmark biaya transaksi (lamports) & latensi, serta `README.md`. | `feat/realtime-observatory-ui` |

---

## 6. Tahapan Eksekusi & Kriteria Verifikasi (*Goal-Driven Execution*)

1. **Tahap 1 — Struktur Monorepo & Setup Toolchain (Solana/Anchor + Docker + Web)**
   - *Verify:* Konfigurasi workspace siap; `docker compose config` valid dan toolchain Rust/Anchor + TypeScript terkonfirmasi berjalan di mesin pengembangan.
2. **Tahap 2 — Implementasi & Uji Anchor Program (`chainrelief`)**
   - *Verify:* Seluruh instruksi (`initialize`, `donate`, `create_proposal`, `approve_proposal` 5/7, `flag_dispute`, `submit_and_attest_proof` 2/3, serta skenario *revert* kuota sektor `> 2` dan *Separation of Duties*) lulus *automated test* dan berhasil di-deploy ke **Solana Devnet**.
3. **Tahap 3 — Implementasi Docker Image `chainrelief-node` & Jaringan 8+ Container**
   - *Verify:* `docker compose up -d --build` menjalankan 7 container validator + 1 container watchdog + 1 gateway; setiap container memiliki ledger sendiri, berhasil mencapai kuorum PBFT `5/7`, tetap berjalan saat `docker stop` dilakukan pada 2 container validator, dan mengeksekusi transaksi ke **Solana Devnet**.
4. **Tahap 4 — Implementasi Antarmuka Real-Time Observatory & Integrasi Wallet**
   - *Verify:* UI memperbarui status container, fase PBFT, ledger per node, dan saldo/event Solana Devnet secara *real-time* (`< 300ms` tanpa refresh manual); alur donasi dari wallet sampai verifikasi bukti lapangan `2/3` berjalan tuntas tanpa error.
5. **Tahap 5 — Benchmark Pengujian & Luaran Akhir (`README.md`, Skrip Demo, & Opsi C)**
   - *Verify:* Tabel pengujian *transaction fee* (lamports), latensi PBFT antar-container vs finalitas Solana Devnet, bukti tangkapan layar skenario mitigasi Boss 1–3, dan panduan `README.md` siap dikumpulkan.

---

## 7. Konfirmasi Singkat Sebelum Eksekusi Kode

1. Apakah skema **1 Docker Image (`chainrelief-node`) → 8 Container Node (7 Validator + 1 Watchdog) yang menjalankan PBFT lokal & terhubung ke Smart Contract Anchor di Solana Devnet** ini sudah persis seperti bayangan Anda?
2. Apakah kelompok Anda juga mengambil **Bonus Opsi C (Artikel Ilmiah SINTA +15%)**?
3. Apakah di laptop Anda saat ini sudah terpasang **Docker Desktop** dan **Rust / Solana CLI / Anchor**, atau perlu saya cek & siapkan workflow kompilasi/deploy yang paling praktis (termasuk opsi build di dalam Docker bila Anchor belum terpasang di Windows)?
