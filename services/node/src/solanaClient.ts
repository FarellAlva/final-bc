// Solana On-Chain Settlement Client for ChainRelief Smart Contract (SVM / Solana Devnet)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction
} from '@solana/web3.js';

export const SECTOR_NAMES = [
  'GOVERNMENT',
  'PHILANTHROPY',
  'AUDITOR',
  'FINANCE',
  'CIVIL_SOCIETY'
] as const;

export const PROPOSAL_STATUS_NAMES = [
  'VOTING',
  'DISBURSED_TO_VENDOR',
  'FROZEN_BY_AUDITOR',
  'DELIVERY_FINALIZED'
] as const;

export interface ParsedConsortium {
  pda: string;
  quorum: number;
  sectorCounts: number[];
  authority: string;
  validators: Array<{ index: number; pubkey: string; sector: number; sectorName: string; active: boolean }>;
  ngoProposer: string;
  bpbdPosko: string;
  verifiedVendor: string;
  bpkAuditor: string;
  rotationCount: number;
}

export interface ParsedCampaign {
  pda: string;
  campaignId: number;
  title: string;
  location: string;
  targetLamports: number;
  totalDonated: number;
  totalDisbursed: number;
  escrowBalanceLamports: number;
  donationCount: number;
  proposalCount: number;
  active: boolean;
}

export interface ParsedProposal {
  pda: string;
  campaign: string;
  proposalId: number;
  proposer: string;
  vendor: string;
  amountLamports: number;
  description: string;
  manifestSha256: string;
  approvalsBitmap: number;
  approvedValidatorIndices: number[];
  approvalCount: number;
  status: number;
  statusName: string;
  disputeReasonHash: string;
  updatedSlot: number;
}

export interface ParsedFieldProof {
  pda: string;
  proposal: string;
  photoSha256: string;
  qrBatchSha256: string;
  geotagPseudonymSha256: string;
  attestationBitmap: number;
  attestedRoles: string[];
  attestationCount: number;
  verified: boolean;
  verifiedSlot: number;
}

export function loadKeypair(keysDir: string, actorId: string): Keypair {
  const secretPath = path.join(keysDir, `${actorId}.secret.json`);
  const arr = JSON.parse(fs.readFileSync(secretPath, 'utf8')) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

export function encodeFixedUtf8(text: string, byteLen: number): Buffer {
  const buf = Buffer.alloc(byteLen, 0);
  buf.write(text, 0, byteLen, 'utf8');
  return buf;
}

export function decodeFixedUtf8(buf: Buffer, offset: number, len: number): string {
  const slice = buf.subarray(offset, offset + len);
  const zeroIdx = slice.indexOf(0);
  return (zeroIdx >= 0 ? slice.subarray(0, zeroIdx) : slice).toString('utf8');
}

export function sha256Bytes(input: string | Buffer): Buffer {
  return crypto.createHash('sha256').update(input).digest();
}

export function deriveConsortiumPda(programId: PublicKey, authority: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('consortium'), authority.toBuffer()], programId)[0];
}

export function deriveCampaignPda(programId: PublicKey, consortiumPda: PublicKey, campaignId: number): PublicKey {
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64LE(BigInt(campaignId));
  return PublicKey.findProgramAddressSync(
    [Buffer.from('campaign'), consortiumPda.toBuffer(), idBuf],
    programId
  )[0];
}

export function deriveProposalPda(programId: PublicKey, campaignPda: PublicKey, proposalId: number): PublicKey {
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64LE(BigInt(proposalId));
  return PublicKey.findProgramAddressSync(
    [Buffer.from('proposal'), campaignPda.toBuffer(), idBuf],
    programId
  )[0];
}

export function deriveClosurePda(programId: PublicKey, campaignPda: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('closure'), campaignPda.toBuffer()], programId)[0];
}

export const CLOSURE_STATUS_NAMES = ['VOTING', 'CLOSED', 'FROZEN'];

