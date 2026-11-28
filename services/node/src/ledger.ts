// Module 3 (Farell Alvaro Theriono - 2310101007):
// Isolated Per-Container Append-Only SHA-256 Ledger + Tamper Detection & Quorum Repair.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface CommitSignature {
  nodeIndex: number;
  nodeId: string;
  pubkey: string;
  signatureHex: string;
}

export interface LedgerBlock {
  height: number;
  timestamp: string;
  view: number;
  leaderId: string;
  txType: string;
  payload: Record<string, unknown>;
  prevHash: string;
  blockHash: string;
  commits: CommitSignature[];
  solanaSignature?: string;
}

export function computeBlockHash(b: Omit<LedgerBlock, 'blockHash' | 'commits' | 'solanaSignature'>): string {
  const canonical = JSON.stringify({
    height: b.height,
    timestamp: b.timestamp,
    view: b.view,
    leaderId: b.leaderId,
    txType: b.txType,
    payload: b.payload,
    prevHash: b.prevHash
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function verifyLedgerChain(blocks: LedgerBlock[]): {
  valid: boolean;
  corruptedHeight: number | null;
  tipHash: string;
  reason?: string;
} {
  if (blocks.length === 0) {
    return { valid: false, corruptedHeight: 0, tipHash: '', reason: 'Empty ledger' };
  }
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const expectedPrev = i === 0 ? '0'.repeat(64) : blocks[i - 1].blockHash;
    if (blk.prevHash !== expectedPrev) {
      return {
        valid: false,
        corruptedHeight: blk.height,
        tipHash: blocks[blocks.length - 1].blockHash,
        reason: `Broken prevHash link at block #${blk.height}`
      };
    }
    const recomputed = computeBlockHash({
      height: blk.height,
      timestamp: blk.timestamp,
      view: blk.view,
      leaderId: blk.leaderId,
      txType: blk.txType,
      payload: blk.payload,
      prevHash: blk.prevHash
    });
    if (recomputed !== blk.blockHash) {
      return {
        valid: false,
        corruptedHeight: blk.height,
        tipHash: blocks[blocks.length - 1].blockHash,
        reason: `SHA-256 hash mismatch at block #${blk.height} (unauthorized DB edit detected)`
      };
    }
    if (i > 0 && blk.commits.length < 5) {
      return {
        valid: false,
        corruptedHeight: blk.height,
        tipHash: blocks[blocks.length - 1].blockHash,
        reason: `Insufficient PBFT commit quorum (${blk.commits.length}/5) at block #${blk.height}`
      };
    }
  }
  return {
    valid: true,
    corruptedHeight: null,
    tipHash: blocks[blocks.length - 1].blockHash
  };
}

export class LocalNodeLedger {
  private readonly filePath: string;
  private blocks: LedgerBlock[] = [];

  constructor(dataDir: string, nodeId: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, `ledger-${nodeId}.json`);
    this.loadOrInitGenesis();
  }

  private loadOrInitGenesis(): void {
    if (fs.existsSync(this.filePath)) {
      try {
        this.blocks = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(this.blocks) && this.blocks.length > 0) return;
      } catch {
        // Reinitialize if unreadable
      }
    }
    const genesisBase = {
      height: 0,
      timestamp: '2026-11-28T00:00:00.000Z',
      view: 0,
      leaderId: 'GENESIS',
      txType: 'GENESIS_CONSORTIUM_CHARTER',
      payload: {
        project: 'ChainRelief',
        consensus: 'PBFT (n=7, f=2, quorum=5)',
        maxValidatorPerSector: 2
      },
      prevHash: '0'.repeat(64)
    };
    const genesis: LedgerBlock = {
      ...genesisBase,
      blockHash: computeBlockHash(genesisBase),
      commits: []
    };
    this.blocks = [genesis];
    this.persist();
  }

  private persist(): void {
    fs.writeFileSync(this.filePath, JSON.stringify(this.blocks, null, 2));
  }

  public getBlocks(): LedgerBlock[] {
    return this.blocks;
  }

  public getTip(): LedgerBlock {
    return this.blocks[this.blocks.length - 1];
  }

  public appendCommittedBlock(block: LedgerBlock): boolean {
    const tip = this.getTip();
    if (block.height === tip.height && block.blockHash === tip.blockHash) {
      if (block.solanaSignature && !tip.solanaSignature) {
        tip.solanaSignature = block.solanaSignature;
        this.persist();
      }
      return true;
    }
    if (block.height !== tip.height + 1 || block.prevHash !== tip.blockHash) {
      return false;
    }
    const expected = computeBlockHash(block);
    if (expected !== block.blockHash) return false;
    this.blocks.push(block);
    this.persist();
    return true;
  }

  public attachSolanaSignature(blockHash: string, signature: string): void {
    const found = this.blocks.find((b) => b.blockHash === blockHash);
    if (found) {
      found.solanaSignature = signature;
      this.persist();
    }
  }

  /** Simulates an unauthorized root admin mutating local DB directly (detected by Watchdog!). */
  public simulateAdminTamper(): LedgerBlock {
    const targetIdx = Math.max(0, this.blocks.length - 1);
    this.blocks[targetIdx] = {
      ...this.blocks[targetIdx],
      payload: {
        ...this.blocks[targetIdx].payload,
        tamperedNote: 'UNAUTHORIZED_ADMIN_EDIT_AMOUNT_SIPHONED'
      }
    };
    this.persist();
    return this.blocks[targetIdx];
  }

  /** Replaces tampered/outdated chain with verified quorum chain from honest peers. */
  public replaceWithVerifiedChain(peerBlocks: LedgerBlock[]): boolean {
    const check = verifyLedgerChain(peerBlocks);
    if (!check.valid) return false;
    this.blocks = peerBlocks;
    this.persist();
    return true;
  }
}
