// Reads the ChainRelief Sepolia contract (read-only: no key) and turns new Donated / Anchored
// events into PBFT ledger records. Rescans from the deploy block on start and skips events the
// quorum ledger already holds, so a restart never records anything twice.

import fs from 'node:fs';
import path from 'node:path';
import { Contract, JsonRpcProvider } from 'ethers';
import {
  SEPOLIA_CHAIN_ID,
  anchorPayload,
  donationPayload,
  eventKey,
  mergeSepoliaConfig,
  parseDeployment,
  readyToRecord,
  recordedSepoliaKeys,
  totalSepoliaWei,
  unseenEvents,
  type SepoliaConfigOverride,
  type SepoliaDeployment
} from './sepoliaCore.js';

export interface SepoliaStatus {
  state: 'not-configured' | 'unreachable' | 'misconfigured' | 'ok';
  reason?: string;
  rpcUrl: string;
  reachable: boolean;
  latestBlock: number | null;
  deployBlock: number;
  address?: string;
  owner?: string;
  lastPolledAt?: string;
  donations: ReturnType<typeof donationPayload>[];
  totalsByCampaign: Record<number, string>;
  totalWei: string;
  latestAnchor: ReturnType<typeof anchorPayload> | null;
}

const POLL_MS = 12_000;
const CHUNK = 9_000;

