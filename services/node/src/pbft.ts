// Module 3 (Farell Alvaro Theriono - 2310101007):
// Real Multi-Container P2P PBFT State Machine (Pre-Prepare -> Prepare -> Commit + View Change)
// & University/Journalist Watchdog Container Service.

import crypto from 'node:crypto';
import http from 'node:http';
import { Keypair, PublicKey } from '@solana/web3.js';
import {
  CommitSignature,
  LedgerBlock,
  LocalNodeLedger,
  computeBlockHash,
  verifyLedgerChain
} from './ledger.js';
import { ChainReliefSolanaBridge, loadKeypair } from './solanaClient.js';

export interface PeerConfig {
  index: number;
  id: string;
  orgName: string;
  sector: number;
  url: string;
  pubkey: string;
}

interface RoundState {
  roundId: string;
  view: number;
  candidate?: Omit<LedgerBlock, 'commits'>;
  prepares: Map<number, CommitSignature>;
  commits: Map<number, CommitSignature>;
  prepareBroadcasted: boolean;
  commitBroadcasted: boolean;
  finalized: boolean;
  waiters: Array<(block: LedgerBlock) => void>;
}

function ed25519PrivateKeyFromKeypair(kp: Keypair): crypto.KeyObject {
  const seed = Buffer.from(kp.secretKey.slice(0, 32));
  // PKCS#8 Ed25519 prefix (RFC 8410): 302e020100300506032b657004220420 + 32-byte seed
  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  return crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed]),
    format: 'der',
    type: 'pkcs8'
  });
}

function ed25519PublicKeyFromBase58(pubkeyBase58: string): crypto.KeyObject {
  const raw = new PublicKey(pubkeyBase58).toBuffer();
  // SPKI Ed25519 prefix: 302a300506032b6570032100 + 32-byte pubkey
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  return crypto.createPublicKey({
    key: Buffer.concat([spkiPrefix, raw]),
    format: 'der',
    type: 'spki'
  });
}

export function signDigestHex(kp: Keypair, message: string): string {
  const priv = ed25519PrivateKeyFromKeypair(kp);
  return crypto.sign(null, Buffer.from(message, 'utf8'), priv).toString('hex');
}

export function verifyDigestHex(pubkeyBase58: string, message: string, sigHex: string): boolean {
  try {
    const pub = ed25519PublicKeyFromBase58(pubkeyBase58);
    return crypto.verify(null, Buffer.from(message, 'utf8'), pub, Buffer.from(sigHex, 'hex'));
  } catch {
    return false;
  }
}

async function postJson(url: string, body: unknown, timeoutMs = 1500): Promise<{ ok: boolean; status: number; data: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, data: { error: err?.message ?? 'unreachable' } };
  } finally {
    clearTimeout(timer);
  }
}

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type'
  });
  res.end(JSON.stringify(payload));
}

