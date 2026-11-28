// Module 4 (Andrew Jatzen Lay - 2310101010) & Integrated Full-Team UI:
// Real-Time Multi-Container PBFT & Solana Devnet Observatory (Modern Web Guidance compliant)

import React, { useEffect, useRef, useState } from 'react';
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { useRealtimeCluster } from './hooks/useRealtimeCluster';

const SECTOR_LABELS = ['PEMERINTAH (≤2)', 'FILANTROPI (≤2)', 'AUDITOR BPK (≤2)', 'KEUANGAN (≤2)', 'MASYARAKAT SIPIL (≤2)'];

async function sha256HexBrowser(input: ArrayBuffer | string): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatSol(lamports?: number): string {
  if (typeof lamports !== 'number') return '0.000 SOL';
  return `${(lamports / LAMPORTS_PER_SOL).toFixed(3)} SOL`;
}

function shortHash(val?: string, chars = 8): string {
  if (!val) return '—';
  if (val.length <= chars * 2 + 2) return val;
  return `${val.slice(0, chars)}…${val.slice(-6)}`;
}

export default function App() {
  const [pollMs, setPollMs] = useState(500);
  const { wsConnected, tickCount, snapshot, beams, callApi, refresh } = useRealtimeCluster(pollMs);

  const [themeMode, setThemeMode] = useState<'auto' | 'dark' | 'light'>('dark');
  const [activeTab, setActiveTab] = useState<'ledgers' | 'operations' | 'security'>('ledgers');
  const [inspectedNodeId, setInspectedNodeId] = useState<string | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [walletPubkey, setWalletPubkey] = useState<string | null>(null);

  // Forms
  const [campTitle, setCampTitle] = useState('Tanggap Darurat Gempa & Tsunami Pesisir');
  const [campLoc, setCampLoc] = useState('Sulawesi Tengah');
  const [campTarget, setCampTarget] = useState('8');

  const [donateCampId, setDonateCampId] = useState('1');
  const [donateAmount, setDonateAmount] = useState('1.5');
  const [donateAlias, setDonateAlias] = useState('Donatur Publik #01');

  const [propCampId, setPropCampId] = useState('1');
  const [propAmount, setPropAmount] = useState('0.75');
  const [propDesc, setPropDesc] = useState('Pengadaan 400 Paket Pangan, Air Bersih & Obat Posko');

  const [computedPhotoHash, setComputedPhotoHash] = useState('');
  const [computedFileName, setComputedFileName] = useState('');
  const [verifyProposalId, setVerifyProposalId] = useState('1');
  const [verifyVerdict, setVerifyVerdict] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelLedgerRef = useRef<HTMLDivElement | null>(null);
  const panelOpsRef = useRef<HTMLDivElement | null>(null);
  const panelSecRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (themeMode === 'auto') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', themeMode);
    }
  }, [themeMode]);

  // Modern Web Guidance (light-dismiss-a-dialog): mandatory fallback when native closedBy is missing
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const onClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };
    dialog.addEventListener('click', onClick);
    return () => dialog.removeEventListener('click', onClick);
  }, []);

  // Modern Web Guidance (tabs): sync activeTab on find-in-page beforematch when hidden="until-found" reveals panel
  useEffect(() => {
    const entries: Array<[HTMLDivElement | null, 'ledgers' | 'operations' | 'security']> = [
      [panelLedgerRef.current, 'ledgers'],
      [panelOpsRef.current, 'operations'],
      [panelSecRef.current, 'security']
    ];
    const cleanups = entries.map(([el, key]) => {
      if (!el) return () => {};
      const handler = () => setActiveTab(key);
      el.addEventListener('beforematch', handler);
      return () => el.removeEventListener('beforematch', handler);
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  const notify = (kind: 'ok' | 'err', text: string) => {
    setToastMsg({ kind, text });
    window.setTimeout(() => setToastMsg((curr) => (curr?.text === text ? null : curr)), 6000);
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusyMsg(label);
    try {
      await fn();
    } catch (err: any) {
      notify('err', err?.message || String(err));
    } finally {
      setBusyMsg(null);
    }
  };

  const openInspectorModal = (nodeId: string) => {
    setInspectedNodeId(nodeId);
    if (dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
    }
  };

  const connectBrowserWallet = async () => {
    const provider = (window as any).solana || (window as any).phantom?.solana;
    if (!provider) {
      notify('err', 'Ekstensi Phantom/Solflare belum terdeteksi; gunakan tombol Instant Donor atau pasang Phantom.');
      return;
    }
    try {
      const resp = await provider.connect();
      setWalletPubkey(resp.publicKey.toString());
      notify('ok', `Wallet Solana terhubung: ${shortHash(resp.publicKey.toString(), 6)}`);
    } catch (err: any) {
      notify('err', err?.message || 'Gagal menghubungkan wallet');
    }
  };

  const donateViaPhantomDevnet = async () => {
    const provider = (window as any).solana || (window as any).phantom?.solana;
    if (!provider || !walletPubkey || !snapshot?.onChain?.consortium) {
      notify('err', 'Hubungkan Phantom & pastikan kontrak aktif di cluster tujuan.');
      return;
    }
    await runAction('Menandatangani donasi via Phantom Wallet...', async () => {
      const conn = new Connection(snapshot.rpcUrl, 'confirmed');
      const programId = new PublicKey(snapshot.programId);
      const consortiumPda = new PublicKey(snapshot.onChain.consortium.pda);
      const campIdBuf = new Uint8Array(8);
      new DataView(campIdBuf.buffer).setBigUint64(0, BigInt(Number(donateCampId || 1)), true);
      const [campaignPda] = PublicKey.findProgramAddressSync(
        [new TextEncoder().encode('campaign'), consortiumPda.toBytes(), campIdBuf],
        programId
      );
      const lamports = Math.round(Number(donateAmount || 0.1) * LAMPORTS_PER_SOL);
      const noteHashHex = await sha256HexBrowser(`${donateAlias}:phantom-donation`);
      const data = new Uint8Array(41);
      data[0] = 4;
      new DataView(data.buffer).setBigUint64(1, BigInt(lamports), true);
      for (let i = 0; i < 32; i++) {
        data[9 + i] = parseInt(noteHashHex.slice(i * 2, i * 2 + 2), 16);
      }
      const donorPk = new PublicKey(walletPubkey);
      const ix = new TransactionInstruction({
        programId,
        keys: [
          { pubkey: donorPk, isSigner: true, isWritable: true },
          { pubkey: campaignPda, isSigner: false, isWritable: true },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
        ],
        data: data as any
      });
      const tx = new Transaction().add(ix);
      tx.feePayer = donorPk;
      tx.recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash;
      const { signature } = await provider.signAndSendTransaction(tx);
      await conn.confirmTransaction(signature, 'confirmed');
      await refresh();
      notify('ok', `Donasi Phantom berhasil on-chain! Tx: ${shortHash(signature, 8)}`);
    });
  };

  const handleFileUploadForHash = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const hex = await sha256HexBrowser(buf);
    setComputedPhotoHash(hex);
    setComputedFileName(`${file.name} (${(file.size / 1024).toFixed(1)} KB)`);

    // Check if matches selected proposal's on-chain proof
    const proposals = snapshot?.onChain?.proposals ?? [];
    const proofs = snapshot?.onChain?.proofs ?? [];
    const prop = proposals.find((p: any) => String(p.proposalId) === verifyProposalId);
    const matchingProof = prop ? proofs.find((pr: any) => pr.proposal === prop.pda) : null;
    if (matchingProof) {
      if (matchingProof.photoSha256 === hex) {
        setVerifyVerdict(`COCOK 100% DENGAN ON-CHAIN PDA (${shortHash(matchingProof.pda)}) — BUKTI ASLI!`);
      } else {
        setVerifyVerdict(`TIDAK COCOK! Hash file lokal berbeda dari catatan on-chain (${shortHash(matchingProof.photoSha256)}) — INDIKASI FILE DIMANIPULASI!`);
      }
    } else {
      setVerifyVerdict('Hash SHA-256 siap ditambatkan ke FieldProof PDA (0 bytes data pribadi disimpan on-chain).');
    }
  };

  const copyMarkdownBenchmark = async () => {
    const metrics = snapshot?.metrics ?? [];
    const lines = [
      '| No | Instruksi Smart Contract | Slot | Biaya Transaksi (Lamports) | Latensi Konfirmasi (ms) | Signature |',
      '| :-: | :--- | :-: | --: | --: | :--- |',
      ...metrics.slice(0, 15).map(
        (m: any, idx: number) =>
          `| ${idx + 1} | \`${m.opcode}\` | ${m.slot} | ${m.feeLamports} | ${m.latencyMs} ms | \`${shortHash(m.signature, 10)}\` |`
      )
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    notify('ok', 'Tabel Markdown benchmark berhasil disalin ke clipboard (siap tempel ke jurnal SINTA Opsi C)!');
  };

  const nodes: any[] = snapshot?.nodes ?? [];
  const watchdogAudit = snapshot?.watchdog?.audit;
  const onChain = snapshot?.onChain;
  const campaigns: any[] = onChain?.campaigns ?? [];
  const proposals: any[] = onChain?.proposals ?? [];
  const proofs: any[] = onChain?.proofs ?? [];
  const events: any[] = snapshot?.events ?? [];
  const metrics: any[] = snapshot?.metrics ?? [];
  const securityReports: any[] = snapshot?.securityReports ?? [];

  const onlineValidators = nodes.filter((n) => n.online).length;
  const currentView = nodes.reduce((m, n) => Math.max(m, Number(n.view || 0)), 0);
  const leaderNode = nodes.find((n) => n.nodeIndex === currentView % 7);
  const tamperedNodes: string[] = watchdogAudit?.tamperedNodes ?? [];

  // Ring coordinates for 7 validator containers
  const ringCoords = Array.from({ length: 7 }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / 7;
    return {
      x: 150 + 108 * Math.cos(angle),
      y: 148 + 104 * Math.sin(angle)
    };
  });

  const inspectedLedger = inspectedNodeId ? snapshot?.ledgers?.[inspectedNodeId] : null;

  return (
    <div className="app-shell">
      {/* TOP REAL-TIME TELEMETRY RIBBON */}
      <header className="telemetry-bar">
        <div className="brand-block">
          <span className={`brand-dot ${wsConnected ? '' : 'offline'}`} aria-hidden="true" />
          <div>
            <h1 className="brand-title">CHAINRELIEF // LIVE CONSORTIUM &amp; SOLANA OBSERVATORY</h1>
            <p className="brand-sub">
              8 Docker Node Containers (PBFT n=7, f=2, Quorum=5) + Solana Smart Contract ({shortHash(snapshot?.programId, 6)})
            </p>
          </div>
        </div>

        <div className="pill-row">
          <span className={`pill ${wsConnected ? 'ok' : 'danger'}`}>
            {wsConnected ? 'WS LIVE (<20ms)' : 'WS RECONNECTING'} · Ticks #{tickCount}
          </span>
          <span className={`pill ${onlineValidators >= 5 ? 'ok' : 'danger'}`}>
            Containers: {onlineValidators}/7 Online (Quorum 5)
          </span>
          <span className="pill warn">
            View #{currentView} · Leader: {leaderNode?.id ?? 'val-0-bnpb'}
          </span>
          <span className={`pill ${tamperedNodes.length === 0 ? 'ok' : 'danger'}`}>
            Watchdog: {tamperedNodes.length === 0 ? '7/7 Ledgers Intact' : `TAMPER: ${tamperedNodes.join(', ')}`}
          </span>
          <label className="pill" style={{ cursor: 'pointer' }}>
            <span>Poll:</span>
            <select
              aria-label="Interval polling real-time"
              value={pollMs}
              onChange={(e) => setPollMs(Number(e.target.value))}
              style={{ background: 'transparent', border: 0, color: 'inherit', fontWeight: 700 }}
            >
              <option value={250}>250ms Turbo</option>
              <option value={500}>500ms Fast</option>
              <option value={1500}>1.5s Normal</option>
            </select>
          </label>
          <select
            aria-label="Tema tampilan"
            className="btn btn-xs"
            value={themeMode}
            onChange={(e) => setThemeMode(e.target.value as any)}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="auto">System</option>
          </select>
        </div>
      </header>

      {/* CLUSTER SWITCHER & STATUS BANNER */}
      <section className="card" style={{ padding: '10px 16px' }} aria-label="Status jaringan Solana">
        <div className="card-head">
          <div className="pill-row">
            <span className="pill ok mono">Active RPC: {snapshot?.rpcUrl ?? 'connecting...'}</span>
            <span className="pill mono">SVM Slot: #{onChain?.currentSlot ?? 0}</span>
            <span className="pill mono">
              Public Devnet Probe:{' '}
              {onChain?.devnetStatus?.reachable
                ? `LIVE (Slot #${onChain.devnetStatus.slot} · Deployer ${formatSol(onChain.devnetStatus.deployerDevnetBalance)})`
                : 'Offline'}
            </span>
            <span className="pill mono" title={snapshot?.deployerPubkey}>
              Deployer: {shortHash(snapshot?.deployerPubkey, 6)}
            </span>
          </div>
          <div className="pill-row">
            <button
              type="button"
              className="btn btn-xs"
              onClick={() =>
                runAction('Beralih ke Docker Solana SVM...', () =>
                  callApi('/api/cluster/switch-rpc', { rpcUrl: 'http://solana-svm:8899' })
                )
              }
            >
              Use Docker SVM (:8899)
            </button>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() =>
                runAction('Menghubungkan ke Public Solana Devnet...', () =>
                  callApi('/api/cluster/switch-rpc', { rpcUrl: 'https://api.devnet.solana.com' })
                )
              }
            >
              Switch to Solana Devnet
            </button>
            <button type="button" className="btn btn-xs btn-primary" onClick={connectBrowserWallet}>
              {walletPubkey ? `Wallet: ${shortHash(walletPubkey, 5)}` : 'Connect Phantom/Solflare'}
            </button>
          </div>
        </div>
        {(busyMsg || toastMsg) && (
          <div
            role="status"
            aria-live="polite"
            className={`pill ${toastMsg?.kind === 'err' ? 'danger' : 'ok'}`}
            style={{ borderRadius: 6, padding: '6px 12px' }}
          >
            {busyMsg ? `⏳ ${busyMsg}` : toastMsg?.text}
          </div>
        )}
      </section>

      {/* HERO LIVE TOPOLOGY + P2P WIRETAP */}
      <div className="observatory-grid">
        <section className="card" aria-labelledby="mesh-heading">
          <div className="card-head">
            <h2 id="mesh-heading" className="card-title">
              Live Multi-Container Docker Topology (1 Image `chainrelief-node` → 7 Validators + 1 Watchdog)
            </h2>
            <span className="pill mono">PBFT: n ≥ 3f + 1 (7 ≥ 3×2 + 1)</span>
          </div>

          <div className="mesh-stage">
            {/* Animated SVG Ring */}
            <div className="mesh-svg-box">
              <svg viewBox="0 0 300 300" width="100%" height="280" role="img" aria-label="Topologi jaringan 7 container validator PBFT">
                {/* Base mesh links */}
                {ringCoords.map((a, i) =>
                  ringCoords.slice(i + 1).map((b, j) => (
                    <line
                      key={`m-${i}-${j}`}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="currentColor"
                      strokeOpacity="0.12"
                      strokeWidth="1"
                    />
                  ))
                )}

                {/* Active real-time PBFT packet beams */}
                {beams.map((beam) => {
                  const src = ringCoords[beam.sourceIndex];
                  if (!src) return null;
                  const stroke = beam.byzantine
                    ? '#ff4569'
                    : beam.step === 'PRE-PREPARE'
                      ? '#00e5ff'
                      : beam.step === 'PREPARE'
                        ? '#ffca28'
                        : '#00e676';
                  return ringCoords.map((dst, idx) =>
                    idx === beam.sourceIndex ? null : (
                      <line
                        key={`${beam.id}-${idx}`}
                        x1={src.x}
                        y1={src.y}
                        x2={dst.x}
                        y2={dst.y}
                        stroke={stroke}
                        strokeWidth="2.4"
                        strokeDasharray="5 4"
                      />
                    )
                  );
                })}

                {/* Center Solana Escrow Vault */}
                <circle cx="150" cy="148" r="36" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
                <text x="150" y="143" textAnchor="middle" fill="currentColor" fontSize="9" fontWeight="700">
                  SOLANA PDA
                </text>
                <text x="150" y="156" textAnchor="middle" fill="var(--ok)" fontSize="8.5" fontWeight="700">
                  {formatSol(campaigns.reduce((s, c) => s + (c.escrowBalanceLamports || 0), 0))}
                </text>

                {/* 7 Validator Container Nodes */}
                {ringCoords.map((pt, idx) => {
                  const n = nodes.find((x) => x.nodeIndex === idx);
                  const isOnline = Boolean(n?.online);
                  const isByz = n?.mode === 'byzantine';
                  const isTampered = tamperedNodes.includes(n?.nodeId);
                  const isLeader = currentView % 7 === idx && isOnline;
                  const fill = !isOnline
                    ? '#3a3f58'
                    : isTampered || isByz
                      ? 'var(--danger)'
                      : isLeader
                        ? 'var(--warn)'
                        : 'var(--ok)';
                  return (
                    <g
                      key={idx}
                      style={{ cursor: 'pointer' }}
                      onClick={() => n?.nodeId && openInspectorModal(n.nodeId)}
                    >
                      <circle cx={pt.x} cy={pt.y} r="20" fill="var(--surface)" stroke={fill} strokeWidth="3" />
                      <text x={pt.x} y={pt.y - 2} textAnchor="middle" fill="currentColor" fontSize="8.5" fontWeight="700">
                        {isLeader ? `👑V${idx}` : `V${idx}`}
                      </text>
                      <text x={pt.x} y={pt.y + 9} textAnchor="middle" fill="var(--muted)" fontSize="7">
                        #{n?.blockHeight ?? 0}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="brand-sub" style={{ textAlign: 'center' }}>
                Klik simpul container `V0–V6` untuk memeriksa isi `/data/ledger-*.json` di dalam Docker Volume.
              </div>
            </div>

            {/* Individual Container Live Cards */}
            <div className="container-cards-grid">
              {nodes.map((n) => {
                const isTampered = tamperedNodes.includes(n.nodeId);
                const cls = [
                  'node-card',
                  !n.online ? 'offline' : '',
                  n.mode === 'byzantine' ? 'byzantine' : '',
                  isTampered ? 'tampered' : '',
                  n.isLeader && n.online ? 'leader' : ''
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <article key={n.nodeId} className={cls}>
                    <div className="node-head">
                      <span>
                        {n.isLeader && n.online ? '👑 ' : ''}
                        {n.orgName}
                      </span>
                      <span className="mono">{n.online ? `${n.latencyMs}ms` : 'DOWN'}</span>
                    </div>
                    <div className="node-meta">
                      <span>{SECTOR_LABELS[n.sector] ?? 'SEKTOR'}</span>
                      <span className="mono">Blk #{n.blockHeight}</span>
                    </div>
                    <div className="node-meta mono">
                      <span>Phase: {n.phase}</span>
                      <span>Tip: {shortHash(n.tipHash, 5)}</span>
                    </div>
                    {isTampered && (
                      <div style={{ color: 'var(--danger)', fontWeight: 700, fontSize: '0.72rem' }}>
                        ⚠ DB TAMPER DETECTED!
                      </div>
                    )}
                    <div className="node-actions">
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => openInspectorModal(n.nodeId)}
                      >
                        Ledger
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() =>
                          runAction(`Set ${n.nodeId} mode...`, () =>
                            callApi(`/api/nodes/${n.nodeId}/mode`, {
                              mode: n.mode === 'healthy' && n.online ? 'byzantine' : 'healthy'
                            })
                          )
                        }
                      >
                        {n.mode === 'byzantine' ? 'Heal' : 'Byzantine'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() =>
                          runAction(`Toggle ${n.nodeId} power...`, () =>
                            callApi(`/api/nodes/${n.nodeId}/mode`, {
                              mode: n.online ? 'offline' : 'healthy'
                            })
                          )
                        }
                      >
                        {n.online ? 'Stop' : 'Start'}
                      </button>
                      {!isTampered ? (
                        <button
                          type="button"
                          className="btn btn-xs"
                          title="Simulasikan admin mengedit file ledger lokal container ini"
                          onClick={() =>
                            runAction(`Menyuntikkan edit ilegal ke DB ${n.nodeId}...`, () =>
                              callApi(`/api/nodes/${n.nodeId}/tamper`, {})
                            )
                          }
                        >
                          Tamper
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-xs btn-ok"
                          onClick={() =>
                            runAction(`Memulihkan ledger ${n.nodeId} dari kuorum Watchdog...`, () =>
                              callApi(`/api/nodes/${n.nodeId}/repair`, {})
                            )
                          }
                        >
                          Repair
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* RIGHT: LIVE P2P & ON-CHAIN WIRETAP */}
        <section className="card" aria-labelledby="wiretap-heading">
          <div className="card-head">
            <h2 id="wiretap-heading" className="card-title">
              Real-Time P2P PBFT &amp; Solana Wiretap Stream
            </h2>
            <span className="pill mono">{events.length} events</span>
          </div>
          <div className="wiretap-feed mono" role="log" aria-live="off">
            {events.length === 0 && <div className="brand-sub">Menunggu paket konsensus...</div>}
            {events.map((ev) => {
              const tone =
                String(ev.kind).includes('REJECTED') || String(ev.kind).includes('TAMPER')
                  ? 'danger'
                  : String(ev.kind).includes('VIEW_CHANGE')
                    ? 'warn'
                    : String(ev.kind).includes('COMMITTED') || String(ev.kind).includes('SOLANA') || String(ev.kind).includes('MITIGATED')
                      ? 'ok'
                      : '';
              return (
                <div key={ev.id} className={`wiretap-row ${tone}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{ev.kind}</strong>
                    <span style={{ color: 'var(--muted)' }}>{String(ev.ts).slice(11, 23)}</span>
                  </div>
                  <div style={{ color: 'var(--muted)', wordBreak: 'break-word' }}>
                    {ev.orgName ? `[${ev.orgName}] ` : ''}
                    {ev.step ? `step=${ev.step} ` : ''}
                    {ev.blockHash ? `hash=${ev.blockHash} ` : ''}
                    {ev.signature ? `tx=${shortHash(ev.signature, 8)} ` : ''}
                    {ev.reason ? `${ev.reason}` : ''}
                    {ev.scenario ? `${ev.scenario}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* MODERN-WEB-GUIDANCE COMPLIANT TABS */}
      <div>
        <div
          className="tablist"
          role="tablist"
          aria-label="Modul observasi dan operasional ChainRelief"
          {...({ focusgroup: 'tablist nomemory' } as any)}
        >
          <button
            type="button"
            id="tab-ledgers"
            role="tab"
            aria-selected={activeTab === 'ledgers'}
            {...(activeTab === 'ledgers' ? ({ focusgroupstart: '' } as any) : {})}
            onClick={() => setActiveTab('ledgers')}
          >
            1. Multi-Container Ledgers &amp; Blocks
          </button>
          <button
            type="button"
            id="tab-operations"
            role="tab"
            aria-selected={activeTab === 'operations'}
            {...(activeTab === 'operations' ? ({ focusgroupstart: '' } as any) : {})}
            onClick={() => setActiveTab('operations')}
          >
            2. dApp Relief Escrow &amp; 2/3 Proof Verifier
          </button>
          <button
            type="button"
            id="tab-security"
            role="tab"
            aria-selected={activeTab === 'security'}
            {...(activeTab === 'security' ? ({ focusgroupstart: '' } as any) : {})}
            onClick={() => setActiveTab('security')}
          >
            3. BPK Audit, Boss 1–3 Security Lab &amp; SINTA Metrics
          </button>
        </div>

        <div className="tabpanels-stack">
          {/* TAB 1: MULTI-CONTAINER LEDGERS */}
          <div
            ref={panelLedgerRef}
            role="tabpanel"
            aria-labelledby="tab-ledgers"
            {...(activeTab !== 'ledgers' ? ({ hidden: 'until-found' } as any) : {})}
          >
            <div className="panel-inner">
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="caption-node-matrix"
                className="table-wrapper"
              >
                <table
                  className="data-table"
                  style={
                    {
                      '--label-2': '"Sektor"',
                      '--label-3': '"Mode / Fase"',
                      '--label-4': '"Tinggi Blok"',
                      '--label-5': '"Tip SHA-256"',
                      '--label-6': '"Audit Watchdog"'
                    } as React.CSSProperties
                  }
                >
                  <caption id="caption-node-matrix">
                    Perbandingan Real-Time Isi Ledger Lokal di 7 Container Validator + 1 Container Watchdog Universitas
                  </caption>
                  <thead>
                    <tr>
                      <th>Container Docker</th>
                      <th>Sektor Konsorsium</th>
                      <th>Mode / Fase PBFT</th>
                      <th>Tinggi Blok</th>
                      <th>Tip Block SHA-256</th>
                      <th>Verifikasi Watchdog</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(watchdogAudit?.nodeReports ?? []).map((rep: any, idx: number) => {
                      const liveNode = nodes.find((x) => x.nodeId === rep.nodeId);
                      return (
                        <tr key={rep.nodeId}>
                          <th>
                            <button
                              type="button"
                              className="btn btn-xs mono"
                              onClick={() => openInspectorModal(rep.nodeId)}
                            >
                              cr-{rep.nodeId} 🔍
                            </button>{' '}
                            <span>{rep.orgName}</span>
                          </th>
                          <td>{SECTOR_LABELS[liveNode?.sector ?? idx % 5]}</td>
                          <td className="mono">
                            {liveNode?.online ? `${liveNode.mode.toUpperCase()} · ${liveNode.phase}` : 'OFFLINE'}
                          </td>
                          <td className="mono">#{rep.height}</td>
                          <td className="mono">{shortHash(rep.tipHash, 10)}</td>
                          <td>
                            <span
                              className={`pill ${
                                rep.status === 'VERIFIED'
                                  ? 'ok'
                                  : rep.status === 'TAMPERED'
                                    ? 'danger'
                                    : 'warn'
                              }`}
                            >
                              {rep.status} {rep.reason ? `(${rep.reason})` : ''}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {watchdogAudit && (
                      <tr>
                        <th>cr-watchdog-univ (Read-Only)</th>
                        <td>UNIVERSITAS &amp; JURNALIS</td>
                        <td className="mono">REPLICA · MONITORING (400ms)</td>
                        <td className="mono">#{watchdogAudit.quorumHeight}</td>
                        <td className="mono">{shortHash(watchdogAudit.quorumTipHash, 10)}</td>
                        <td>
                          <span className="pill ok">QUORUM REFERENCE</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="caption-blocks"
                className="table-wrapper"
              >
                <table
                  className="data-table"
                  style={
                    {
                      '--label-2': '"View / Leader"',
                      '--label-3': '"Tipe Transaksi"',
                      '--label-4': '"PrevHash -> BlockHash"',
                      '--label-5': '"Kuorum Ed25519"',
                      '--label-6': '"Solana Tx"'
                    } as React.CSSProperties
                  }
                >
                  <caption id="caption-blocks">
                    Rantai Blok Konsorsium Terkomit (Disinkronkan dengan Settlement Solana Smart Contract)
                  </caption>
                  <thead>
                    <tr>
                      <th>Blok</th>
                      <th>View / Leader</th>
                      <th>Tipe Transaksi</th>
                      <th>Rantai Hash (Prev → Current SHA-256)</th>
                      <th>Tanda Tangan PBFT</th>
                      <th>Solana Settlement Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(snapshot?.watchdog?.replicaBlocks ?? [])].reverse().map((blk: any) => (
                      <tr key={blk.blockHash}>
                        <th className="mono">#{blk.height}</th>
                        <td className="mono">
                          V#{blk.view} · {blk.leaderId}
                        </td>
                        <td>
                          <strong>{blk.txType}</strong>
                        </td>
                        <td className="mono">
                          {shortHash(blk.prevHash, 6)} → <strong>{shortHash(blk.blockHash, 8)}</strong>
                        </td>
                        <td className="mono">
                          {blk.height === 0 ? 'GENESIS' : `${blk.commits?.length ?? 0}/7 Ed25519 Sigs`}
                        </td>
                        <td className="mono">
                          {blk.solanaSignature ? (
                            <a
                              href={
                                snapshot?.rpcUrl?.includes('devnet.solana.com')
                                  ? `https://explorer.solana.com/tx/${blk.solanaSignature}?cluster=devnet`
                                  : `https://explorer.solana.com/tx/${blk.solanaSignature}?cluster=custom&customUrl=${encodeURIComponent('http://localhost:8899')}`
                              }
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: 'var(--accent)' }}
                            >
                              {shortHash(blk.solanaSignature, 8)} ↗
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* TAB 2: END-TO-END RELIEF OPERATIONS */}
          <div
            ref={panelOpsRef}
            role="tabpanel"
            aria-labelledby="tab-operations"
            {...(activeTab !== 'operations' ? ({ hidden: 'until-found' } as any) : {})}
          >
            <div className="panel-inner">
              <div className="split-2">
                {/* 1. Create Campaign */}
                <div className="card">
                  <h3 className="card-title">A. Buka Kampanye Bencana (Validator BNPB/Konsorsium)</h3>
                  <div className="field-grid">
                    <label className="field">
                      <span>Judul Operasi Bencana</span>
                      <input value={campTitle} onChange={(e) => setCampTitle(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Lokasi Wilayah</span>
                      <input value={campLoc} onChange={(e) => setCampLoc(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Target Dana (SOL)</span>
                      <input type="number" step="0.5" value={campTarget} onChange={(e) => setCampTarget(e.target.value)} />
                    </label>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Menjalankan PBFT + CreateCampaign di Solana...', async () => {
                          const r = await callApi('/api/campaigns', {
                            title: campTitle,
                            location: campLoc,
                            targetSol: Number(campTarget)
                          });
                          notify('ok', `Kampanye #${r.campaignId} aktif on-chain! Tx: ${shortHash(r.metric.signature)}`);
                        })
                      }
                    >
                      + Buat Kampanye On-Chain
                    </button>
                  </div>
                </div>

                {/* 2. Public Donor Deposit */}
                <div className="card">
                  <h3 className="card-title">B. Donasi Publik ke Escrow PDA (Donatur / Crowdfunding)</h3>
                  <div className="field-grid">
                    <label className="field">
                      <span>Pilih Kampanye</span>
                      <select value={donateCampId} onChange={(e) => setDonateCampId(e.target.value)}>
                        {campaigns.map((c) => (
                          <option key={c.campaignId} value={c.campaignId}>
                            #{c.campaignId} — {c.title} (Saldo Escrow: {formatSol(c.escrowBalanceLamports)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Nominal Donasi (SOL)</span>
                      <input type="number" step="0.1" value={donateAmount} onChange={(e) => setDonateAmount(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Alias / Catatan (Di-hash SHA-256)</span>
                      <input value={donateAlias} onChange={(e) => setDonateAlias(e.target.value)} />
                    </label>
                  </div>
                  <div className="pill-row">
                    <button
                      type="button"
                      className="btn btn-ok"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Menyetor SOL ke Campaign Escrow PDA...', async () => {
                          const r = await callApi('/api/donate', {
                            campaignId: Number(donateCampId),
                            amountSol: Number(donateAmount),
                            donorName: donateAlias
                          });
                          notify('ok', `Donasi terkunci di Escrow PDA! Tx: ${shortHash(r.metric.signature)}`);
                        })
                      }
                    >
                      Donasi SOL ke Escrow (Instant Demo)
                    </button>
                    {walletPubkey && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={Boolean(busyMsg)}
                        onClick={donateViaPhantomDevnet}
                      >
                        Sign via Phantom Wallet
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="split-2">
                {/* 3. NGO Proposal */}
                <div className="card">
                  <h3 className="card-title">
                    C. Ajukan Proposal Pengadaan (NGO Proposer → Vendor Terverifikasi)
                  </h3>
                  <p className="brand-sub">
                    Separation of Duties ditegakkan Smart Contract: Pengusul ({shortHash(snapshot?.actors?.ngoProposer, 5)}) ≠ Vendor ({shortHash(snapshot?.actors?.verifiedVendor, 5)}) ≠ Validator. Saldo Dompet Vendor saat ini: <strong>{formatSol(onChain?.vendorBalanceLamports)}</strong>
                  </p>
                  <div className="field-grid">
                    <label className="field">
                      <span>Kampanye Sumber Dana</span>
                      <select value={propCampId} onChange={(e) => setPropCampId(e.target.value)}>
                        {campaigns.map((c) => (
                          <option key={c.campaignId} value={c.campaignId}>
                            #{c.campaignId} — Tersedia {formatSol(c.escrowBalanceLamports)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Nilai Kontrak Vendor (SOL)</span>
                      <input type="number" step="0.1" value={propAmount} onChange={(e) => setPropAmount(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Rincian Paket Logistik</span>
                      <input value={propDesc} onChange={(e) => setPropDesc(e.target.value)} />
                    </label>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Mendaftarkan ProcurementProposal PDA di Solana...', async () => {
                          const r = await callApi('/api/proposals', {
                            campaignId: Number(propCampId),
                            amountSol: Number(propAmount),
                            description: propDesc
                          });
                          notify('ok', `Proposal #${r.proposalId} terdaftar on-chain! Menunggu kuorum 5/7 validator.`);
                        })
                      }
                    >
                      Ajukan Proposal NGO
                    </button>
                  </div>
                </div>

                {/* 4. Client-Side SHA-256 Proof Checker */}
                <div className="card">
                  <h3 className="card-title">
                    D. Kalkulator Bukti Lapangan `SHA-256` (Patuh UU PDP — Zero PII On-Chain)
                  </h3>
                  <div className="field-grid">
                    <label className="field">
                      <span>Pilih File Foto / Berita Acara Serah Terima Lokal</span>
                      <input type="file" onChange={handleFileUploadForHash} />
                    </label>
                    <label className="field">
                      <span>Cocokkan terhadap Proposal ID</span>
                      <input value={verifyProposalId} onChange={(e) => setVerifyProposalId(e.target.value)} />
                    </label>
                  </div>
                  {computedPhotoHash && (
                    <div className="mono" style={{ fontSize: '0.74rem', wordBreak: 'break-all' }}>
                      <div>File: {computedFileName}</div>
                      <div>SHA-256: {computedPhotoHash}</div>
                      {verifyVerdict && (
                        <div style={{ color: verifyVerdict.startsWith('COCOK') ? 'var(--ok)' : 'var(--warn)', fontWeight: 700, marginTop: 4 }}>
                          {verifyVerdict}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Active Proposals & End-to-End Execution Table */}
              <div tabIndex={0} role="region" aria-labelledby="caption-proposals" className="table-wrapper">
                <table
                  className="data-table"
                  style={
                    {
                      '--label-2': '"Rincian & Nilai"',
                      '--label-3': '"Kuorum Validator (5/7)"',
                      '--label-4': '"Status Escrow"',
                      '--label-5': '"Bukti Lapangan (2/3)"',
                      '--label-6': '"Aksi Eksekusi"'
                    } as React.CSSProperties
                  }
                >
                  <caption id="caption-proposals">
                    Daftar Proposal Pengadaan On-Chain: Kuorum Konsorsium `5/7` → Pencairan Otomatis → Verifikasi Lapangan `2/3`
                  </caption>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Rincian &amp; Nilai</th>
                      <th>Suara Validator</th>
                      <th>Status Kontrak</th>
                      <th>Atestasi Bukti (2/3)</th>
                      <th>Aksi Konsorsium / Lapangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {proposals.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ color: 'var(--muted)' }}>
                          Belum ada proposal pengadaan. Setor donasi lalu klik &ldquo;Ajukan Proposal NGO&rdquo; di atas.
                        </td>
                      </tr>
                    )}
                    {proposals.map((p) => {
                      const pr = proofs.find((x) => x.proposal === p.pda);
                      const camp = campaigns.find((c) => c.pda === p.campaign);
                      const cId = camp?.campaignId ?? 1;
                      return (
                        <tr key={p.pda}>
                          <th className="mono">
                            Camp #{cId} · Prop #{p.proposalId}
                          </th>
                          <td>
                            <div>{p.description}</div>
                            <strong className="mono">{formatSol(p.amountLamports)}</strong>
                          </td>
                          <td className="mono">{p.approvalCount} / 5 Votes</td>
                          <td>
                            <span
                              className={`pill ${
                                p.status === 3 || p.status === 1
                                  ? 'ok'
                                  : p.status === 2
                                    ? 'danger'
                                    : 'warn'
                              }`}
                            >
                              {p.statusName}
                            </span>
                          </td>
                          <td className="mono">
                            {pr
                              ? `${pr.attestationCount}/3 (${pr.attestedRoles.join(', ')}) ${pr.verified ? '✔' : ''}`
                              : '0/3'}
                          </td>
                          <td>
                            <div className="pill-row">
                              {p.status === 0 && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-ok"
                                    disabled={Boolean(busyMsg)}
                                    onClick={() =>
                                      runAction(
                                        `Menjalankan konsensus PBFT 7 container + 5 tanda tangan validator di Solana...`,
                                        async () => {
                                          await callApi(`/api/proposals/${p.proposalId}/consensus`, {
                                            campaignId: cId
                                          });
                                          notify(
                                            'ok',
                                            `Kuorum 5/7 tercapai! Dana ${formatSol(p.amountLamports)} otomatis cair dari Escrow ke Vendor!`
                                          );
                                        }
                                      )
                                    }
                                  >
                                    Jalankan PBFT 5/7 &amp; Cairkan
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-danger"
                                    disabled={Boolean(busyMsg)}
                                    onClick={() =>
                                      runAction('Auditor BPK membekukan proposal di Solana...', async () => {
                                        await callApi(`/api/proposals/${p.proposalId}/dispute`, {
                                          campaignId: cId,
                                          reason: 'Indikasi mark-up harga terdeteksi Auditor BPK'
                                        });
                                        notify('ok', `Proposal #${p.proposalId} dibekukan secara real-time oleh BPK!`);
                                      })
                                    }
                                  >
                                    Freeze (BPK)
                                  </button>
                                </>
                              )}
                              {(p.status === 1 || p.status === 3) && (
                                <>
                                  {(['vendor', 'ngo', 'bpbd'] as const).map((role) => (
                                    <button
                                      key={role}
                                      type="button"
                                      className="btn btn-xs"
                                      disabled={
                                        Boolean(busyMsg) ||
                                        Boolean(pr?.attestedRoles?.includes(role.toUpperCase()))
                                      }
                                      onClick={() =>
                                        runAction(`Menandatangani bukti lapangan sebagai ${role.toUpperCase()}...`, async () => {
                                          await callApi(`/api/proposals/${p.proposalId}/proof`, {
                                            campaignId: cId,
                                            actorRole: role,
                                            photoSha256Hex: pr?.photoSha256 || computedPhotoHash || undefined
                                          });
                                          notify('ok', `Atestasi bukti lapangan ${role.toUpperCase()} tercatat di Solana!`);
                                        })
                                      }
                                    >
                                      Attest ({role.toUpperCase()})
                                    </button>
                                  ))}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* TAB 3: SECURITY BOSS LAB & SINTA BENCHMARKS */}
          <div
            ref={panelSecRef}
            role="tabpanel"
            aria-labelledby="tab-security"
            {...(activeTab !== 'security' ? ({ hidden: 'until-found' } as any) : {})}
          >
            <div className="panel-inner">
              <div className="split-2">
                <div className="card">
                  <h3 className="card-title">Simulasi Mitigasi Serangan On-Chain Sesuai AF3 (Boss 1–3)</h3>
                  <p className="brand-sub">
                    Setiap tombol mengeksekusi transaksi nyata terhadap Smart Contract Solana / container Docker dan merekam bukti penolakannya untuk laporan pengujian.
                  </p>
                  <div className="pill-row">
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Menguji serangan kolusi > 2 validator dalam 1 sektor...', async () => {
                          const r = await callApi('/api/security/test-sector-collusion', {});
                          notify('ok', `Serangan ditolak Smart Contract! (${r.report.latencyMs}ms)`);
                        })
                      }
                    >
                      Uji Boss 1: Kolusi Sektor (&gt;2 Node)
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Menguji konflik kepentingan NGO == Vendor...', async () => {
                          const r = await callApi('/api/security/test-conflict-of-interest', {});
                          notify('ok', `Self-dealing ditolak Smart Contract! (${r.report.latencyMs}ms)`);
                        })
                      }
                    >
                      Uji Kritik Sosial: NGO = Vendor
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Boolean(busyMsg)}
                      onClick={() =>
                        runAction('Menjalankan rotasi kunci validator bocor (CRL 5/7 Quorum)...', async () => {
                          const r = await callApi('/api/security/test-key-rotation', {});
                          notify('ok', `Rotasi CRL 5/7 sukses di Solana! (${r.report.latencyMs}ms)`);
                        })
                      }
                    >
                      Uji Boss 3: Rotasi Kunci Bocor (CRL 5/7)
                    </button>
                  </div>

                  {securityReports.length > 0 && (
                    <div className="mono" style={{ fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {securityReports.slice(0, 5).map((rep: any) => (
                        <div key={rep.id} className="wiretap-row ok">
                          <strong>✔ {rep.scenario}</strong> ({rep.latencyMs}ms)
                          <div style={{ color: 'var(--muted)', wordBreak: 'break-word' }}>
                            {rep.onChainError || `Tx Signatures: ${(rep.signatures || []).map((s: string) => shortHash(s)).join(', ')}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="card">
                  <div className="card-head">
                    <h3 className="card-title">Metrik Eksekusi Transaksi Solana (Bahan Jurnal SINTA Opsi C)</h3>
                    <button type="button" className="btn btn-xs btn-primary" onClick={copyMarkdownBenchmark}>
                      Salin Tabel Markdown
                    </button>
                  </div>
                  <div tabIndex={0} role="region" aria-labelledby="caption-metrics" className="table-wrapper">
                    <table
                      className="data-table"
                      style={
                        {
                          '--label-2': '"Slot"',
                          '--label-3': '"Biaya (Lamports)"',
                          '--label-4': '"Latensi"',
                          '--label-5': '"Signature"'
                        } as React.CSSProperties
                      }
                    >
                      <caption id="caption-metrics">
                        Rekaman Real-Time Biaya Transaksi (Fee Lamports) &amp; Latensi Konfirmasi per Instruksi
                      </caption>
                      <thead>
                        <tr>
                          <th>Instruksi</th>
                          <th>Slot</th>
                          <th>Biaya (Lamports)</th>
                          <th>Latensi</th>
                          <th>Tx Signature</th>
                        </tr>
                      </thead>
                      <tbody>
                        {metrics.map((m: any) => (
                          <tr key={m.signature}>
                            <th className="mono">{m.opcode}</th>
                            <td className="mono">#{m.slot}</td>
                            <td className="mono">{m.feeLamports.toLocaleString()}</td>
                            <td className="mono">{m.latencyMs} ms</td>
                            <td className="mono">
                              <a href={m.explorerUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                                {shortHash(m.signature, 7)} ↗
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* NATIVE MODAL DIALOG FOR PER-CONTAINER LEDGER VOLUME INSPECTION */}
      <dialog
        ref={dialogRef}
        aria-labelledby="inspector-dialog-title"
        {...({ closedby: 'any' } as any)}
      >
        <div className="card-head" style={{ marginBottom: 10 }}>
          <h1 id="inspector-dialog-title" className="card-title" style={{ fontSize: '1.05rem' }}>
            Docker Volume Ledger Inspector: cr-{inspectedNodeId}
          </h1>
          <form method="dialog">
            <button type="submit" className="btn btn-xs" autoFocus>
              Tutup (Esc)
            </button>
          </form>
        </div>
        {inspectedLedger ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="pill-row">
              <span className={`pill ${inspectedLedger.integrity?.valid ? 'ok' : 'danger'}`}>
                SHA-256 Chain Valid: {String(inspectedLedger.integrity?.valid)}
              </span>
              <span className="pill mono">Blocks: {inspectedLedger.blocks?.length ?? 0}</span>
              {inspectedLedger.integrity?.reason && (
                <span className="pill danger">{inspectedLedger.integrity.reason}</span>
              )}
            </div>
            <pre
              className="mono"
              style={{
                background: 'var(--surface-elev)',
                padding: 12,
                borderRadius: 8,
                maxHeight: '55vh',
                overflow: 'auto',
                fontSize: '0.74rem',
                margin: 0
              }}
            >
              {JSON.stringify(inspectedLedger.blocks, null, 2)}
            </pre>
          </div>
        ) : (
          <p className="brand-sub">Container sedang offline atau tidak dapat dijangkau.</p>
        )}
      </dialog>
    </div>
  );
}