export interface ParsedClosure {
  pda: string;
  campaign: string;
  campaignId: number | null;
  requester: string;
  requesterIndex: number;
  destination: string;
  destinationCampaignId: number | null;
  approvalCount: number;
  approvedValidatorIndices: number[];
  status: number;
  statusName: string;
  amountMoved: number;
  reasonHash: string;
  evidenceHash: string;
  updatedSlot: number;
}

export function parseClosureAccount(
  pda: PublicKey,
  data: Buffer,
  campaigns: { pda: string; campaignId: number }[]
): ParsedClosure {
  const bitmap = data[2];
  const campaign = new PublicKey(data.subarray(8, 40)).toBase58();
  const destination = new PublicKey(data.subarray(72, 104)).toBase58();
  const idOf = (key: string) => campaigns.find((c) => c.pda === key)?.campaignId ?? null;
  return {
    pda: pda.toBase58(),
    campaign,
    campaignId: idOf(campaign),
    requester: new PublicKey(data.subarray(40, 72)).toBase58(),
    requesterIndex: data[5],
    destination,
    destinationCampaignId: idOf(destination),
    approvalCount: data[3],
    approvedValidatorIndices: [0, 1, 2, 3, 4, 5, 6].filter((i) => (bitmap & (1 << i)) !== 0),
    status: data[4],
    statusName: CLOSURE_STATUS_NAMES[data[4]] ?? 'UNKNOWN',
    amountMoved: Number(data.readBigUInt64LE(168)),
    reasonHash: data.subarray(104, 136).toString('hex'),
    evidenceHash: data.subarray(136, 168).toString('hex'),
    updatedSlot: Number(data.readBigUInt64LE(176))
  };
}

export function deriveProofPda(programId: PublicKey, proposalPda: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('proof'), proposalPda.toBuffer()], programId)[0];
}

export function parseConsortiumAccount(pda: PublicKey, data: Buffer): ParsedConsortium {
  const validators = [];
  for (let i = 0; i < 7; i++) {
    const off = 40 + i * 34;
    const pk = new PublicKey(data.subarray(off, off + 32)).toBase58();
    const sector = data[off + 32];
    const active = data[off + 33] === 1;
    validators.push({
      index: i,
      pubkey: pk,
      sector,
      sectorName: SECTOR_NAMES[sector] ?? 'UNKNOWN',
      active
    });
  }
  return {
    pda: pda.toBase58(),
    quorum: data[2],
    sectorCounts: Array.from(data.subarray(3, 8)),
    authority: new PublicKey(data.subarray(8, 40)).toBase58(),
    validators,
    ngoProposer: new PublicKey(data.subarray(278, 310)).toBase58(),
    bpbdPosko: new PublicKey(data.subarray(310, 342)).toBase58(),
    verifiedVendor: new PublicKey(data.subarray(342, 374)).toBase58(),
    bpkAuditor: new PublicKey(data.subarray(374, 406)).toBase58(),
    rotationCount: Number(data.readBigUInt64LE(406))
  };
}

export function parseCampaignAccount(pda: PublicKey, data: Buffer, accountLamports: number, minRent: number): ParsedCampaign {
  return {
    pda: pda.toBase58(),
    campaignId: Number(data.readBigUInt64LE(40)),
    title: decodeFixedUtf8(data, 48, 48),
    location: decodeFixedUtf8(data, 96, 32),
    targetLamports: Number(data.readBigUInt64LE(128)),
    totalDonated: Number(data.readBigUInt64LE(136)),
    totalDisbursed: Number(data.readBigUInt64LE(144)),
    escrowBalanceLamports: Math.max(0, accountLamports - minRent),
    donationCount: Number(data.readBigUInt64LE(152)),
    proposalCount: Number(data.readBigUInt64LE(160)),
    active: data[2] === 1
  };
}