export function startValidatorContainer(opts: {
  port: number;
  nodeIndex: number;
  nodeId: string;
  orgName: string;
  sector: number;
  dataDir: string;
  keysDir: string;
  solanaRpcUrl: string;
  gatewayEventUrl: string;
  peers: PeerConfig[];
}): void {
  const keypair = loadKeypair(opts.keysDir, opts.nodeId);
  const pubkey = keypair.publicKey.toBase58();
  const ledger = new LocalNodeLedger(opts.dataDir, opts.nodeId);
  let rpcUrl = opts.solanaRpcUrl;
  let solana: ChainReliefSolanaBridge | null = null;
  const getSolana = () => (solana ??= new ChainReliefSolanaBridge(rpcUrl, opts.keysDir));
  const startedAt = Date.now();

  let currentView = 0;
  let currentPhase: 'IDLE' | 'PRE-PREPARE' | 'PREPARE' | 'COMMIT' | 'VIEW-CHANGE' = 'IDLE';
  let faultMode: 'healthy' | 'byzantine' | 'offline' = 'healthy';
  const rounds = new Map<string, RoundState>();

  const emitBus = (kind: string, detail: Record<string, unknown>) => {
    if (!opts.gatewayEventUrl) return;
    fetch(opts.gatewayEventUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ts: new Date().toISOString(),
        sourceNodeId: opts.nodeId,
        sourceIndex: opts.nodeIndex,
        orgName: opts.orgName,
        kind,
        view: currentView,
        phase: currentPhase,
        ...detail
      })
    }).catch(() => {});
  };

  function getOrCreateRound(roundId: string, view: number): RoundState {
    let r = rounds.get(roundId);
    if (!r) {
      r = {
        roundId,
        view,
        prepares: new Map(),
        commits: new Map(),
        prepareBroadcasted: false,
        commitBroadcasted: false,
        finalized: false,
        waiters: []
      };
      rounds.set(roundId, r);
      if (rounds.size > 60) {
        const oldest = rounds.keys().next().value;
        if (oldest) rounds.delete(oldest);
      }
    }
    return r;
  }

  async function broadcastToPeers(endpoint: string, payload: unknown): Promise<void> {
    await Promise.allSettled(
      opts.peers.map((peer) => postJson(`${peer.url}${endpoint}`, payload, 1200))
    );
  }

  async function maybeAdvanceRound(r: RoundState): Promise<void> {
    if (!r.candidate) return;
    const blockHash = r.candidate.blockHash;

    // Transition PREPARE -> COMMIT once >= 5 valid PREPARE votes collected
    if (!r.commitBroadcasted && r.prepares.size >= 5) {
      r.commitBroadcasted = true;
      currentPhase = 'COMMIT';
      const digestToSign =
        faultMode === 'byzantine'
          ? `COMMIT:${r.roundId}:${r.view}:BYZANTINE_FORGED_${opts.nodeId}`
          : `COMMIT:${r.roundId}:${r.view}:${blockHash}`;
      const sigHex = signDigestHex(keypair, digestToSign);

      emitBus('PBFT_PACKET', {
        step: 'COMMIT',
        roundId: r.roundId,
        blockHash: blockHash.slice(0, 16),
        prepareQuorum: r.prepares.size,
        byzantine: faultMode === 'byzantine'
      });

      void broadcastToPeers('/pbft/commit', {
        roundId: r.roundId,
        view: r.view,
        blockHash,
        senderIndex: opts.nodeIndex,
        senderId: opts.nodeId,
        pubkey,
        signatureHex: sigHex
      });
    }

    // Finalize COMMIT once >= 5 valid COMMIT votes collected
    if (!r.finalized && r.commits.size >= 5) {
      r.finalized = true;
      const committedBlock: LedgerBlock = {
        ...r.candidate,
        commits: Array.from(r.commits.values()).sort((a, b) => a.nodeIndex - b.nodeIndex)
      };
      ledger.appendCommittedBlock(committedBlock);
      currentPhase = 'IDLE';

      emitBus('BLOCK_COMMITTED', {
        roundId: r.roundId,
        height: committedBlock.height,
        blockHash: committedBlock.blockHash.slice(0, 16),
        commitCount: committedBlock.commits.length
      });

      for (const w of r.waiters) w(committedBlock);
      r.waiters = [];
    }
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
    const url = new URL(req.url ?? '/', `http://localhost:${opts.port}`);

    // Admin endpoints remain reachable even when simulating node crash (`offline`)
    if (req.method === 'POST' && url.pathname === '/admin/mode') {
      const body = await readBody(req);
      if (['healthy', 'byzantine', 'offline'].includes(body.mode)) {
        faultMode = body.mode;
        emitBus('NODE_MODE_CHANGED', { mode: faultMode });
      }
      return sendJson(res, 200, { ok: true, nodeId: opts.nodeId, mode: faultMode });
    }

    if (req.method === 'POST' && url.pathname === '/admin/set-rpc') {
      const body = await readBody(req);
      if (body.rpcUrl) {
        rpcUrl = String(body.rpcUrl);
        if (solana) solana.setRpcUrl(rpcUrl);
      }
      return sendJson(res, 200, { ok: true, rpcUrl });
    }

    if (req.method === 'POST' && url.pathname === '/admin/tamper') {
      const corrupted = ledger.simulateAdminTamper();
      emitBus('LEDGER_TAMPER_INJECTED', { height: corrupted.height });
      return sendJson(res, 200, { ok: true, corruptedHeight: corrupted.height });
    }

    if (req.method === 'POST' && url.pathname === '/admin/repair') {
      const body = await readBody(req);
      const ok = Array.isArray(body.blocks) && ledger.replaceWithVerifiedChain(body.blocks);
      if (ok) emitBus('LEDGER_REPAIRED_FROM_QUORUM', { height: ledger.getTip().height });
      return sendJson(res, ok ? 200 : 400, { ok, height: ledger.getTip().height });
    }

    // If simulated offline, refuse consensus & status traffic like a downed node
    if (faultMode === 'offline') {
      return sendJson(res, 503, { error: 'NODE_OFFLINE_SIMULATED', nodeId: opts.nodeId });
    }

    if (req.method === 'GET' && url.pathname === '/status') {
      const blocks = ledger.getBlocks();
      const integrity = verifyLedgerChain(blocks);
      return sendJson(res, 200, {
        nodeId: opts.nodeId,
        nodeIndex: opts.nodeIndex,
        orgName: opts.orgName,
        sector: opts.sector,
        pubkey,
        view: currentView,
        leaderIndex: currentView % 7,
        isLeader: currentView % 7 === opts.nodeIndex,
        phase: currentPhase,
        mode: faultMode,
        blockHeight: ledger.getTip().height,
        tipHash: ledger.getTip().blockHash,
        ledgerValid: integrity.valid,
        corruptedHeight: integrity.corruptedHeight,
        integrityReason: integrity.reason,
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000)
      });
    }

    if (req.method === 'GET' && url.pathname === '/ledger') {
      const blocks = ledger.getBlocks();
      return sendJson(res, 200, {
        nodeId: opts.nodeId,
        nodeIndex: opts.nodeIndex,
        orgName: opts.orgName,
        blocks,
        integrity: verifyLedgerChain(blocks)
      });
    }

    // Primary entrypoint: Propose a new PBFT round
    if (req.method === 'POST' && url.pathname === '/pbft/propose') {
      const body = await readBody(req);
      if (currentView % 7 !== opts.nodeIndex) {
        return sendJson(res, 409, {
          error: 'NOT_CURRENT_LEADER',
          currentView,
          expectedLeader: currentView % 7
        });
      }

      const roundId = String(body.roundId || crypto.randomUUID());
      const tip = ledger.getTip();
      const base = {
        height: tip.height + 1,
        timestamp: new Date().toISOString(),
        view: currentView,
        leaderId: opts.nodeId,
        txType: String(body.txType || 'CONSORTIUM_TX'),
        payload: (body.payload ?? {}) as Record<string, unknown>,
        prevHash: tip.blockHash
      };
      const honestHash = computeBlockHash(base);
      const broadcastHash =
        faultMode === 'byzantine' ? crypto.createHash('sha256').update('FORGED_' + honestHash).digest('hex') : honestHash;
      const candidate: Omit<LedgerBlock, 'commits'> = { ...base, blockHash: broadcastHash };
      const leaderSig = signDigestHex(keypair, `PRE-PREPARE:${roundId}:${currentView}:${broadcastHash}`);

      currentPhase = 'PRE-PREPARE';
      emitBus('PBFT_PACKET', {
        step: 'PRE-PREPARE',
        roundId,
        txType: base.txType,
        height: base.height,
        blockHash: broadcastHash.slice(0, 16),
        byzantine: faultMode === 'byzantine'
      });

      const r = getOrCreateRound(roundId, currentView);
      const waitPromise = new Promise<LedgerBlock>((resolve, reject) => {
        const timeout = setTimeout(() => {
          currentPhase = 'IDLE';
          reject(new Error('PBFT_QUORUM_TIMEOUT'));
        }, 3500);
        r.waiters.push((blk) => {
          clearTimeout(timeout);
          resolve(blk);
        });
      });

      void broadcastToPeers('/pbft/pre-prepare', {
        roundId,
        view: currentView,
        candidate,
        leaderIndex: opts.nodeIndex,
        leaderPubkey: pubkey,
        leaderSig
      });

      try {
        const committed = await waitPromise;
        return sendJson(res, 200, { ok: true, block: committed });
      } catch (err: any) {
        return sendJson(res, 422, { ok: false, error: err?.message ?? 'QUORUM_FAILED' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/pbft/pre-prepare') {
      const body = await readBody(req);
      const { roundId, view, candidate, leaderIndex, leaderPubkey, leaderSig } = body;
      if (view < currentView || leaderIndex !== view % 7) {
        return sendJson(res, 400, { error: 'INVALID_VIEW_OR_LEADER' });
      }
      currentView = view;

      // Verify candidate SHA-256 & Leader Ed25519 signature
      const expectedHash = computeBlockHash(candidate);
      const sigOk = verifyDigestHex(
        leaderPubkey,
        `PRE-PREPARE:${roundId}:${view}:${candidate.blockHash}`,
        leaderSig
      );
      if (expectedHash !== candidate.blockHash || !sigOk) {
        emitBus('BYZANTINE_REJECTED', {
          step: 'PRE-PREPARE',
          roundId,
          accusedNodeIndex: leaderIndex,
          reason: 'Leader sent tampered blockHash or invalid signature'
        });
        return sendJson(res, 400, { error: 'BYZANTINE_PROPOSAL_REJECTED' });
      }

      const r = getOrCreateRound(roundId, view);
      r.candidate = candidate;

      if (!r.prepareBroadcasted) {
        r.prepareBroadcasted = true;
        currentPhase = 'PREPARE';
        const prepDigest =
          faultMode === 'byzantine'
            ? `PREPARE:${roundId}:${view}:BYZANTINE_BAD_${opts.nodeId}`
            : `PREPARE:${roundId}:${view}:${candidate.blockHash}`;
        const sigHex = signDigestHex(keypair, prepDigest);

        emitBus('PBFT_PACKET', {
          step: 'PREPARE',
          roundId,
          blockHash: candidate.blockHash.slice(0, 16),
          byzantine: faultMode === 'byzantine'
        });

        void broadcastToPeers('/pbft/prepare', {
          roundId,
          view,
          blockHash: candidate.blockHash,
          senderIndex: opts.nodeIndex,
          senderId: opts.nodeId,
          pubkey,
          signatureHex: sigHex
        });
      }
      await maybeAdvanceRound(r);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/pbft/prepare') {
      const body = await readBody(req);
      const { roundId, view, blockHash, senderIndex, senderId, pubkey: senderPubkey, signatureHex } = body;
      const peer = opts.peers.find((p) => p.index === senderIndex);
      if (!peer || peer.pubkey !== senderPubkey) {
        return sendJson(res, 400, { error: 'UNKNOWN_VALIDATOR' });
      }
      const valid = verifyDigestHex(senderPubkey, `PREPARE:${roundId}:${view}:${blockHash}`, signatureHex);
      if (!valid) {
        emitBus('BYZANTINE_REJECTED', {
          step: 'PREPARE',
          roundId,
          accusedNode: senderId,
          reason: 'Forged PREPARE signature/digest rejected'
        });
        return sendJson(res, 400, { error: 'INVALID_PREPARE_SIGNATURE' });
      }
      const r = getOrCreateRound(roundId, view);
      r.prepares.set(senderIndex, { nodeIndex: senderIndex, nodeId: senderId, pubkey: senderPubkey, signatureHex });
      await maybeAdvanceRound(r);
      return sendJson(res, 200, { ok: true, prepares: r.prepares.size });
    }

    if (req.method === 'POST' && url.pathname === '/pbft/commit') {
      const body = await readBody(req);
      const { roundId, view, blockHash, senderIndex, senderId, pubkey: senderPubkey, signatureHex } = body;
      const peer = opts.peers.find((p) => p.index === senderIndex);
      if (!peer || peer.pubkey !== senderPubkey) {
        return sendJson(res, 400, { error: 'UNKNOWN_VALIDATOR' });
      }
      const valid = verifyDigestHex(senderPubkey, `COMMIT:${roundId}:${view}:${blockHash}`, signatureHex);
      if (!valid) {
        emitBus('BYZANTINE_REJECTED', {
          step: 'COMMIT',
          roundId,
          accusedNode: senderId,
          reason: 'Forged COMMIT signature/digest rejected'
        });
        return sendJson(res, 400, { error: 'INVALID_COMMIT_SIGNATURE' });
      }
      const r = getOrCreateRound(roundId, view);
      r.commits.set(senderIndex, { nodeIndex: senderIndex, nodeId: senderId, pubkey: senderPubkey, signatureHex });
      await maybeAdvanceRound(r);
      return sendJson(res, 200, { ok: true, commits: r.commits.size });
    }

    if (req.method === 'POST' && url.pathname === '/pbft/view-change') {
      const body = await readBody(req);
      const nextView = Number(body.newView ?? currentView + 1);
      if (nextView > currentView) {
        currentView = nextView;
        currentPhase = 'VIEW-CHANGE';
        emitBus('VIEW_CHANGE', {
          newView: currentView,
          newLeaderIndex: currentView % 7,
          reason: body.reason ?? 'Leader timeout or Byzantine fault'
        });
        setTimeout(() => {
          if (currentPhase === 'VIEW-CHANGE') currentPhase = 'IDLE';
        }, 500);
      }
      return sendJson(res, 200, { ok: true, view: currentView, leaderIndex: currentView % 7 });
    }

    if (req.method === 'POST' && url.pathname === '/pbft/attach-solana') {
      const body = await readBody(req);
      if (body.blockHash && body.solanaSignature) {
        ledger.attachSolanaSignature(String(body.blockHash), String(body.solanaSignature));
      }
      return sendJson(res, 200, { ok: true });
    }

    // Isolated Per-Container Solana Smart Contract Signer!
    if (req.method === 'POST' && url.pathname === '/solana/approve-proposal') {
      if (faultMode === 'byzantine') {
        return sendJson(res, 403, { ok: false, error: 'BYZANTINE_NODE_REFUSED_HONEST_VOTE' });
      }
      const body = await readBody(req);
      try {
        const metric = await getSolana().approveProposalByValidator(
          keypair,
          Number(body.campaignId),
          Number(body.proposalId),
          new PublicKey(String(body.vendorPubkey))
        );
        emitBus('SOLANA_VOTE_SIGNED', {
          proposalId: body.proposalId,
          signature: metric.signature,
          latencyMs: metric.latencyMs
        });
        return sendJson(res, 200, { ok: true, metric });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'SOLANA_APPROVE_FAILED' });
      }
    }

    // Proposal freeze vote, signed with this container's own auditor key.
    if (req.method === 'POST' && url.pathname === '/solana/flag-dispute') {
      if (faultMode === 'byzantine') {
        return sendJson(res, 403, { ok: false, error: 'BYZANTINE_NODE_REFUSED_HONEST_VOTE' });
      }
      const body = await readBody(req);
      try {
        const metric = await getSolana().flagDispute(
          keypair,
          Number(body.campaignId),
          Number(body.proposalId),
          String(body.reason || `Anomali terdeteksi oleh ${opts.orgName}`)
        );
        emitBus('SOLANA_VOTE_SIGNED', {
          proposalId: body.proposalId,
          signature: metric.signature,
          latencyMs: metric.latencyMs
        });
        return sendJson(res, 200, { ok: true, metric });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'SOLANA_FLAG_DISPUTE_FAILED' });
      }
    }

    // Campaign close vote, signed with this container's own validator key.
    if (req.method === 'POST' && url.pathname === '/solana/approve-close') {
      if (faultMode === 'byzantine') {
        return sendJson(res, 403, { ok: false, error: 'BYZANTINE_NODE_REFUSED_HONEST_VOTE' });
      }
      const body = await readBody(req);
      try {
        const metric = await getSolana().approveCampaignClose(
          keypair,
          Number(body.campaignId),
          Number(body.destinationCampaignId)
        );
        emitBus('SOLANA_VOTE_SIGNED', {
          campaignId: body.campaignId,
          signature: metric.signature,
          latencyMs: metric.latencyMs
        });
        return sendJson(res, 200, { ok: true, metric });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'SOLANA_APPROVE_CLOSE_FAILED' });
      }
    }

    return sendJson(res, 404, { error: 'NOT_FOUND' });
  });

  server.listen(opts.port, '0.0.0.0', () => {
    console.log(`[VALIDATOR ${opts.nodeId}] (${opts.orgName}) listening on :${opts.port} | pubkey=${pubkey}`);
  });
}

