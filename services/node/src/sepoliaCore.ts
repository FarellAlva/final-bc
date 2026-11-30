// Pure helpers for reading the ChainRelief Sepolia contract. No network access here, so
// everything is unit-tested; sepoliaReader.ts does the I/O.

export const SEPOLIA_CHAIN_ID = 11155111;
export const SEPOLIA_EVENT_TYPES = ['SEPOLIA_DONATION_RECEIVED', 'SEPOLIA_LEDGER_ANCHORED'] as const;

export interface SepoliaDeployment {
  chainId: number;
  address: string;
  deployBlock: number;
  abi: any[];
}

export interface SepoliaConfigOverride {
  rpcUrl?: string;
  address?: string;
  deployBlock?: number;
}

export interface MergedSepoliaConfig {
  rpcUrl: string;
  address: string;
  deployBlock: number;
  chainId: number;
  abi: any[];
}

const ETH_ADDR_RE = /^0x[0-9a-fA-F]{40}$/;

export function parseDeployment(json: unknown): { ok: true; deployment: SepoliaDeployment } | { ok: false; reason: string } {
  const d = (json ?? {}) as Partial<SepoliaDeployment>;
  if (typeof d.address !== 'string' || !ETH_ADDR_RE.test(d.address)) return { ok: false, reason: 'no contract address yet' };
  if (d.chainId !== SEPOLIA_CHAIN_ID) return { ok: false, reason: `wrong chain id ${d.chainId}` };
  if (!Array.isArray(d.abi) || d.abi.length === 0) return { ok: false, reason: 'missing ABI' };
  return { ok: true, deployment: { chainId: d.chainId, address: d.address, deployBlock: Number(d.deployBlock ?? 0), abi: d.abi } };
}

export function mergeSepoliaConfig(
  baseJson: unknown,
  override: SepoliaConfigOverride | null | undefined,
  defaultRpcUrl: string
): { ok: true; config: MergedSepoliaConfig } | { ok: false; reason: string } {
  const base = (baseJson ?? {}) as Partial<SepoliaDeployment>;
  const rawRpc = override?.rpcUrl !== undefined ? String(override.rpcUrl).trim() : defaultRpcUrl.trim();
  if (!/^https?:\/\/\S+$/i.test(rawRpc)) {
    return { ok: false, reason: 'RPC URL must start with http:// or https://' };
  }

  const rawAddress = override?.address !== undefined ? String(override.address).trim() : String(base.address ?? '').trim();
  if (rawAddress !== '' && !ETH_ADDR_RE.test(rawAddress)) {
    return { ok: false, reason: 'Contract address must be a 42-character 0x hex address (or empty to clear)' };
  }

  const rawBlock = override?.deployBlock !== undefined ? Number(override.deployBlock) : Number(base.deployBlock ?? 0);
  if (!Number.isInteger(rawBlock) || rawBlock < 0) {
    return { ok: false, reason: 'Deploy block must be a non-negative integer' };
  }

  const chainId = Number(base.chainId ?? SEPOLIA_CHAIN_ID);
  const abi = Array.isArray(base.abi) ? base.abi : [];

  return {
    ok: true,
    config: {
      rpcUrl: rawRpc,
      address: rawAddress,
      deployBlock: rawBlock,
      chainId,
      abi
    }
  };
}

export function totalSepoliaWei(totalsByCampaign: Record<number | string, string>): string {
  let total = 0n;
  for (const val of Object.values(totalsByCampaign)) {
    try {
      total += BigInt(val);
    } catch {
      // ignore malformed entries
    }
  }
  return total.toString();
}

export function eventKey(txHash: string, logIndex: number): string {
  return `${txHash}:${logIndex}`;
}

/** Event keys already recorded in the PBFT ledger, so a restart never records them twice. */
export function recordedSepoliaKeys(ledgerBlocks: { txType: string; payload: any }[]): Set<string> {
  const keys = new Set<string>();
  for (const b of ledgerBlocks) {
    if ((SEPOLIA_EVENT_TYPES as readonly string[]).includes(b.txType) && typeof b.payload?.eventKey === 'string') {
      keys.add(b.payload.eventKey);
    }
  }
  return keys;
}

export function unseenEvents<T extends { txHash: string; logIndex: number }>(events: T[], recordedKeys: Set<string>): T[] {
  return events.filter((e) => !recordedKeys.has(eventKey(e.txHash, e.logIndex)));
}

export interface DonatedEvent {
  txHash: string;
  logIndex: number;
  campaignId: number;
  donor: string;
  amountWei: bigint;
  noteHash: string;
}

export function donationPayload(ev: DonatedEvent, campaigns: { campaignId: number; active: boolean }[]) {
  const campaign = campaigns.find((c) => c.campaignId === ev.campaignId);
  return {
    eventKey: eventKey(ev.txHash, ev.logIndex),
    txHash: ev.txHash,
    campaignId: ev.campaignId,
    donor: ev.donor,
    amountWei: ev.amountWei.toString(),
    noteHash: ev.noteHash,
    campaignStatus: (campaign ? (campaign.active ? 'active' : 'closed') : 'unknown') as 'active' | 'closed' | 'unknown'
  };
}

export interface AnchoredEvent {
  txHash: string;
  logIndex: number;
  height: number;
  blockHash: string;
  anchoredBy: string;
}

const bare = (hash: string) => hash.toLowerCase().replace(/^0x/, '');

/** `matchesQuorum` is null when the anchored height is not in the ledger. */
export function anchorPayload(ev: AnchoredEvent, quorumBlockHashAt: (height: number) => string | undefined) {
  const ledgerHash = quorumBlockHashAt(ev.height);
  return {
    eventKey: eventKey(ev.txHash, ev.logIndex),
    txHash: ev.txHash,
    height: ev.height,
    blockHash: ev.blockHash,
    anchoredBy: ev.anchoredBy,
    matchesQuorum: ledgerHash === undefined ? null : bare(ledgerHash) === bare(ev.blockHash)
  };
}

/**
 * The reader may record only once the ledgers (every ledger has a genesis block) and the Solana
 * campaigns are loaded; otherwise it would re-record known events or label campaigns "unknown".
 */
export function readyToRecord(ledgerBlocks: unknown[], campaigns: unknown[] | null): boolean {
  return ledgerBlocks.length > 0 && campaigns !== null;
}
