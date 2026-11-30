// Reads the ChainRelief Sepolia contract (read-only: no key) and turns new Donated / Anchored
// events into PBFT ledger records. Rescans from the deploy block on start and skips events the
// quorum ledger already holds, so a restart never records anything twice.

import fs from 'node:fs';
import { Contract, JsonRpcProvider } from 'ethers';
import {
  anchorPayload,
  donationPayload,
  eventKey,
  parseDeployment,
  readyToRecord,
  recordedSepoliaKeys,
  unseenEvents,
  type SepoliaDeployment
} from './sepoliaCore.js';

export interface SepoliaStatus {
  state: 'not-configured' | 'unreachable' | 'misconfigured' | 'ok';
  reason?: string;
  address?: string;
  owner?: string;
  lastPolledAt?: string;
  donations: ReturnType<typeof donationPayload>[];
  totalsByCampaign: Record<number, string>;
  latestAnchor: ReturnType<typeof anchorPayload> | null;
}

const POLL_MS = 12_000;
const CHUNK = 9_000;

export function startSepoliaReader(opts: {
  rpcUrl: string;
  deploymentPath: string;
  /** The quorum ledger (watchdog replica): used to check anchors. */
  getLedgerBlocks: () => { txType: string; payload: any; height: number; blockHash: string }[];
  /** Every block any validator holds: used to skip events already recorded, even on a lagging node. */
  getAllRecordedBlocks: () => { txType: string; payload: any }[];
  /** null until the Solana state has loaded. */
  getCampaigns: () => { campaignId: number; active: boolean }[] | null;
  record: (txType: string, payload: Record<string, unknown>) => Promise<void>;
}): { status(): SepoliaStatus } {
  const status: SepoliaStatus = { state: 'not-configured', donations: [], totalsByCampaign: {}, latestAnchor: null };

  let deployment: SepoliaDeployment | null = null;
  try {
    const parsed = parseDeployment(JSON.parse(fs.readFileSync(opts.deploymentPath, 'utf8')));
    if (parsed.ok) deployment = parsed.deployment;
    else status.reason = parsed.reason;
  } catch {
    status.reason = 'no deployment file';
  }
  if (!deployment) return { status: () => status };

  const dep = deployment;
  status.address = dep.address;
  const provider = new JsonRpcProvider(opts.rpcUrl, dep.chainId, { staticNetwork: true });
  const contract = new Contract(dep.address, dep.abi, provider);
  const recordedHere = new Set<string>();
  const counted = new Set<string>(); // events already in totals / the recent list (a retried range must not count twice)
  const totals = new Map<number, bigint>();
  let verified = false;
  let nextBlock = dep.deployBlock;
  let busy = false;

  const quorumHashAt = (height: number) => opts.getLedgerBlocks().find((b) => b.height === height)?.blockHash;

  async function verify(): Promise<boolean> {
    const code = await provider.getCode(dep.address);
    if (code === '0x') {
      status.state = 'misconfigured';
      status.reason = `no contract at ${dep.address}`;
      return false;
    }
    status.owner = String(await contract.owner());
    return true;
  }

  async function poll(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      if (!verified) {
        verified = await verify();
        if (!verified) return;
      }
      // Wait until the ledgers and the Solana campaigns are loaded (gateway just started).
      // Recording earlier would duplicate events or label active campaigns "unknown".
      const recordedBlocks = opts.getAllRecordedBlocks();
      if (!readyToRecord(recordedBlocks, opts.getCampaigns())) return;
      const latest = await provider.getBlockNumber();
      const already = recordedSepoliaKeys(recordedBlocks);
      for (const k of recordedHere) already.add(k);

      while (nextBlock <= latest) {
        const to = Math.min(nextBlock + CHUNK - 1, latest);
        const [donated, anchored] = await Promise.all([
          contract.queryFilter(contract.filters.Donated(), nextBlock, to),
          contract.queryFilter(contract.filters.Anchored(), nextBlock, to)
        ]);
        const events = [
          ...donated.map((e: any) => ({
            kind: 'donation' as const,
            blockNumber: e.blockNumber,
            txHash: e.transactionHash,
            logIndex: e.index,
            campaignId: Number(e.args.campaignId),
            donor: String(e.args.donor),
            amountWei: BigInt(e.args.amount),
            noteHash: String(e.args.noteHash)
          })),
          ...anchored.map((e: any) => ({
            kind: 'anchor' as const,
            blockNumber: e.blockNumber,
            txHash: e.transactionHash,
            logIndex: e.index,
            height: Number(e.args.height),
            blockHash: String(e.args.blockHash),
            anchoredBy: String(e.args.anchoredBy)
          }))
        ].sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);

        // Totals and the recent list cover every event; only unseen ones are recorded again.
        const fresh = new Set(unseenEvents(events, already).map((e) => eventKey(e.txHash, e.logIndex)));
        for (const ev of events) {
          const key = eventKey(ev.txHash, ev.logIndex);
          if (ev.kind === 'donation') {
            const payload = donationPayload(ev, opts.getCampaigns() ?? []);
            if (!counted.has(key)) {
              totals.set(ev.campaignId, (totals.get(ev.campaignId) ?? 0n) + ev.amountWei);
              status.donations = [payload, ...status.donations].slice(0, 20);
              counted.add(key);
            }
            if (fresh.has(key) && !recordedHere.has(key)) await opts.record('SEPOLIA_DONATION_RECEIVED', payload);
          } else {
            const payload = anchorPayload(ev, quorumHashAt);
            status.latestAnchor = payload;
            if (fresh.has(key) && !recordedHere.has(key)) await opts.record('SEPOLIA_LEDGER_ANCHORED', payload);
          }
          if (fresh.has(key)) recordedHere.add(key);
        }
        nextBlock = to + 1;
      }

      // Re-check the latest anchor against the ledger as it is now.
      if (status.latestAnchor) {
        const a = status.latestAnchor;
        status.latestAnchor = anchorPayload(
          { txHash: a.txHash, logIndex: Number(a.eventKey.split(':')[1]), height: a.height, blockHash: a.blockHash, anchoredBy: a.anchoredBy },
          quorumHashAt
        );
      }
      status.totalsByCampaign = Object.fromEntries([...totals].map(([id, wei]) => [id, wei.toString()]));
      status.state = 'ok';
      status.reason = undefined;
      status.lastPolledAt = new Date().toISOString();
    } catch (err: any) {
      // Recording failed or Sepolia is unreachable: nextBlock stays put, so the range is retried.
      status.state = 'unreachable';
      status.reason = String(err?.shortMessage ?? err?.message ?? err).split('\n')[0];
    } finally {
      busy = false;
    }
  }

  void poll();
  setInterval(() => void poll(), POLL_MS);
  return { status: () => status };
}