export function parseProposalAccount(pda: PublicKey, data: Buffer): ParsedProposal {
  const bitmap = data[2];
  const approvedValidatorIndices: number[] = [];
  for (let i = 0; i < 7; i++) {
    if ((bitmap & (1 << i)) !== 0) approvedValidatorIndices.push(i);
  }
  const status = data[4];
  return {
    pda: pda.toBase58(),
    campaign: new PublicKey(data.subarray(8, 40)).toBase58(),
    proposalId: Number(data.readBigUInt64LE(40)),
    proposer: new PublicKey(data.subarray(48, 80)).toBase58(),
    vendor: new PublicKey(data.subarray(80, 112)).toBase58(),
    amountLamports: Number(data.readBigUInt64LE(112)),
    description: decodeFixedUtf8(data, 120, 64),
    manifestSha256: data.subarray(184, 216).toString('hex'),
    approvalsBitmap: bitmap,
    approvedValidatorIndices,
    approvalCount: data[3],
    status,
    statusName: PROPOSAL_STATUS_NAMES[status] ?? 'UNKNOWN',
    disputeReasonHash: data.subarray(216, 248).toString('hex'),
    updatedSlot: Number(data.readBigUInt64LE(248))
  };
}

export function parseFieldProofAccount(pda: PublicKey, data: Buffer): ParsedFieldProof {
  const bitmap = data[2];
  const attestedRoles: string[] = [];
  if (bitmap & 1) attestedRoles.push('VENDOR');
  if (bitmap & 2) attestedRoles.push('NGO');
  if (bitmap & 4) attestedRoles.push('BPBD');
  return {
    pda: pda.toBase58(),
    proposal: new PublicKey(data.subarray(8, 40)).toBase58(),
    photoSha256: data.subarray(40, 72).toString('hex'),
    qrBatchSha256: data.subarray(72, 104).toString('hex'),
    geotagPseudonymSha256: data.subarray(104, 136).toString('hex'),
    attestationBitmap: bitmap,
    attestedRoles,
    attestationCount: data[3],
    verified: data[4] === 1,
    verifiedSlot: Number(data.readBigUInt64LE(136))
  };
}

export interface TxExecutionMetric {
  signature: string;
  opcode: string;
  latencyMs: number;
  feeLamports: number;
  slot: number;
  clusterUrl: string;
  explorerUrl: string;
}

export class ChainReliefSolanaBridge {
  public connection: Connection;
  public rpcUrl: string;
  private devnetProbeConnection: Connection | null = null;
  private lastDevnetProbeAt = 0;
  private cachedDevnetStatus = { reachable: false, slot: null as number | null, deployerDevnetBalance: 0, programDeployedOnDevnet: false };
  public readonly programId: PublicKey;
  public readonly deployer: Keypair;
  public readonly keysDir: string;
  public metrics: TxExecutionMetric[] = [];

  constructor(rpcUrl: string, keysDir: string) {
    this.rpcUrl = rpcUrl;
    this.connection = new Connection(rpcUrl, 'confirmed');
    this.keysDir = keysDir;
    this.deployer = loadKeypair(keysDir, 'deployer');
    this.programId = loadKeypair(keysDir, 'program-chainrelief').publicKey;
  }

  public setRpcUrl(newRpcUrl: string): void {
    this.rpcUrl = newRpcUrl;
    this.connection = new Connection(newRpcUrl, 'confirmed');
  }

  public buildExplorerUrl(signature: string): string {
    if (this.rpcUrl.includes('devnet.solana.com')) {
      return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
    }
    const customUrl = encodeURIComponent(process.env.PUBLIC_SOLANA_RPC_URL || 'http://localhost:8899');
    return `https://explorer.solana.com/tx/${signature}?cluster=custom&customUrl=${customUrl}`;
  }

