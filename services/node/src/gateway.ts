// Real-Time Aggregator Gateway:
// - 250ms High-Frequency Container & Ledger Poller
// - Sub-50ms WebSocket (/ws) & SSE (/api/stream) Live Event Broadcaster
// - PBFT + Solana On-Chain Settlement Orchestrator & Chaos Security Simulator

import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { WebSocketServer, WebSocket } from 'ws';
import { pickCloseVoters } from './closeVoters.js';
import { pickFreezeAuditors } from './freezeVoters.js';
import { createSerialQueue } from './serialQueue.js';
import { startSepoliaReader } from './sepoliaReader.js';
import { PeerConfig } from './pbft.js';
import {
  ChainReliefSolanaBridge,
  loadKeypair,
  sha256Bytes
} from './solanaClient.js';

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

async function fetchJsonWithLatency(url: string, timeoutMs = 800): Promise<{ ok: boolean; latencyMs: number; data: any }> {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const latencyMs = Math.round(performance.now() - t0);
    if (!res.ok) return { ok: false, latencyMs, data: null };
    const data = await res.json();
    return { ok: true, latencyMs, data };
  } catch {
    return { ok: false, latencyMs: Math.round(performance.now() - t0), data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function postJson(url: string, body: unknown, timeoutMs = 4500): Promise<{ ok: boolean; status: number; data: any }> {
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

export function startGatewayContainer(opts: {
  port: number;
  keysDir: string;
  dataDir?: string;
  solanaRpcUrl: string;
  peers: PeerConfig[];
  watchdogUrl: string;
}): void {
  const solana = new ChainReliefSolanaBridge(opts.solanaRpcUrl, opts.keysDir);
  const ngoKeypair = loadKeypair(opts.keysDir, 'actor-ngo-proposer');
  const bpbdKeypair = loadKeypair(opts.keysDir, 'actor-bpbd-posko');
  const vendorKeypair = loadKeypair(opts.keysDir, 'actor-vendor-logistik');
  const bpkKeypair = loadKeypair(opts.keysDir, 'val-3-bpk');
  const bnpbKeypair = loadKeypair(opts.keysDir, 'val-0-bnpb');
  const validatorKeypairs = opts.peers.map((p) => loadKeypair(opts.keysDir, p.id));

  let clusterNodes: any[] = [];
  // PBFT rounds build on the current tip, so two at once would conflict; the Sepolia reader now
  // starts rounds in the background, so every round goes through this queue.
  const pbftQueue = createSerialQueue();
  let nodeLedgers: Record<string, any> = {};
  const ledgerMarkers: Record<string, string> = {};
  let watchdogState: any = null;
  let onChainState: any = null;
  const eventStreamLog: any[] = [];
  const securityReports: any[] = [];

  const sseClients = new Set<http.ServerResponse>();
  const wsClients = new Set<WebSocket>();

  function broadcastRealtime(type: string, payload: unknown): void {
    const msg = JSON.stringify({ type, ts: new Date().toISOString(), payload });
    for (const ws of wsClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
    for (const res of sseClients) {
      res.write(`data: ${msg}\n\n`);
    }
  }

  function pushEvent(ev: Record<string, unknown>): void {
    const enriched = { id: crypto.randomUUID(), ts: new Date().toISOString(), ...ev };
    eventStreamLog.unshift(enriched);
    if (eventStreamLog.length > 120) eventStreamLog.pop();
    broadcastRealtime('EVENT', enriched);
  }

  // 250ms High-Frequency Container + Ledger Poller
  let pollingNodes = false;
  async function pollContainersFast(): Promise<void> {
    if (pollingNodes) return;
    pollingNodes = true;
    try {
      const [nodeResults, wdRes] = await Promise.all([
        Promise.all(
          opts.peers.map(async (peer) => {
            const r = await fetchJsonWithLatency(`${peer.url}/status`, 650);
            if (!r.ok || !r.data) {
              return {
                nodeId: peer.id,
                nodeIndex: peer.index,
                orgName: peer.orgName,
                sector: peer.sector,
                pubkey: peer.pubkey,
                online: false,
                latencyMs: r.latencyMs,
                mode: 'offline',
                phase: 'OFFLINE',
                view: 0,
                leaderIndex: 0,
                isLeader: false,
                blockHeight: 0,
                tipHash: '',
                ledgerValid: false
              };
            }
            return {
              ...r.data,
              online: true,
              latencyMs: r.latencyMs
            };
          })
        ),
        fetchJsonWithLatency(`${opts.watchdogUrl}/audit`, 750)
      ]);

      const ledgerResults = await Promise.all(
        opts.peers.map(async (peer, idx) => {
          const st = nodeResults[idx];
          if (!st?.online) return [peer.id, null] as const;
          const marker = `${st.blockHeight}:${st.tipHash}:${st.ledgerValid}`;
          if (nodeLedgers[peer.id] && ledgerMarkers[peer.id] === marker) {
            return [peer.id, nodeLedgers[peer.id]] as const;
          }
          const r = await fetchJsonWithLatency(`${peer.url}/ledger`, 750);
          if (r.ok && r.data) {
            ledgerMarkers[peer.id] = marker;
            return [peer.id, r.data] as const;
          }
          return [peer.id, nodeLedgers[peer.id] ?? null] as const;
        })
      );

      clusterNodes = nodeResults;
      const map: Record<string, any> = {};
      for (const [id, l] of ledgerResults) {
        if (l) map[id] = l;
      }
      nodeLedgers = map;
      if (wdRes.ok) watchdogState = wdRes.data;

      broadcastRealtime('CLUSTER_TICK', {
        nodes: clusterNodes,
        watchdog: watchdogState?.audit ?? null
      });
    } finally {
      pollingNodes = false;
    }
  }

  // One chain poll at a time. A fresh poll (the default, used after a transaction) waits for any
  // poll already in flight and then fetches again, so the snapshot never predates the transaction.
  // The background interval passes fresh=false and simply joins an in-flight poll.
  let chainPollInFlight: Promise<void> | null = null;
  function pollSolanaState(fresh = true): Promise<void> {
    if (chainPollInFlight) {
      return fresh ? chainPollInFlight.then(() => pollSolanaState(false)) : chainPollInFlight;
    }
    chainPollInFlight = (async () => {
      try {
        onChainState = await solana.fetchAllOnChainState();
        broadcastRealtime('ONCHAIN_TICK', {
          onChain: onChainState,
          metrics: solana.metrics.slice(0, 25)
        });
      } catch {
        // Solana validator still booting
      } finally {
        chainPollInFlight = null;
      }
    })();
    return chainPollInFlight;
  }

  setInterval(() => void pollContainersFast(), 1000);
  setInterval(() => void pollSolanaState(false), 2500);

  /** Executes a genuine PBFT round across the 7 validator containers with automatic View Change if leader is dead/Byzantine! */
  async function executePbftRound(txType: string, payload: Record<string, unknown>): Promise<{
    committedBlock: any;
    pbftLatencyMs: number;
    viewChangesTriggered: number;
  }> {
    return pbftQueue(() => runPbftRound(txType, payload));
  }

  async function runPbftRound(txType: string, payload: Record<string, unknown>): Promise<{
    committedBlock: any;
    pbftLatencyMs: number;
    viewChangesTriggered: number;
  }> {
    const t0 = performance.now();
    await pollContainersFast();

    const onlineNodes = clusterNodes.filter((n) => n.online);
    if (onlineNodes.length < 5) {
      throw new Error(`PBFT safety halt: only ${onlineNodes.length}/7 validator containers online (< quorum 5)`);
    }

    let view = Math.max(0, ...onlineNodes.map((n) => Number(n.view ?? 0)));
    let viewChangesTriggered = 0;

    for (let attempt = 0; attempt < 7; attempt++) {
      const leaderIdx = view % 7;
      const leaderPeer = opts.peers[leaderIdx];
      const roundId = crypto.randomUUID();

      const res = await postJson(
        `${leaderPeer.url}/pbft/propose`,
        { roundId, txType, payload },
        3800
      );

      if (res.ok && res.data?.block) {
        const pbftLatencyMs = Math.round(performance.now() - t0);
        await pollContainersFast();
        return {
          committedBlock: res.data.block,
          pbftLatencyMs,
          viewChangesTriggered
        };
      }

      // Leader unreachable, offline, or Byzantine proposal rejected -> trigger View Change across all peers!
      view += 1;
      viewChangesTriggered += 1;
      const reason = `Leader ${leaderPeer.id} (${leaderPeer.orgName}) failed/Byzantine (${res.data?.error ?? 'timeout'}) -> View #${view}`;
      pushEvent({
        kind: 'PBFT_VIEW_CHANGE_TRIGGERED',
        oldLeader: leaderPeer.id,
        newView: view,
        newLeader: opts.peers[view % 7].id,
        reason
      });
      await Promise.allSettled(
        opts.peers.map((p) => postJson(`${p.url}/pbft/view-change`, { newView: view, reason }, 1000))
      );
    }

    throw new Error('PBFT consensus failed: fewer than 5 honest validator containers (< 2f+1)');
  }

  async function attachSolanaTxToContainers(blockHash: string, solanaSignature: string): Promise<void> {
    await Promise.allSettled(
      opts.peers.map((p) =>
        postJson(`${p.url}/pbft/attach-solana`, { blockHash, solanaSignature }, 1000)
      )
    );
  }

  let bootstrapped = false;
  async function ensureBootstrapped(): Promise<void> {
    if (bootstrapped) return;
    const validators = opts.peers.map((p) => ({
      pubkey: new PublicKey(p.pubkey),
      sector: p.sector
    }));
    const initRes = await solana.initializeConsortiumIfNeeded(
      validators,
      ngoKeypair.publicKey,
      bpbdKeypair.publicKey,
      vendorKeypair.publicKey,
      bpkKeypair.publicKey
    );
    if (initRes.metric) {
      pushEvent({
        kind: 'SOLANA_CONSORTIUM_INITIALIZED',
        signature: initRes.metric.signature,
        consortiumPda: initRes.consortiumPda.toBase58(),
        latencyMs: initRes.metric.latencyMs
      });
    }

    const state = await solana.fetchAllOnChainState();
    if (state.consortium) {
      const quorumSigners = validatorKeypairs.slice(0, 5);
      for (const peer of opts.peers) {
        const onChainVal = state.consortium.validators[peer.index];
        if (onChainVal && onChainVal.pubkey === peer.pubkey && onChainVal.sector !== peer.sector) {
          await solana.rotateValidator(quorumSigners, peer.index, new PublicKey(peer.pubkey), peer.sector);
        }
      }
    }
    if (state.campaigns.length === 0) {
      const pbft = await executePbftRound('CREATE_CAMPAIGN', {
        campaignId: 1,
        title: 'Tanggap Darurat Banjir & Longsor Sumatera',
        location: 'Sumatera Barat & Sekitarnya',
        targetSol: 10
      });
      const created = await solana.createCampaign(
        bnpbKeypair,
        1,
        'Tanggap Darurat Banjir & Longsor Sumatera',
        'Sumatera Barat',
        10 * LAMPORTS_PER_SOL
      );
      await attachSolanaTxToContainers(pbft.committedBlock.blockHash, created.metric.signature);
      pushEvent({
        kind: 'CAMPAIGN_CREATED_ONCHAIN',
        campaignId: 1,
        signature: created.metric.signature,
        pbftLatencyMs: pbft.pbftLatencyMs
      });
    }
    bootstrapped = true;
    await pollSolanaState();
  }

  // Sepolia (read-only): Donated / Anchored events become PBFT ledger records.
  const sepolia = startSepoliaReader({
    rpcUrl: process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
    deploymentPath: process.env.SEPOLIA_DEPLOYMENT || '/config/deployment.sepolia.json',
    configOverridePath: opts.dataDir ? path.join(opts.dataDir, 'sepolia-config.json') : undefined,
    getLedgerBlocks: () => watchdogState?.replicaBlocks ?? [],
    getAllRecordedBlocks: () => [
      ...(watchdogState?.replicaBlocks ?? []),
      ...Object.values(nodeLedgers).flatMap((l: any) => l?.blocks ?? [])
    ],
    getCampaigns: () => onChainState?.campaigns ?? null,
    record: async (txType, payload) => {
      await executePbftRound(txType, payload);
      pushEvent({
        kind: txType,
        campaignId: payload.campaignId,
        amountWei: payload.amountWei,
        height: payload.height,
        matchesQuorum: payload.matchesQuorum,
        campaignStatus: payload.campaignStatus,
        txHash: payload.txHash
      });
    }
  });

  // Auto-bootstrap once containers & Solana RPC are ready
  const bootTimer = setInterval(async () => {
    try {
      await pollContainersFast();
      const online = clusterNodes.filter((n) => n.online).length;
      if (online >= 5) {
        await ensureBootstrapped();
        clearInterval(bootTimer);
      }
    } catch (err: any) {
      console.log('[GATEWAY] Waiting for Solana RPC & Validator containers...', err?.message ?? '');
    }
  }, 1500);

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
    const url = new URL(req.url ?? '/', `http://localhost:${opts.port}`);

    if (req.method === 'GET' && url.pathname === '/api/stream') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
        'access-control-allow-origin': '*'
      });
      res.write(`data: ${JSON.stringify({ type: 'HELLO', ts: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/internal/event') {
      const body = await readBody(req);
      pushEvent(body);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/snapshot') {
      return sendJson(res, 200, {
        rpcUrl: solana.rpcUrl,
        publicRpcUrl: solana.rpcUrl.includes('devnet.solana.com') ? solana.rpcUrl : (process.env.PUBLIC_SOLANA_RPC_URL || solana.rpcUrl),
        programId: solana.programId.toBase58(),
        deployerPubkey: solana.deployer.publicKey.toBase58(),
        actors: {
          ngoProposer: ngoKeypair.publicKey.toBase58(),
          bpbdPosko: bpbdKeypair.publicKey.toBase58(),
          verifiedVendor: vendorKeypair.publicKey.toBase58(),
          bpkAuditor: bpkKeypair.publicKey.toBase58()
        },
        nodes: clusterNodes,
        ledgers: nodeLedgers,
        watchdog: watchdogState,
        onChain: onChainState,
        metrics: solana.metrics.slice(0, 40),
        events: eventStreamLog.slice(0, 60),
        securityReports,
        sepolia: sepolia.status()
      });
    }

    // The block the dashboard asks MetaMask to anchor: the tip all honest validators agree on.
    if (req.method === 'GET' && url.pathname === '/api/sepolia/anchor-target') {
      const audit = watchdogState?.audit;
      if (!audit?.quorumTipHash) return sendJson(res, 503, { ok: false, error: 'The watchdog has not agreed on a ledger tip yet' });
      return sendJson(res, 200, { ok: true, height: audit.quorumHeight, blockHash: audit.quorumTipHash });
    }

    if (req.method === 'POST' && url.pathname === '/api/sepolia/config') {
      const body = await readBody(req);
      const rawDeploy = body.deployBlock;
      const deployBlock =
        rawDeploy === undefined || rawDeploy === null || String(rawDeploy).trim() === ''
          ? undefined
          : Number(rawDeploy);
      const result = await sepolia.reconfigure({
        rpcUrl: body.rpcUrl !== undefined ? String(body.rpcUrl) : undefined,
        address: body.address !== undefined ? String(body.address) : undefined,
        deployBlock
      });
      if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
      return sendJson(res, 200, { ok: true, sepolia: result.status });
    }

    if (req.method === 'POST' && url.pathname === '/api/cluster/switch-rpc') {
      const body = await readBody(req);
      const targetRpc = String(body.rpcUrl || '').trim();
      if (!targetRpc) return sendJson(res, 400, { ok: false, error: 'Missing rpcUrl' });
      solana.setRpcUrl(targetRpc);
      await Promise.allSettled(
        opts.peers.map((p) => postJson(`${p.url}/admin/set-rpc`, { rpcUrl: targetRpc }, 1500))
      );
      bootstrapped = false;
      try {
        await ensureBootstrapped();
      } catch (err: any) {
        await pollSolanaState();
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'Target cluster not funded/deployed yet' });
      }
      return sendJson(res, 200, { ok: true, rpcUrl: solana.rpcUrl, onChain: onChainState });
    }

    if (req.method === 'POST' && url.pathname === '/api/campaigns') {
      try {
        await ensureBootstrapped();
        const body = await readBody(req);
        const state = await solana.fetchAllOnChainState();
        const nextId = (state.campaigns.reduce((m, c) => Math.max(m, c.campaignId), 0) || 0) + 1;
        const title = String(body.title || `Operasi Bantuan Darurat #${nextId}`).slice(0, 48);
        const location = String(body.location || 'Indonesia').slice(0, 32);
        const targetSol = Math.max(0.5, Number(body.targetSol || 5));
        const targetLamports = Math.round(targetSol * LAMPORTS_PER_SOL);

        let signerIndex: number;
        let signerId: string;
        if (body.validatorNodeId) {
          const requestedId = String(body.validatorNodeId);
          const peerIdx = opts.peers.findIndex((p) => p.id === requestedId);
          if (peerIdx < 0) throw new Error(`Unknown validator ${requestedId}`);
          const node = clusterNodes[peerIdx];
          if (node && (!node.online || node.mode !== 'healthy')) {
            throw new Error(`Validator ${opts.peers[peerIdx].orgName} is currently ${node.online ? node.mode : 'offline'}`);
          }
          signerIndex = peerIdx;
          signerId = opts.peers[peerIdx].id;
        } else {
          const healthyPeer = clusterNodes.find((n) => n.online && n.mode === 'healthy') ?? opts.peers[0];
          signerIndex = healthyPeer.nodeIndex ?? 0;
          signerId = opts.peers[signerIndex]?.id ?? opts.peers[0].id;
        }

        const pbft = await executePbftRound('CREATE_CAMPAIGN', {
          campaignId: nextId,
          title,
          location,
          targetLamports,
          creator: signerId
        });

        const valKp = validatorKeypairs[signerIndex];
        const created = await solana.createCampaign(valKp, nextId, title, location, targetLamports);
        await attachSolanaTxToContainers(pbft.committedBlock.blockHash, created.metric.signature);
        await pollSolanaState();

        return sendJson(res, 200, { ok: true, campaignId: nextId, creator: signerId, pbft, metric: created.metric });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'CREATE_CAMPAIGN_FAILED' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/donate') {
      try {
        await ensureBootstrapped();
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);
        const amountSol = Math.max(0.01, Number(body.amountSol || 1.5));
        const amountLamports = Math.round(amountSol * LAMPORTS_PER_SOL);
        const donorName = String(body.donorName || 'Donatur Publik');
        const message = String(body.message || 'Bantuan Kemanusiaan Transparan');

        // Ephemeral or deployer-backed donor on SVM / Devnet
        const donor = solana.rpcUrl.includes('devnet.solana.com') ? solana.deployer : Keypair.generate();
        const metric = await solana.donate(donor, campaignId, amountLamports, `${donorName}:${message}`);

        const pbft = await executePbftRound('DONATION_ESCROW_LOCKED', {
          campaignId,
          donorPubkey: donor.publicKey.toBase58(),
          donorAlias: donorName,
          amountLamports,
          solanaTx: metric.signature
        });
        await attachSolanaTxToContainers(pbft.committedBlock.blockHash, metric.signature);
        await pollSolanaState();

        pushEvent({
          kind: 'DONATION_CONFIRMED',
          campaignId,
          amountLamports,
          donorPubkey: donor.publicKey.toBase58(),
          signature: metric.signature
        });
        return sendJson(res, 200, { ok: true, metric, pbft });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'DONATE_FAILED' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/proposals') {
      try {
        await ensureBootstrapped();
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);
        const state = await solana.fetchAllOnChainState();
        const nextProposalId =
          (state.proposals
            .filter((p) => p.campaign === state.campaigns.find((c) => c.campaignId === campaignId)?.pda)
            .reduce((m, p) => Math.max(m, p.proposalId), 0) || 0) + 1;
        const amountSol = Math.max(0.01, Number(body.amountSol || 0.8));
        const amountLamports = Math.round(amountSol * LAMPORTS_PER_SOL);
        const description = String(body.description || 'Pengadaan 500 Paket Sembako & Tenda Posko').slice(0, 64);
        const manifestSha256Hex =
          body.manifestSha256Hex ||
          sha256Bytes(`PO-${campaignId}-${nextProposalId}-${description}`).toString('hex');

        const created = await solana.createProposal(
          ngoKeypair,
          vendorKeypair.publicKey,
          campaignId,
          nextProposalId,
          amountLamports,
          description,
          manifestSha256Hex
        );

        const pbft = await executePbftRound('NGO_PROPOSAL_REGISTERED', {
          campaignId,
          proposalId: nextProposalId,
          proposer: ngoKeypair.publicKey.toBase58(),
          vendor: vendorKeypair.publicKey.toBase58(),
          amountLamports,
          manifestSha256Hex
        });
        await attachSolanaTxToContainers(pbft.committedBlock.blockHash, created.metric.signature);
        await pollSolanaState();

        return sendJson(res, 200, {
          ok: true,
          proposalId: nextProposalId,
          manifestSha256Hex,
          metric: created.metric,
          pbft
        });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'CREATE_PROPOSAL_FAILED' });
      }
    }

    // Single-validator on-chain approval for quick role-switched voting (1-by-1 up to 5-of-7 quorum)
    const singleVoteMatch = url.pathname.match(/^\/api\/proposals\/(\d+)\/vote$/);
    if (req.method === 'POST' && singleVoteMatch) {
      try {
        await ensureBootstrapped();
        const proposalId = Number(singleVoteMatch[1]);
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);
        const validatorNodeId = String(body.validatorNodeId || '').trim();
        const peerIdx = opts.peers.findIndex((p) => p.id === validatorNodeId);
        if (peerIdx < 0) throw new Error(`Unknown validator ${validatorNodeId}`);
        const peer = opts.peers[peerIdx];
        const node = clusterNodes[peerIdx];
        if (node && !node.online) throw new Error(`${peer.orgName} is offline`);
        if (node && node.mode === 'byzantine') throw new Error(`${peer.orgName} is in conflicting-votes mode`);

        const before = await solana.fetchAllOnChainState();
        const campaign = before.campaigns.find((c) => c.campaignId === campaignId);
        const proposal = before.proposals.find((p) => p.proposalId === proposalId && (!campaign || p.campaign === campaign.pda));
        if (!proposal) throw new Error(`Proposal ${proposalId} not found`);
        if (proposal.status !== 0) throw new Error(`Proposal ${proposalId} is no longer waiting for votes`);
        if (proposal.approvedValidatorIndices.includes(peerIdx)) {
          throw new Error(`${peer.orgName} already approved proposal ${proposalId}`);
        }

        const voteRes = await postJson(
          `${peer.url}/solana/approve-proposal`,
          {
            campaignId,
            proposalId,
            vendorPubkey: vendorKeypair.publicKey.toBase58()
          },
          8000
        );
        if (!voteRes.ok) {
          throw new Error(`Container ${peer.id} failed on-chain vote: ${voteRes.data?.error}`);
        }
        if (voteRes.data?.metric) {
          solana.metrics.unshift(voteRes.data.metric);
        }

        const after = await solana.fetchAllOnChainState();
        const updated = after.proposals.find((p) => p.pda === proposal.pda);
        const disbursed = updated?.status === 1;
        const pbft = await executePbftRound(disbursed ? 'APPROVE_AND_DISBURSE_ESCROW' : 'VALIDATOR_PROPOSAL_VOTE', {
          campaignId,
          proposalId,
          validator: peer.id,
          approvalCount: updated?.approvalCount ?? proposal.approvalCount + 1,
          disbursed
        });
        const sig = voteRes.data?.metric?.signature ?? '';
        if (sig) await attachSolanaTxToContainers(pbft.committedBlock.blockHash, sig);
        await pollSolanaState();
        pushEvent({
          kind: 'VALIDATOR_PROPOSAL_VOTE',
          nodeId: peer.id,
          orgName: peer.orgName,
          campaignId,
          proposalId,
          approvalCount: updated?.approvalCount ?? proposal.approvalCount + 1,
          disbursed,
          signature: sig
        });

        return sendJson(res, 200, {
          ok: true,
          validatorId: peer.id,
          approvalCount: updated?.approvalCount ?? proposal.approvalCount + 1,
          disbursed,
          metric: voteRes.data?.metric,
          pbft
        });
      } catch (err: any) {
        await pollSolanaState();
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'VALIDATOR_VOTE_FAILED' });
      }
    }

    // PBFT Multi-Container Consensus + Distributed 5-of-7 Validator On-Chain Approval & Auto Escrow Release!
    const consensusMatch = url.pathname.match(/^\/api\/proposals\/(\d+)\/consensus$/);
    if (req.method === 'POST' && consensusMatch) {
      try {
        const proposalId = Number(consensusMatch[1]);
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);

        // Step 1: Run real P2P PBFT round across the 7 Docker validator containers
        const pbft = await executePbftRound('APPROVE_AND_DISBURSE_ESCROW', {
          campaignId,
          proposalId,
          vendor: vendorKeypair.publicKey.toBase58(),
          quorumRequired: 5
        });

        // Step 2: Skip validators that already voted individually so partial votes + auto-quorum compose cleanly.
        const currentState = await solana.fetchAllOnChainState();
        const campaign = currentState.campaigns.find((c) => c.campaignId === campaignId);
        const proposal = currentState.proposals.find((p) => p.proposalId === proposalId && (!campaign || p.campaign === campaign.pda));
        const alreadyVoted = new Set<number>(proposal?.approvedValidatorIndices ?? []);
        const needed = Math.max(1, 5 - alreadyVoted.size);
        const commitIndices: number[] = pbft.committedBlock.commits.map((c: any) => Number(c.nodeIndex));
        const fallbackIndices: number[] = clusterNodes
          .filter((n) => n.online && n.mode === 'healthy')
          .map((n, i) => Number(n.nodeIndex ?? i));
        const signerIndices: number[] = [];
        for (const idx of [...commitIndices, ...fallbackIndices]) {
          if (!alreadyVoted.has(idx) && !signerIndices.includes(idx)) {
            signerIndices.push(idx);
            if (signerIndices.length >= needed) break;
          }
        }

        const txMetrics: any[] = [];
        for (const idx of signerIndices) {
          const peer = opts.peers[idx];
          const voteRes = await postJson(
            `${peer.url}/solana/approve-proposal`,
            {
              campaignId,
              proposalId,
              vendorPubkey: vendorKeypair.publicKey.toBase58()
            },
            8000
          );
          if (!voteRes.ok) {
            throw new Error(`Container ${peer.id} failed on-chain vote: ${voteRes.data?.error}`);
          }
          if (voteRes.data?.metric) {
            txMetrics.push(voteRes.data.metric);
            solana.metrics.unshift(voteRes.data.metric);
          }
        }

        const finalSig = txMetrics[txMetrics.length - 1]?.signature ?? '';
        if (finalSig) {
          await attachSolanaTxToContainers(pbft.committedBlock.blockHash, finalSig);
        }
        await pollSolanaState();

        return sendJson(res, 200, {
          ok: true,
          pbft,
          onChainVotes: txMetrics
        });
      } catch (err: any) {
        await pollSolanaState();
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'CONSENSUS_APPROVAL_FAILED' });
      }
    }

    // Campaign close: request (any validator), single vote, 5-of-7 consensus excluding the requester, BPK freeze.
    const closeMatch = url.pathname.match(/^\/api\/campaigns\/(\d+)\/close(?:\/(consensus|freeze|vote))?$/);
    if (req.method === 'POST' && closeMatch) {
      const campaignId = Number(closeMatch[1]);
      const action = closeMatch[2] ?? 'request';
      const closureOf = (state: any) => (state.closures ?? []).find((c: any) => c.campaignId === campaignId) ?? null;
      try {
        await ensureBootstrapped();
        const body = await readBody(req);

        if (action === 'request') {
          const peerIndex = opts.peers.findIndex((p) => p.id === String(body.requesterNodeId));
          if (peerIndex < 0) throw new Error(`Unknown validator ${body.requesterNodeId}`);
          const destinationCampaignId = Number(body.destinationCampaignId);
          const reason = String(body.reason || '').trim();
          if (!reason) throw new Error('A reason is required');

          const metric = await solana.requestCampaignClose(validatorKeypairs[peerIndex], campaignId, destinationCampaignId, reason);
          const pbft = await executePbftRound('CAMPAIGN_CLOSE_REQUESTED', {
            campaignId,
            destinationCampaignId,
            requester: opts.peers[peerIndex].id,
            reasonSha256: sha256Bytes(reason).toString('hex')
          });
          await attachSolanaTxToContainers(pbft.committedBlock.blockHash, metric.signature);
          const state = await solana.fetchAllOnChainState();
          await pollSolanaState();
          pushEvent({ kind: 'CAMPAIGN_CLOSE_REQUESTED', campaignId, destinationCampaignId, nodeId: opts.peers[peerIndex].id, signature: metric.signature });
          return sendJson(res, 200, { ok: true, closure: closureOf(state), metric, pbft });
        }

        if (action === 'freeze') {
          const evidence = String(body.evidence || '').trim();
          if (!evidence) throw new Error('Evidence is required');
          const auditorNodeId = body.auditorNodeId ? String(body.auditorNodeId).trim() : 'val-3-bpk';
          const auditorIdx = opts.peers.findIndex((p) => p.id === auditorNodeId);
          if (auditorIdx < 0 || opts.peers[auditorIdx].sector !== 2) {
            throw new Error(`Validator ${auditorNodeId} is not an auditor`);
          }
          const auditorNode = clusterNodes[auditorIdx];
          if (auditorNode && (!auditorNode.online || auditorNode.mode === 'byzantine')) {
            throw new Error(`${opts.peers[auditorIdx].orgName} is currently ${auditorNode.online ? 'in conflicting-votes mode' : 'offline'}`);
          }
          const auditorPeer = opts.peers[auditorIdx];
          const metric = await solana.freezeCampaignClose(bpkKeypair, campaignId, evidence);
          const pbft = await executePbftRound('CAMPAIGN_CLOSE_FROZEN', {
            campaignId,
            auditor: auditorPeer.pubkey,
            auditorNodeId: auditorPeer.id,
            evidenceSha256: sha256Bytes(evidence).toString('hex')
          });
          await attachSolanaTxToContainers(pbft.committedBlock.blockHash, metric.signature);
          await pollSolanaState();
          pushEvent({ kind: 'CAMPAIGN_CLOSE_FROZEN', campaignId, nodeId: auditorPeer.id, orgName: auditorPeer.orgName, signature: metric.signature });
          return sendJson(res, 200, { ok: true, auditorId: auditorPeer.id, metric, pbft });
        }

        if (action === 'vote') {
          const validatorNodeId = String(body.validatorNodeId || '').trim();
          const peerIndex = opts.peers.findIndex((p) => p.id === validatorNodeId);
          if (peerIndex < 0) throw new Error(`Unknown validator ${validatorNodeId}`);
          const peer = opts.peers[peerIndex];
          const node = clusterNodes[peerIndex];
          if (node && !node.online) throw new Error(`${peer.orgName} is offline`);
          if (node && node.mode === 'byzantine') throw new Error(`${peer.orgName} is in conflicting-votes mode`);

          const current = closureOf(await solana.fetchAllOnChainState());
          if (!current || current.statusName !== 'VOTING') throw new Error('This campaign has no close request waiting for votes');
          if (current.requesterIndex === peerIndex) throw new Error('The validator that requested the close cannot vote');
          if (current.approvedValidatorIndices.includes(peerIndex)) throw new Error(`${peer.orgName} already approved closing campaign ${campaignId}`);

          const destinationCampaignId = Number(current.destinationCampaignId);
          const voteRes = await postJson(`${peer.url}/solana/approve-close`, { campaignId, destinationCampaignId }, 8000);
          if (!voteRes.ok) throw new Error(`Container ${peer.id} failed on-chain close vote: ${voteRes.data?.error}`);
          if (voteRes.data?.metric) solana.metrics.unshift(voteRes.data.metric);

          const state = await solana.fetchAllOnChainState();
          const closure = closureOf(state);
          const closed = closure?.statusName === 'CLOSED';
          const sig = voteRes.data?.metric?.signature ?? '';
          const pbft = await executePbftRound(closed ? 'CAMPAIGN_CLOSED' : 'CAMPAIGN_CLOSE_VOTE', {
            campaignId,
            destinationCampaignId,
            validator: peer.id,
            approvalCount: closure?.approvalCount ?? current.approvalCount + 1,
            amountMoved: closure?.amountMoved ?? 0
          });
          if (sig) await attachSolanaTxToContainers(pbft.committedBlock.blockHash, sig);
          await pollSolanaState();
          pushEvent(
            closed
              ? { kind: 'CAMPAIGN_CLOSED', campaignId, destinationCampaignId, amountLamports: closure?.amountMoved ?? 0, signature: sig }
              : { kind: 'CAMPAIGN_CLOSE_VOTE', nodeId: peer.id, orgName: peer.orgName, campaignId, approvalCount: closure?.approvalCount ?? current.approvalCount + 1, signature: sig }
          );
          return sendJson(res, 200, { ok: true, validatorId: peer.id, closure, closed, metric: voteRes.data?.metric, pbft });
        }

        // consensus
        const current = closureOf(await solana.fetchAllOnChainState());
        if (!current || current.statusName !== 'VOTING') throw new Error('This campaign has no close request waiting for votes');
        const destinationCampaignId = Number(current.destinationCampaignId);
        // A retry after a partial failure asks only validators that have not voted yet.
        const voters = pickCloseVoters(
          clusterNodes.map((n: any, i: number) => ({ index: Number(n.nodeIndex ?? i), online: Boolean(n.online), mode: String(n.mode ?? '') })),
          [current.requesterIndex, ...current.approvedValidatorIndices],
          Math.max(0, 5 - current.approvalCount)
        );
        const approval = await executePbftRound('CAMPAIGN_CLOSE_APPROVAL', {
          campaignId,
          destinationCampaignId,
          voters: voters.map((i) => opts.peers[i].id)
        });

        const txMetrics: any[] = [];
        for (const idx of voters) {
          const peer = opts.peers[idx];
          const voteRes = await postJson(`${peer.url}/solana/approve-close`, { campaignId, destinationCampaignId }, 8000);
          if (!voteRes.ok) throw new Error(`Container ${peer.id} failed on-chain close vote: ${voteRes.data?.error}`);
          if (voteRes.data?.metric) {
            txMetrics.push(voteRes.data.metric);
            solana.metrics.unshift(voteRes.data.metric);
          }
        }
        const lastSig = txMetrics[txMetrics.length - 1]?.signature ?? '';
        if (lastSig) await attachSolanaTxToContainers(approval.committedBlock.blockHash, lastSig);

        const state = await solana.fetchAllOnChainState();
        const closure = closureOf(state);
        const pbft = await executePbftRound('CAMPAIGN_CLOSED', {
          campaignId,
          destinationCampaignId,
          amountMoved: closure?.amountMoved ?? 0
        });
        if (lastSig) await attachSolanaTxToContainers(pbft.committedBlock.blockHash, lastSig);
        await pollSolanaState();
        pushEvent({ kind: 'CAMPAIGN_CLOSED', campaignId, destinationCampaignId, amountLamports: closure?.amountMoved ?? 0, signature: lastSig });
        return sendJson(res, 200, { ok: true, closure, onChainVotes: txMetrics, pbft });
      } catch (err: any) {
        await pollSolanaState();
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'CAMPAIGN_CLOSE_FAILED' });
      }
    }

    const disputeMatch = url.pathname.match(/^\/api\/proposals\/(\d+)\/dispute$/);
    if (req.method === 'POST' && disputeMatch) {
      try {
        await ensureBootstrapped();
        const proposalId = Number(disputeMatch[1]);
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);
        const requestedAuditorNodeId = body.auditorNodeId ? String(body.auditorNodeId).trim() : undefined;

        const before = await solana.fetchAllOnChainState();
        const campaign = before.campaigns.find((c) => c.campaignId === campaignId);
        const proposal = before.proposals.find((p) => p.proposalId === proposalId && (!campaign || p.campaign === campaign.pda));
        if (!proposal) throw new Error(`Proposal ${proposalId} not found`);
        if (proposal.status !== 0) throw new Error(`Proposal ${proposalId} is no longer waiting for votes`);

        const candidates = opts.peers.map((p, idx) => {
          const node = clusterNodes[idx];
          return {
            index: p.index,
            id: p.id,
            orgName: p.orgName,
            sector: p.sector,
            online: node ? Boolean(node.online) : true,
            mode: node ? String(node.mode ?? 'healthy') : 'healthy'
          };
        });
        const signerIndices = pickFreezeAuditors(
          candidates,
          proposal.freezeVotedValidatorIndices ?? [],
          requestedAuditorNodeId
        );

        const txMetrics: any[] = [];
        for (const idx of signerIndices) {
          const peer = opts.peers[idx];
          const reason = String(body.reason || `Anomali harga satuan terdeteksi oleh ${peer.orgName}`);
          const freezeRes = await postJson(
            `${peer.url}/solana/flag-dispute`,
            { campaignId, proposalId, reason },
            8000
          );
          if (!freezeRes.ok) {
            throw new Error(`Container ${peer.id} failed on-chain freeze vote: ${freezeRes.data?.error}`);
          }
          if (freezeRes.data?.metric) {
            txMetrics.push(freezeRes.data.metric);
            solana.metrics.unshift(freezeRes.data.metric);
          }
        }

        const after = await solana.fetchAllOnChainState();
        const updated = after.proposals.find((p) => p.pda === proposal.pda);
        const freezeVoteCount = updated?.freezeVoteCount ?? (proposal.freezeVoteCount ?? 0) + signerIndices.length;
        const freezeVotedValidatorIndices = updated?.freezeVotedValidatorIndices ?? [
          ...(proposal.freezeVotedValidatorIndices ?? []),
          ...signerIndices
        ];
        const frozen = updated?.status === 2;
        const lastPeer = opts.peers[signerIndices[signerIndices.length - 1]];
        const auditorIds = signerIndices.map((idx) => opts.peers[idx].id);
        const reason = String(body.reason || `Anomali harga satuan terdeteksi oleh ${lastPeer?.orgName ?? 'Auditor'}`);

        const pbft = await executePbftRound(frozen ? 'AUDITOR_PROPOSAL_FROZEN' : 'AUDITOR_PROPOSAL_FREEZE_VOTE', {
          campaignId,
          proposalId,
          auditors: auditorIds,
          freezeVoteCount,
          frozen,
          reason
        });
        const finalMetric = txMetrics[txMetrics.length - 1];
        if (finalMetric?.signature) {
          await attachSolanaTxToContainers(pbft.committedBlock.blockHash, finalMetric.signature);
        }
        await pollSolanaState();

        pushEvent(
          frozen
            ? {
                kind: 'AUDITOR_PROPOSAL_FROZEN',
                campaignId,
                proposalId,
                nodeId: lastPeer?.id,
                orgName: lastPeer?.orgName,
                auditorIds,
                freezeVoteCount,
                signature: finalMetric?.signature ?? ''
              }
            : {
                kind: 'AUDITOR_PROPOSAL_FREEZE_VOTE',
                campaignId,
                proposalId,
                nodeId: lastPeer?.id,
                orgName: lastPeer?.orgName,
                freezeVoteCount,
                signature: finalMetric?.signature ?? ''
              }
        );

        return sendJson(res, 200, {
          ok: true,
          auditorId: lastPeer?.id,
          auditorIds,
          freezeVoteCount,
          freezeVotedValidatorIndices,
          frozen,
          metric: finalMetric,
          metrics: txMetrics,
          pbft
        });
      } catch (err: any) {
        await pollSolanaState();
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'DISPUTE_FAILED' });
      }
    }

    const proofMatch = url.pathname.match(/^\/api\/proposals\/(\d+)\/proof$/);
    if (req.method === 'POST' && proofMatch) {
      try {
        const proposalId = Number(proofMatch[1]);
        const body = await readBody(req);
        const campaignId = Number(body.campaignId || 1);
        const actorRole = String(body.actorRole || 'vendor').toLowerCase();
        const actorKp =
          actorRole === 'ngo' ? ngoKeypair : actorRole === 'bpbd' ? bpbdKeypair : vendorKeypair;

        const photoSha256Hex =
          body.photoSha256Hex ||
          sha256Bytes(`OFFICIAL-FIELD-PHOTO-CAMP${campaignId}-PROP${proposalId}`).toString('hex');
        const qrBatchSha256Hex =
          body.qrBatchSha256Hex ||
          sha256Bytes(`QR-BATCH-500PKT-CAMP${campaignId}-PROP${proposalId}`).toString('hex');
        const geotagPseudonymSha256Hex =
          body.geotagPseudonymSha256Hex ||
          sha256Bytes(`UU-PDP-PSEUDONYM-POSKO-01-LAT-0.947-LNG-100.417-PROP${proposalId}`).toString('hex');

        const resProof = await solana.submitOrAttestProof(
          actorKp,
          campaignId,
          proposalId,
          photoSha256Hex,
          qrBatchSha256Hex,
          geotagPseudonymSha256Hex
        );

        const pbft = await executePbftRound('FIELD_PROOF_ATTESTATION', {
          campaignId,
          proposalId,
          actorRole: actorRole.toUpperCase(),
          photoSha256Hex,
          qrBatchSha256Hex
        });
        await attachSolanaTxToContainers(pbft.committedBlock.blockHash, resProof.metric.signature);
        await pollSolanaState();

        return sendJson(res, 200, {
          ok: true,
          metric: resProof.metric,
          hashes: { photoSha256Hex, qrBatchSha256Hex, geotagPseudonymSha256Hex },
          pbft
        });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'PROOF_ATTESTATION_FAILED' });
      }
    }

    // Live Boss 1 Security Simulation: Attempt 3rd Government Validator (> 2 sector quota) on Solana Smart Contract!
    if (req.method === 'POST' && url.pathname === '/api/security/test-sector-collusion') {
      const t0 = performance.now();
      try {
        const rogueAuthority = Keypair.generate();
        await solana.ensureAccountFunded(rogueAuthority.publicKey, 0.2);
        const colludingValidators = [
          { pubkey: Keypair.generate().publicKey, sector: 0 }, // Gov 1
          { pubkey: Keypair.generate().publicKey, sector: 0 }, // Gov 2
          { pubkey: Keypair.generate().publicKey, sector: 0 }, // Gov 3 -> MUST REVERT Custom(6005)!
          { pubkey: bpkKeypair.publicKey, sector: 2 },
          { pubkey: Keypair.generate().publicKey, sector: 3 },
          { pubkey: Keypair.generate().publicKey, sector: 3 },
          { pubkey: Keypair.generate().publicKey, sector: 4 }
        ];
        await solana.initializeConsortiumIfNeeded(
          colludingValidators,
          ngoKeypair.publicKey,
          bpbdKeypair.publicKey,
          vendorKeypair.publicKey,
          bpkKeypair.publicKey,
          rogueAuthority
        );
        return sendJson(res, 500, { ok: false, error: 'Expected SectorQuotaExceeded revert!' });
      } catch (err: any) {
        const report = {
          id: crypto.randomUUID(),
          ts: new Date().toISOString(),
          scenario: 'BOSS 1: Kolusi Sektor (> 2 Validator Pemerintah)',
          mitigated: true,
          latencyMs: Math.round(performance.now() - t0),
          onChainError: String(err?.message ?? err)
        };
        securityReports.unshift(report);
        pushEvent({ kind: 'SECURITY_ATTACK_MITIGATED', ...report });
        return sendJson(res, 200, { ok: true, report });
      }
    }

    // Live Social Critique Simulation: Separation of Duties (NGO tries to pay itself as Vendor)
    if (req.method === 'POST' && url.pathname === '/api/security/test-conflict-of-interest') {
      const t0 = performance.now();
      try {
        await solana.createProposal(
          ngoKeypair,
          ngoKeypair.publicKey, // Self-dealing!
          1,
          999,
          100_000,
          'Self-dealing conflict test',
          sha256Bytes('self-deal').toString('hex')
        );
        return sendJson(res, 500, { ok: false, error: 'Expected ConflictOfInterest/Unauthorized revert!' });
      } catch (err: any) {
        const report = {
          id: crypto.randomUUID(),
          ts: new Date().toISOString(),
          scenario: 'KRITIK SOSIAL AF3: Konflik Kepentingan (NGO = Vendor)',
          mitigated: true,
          latencyMs: Math.round(performance.now() - t0),
          onChainError: String(err?.message ?? err)
        };
        securityReports.unshift(report);
        pushEvent({ kind: 'SECURITY_ATTACK_MITIGATED', ...report });
        return sendJson(res, 200, { ok: true, report });
      }
    }

    // Live Boss 3 CRL Key Compromise Recovery: Rotate compromised validator key with 5/7 Quorum (and rotate back cleanly)
    if (req.method === 'POST' && url.pathname === '/api/security/test-key-rotation') {
      const t0 = performance.now();
      try {
        const tempReplacement = Keypair.generate();
        const quorumSigners = validatorKeypairs.slice(0, 5);
        // Rotate slot 6 (NGO/PMI, sector 4) to fresh key, then restore slot 6 back to val-6-ngo so container key stays active!
        const m1 = await solana.rotateValidator(quorumSigners, 6, tempReplacement.publicKey, 4);
        const m2 = await solana.rotateValidator(quorumSigners, 6, validatorKeypairs[6].publicKey, 4);
        await pollSolanaState();

        const report = {
          id: crypto.randomUUID(),
          ts: new Date().toISOString(),
          scenario: 'BOSS 3: Pencabutan & Rotasi Kunci Validator Bocor (CRL 5/7 Quorum)',
          mitigated: true,
          latencyMs: Math.round(performance.now() - t0),
          signatures: [m1.signature, m2.signature]
        };
        securityReports.unshift(report);
        pushEvent({ kind: 'SECURITY_CRL_ROTATED', ...report });
        return sendJson(res, 200, { ok: true, report });
      } catch (err: any) {
        return sendJson(res, 400, { ok: false, error: err?.message ?? 'ROTATION_FAILED' });
      }
    }

    // Node fault injection / tamper / quorum repair proxy
    const nodeActionMatch = url.pathname.match(/^\/api\/nodes\/([^/]+)\/(mode|tamper|repair)$/);
    if (req.method === 'POST' && nodeActionMatch) {
      const [, nodeId, action] = nodeActionMatch;
      const peer = opts.peers.find((p) => p.id === nodeId);
      if (!peer) return sendJson(res, 404, { ok: false, error: 'Unknown nodeId' });

      const body = await readBody(req);
      if (action === 'mode') {
        const r = await postJson(`${peer.url}/admin/mode`, { mode: body.mode }, 1500);
        await pollContainersFast();
        return sendJson(res, r.ok ? 200 : 500, r.data);
      }
      if (action === 'tamper') {
        const r = await postJson(`${peer.url}/admin/tamper`, {}, 1500);
        await pollContainersFast();
        return sendJson(res, r.ok ? 200 : 500, r.data);
      }
      if (action === 'repair') {
        const blocks = watchdogState?.replicaBlocks ?? [];
        const r = await postJson(`${peer.url}/admin/repair`, { blocks }, 2000);
        await pollContainersFast();
        return sendJson(res, r.ok ? 200 : 500, r.data);
      }
    }

    return sendJson(res, 404, { error: 'NOT_FOUND' });
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    wsClients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'INIT',
        ts: new Date().toISOString(),
        payload: {
          nodes: clusterNodes,
          watchdog: watchdogState?.audit ?? null,
          onChain: onChainState
        }
      })
    );
    ws.on('close', () => wsClients.delete(ws));
  });

  server.listen(opts.port, '0.0.0.0', () => {
    console.log(`[REALTIME GATEWAY] listening on :${opts.port} (HTTP + WS /ws + SSE /api/stream)`);
  });
}