export function startWatchdogContainer(opts: {
  port: number;
  nodeId: string;
  dataDir: string;
  gatewayEventUrl: string;
  peers: PeerConfig[];
}): void {
  const replicaLedger = new LocalNodeLedger(opts.dataDir, opts.nodeId);
  const startedAt = Date.now();

  let latestAudit: {
    checkedAt: string;
    quorumTipHash: string;
    quorumHeight: number;
    onlineCount: number;
    tamperedNodes: string[];
    outOfSyncNodes: string[];
    nodeReports: Array<{
      nodeId: string;
      orgName: string;
      reachable: boolean;
      height: number;
      tipHash: string;
      chainValid: boolean;
      matchesQuorum: boolean;
      status: 'VERIFIED' | 'TAMPERED' | 'OUT_OF_SYNC' | 'OFFLINE';
      reason?: string;
    }>;
  } = {
    checkedAt: new Date().toISOString(),
    quorumTipHash: replicaLedger.getTip().blockHash,
    quorumHeight: replicaLedger.getTip().height,
    onlineCount: 0,
    tamperedNodes: [],
    outOfSyncNodes: [],
    nodeReports: []
  };

  let lastAlertKey = '';

  async function runWatchdogCycle(): Promise<void> {
    const responses = await Promise.all(
      opts.peers.map(async (peer) => {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 900);
        try {
          const res = await fetch(`${peer.url}/ledger`, { signal: ctrl.signal });
          if (!res.ok) return { peer, ok: false, blocks: [] as LedgerBlock[] };
          const json = (await res.json()) as { blocks: LedgerBlock[] };
          return { peer, ok: true, blocks: json.blocks ?? [] };
        } catch {
          return { peer, ok: false, blocks: [] as LedgerBlock[] };
        } finally {
          clearTimeout(t);
        }
      })
    );

    // Find highest valid chain supported by honest nodes
    let bestChain: LedgerBlock[] = replicaLedger.getBlocks();
    const tipVotes = new Map<string, { count: number; blocks: LedgerBlock[] }>();

    const prelim = responses.map(({ peer, ok, blocks }) => {
      if (!ok) return { peer, ok: false, check: { valid: false, corruptedHeight: null, tipHash: '', reason: 'Container unreachable / offline' }, blocks };
      const check = verifyLedgerChain(blocks);
      if (check.valid) {
        const entry = tipVotes.get(check.tipHash) ?? { count: 0, blocks };
        entry.count += 1;
        tipVotes.set(check.tipHash, entry);
      }
      return { peer, ok: true, check, blocks };
    });

    for (const { count, blocks } of tipVotes.values()) {
      if (blocks.length >= bestChain.length && (count >= 1 || blocks.length > bestChain.length)) {
        bestChain = blocks;
      }
    }
    if (bestChain.length > replicaLedger.getBlocks().length) {
      replicaLedger.replaceWithVerifiedChain(bestChain);
    }

    const quorumTip = replicaLedger.getTip();
    const tamperedNodes: string[] = [];
    const outOfSyncNodes: string[] = [];
    let onlineCount = 0;

    const nodeReports = prelim.map(({ peer, ok, check, blocks }) => {
      if (!ok) {
        return {
          nodeId: peer.id,
          orgName: peer.orgName,
          reachable: false,
          height: 0,
          tipHash: '',
          chainValid: false,
          matchesQuorum: false,
          status: 'OFFLINE' as const,
          reason: 'Container offline / unreachable'
        };
      }
      onlineCount++;
      const height = blocks.length ? blocks[blocks.length - 1].height : 0;
      if (!check.valid) {
        tamperedNodes.push(peer.id);
        return {
          nodeId: peer.id,
          orgName: peer.orgName,
          reachable: true,
          height,
          tipHash: check.tipHash,
          chainValid: false,
          matchesQuorum: false,
          status: 'TAMPERED' as const,
          reason: check.reason
        };
      }
      const matchesQuorum = check.tipHash === quorumTip.blockHash && height === quorumTip.height;
      if (!matchesQuorum) outOfSyncNodes.push(peer.id);
      return {
        nodeId: peer.id,
        orgName: peer.orgName,
        reachable: true,
        height,
        tipHash: check.tipHash,
        chainValid: true,
        matchesQuorum,
        status: matchesQuorum ? ('VERIFIED' as const) : ('OUT_OF_SYNC' as const),
        reason: matchesQuorum ? undefined : `Height ${height} vs quorum ${quorumTip.height}`
      };
    });

    latestAudit = {
      checkedAt: new Date().toISOString(),
      quorumTipHash: quorumTip.blockHash,
      quorumHeight: quorumTip.height,
      onlineCount,
      tamperedNodes,
      outOfSyncNodes,
      nodeReports
    };

    const alertKey = tamperedNodes.join(',');
    if (alertKey && alertKey !== lastAlertKey && opts.gatewayEventUrl) {
      lastAlertKey = alertKey;
      fetch(opts.gatewayEventUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ts: new Date().toISOString(),
          sourceNodeId: opts.nodeId,
          orgName: 'Watchdog Universitas & Jurnalis',
          kind: 'WATCHDOG_TAMPER_ALERT',
          tamperedNodes
        })
      }).catch(() => {});
    } else if (!alertKey) {
      lastAlertKey = '';
    }
  }

  setInterval(() => {
    void runWatchdogCycle();
  }, 1000);
  void runWatchdogCycle();

  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
    const url = new URL(req.url ?? '/', `http://localhost:${opts.port}`);
    if (url.pathname === '/audit' || url.pathname === '/status') {
      return sendJson(res, 200, {
        nodeId: opts.nodeId,
        role: 'watchdog',
        orgName: 'Universitas & Jurnalis (Public Watchdog)',
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        replicaBlocks: replicaLedger.getBlocks(),
        audit: latestAudit
      });
    }
    return sendJson(res, 404, { error: 'NOT_FOUND' });
  });

  server.listen(opts.port, '0.0.0.0', () => {
    console.log(`[WATCHDOG ${opts.nodeId}] listening on :${opts.port}`);
  });
}