  public async ensureAccountFunded(pubkey: PublicKey, minSol = 0.2): Promise<void> {
    const bal = await this.connection.getBalance(pubkey);
    if (bal >= minSol * LAMPORTS_PER_SOL) return;

    if (!this.rpcUrl.includes('devnet.solana.com')) {
      const sig = await this.connection.requestAirdrop(pubkey, 5 * LAMPORTS_PER_SOL);
      await this.connection.confirmTransaction(sig, 'confirmed');
      return;
    }

    // On public Devnet, transfer small operational fee from funded deployer
    if (!pubkey.equals(this.deployer.publicKey)) {
      const depBal = await this.connection.getBalance(this.deployer.publicKey);
      const topUp = Math.floor(0.02 * LAMPORTS_PER_SOL);
      if (depBal > topUp + 100_000) {
        const tx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: this.deployer.publicKey,
            toPubkey: pubkey,
            lamports: topUp
          })
        );
        await sendAndConfirmTransaction(this.connection, tx, [this.deployer], { commitment: 'confirmed' });
      }
    }
  }

  private async sendTracked(
    opcodeName: string,
    ix: TransactionInstruction,
    signers: Keypair[]
  ): Promise<TxExecutionMetric> {
    const t0 = performance.now();
    const tx = new Transaction().add(ix);
    tx.feePayer = signers[0].publicKey;
    const signature = await sendAndConfirmTransaction(this.connection, tx, signers, {
      commitment: 'confirmed'
    });
    const latencyMs = Math.round(performance.now() - t0);
    const parsedTx = await this.connection.getTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0
    });
    const feeLamports = parsedTx?.meta?.fee ?? signers.length * 5000;
    const slot = parsedTx?.slot ?? (await this.connection.getSlot());
    const metric: TxExecutionMetric = {
      signature,
      opcode: opcodeName,
      latencyMs,
      feeLamports,
      slot,
      clusterUrl: this.rpcUrl,
      explorerUrl: this.buildExplorerUrl(signature)
    };
    this.metrics.unshift(metric);
    if (this.metrics.length > 80) this.metrics.pop();
    return metric;
  }

  public async initializeConsortiumIfNeeded(
    validators: Array<{ pubkey: PublicKey; sector: number }>,
    ngo: PublicKey,
    bpbd: PublicKey,
    vendor: PublicKey,
    bpkAuditor: PublicKey,
    authorityOverride?: Keypair
  ): Promise<{ consortiumPda: PublicKey; metric?: TxExecutionMetric }> {
    const auth = authorityOverride ?? this.deployer;
    await this.ensureAccountFunded(auth.publicKey, 0.5);
    const consortiumPda = deriveConsortiumPda(this.programId, auth.publicKey);
    const existing = await this.connection.getAccountInfo(consortiumPda);
    if (existing && existing.data.length >= 416) {
      return { consortiumPda };
    }

    const buf = Buffer.alloc(1 + 7 * 33 + 4 * 32);
    buf[0] = 0; // Opcode 0: InitializeConsortium
    for (let i = 0; i < 7; i++) {
      const base = 1 + i * 33;
      validators[i].pubkey.toBuffer().copy(buf, base);
      buf[base + 32] = validators[i].sector;
    }
    ngo.toBuffer().copy(buf, 1 + 231);
    bpbd.toBuffer().copy(buf, 1 + 263);
    vendor.toBuffer().copy(buf, 1 + 295);
    bpkAuditor.toBuffer().copy(buf, 1 + 327);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: auth.publicKey, isSigner: true, isWritable: true },
        { pubkey: consortiumPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    const metric = await this.sendTracked('InitializeConsortium', ix, [auth]);
    return { consortiumPda, metric };
  }

  public async createCampaign(
    validatorSigner: Keypair,
    campaignId: number,
    title: string,
    location: string,
    targetLamports: number
  ): Promise<{ campaignPda: PublicKey; metric: TxExecutionMetric }> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.2);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);

    const buf = Buffer.alloc(1 + 96);
    buf[0] = 3; // Opcode 3: CreateCampaign
    buf.writeBigUInt64LE(BigInt(campaignId), 1);
    buf.writeBigUInt64LE(BigInt(targetLamports), 9);
    encodeFixedUtf8(title, 48).copy(buf, 17);
    encodeFixedUtf8(location, 32).copy(buf, 65);

    const signers = validatorSigner.publicKey.equals(this.deployer.publicKey)
      ? [this.deployer]
      : [this.deployer, validatorSigner];

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: this.deployer.publicKey, isSigner: true, isWritable: true },
        { pubkey: validatorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    const metric = await this.sendTracked('CreateCampaign', ix, signers);
    return { campaignPda, metric };
  }

  public async donate(
    donor: Keypair,
    campaignId: number,
    amountLamports: number,
    donorNote: string
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(donor.publicKey, amountLamports / LAMPORTS_PER_SOL + 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);

    const buf = Buffer.alloc(1 + 40);
    buf[0] = 4; // Opcode 4: Donate
    buf.writeBigUInt64LE(BigInt(amountLamports), 1);
    sha256Bytes(donorNote || 'anonymous-relief-donation').copy(buf, 9);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: donor.publicKey, isSigner: true, isWritable: true },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    return this.sendTracked('Donate', ix, [donor]);
  }

  public async createProposal(
    ngoSigner: Keypair,
    vendorPubkey: PublicKey,
    campaignId: number,
    proposalId: number,
    amountLamports: number,
    description: string,
    manifestSha256Hex: string
  ): Promise<{ proposalPda: PublicKey; metric: TxExecutionMetric }> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.1);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const proposalPda = deriveProposalPda(this.programId, campaignPda, proposalId);

    const buf = Buffer.alloc(1 + 112);
    buf[0] = 5; // Opcode 5: CreateProposal
    buf.writeBigUInt64LE(BigInt(proposalId), 1);
    buf.writeBigUInt64LE(BigInt(amountLamports), 9);
    encodeFixedUtf8(description, 64).copy(buf, 17);
    Buffer.from(manifestSha256Hex.padEnd(64, '0').slice(0, 64), 'hex').copy(buf, 81);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: this.deployer.publicKey, isSigner: true, isWritable: true },
        { pubkey: ngoSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: vendorPubkey, isSigner: false, isWritable: false },
        { pubkey: proposalPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    const metric = await this.sendTracked('CreateProposal', ix, [this.deployer, ngoSigner]);
    return { proposalPda, metric };
  }

  public async approveProposalByValidator(
    validatorSigner: Keypair,
    campaignId: number,
    proposalId: number,
    vendorPubkey: PublicKey
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const proposalPda = deriveProposalPda(this.programId, campaignPda, proposalId);

    const signers = validatorSigner.publicKey.equals(this.deployer.publicKey)
      ? [this.deployer]
      : [this.deployer, validatorSigner];

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: validatorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: proposalPda, isSigner: false, isWritable: true },
        { pubkey: vendorPubkey, isSigner: false, isWritable: true }
      ],
      data: Buffer.from([6]) // Opcode 6: ApproveProposal
    });
    return this.sendTracked('ApproveProposal', ix, signers);
  }

  public async flagDispute(
    auditorSigner: Keypair,
    campaignId: number,
    proposalId: number,
    reason: string
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const proposalPda = deriveProposalPda(this.programId, campaignPda, proposalId);

    const buf = Buffer.alloc(1 + 32);
    buf[0] = 7; // Opcode 7: FlagDispute
    sha256Bytes(reason).copy(buf, 1);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: auditorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: proposalPda, isSigner: false, isWritable: true }
      ],
      data: buf
    });
    return this.sendTracked('FlagDispute', ix, [this.deployer, auditorSigner]);
  }

  public async submitOrAttestProof(
    fieldActorSigner: Keypair,
    campaignId: number,
    proposalId: number,
    photoSha256Hex: string,
    qrBatchSha256Hex: string,
    geotagPseudonymSha256Hex: string
  ): Promise<{ proofPda: PublicKey; metric: TxExecutionMetric }> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const proposalPda = deriveProposalPda(this.programId, campaignPda, proposalId);
    const proofPda = deriveProofPda(this.programId, proposalPda);

    const buf = Buffer.alloc(1 + 96);
    buf[0] = 8; // Opcode 8: SubmitOrAttestProof
    Buffer.from(photoSha256Hex.padEnd(64, '0').slice(0, 64), 'hex').copy(buf, 1);
    Buffer.from(qrBatchSha256Hex.padEnd(64, '0').slice(0, 64), 'hex').copy(buf, 33);
    Buffer.from(geotagPseudonymSha256Hex.padEnd(64, '0').slice(0, 64), 'hex').copy(buf, 65);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: this.deployer.publicKey, isSigner: true, isWritable: true },
        { pubkey: fieldActorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: proposalPda, isSigner: false, isWritable: true },
        { pubkey: proofPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    const metric = await this.sendTracked('SubmitOrAttestProof', ix, [this.deployer, fieldActorSigner]);
    return { proofPda, metric };
  }

  public async rotateValidator(
    quorumValidatorSigners: Keypair[],
    slotIndex: number,
    newPubkey: PublicKey,
    newSector: number
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);

    const buf = Buffer.alloc(1 + 34);
    buf[0] = 1; // Opcode 1: RotateValidator
    buf[1] = slotIndex;
    newPubkey.toBuffer().copy(buf, 2);
    buf[34] = newSector;

    const keys = [
      { pubkey: consortiumPda, isSigner: false, isWritable: true },
      ...quorumValidatorSigners.map((kp) => ({
        pubkey: kp.publicKey,
        isSigner: true,
        isWritable: false
      }))
    ];

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys,
      data: buf
    });
    return this.sendTracked('RotateValidator', ix, [this.deployer, ...quorumValidatorSigners]);
  }

  public async requestCampaignClose(
    validatorSigner: Keypair,
    campaignId: number,
    destinationCampaignId: number,
    reason: string
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const destinationPda = deriveCampaignPda(this.programId, consortiumPda, destinationCampaignId);

    const buf = Buffer.alloc(1 + 40);
    buf[0] = 9; // Opcode 9: RequestCampaignClose
    buf.writeBigUInt64LE(BigInt(destinationCampaignId), 1);
    sha256Bytes(reason).copy(buf, 9);

    const signers = validatorSigner.publicKey.equals(this.deployer.publicKey)
      ? [this.deployer]
      : [this.deployer, validatorSigner];

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: this.deployer.publicKey, isSigner: true, isWritable: true },
        { pubkey: validatorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: destinationPda, isSigner: false, isWritable: false },
        { pubkey: deriveClosurePda(this.programId, campaignPda), isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: buf
    });
    return this.sendTracked('RequestCampaignClose', ix, signers);
  }

  public async approveCampaignClose(
    validatorSigner: Keypair,
    campaignId: number,
    destinationCampaignId: number
  ): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);
    const destinationPda = deriveCampaignPda(this.programId, consortiumPda, destinationCampaignId);

    const signers = validatorSigner.publicKey.equals(this.deployer.publicKey)
      ? [this.deployer]
      : [this.deployer, validatorSigner];

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: validatorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: destinationPda, isSigner: false, isWritable: true },
        { pubkey: deriveClosurePda(this.programId, campaignPda), isSigner: false, isWritable: true }
      ],
      data: Buffer.from([10]) // Opcode 10: ApproveCampaignClose
    });
    return this.sendTracked('ApproveCampaignClose', ix, signers);
  }

  public async freezeCampaignClose(auditorSigner: Keypair, campaignId: number, evidence: string): Promise<TxExecutionMetric> {
    await this.ensureAccountFunded(this.deployer.publicKey, 0.05);
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const campaignPda = deriveCampaignPda(this.programId, consortiumPda, campaignId);

    const buf = Buffer.alloc(1 + 32);
    buf[0] = 11; // Opcode 11: FreezeCampaignClose
    sha256Bytes(evidence).copy(buf, 1);

    const ix = new TransactionInstruction({
      programId: this.programId,
      keys: [
        { pubkey: auditorSigner.publicKey, isSigner: true, isWritable: false },
        { pubkey: consortiumPda, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: false },
        { pubkey: deriveClosurePda(this.programId, campaignPda), isSigner: false, isWritable: true }
      ],
      data: buf
    });
    return this.sendTracked('FreezeCampaignClose', ix, [this.deployer, auditorSigner]);
  }

  public async fetchAllOnChainState(): Promise<{
    consortium: ParsedConsortium | null;
    campaigns: ParsedCampaign[];
    proposals: ParsedProposal[];
    proofs: ParsedFieldProof[];
    closures: ParsedClosure[];
    vendorBalanceLamports: number;
    deployerBalanceLamports: number;
    currentSlot: number;
    devnetStatus: { reachable: boolean; slot: number | null; deployerDevnetBalance: number; programDeployedOnDevnet: boolean };
  }> {
    const consortiumPda = deriveConsortiumPda(this.programId, this.deployer.publicKey);
    const [consInfo, currentSlot, deployerBalanceLamports] = await Promise.all([
      this.connection.getAccountInfo(consortiumPda),
      this.connection.getSlot().catch(() => 0),
      this.connection.getBalance(this.deployer.publicKey).catch(() => 0)
    ]);

    if (Date.now() - this.lastDevnetProbeAt > 60_000) {
      this.lastDevnetProbeAt = Date.now();
      try {
        this.devnetProbeConnection ??= new Connection('https://api.devnet.solana.com', 'confirmed');
        const [dSlot, dBal, dProg] = await Promise.all([
          this.devnetProbeConnection.getSlot(),
          this.devnetProbeConnection.getBalance(this.deployer.publicKey),
          this.devnetProbeConnection.getAccountInfo(this.programId)
        ]);
        this.cachedDevnetStatus = {
          reachable: true,
          slot: dSlot,
          deployerDevnetBalance: dBal,
          programDeployedOnDevnet: Boolean(dProg?.executable)
        };
      } catch {
        // Devnet probe optional if offline
      }
    }
    const devnetStatus = this.cachedDevnetStatus;

    if (!consInfo || consInfo.data.length < 416) {
      return {
        consortium: null,
        campaigns: [],
        proposals: [],
        proofs: [],
        closures: [],
        vendorBalanceLamports: 0,
        deployerBalanceLamports,
        currentSlot,
        devnetStatus
      };
    }

    const consortium = parseConsortiumAccount(consortiumPda, Buffer.from(consInfo.data));
    const [allProgramAccounts, minCampaignRent, vendorBalanceLamports] = await Promise.all([
      this.connection.getProgramAccounts(this.programId),
      this.connection.getMinimumBalanceForRentExemption(168),
      this.connection.getBalance(new PublicKey(consortium.verifiedVendor)).catch(() => 0)
    ]);

    const campaigns: ParsedCampaign[] = [];
    const proposals: ParsedProposal[] = [];
    const proofs: ParsedFieldProof[] = [];
    const closureAccounts: { pubkey: PublicKey; data: Buffer }[] = [];

    for (const { pubkey, account } of allProgramAccounts) {
      const buf = Buffer.from(account.data);
      if (buf.length === 0) continue;
      if (buf[0] === 2 && buf.length >= 168) {
        campaigns.push(parseCampaignAccount(pubkey, buf, account.lamports, minCampaignRent));
      } else if (buf[0] === 3 && buf.length >= 256) {
        proposals.push(parseProposalAccount(pubkey, buf));
      } else if (buf[0] === 4 && buf.length >= 152) {
        proofs.push(parseFieldProofAccount(pubkey, buf));
      } else if (buf[0] === 5 && buf.length >= 192) {
        closureAccounts.push({ pubkey, data: buf });
      }
    }

    campaigns.sort((a, b) => a.campaignId - b.campaignId);
    proposals.sort((a, b) => a.proposalId - b.proposalId);
    const closures = closureAccounts
      .map(({ pubkey, data }) => parseClosureAccount(pubkey, data, campaigns))
      .sort((a, b) => (a.campaignId ?? 0) - (b.campaignId ?? 0));

    return {
      consortium,
      campaigns,
      proposals,
      proofs,
      closures,
      vendorBalanceLamports,
      deployerBalanceLamports,
      currentSlot,
      devnetStatus
    };
  }
}
