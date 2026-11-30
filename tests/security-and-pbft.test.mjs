// Module 4 (Andrew Jatzen Lay - 2310101010):
// End-to-End Automated Test Suite for Multi-Container PBFT + Solana Smart Contract + Boss 1-3 Security

import assert from 'node:assert/strict';

const GATEWAY = process.env.GATEWAY_URL || 'http://localhost:4000';

async function api(path, body) {
  const res = await fetch(`${GATEWAY}${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && json.ok !== false, status: res.status, data: json };
}

async function waitForBootstrap(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await api('/api/snapshot');
      if (
        r.ok &&
        r.data?.onChain?.consortium &&
        Array.isArray(r.data?.nodes) &&
        r.data.nodes.filter((n) => n.online).length >= 5
      ) {
        return r.data;
      }
    } catch {
      // Wait
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Timed out waiting for multi-container cluster & Solana bootstrap');
}

async function runTests() {
  console.log('=== ChainRelief Multi-Container PBFT + Solana Automated Test Suite ===');
  const snap0 = await waitForBootstrap();
  console.log(`[PASS] Cluster bootstrapped: ${snap0.nodes.filter((n) => n.online).length}/7 validators online, Consortium PDA=${snap0.onChain.consortium.pda}`);

  // Ensure all 7 nodes start healthy
  for (const n of snap0.nodes) {
    await api(`/api/nodes/${n.nodeId}/mode`, { mode: 'healthy' });
  }

  // Test 1: Boss 1 Anti-Collusion Sector Quota (> 2 validators in 1 sector MUST revert on-chain)
  const boss1 = await api('/api/security/test-sector-collusion', {});
  assert.equal(boss1.ok, true, 'Boss 1 sector collusion test endpoint should succeed');
  assert.equal(boss1.data.report.mitigated, true);
  console.log(`[PASS] Boss 1 Mitigated: >2 validators in Government sector rejected on-chain (${boss1.data.report.latencyMs}ms)`);

  // Test 2: AF3 Social Critique — Separation of Duties / Conflict of Interest (NGO == Vendor MUST revert)
  const coi = await api('/api/security/test-conflict-of-interest', {});
  assert.equal(coi.ok, true);
  assert.equal(coi.data.report.mitigated, true);
  console.log(`[PASS] Separation of Duties Mitigated: NGO self-dealing as Vendor rejected on-chain (${coi.data.report.latencyMs}ms)`);

  // Test 3: Public Donation into Campaign #1 Escrow Vault PDA
  const don = await api('/api/donate', {
    campaignId: 1,
    amountSol: 2.0,
    donorName: 'Automated Test Donor'
  });
  assert.equal(don.ok, true, `Donate failed: ${JSON.stringify(don.data)}`);
  console.log(`[PASS] Donation locked in Solana Escrow PDA: tx=${don.data.metric.signature} (${don.data.metric.latencyMs}ms)`);

  // Test 4: Boss 2 Fault Tolerance & View Change — Crash Leader (val-0) + Set 1 Byzantine (val-1) -> f=2 faults, 5/7 honest still commits!
  await api('/api/nodes/val-0-bnpb/mode', { mode: 'offline' });
  await api('/api/nodes/val-1-kemensos/mode', { mode: 'byzantine' });

  const prop = await api('/api/proposals', {
    campaignId: 1,
    amountSol: 0.6,
    description: 'Uji Pencairan Tahan 2 Node Bermasalah (f=2)'
  });
  assert.equal(prop.ok, true, `Create proposal failed: ${JSON.stringify(prop.data)}`);
  const proposalId = prop.data.proposalId;

  const cons = await api(`/api/proposals/${proposalId}/consensus`, { campaignId: 1 });
  assert.equal(cons.ok, true, `5/7 PBFT + Solana approval failed under f=2 faults: ${JSON.stringify(cons.data)}`);
  console.log(`[PASS] Boss 2 Byzantine & Leader Crash Survived (f=2): ViewChange=${cons.data.pbft.viewChangesTriggered}, 5/7 On-Chain Escrow Auto-Released!`);

  // Restore all 7 nodes healthy
  await api('/api/nodes/val-0-bnpb/mode', { mode: 'healthy' });
  await api('/api/nodes/val-1-kemensos/mode', { mode: 'healthy' });

  // Test 5: Boss 3 Anti-Garbage-Data — 2-of-3 Multi-Party Field Proof + Hash Mismatch Rejection
  const p1 = await api(`/api/proposals/${proposalId}/proof`, {
    campaignId: 1,
    actorRole: 'vendor',
    photoSha256Hex: 'a'.repeat(64),
    qrBatchSha256Hex: 'b'.repeat(64),
    geotagPseudonymSha256Hex: 'c'.repeat(64)
  });
  assert.equal(p1.ok, true, `Vendor proof anchor failed: ${JSON.stringify(p1.data)}`);

  // Forged photo hash (1 byte changed) from NGO MUST be rejected on-chain!
  const forged = await api(`/api/proposals/${proposalId}/proof`, {
    campaignId: 1,
    actorRole: 'ngo',
    photoSha256Hex: 'f' + 'a'.repeat(63),
    qrBatchSha256Hex: 'b'.repeat(64),
    geotagPseudonymSha256Hex: 'c'.repeat(64)
  });
  assert.equal(forged.ok, false, 'Forged photo SHA-256 must be rejected by Solana Smart Contract!');
  console.log('[PASS] Boss 3 Anti-Garbage-Data: Forged field photo SHA-256 rejected on-chain!');

  // Matching 2nd attestation from BPBD finalizes delivery (2-of-3)!
  const p2 = await api(`/api/proposals/${proposalId}/proof`, {
    campaignId: 1,
    actorRole: 'bpbd',
    photoSha256Hex: 'a'.repeat(64),
    qrBatchSha256Hex: 'b'.repeat(64),
    geotagPseudonymSha256Hex: 'c'.repeat(64)
  });
  assert.equal(p2.ok, true, `BPBD 2/3 attestation failed: ${JSON.stringify(p2.data)}`);
  console.log('[PASS] 2-of-3 Multi-Party Field Proof verified & finalized on-chain!');

  // Test 6: Real-time 2-of-2 Auditor Dispute Freeze before funds leave Escrow
  const badProp = await api('/api/proposals', {
    campaignId: 1,
    amountSol: 0.25,
    description: 'Pengadaan Mencurigakan untuk Uji Freeze 2/2 Auditor'
  });
  assert.equal(badProp.ok, true);

  // Non-auditor MUST be rejected
  const nonAuditorFreeze = await api(`/api/proposals/${badProp.data.proposalId}/dispute`, {
    campaignId: 1,
    auditorNodeId: 'val-0-bnpb',
    reason: 'Unauthorized freeze attempt'
  });
  assert.equal(nonAuditorFreeze.ok, false, 'Non-auditor must not be allowed to vote to freeze!');

  // 1st auditor vote (Kemensos): 1/2 — proposal must NOT be frozen yet
  const freeze1 = await api(`/api/proposals/${badProp.data.proposalId}/dispute`, {
    campaignId: 1,
    auditorNodeId: 'val-1-kemensos',
    reason: 'Mark-up harga terdeteksi real-time oleh Kemensos'
  });
  assert.equal(freeze1.ok, true, `First auditor freeze vote failed: ${JSON.stringify(freeze1.data)}`);
  assert.equal(freeze1.data.freezeVoteCount, 1, 'Expected 1/2 freeze votes after first auditor');
  assert.equal(freeze1.data.frozen, false, 'Single auditor vote must not freeze proposal yet');

  // Same auditor voting twice MUST be rejected
  const dupFreeze = await api(`/api/proposals/${badProp.data.proposalId}/dispute`, {
    campaignId: 1,
    auditorNodeId: 'val-1-kemensos',
    reason: 'Duplicate freeze vote'
  });
  assert.equal(dupFreeze.ok, false, 'Same auditor must not be able to cast both freeze votes!');

  // 2nd auditor vote (BPK): 2/2 — proposal is now FROZEN on-chain
  const freeze2 = await api(`/api/proposals/${badProp.data.proposalId}/dispute`, {
    campaignId: 1,
    auditorNodeId: 'val-3-bpk',
    reason: 'Mark-up harga dikonfirmasi real-time oleh BPK'
  });
  assert.equal(freeze2.ok, true, `Second auditor freeze vote failed: ${JSON.stringify(freeze2.data)}`);
  assert.equal(freeze2.data.freezeVoteCount, 2, 'Expected 2/2 freeze votes after second auditor');
  assert.equal(freeze2.data.frozen, true, 'Proposal must be frozen once both auditors vote');

  const blockedConsensus = await api(`/api/proposals/${badProp.data.proposalId}/consensus`, {
    campaignId: 1
  });
  assert.equal(blockedConsensus.ok, false, 'Frozen proposal must not disburse funds!');
  console.log('[PASS] Real-Time 2-of-2 Auditor Freeze (Kemensos + BPK) blocked disbursement on-chain!');

  // Test 7: Container DB Tamper Detection by Watchdog + Quorum Repair
  await api('/api/nodes/val-2-baznas/tamper', {});
  await new Promise((r) => setTimeout(r, 900));
  const snapTamper = await api('/api/snapshot');
  assert.ok(
    snapTamper.data.watchdog.audit.tamperedNodes.includes('val-2-baznas'),
    'Watchdog container must detect tampered local ledger!'
  );
  await api('/api/nodes/val-2-baznas/repair', {});
  await new Promise((r) => setTimeout(r, 900));
  const snapRepaired = await api('/api/snapshot');
  assert.ok(!snapRepaired.data.watchdog.audit.tamperedNodes.includes('val-2-baznas'));
  console.log('[PASS] Watchdog Container detected unauthorized DB edit in <1s & repaired from quorum!');

  // Test 8: Boss 3 CRL Compromised Validator Key Rotation (5/7 Quorum)
  const crl = await api('/api/security/test-key-rotation', {});
  assert.equal(crl.ok, true);
  console.log('[PASS] Boss 3 CRL Key Rotation executed on Solana with 5/7 validator quorum!');

  console.log('\nALL 8 END-TO-END & SECURITY TESTS PASSED 100%!');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