function readJsonSafe(filePath?: string): unknown {
  if (!filePath) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function startSepoliaReader(opts: {
  rpcUrl: string;
  deploymentPath: string;
  configOverridePath?: string;
  /** The quorum ledger (watchdog replica): used to check anchors. */
  getLedgerBlocks: () => { txType: string; payload: any; height: number; blockHash: string }[];
  /** Every block any validator holds: used to skip events already recorded, even on a lagging node. */
  getAllRecordedBlocks: () => { txType: string; payload: any }[];
  /** null until the Solana state has loaded. */
  getCampaigns: () => { campaignId: number; active: boolean }[] | null;
  record: (txType: string, payload: Record<string, unknown>) => Promise<void>;
}): {
  status(): SepoliaStatus;
  reconfigure(input: SepoliaConfigOverride): Promise<{ ok: true; status: SepoliaStatus } | { ok: false; error: string }>;
} {
  const baseJson = readJsonSafe(opts.deploymentPath);
  const savedOverride = readJsonSafe(opts.configOverridePath) as SepoliaConfigOverride | null;

  let activeRpcUrl = opts.rpcUrl;
  let activeDeployBlock = 0;
  let deployment: SepoliaDeployment | null = null;
  let provider = new JsonRpcProvider(activeRpcUrl, SEPOLIA_CHAIN_ID, { staticNetwork: true });
  let contract: Contract | null = null;
  let generation = 0;
  let verified = false;
  let nextBlock = 0;
  let busy = false;

  const recordedHere = new Set<string>();
  const counted = new Set<string>();
  const totals = new Map<number, bigint>();

  const status: SepoliaStatus = {
    state: 'not-configured',
    rpcUrl: activeRpcUrl,
    reachable: false,
    latestBlock: null,
    deployBlock: 0,
    donations: [],
    totalsByCampaign: {},
    totalWei: '0',
    latestAnchor: null
  };

  function applyConfig(override: SepoliaConfigOverride | null): { ok: true } | { ok: false; reason: string } {
    const merged = mergeSepoliaConfig(baseJson, override, opts.rpcUrl);
    if (!merged.ok) return { ok: false, reason: merged.reason };

    generation += 1;
    activeRpcUrl = merged.config.rpcUrl;
    activeDeployBlock = merged.config.deployBlock;
    provider = new JsonRpcProvider(activeRpcUrl, SEPOLIA_CHAIN_ID, { staticNetwork: true });

    recordedHere.clear();
    counted.clear();
    totals.clear();
    verified = false;
    nextBlock = activeDeployBlock;

    status.rpcUrl = activeRpcUrl;
    status.deployBlock = activeDeployBlock;
    status.donations = [];
    status.totalsByCampaign = {};
    status.totalWei = '0';
    status.latestAnchor = null;
    status.owner = undefined;

    const parsed = parseDeployment({
      chainId: merged.config.chainId,
      address: merged.config.address,
      deployBlock: merged.config.deployBlock,
      abi: merged.config.abi
    });
    if (parsed.ok) {
      deployment = parsed.deployment;
      contract = new Contract(deployment.address, deployment.abi, provider);
      status.address = deployment.address;
      status.reason = undefined;
    } else {
      deployment = null;
      contract = null;
      status.address = undefined;
      status.state = 'not-configured';
      status.reason = parsed.reason;
    }
    return { ok: true };
  }

  const initial = applyConfig(savedOverride);
  if (!initial.ok) {
    applyConfig(null);
  }

  const quorumHashAt = (height: number) => opts.getLedgerBlocks().find((b) => b.height === height)?.blockHash;

  async function verify(activeProvider: JsonRpcProvider, activeContract: Contract, dep: SepoliaDeployment, myGen: number): Promise<boolean> {
    const code = await activeProvider.getCode(dep.address);
    if (myGen !== generation) return false;
    if (code === '0x') {
      status.state = 'misconfigured';
      status.reason = `no contract at ${dep.address}`;
      return false;
    }
    const owner = String(await activeContract.owner());
    if (myGen !== generation) return false;
    status.owner = owner;
    return true;
  }

  async function poll(forceGen?: number): Promise<void> {
    if (busy && forceGen === undefined) return;
    busy = true;
    const myGen = generation;
    const activeProvider = provider;
    const activeContract = contract;
    const dep = deployment;

    try {
      const latest = await activeProvider.getBlockNumber();
      if (myGen !== generation) return;
      status.reachable = true;
      status.latestBlock = latest;
      status.lastPolledAt = new Date().toISOString();

      if (!dep || !activeContract) {
        status.state = 'not-configured';
        return;
      }

      if (!verified) {
        verified = await verify(activeProvider, activeContract, dep, myGen);
        if (!verified || myGen !== generation) return;
      }

      // Wait until the ledgers and the Solana campaigns are loaded (gateway just started).
      // Recording earlier would duplicate events or label active campaigns "unknown".
      const recordedBlocks = opts.getAllRecordedBlocks();
      if (!readyToRecord(recordedBlocks, opts.getCampaigns())) return;
      const already = recordedSepoliaKeys(recordedBlocks);
      for (const k of recordedHere) already.add(k);

      while (nextBlock <= latest) {
        if (myGen !== generation) return;
        const to = Math.min(nextBlock + CHUNK - 1, latest);
        const [donated, anchored] = await Promise.all([
          activeContract.queryFilter(activeContract.filters.Donated(), nextBlock, to),
          activeContract.queryFilter(activeContract.filters.Anchored(), nextBlock, to)
        ]);
        if (myGen !== generation) return;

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
          if (myGen !== generation) return;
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
      status.totalWei = totalSepoliaWei(status.totalsByCampaign);
      status.state = 'ok';
      status.reason = undefined;
      status.lastPolledAt = new Date().toISOString();
    } catch (err: any) {
      if (myGen !== generation) return;
      status.reachable = false;
      status.state = 'unreachable';
      status.reason = String(err?.shortMessage ?? err?.message ?? err).split('\n')[0];
    } finally {
      if (myGen === generation) busy = false;
    }
  }

  async function reconfigure(
    input: SepoliaConfigOverride
  ): Promise<{ ok: true; status: SepoliaStatus } | { ok: false; error: string }> {
    const nextRpcUrl = input.rpcUrl !== undefined ? String(input.rpcUrl).trim() : activeRpcUrl;
    const nextAddress = input.address !== undefined ? String(input.address).trim() : (status.address ?? '');
    let nextDeployBlock = input.deployBlock;

    // When a contract address is entered without an explicit deploy block, default to recent blocks
    // so we do not stall scanning millions of historical blocks from block 0.
    if (nextAddress !== '' && (nextDeployBlock === undefined || Number.isNaN(nextDeployBlock))) {
      try {
        const probe = new JsonRpcProvider(nextRpcUrl, SEPOLIA_CHAIN_ID, { staticNetwork: true });
        const latest = await probe.getBlockNumber();
        nextDeployBlock = Math.max(0, latest - 500);
      } catch {
        nextDeployBlock = status.latestBlock ? Math.max(0, status.latestBlock - 500) : 0;
      }
    }

    const override: SepoliaConfigOverride = {
      rpcUrl: nextRpcUrl,
      address: nextAddress,
      deployBlock: nextDeployBlock ?? 0
    };

    const applied = applyConfig(override);
    if (!applied.ok) return { ok: false, error: applied.reason };

    if (opts.configOverridePath) {
      try {
        fs.mkdirSync(path.dirname(opts.configOverridePath), { recursive: true });
        fs.writeFileSync(opts.configOverridePath, JSON.stringify(override, null, 2));
      } catch (err: any) {
        return { ok: false, error: `Failed to save Sepolia config: ${err?.message ?? err}` };
      }
    }

    await poll(generation);
    return { ok: true, status: { ...status } };
  }

  void poll();
  setInterval(() => void poll(), POLL_MS);
  return { status: () => status, reconfigure };
}
