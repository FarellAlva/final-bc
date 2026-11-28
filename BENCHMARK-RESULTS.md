# Hasil Pengujian Sistem & Benchmark ChainRelief (Lampiran Data Opsi C)

- **Waktu Pengujian:** 2026-11-28T07:15:18.343Z
- **Program ID Solana:** `DYUG3RznvF1f9BjX1f48AEkhzLUyxes82NFsnDbSpD8u`
- **ConsortiumConfig PDA:** `BuQiZtBje3cTuQkEk1PH9nmkh5V9q1gLxB2hqSaNsnKs`
- **Cluster RPC Aktif:** `http://solana-svm:8899`
- **Validator Aktif:** 7 / 7 Container Docker

## 1. Ringkasan Biaya Transaksi (Lamports) & Latensi Eksekusi per Instruksi

| Instruksi Smart Contract | Jumlah Sampel | Rata-rata Biaya (Lamports) | Rata-rata Biaya (SOL) | Rata-rata Latensi (ms) | Rentang Latensi (ms) |
| :--- | :-: | --: | --: | --: | :-: |
| `RotateValidator` | 2 | 30.000 | 0.000030 | 328 ms | 240–415 ms |
| `FlagDispute` | 1 | 10.000 | 0.000010 | 319 ms | 319–319 ms |
| `CreateProposal` | 2 | 10.000 | 0.000010 | 322 ms | 201–442 ms |
| `SubmitOrAttestProof` | 2 | 10.000 | 0.000010 | 306 ms | 265–347 ms |
| `ApproveProposal` | 5 | 10.000 | 0.000010 | 415 ms | 396–482 ms |
| `Donate` | 1 | 5.000 | 0.000005 | 857 ms | 857–857 ms |
| `CreateCampaign` | 1 | 10.000 | 0.000010 | 9658 ms | 9658–9658 ms |
| `InitializeConsortium` | 1 | 5.000 | 0.000005 | 411 ms | 411–411 ms |

## 2. Matriks Pengujian Skenario Mitigasi Keamanan (AF3 Boss 1–3)

| Skenario Ancaman AF3 | Mekanisme Mitigasi Kode | Status Uji | Bukti Respons On-Chain / Watchdog |
| :--- | :--- | :-: | :--- |
| **Boss 1: Kolusi Sektor (>2 Validator/Sektor)** | Hard-cap `MAX_PER_SECTOR = 2` pada `governance.rs` | **LULUS (Ditolak)** | `Custom(6005) SectorQuotaExceeded` |
| **Kritik Sosial: Konflik Kepentingan (NGO = Vendor)** | Validasi *Separation of Duties* pada `escrow.rs` | **LULUS (Ditolak)** | `Custom(6007/6008)` menolak *self-dealing* |
| **Boss 2: Leader Mati + 1 Node Byzantine (`f = 2`)** | *View Change* PBFT otomatis + Kuorum `5/7` | **LULUS (Tetap Jalan)** | Leader berpindah otomatis, pencairan 5/7 sukses |
| **Boss 3A: Manipulasi Foto Bukti Lapangan** | Atestasi Multi-Pihak `2-of-3` + `SHA-256` byte match (`proof.rs`) | **LULUS (Ditolak)** | `Custom(6014) ProofHashMismatch` |
| **Boss 3B: Edit Paksa DB Lokal 1 Container** | Audit rantai `SHA-256` tiap 400ms oleh `cr-watchdog-univ` | **LULUS (Terdeteksi & Pulih)** | Alarm `TAMPERED` < 1 detik + sinkronisasi ulang kuorum |
| **Boss 3C: Kebocoran Private Key Validator** | Instruksi `RotateValidator` (CRL kuorum `5/7`) | **LULUS (Terotasi)** | Slot validator diganti tanpa menghentikan escrow |
