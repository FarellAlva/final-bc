// End-to-end tests for closing a campaign by a 5-of-7 validator vote.
// Needs the full Docker stack running (npm run docker:up).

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

async function waitForBootstrap(timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await api('/api/snapshot');
      if (r.ok && r.data?.onChain?.consortium && (r.data?.nodes ?? []).filter((n) => n.online).length >= 5) {
        return r.data;
      }
    } catch {
      // gateway not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Timed out waiting for the cluster and Solana bootstrap');
}

/** The contract's custom errors arrive as "custom program error: 0x17xx". */
function failedWith(res, code) {
  const text = JSON.stringify(res.data);
  return !res.ok && (text.includes(`0x${code.toString(16)}`) || text.includes(String(code)));
}

async function onChain() {
  const r = await api('/api/snapshot');
  return r.data.onChain;
}

const campaignOf = (state, id) => state.campaigns.find((c) => c.campaignId === id);
const closureOf = (state, id) => (state.closures ?? []).find((c) => c.campaignId === id);

async function newCampaign(title) {
  const r = await api('/api/campaigns', { title, location: 'Test', targetSol: 5 });
  assert.equal(r.ok, true, `Create campaign failed: ${JSON.stringify(r.data)}`);
  return r.data.campaignId;
}

async function runTests() {
  console.log('=== Close campaign end-to-end tests ===');
  const snap = await waitForBootstrap();
  for (const n of snap.nodes) await api(`/api/nodes/${n.nodeId}/mode`, { mode: 'healthy' });

  const A = await newCampaign('Close test A');
  const B = await newCampaign('Close test B');
  const C = await newCampaign('Close test C');
  const don = await api('/api/donate', { campaignId: A, amountSol: 1, donorName: 'Close test donor' });
  assert.equal(don.ok, true, `Donate failed: ${JSON.stringify(don.data)}`);
  console.log(`[PASS] Created campaigns A=${A}, B=${B}, C=${C} and donated 1 SOL to A`);

  const self = await api(`/api/campaigns/${A}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: A, reason: 'self' });
  assert.ok(failedWith(self, 6018), `Closing into itself must fail with 6018: ${JSON.stringify(self.data)}`);
  console.log('[PASS] A campaign cannot move its SOL into itself (6018)');

  const req = await api(`/api/campaigns/${A}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: B, reason: 'Relief finished' });
  assert.equal(req.ok, true, `Close request failed: ${JSON.stringify(req.data)}`);
  assert.equal(req.data.closure.statusName, 'VOTING');
  console.log('[PASS] Close requested by BNPB, now voting');

  const again = await api(`/api/campaigns/${A}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: B, reason: 'again' });
  assert.ok(failedWith(again, 6019), `Second request while voting must fail with 6019: ${JSON.stringify(again.data)}`);
  console.log('[PASS] A second request while voting is rejected (6019)');

  const freeze = await api(`/api/campaigns/${A}/close/freeze`, { evidence: 'Unsettled vendor invoice' });
  assert.equal(freeze.ok, true, `Freeze failed: ${JSON.stringify(freeze.data)}`);
  assert.equal(closureOf(await onChain(), A).statusName, 'FROZEN');
  const reReq = await api(`/api/campaigns/${A}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: B, reason: 'Invoice settled' });
  assert.equal(reReq.ok, true, `Re-request after freeze failed: ${JSON.stringify(reReq.data)}`);
  assert.equal(reReq.data.closure.statusName, 'VOTING');
  console.log('[PASS] BPK froze the close; a new request after the freeze is voting again');

  const prop = await api('/api/proposals', { campaignId: A, amountSol: 0.1, description: 'Pending at close time' });
  assert.equal(prop.ok, true, `Create proposal failed: ${JSON.stringify(prop.data)}`);

  const before = await onChain();
  const bBefore = campaignOf(before, B);
  const cons = await api(`/api/campaigns/${A}/close/consensus`, {});
  assert.equal(cons.ok, true, `Close consensus failed: ${JSON.stringify(cons.data)}`);
  const after = await onChain();
  const closure = closureOf(after, A);
  assert.equal(closure.statusName, 'CLOSED');
  assert.equal(campaignOf(after, A).active, false, 'A must be inactive');
  assert.ok(!closure.approvedValidatorIndices.includes(0), 'The requester (index 0) must not vote');
  assert.equal(campaignOf(after, B).escrowBalanceLamports, bBefore.escrowBalanceLamports + closure.amountMoved);
  assert.equal(campaignOf(after, B).totalDonated, bBefore.totalDonated, "B's donated total must not change");
  assert.ok(closure.amountMoved > 0, 'A had SOL left to move');
  console.log(`[PASS] 5 of 7 closed A and moved ${closure.amountMoved} lamports to B without counting it as donations`);

  const vote = await api(`/api/proposals/${prop.data.proposalId}/consensus`, { campaignId: A });
  assert.ok(failedWith(vote, 6017), `Voting on a closed campaign's proposal must fail with 6017: ${JSON.stringify(vote.data)}`);
  const lateDon = await api('/api/donate', { campaignId: A, amountSol: 0.1, donorName: 'Late donor' });
  assert.equal(lateDon.ok, false, 'Donating to a closed campaign must fail');
  console.log('[PASS] A closed campaign rejects proposal votes (6017) and donations');

  const reqC = await api(`/api/campaigns/${C}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: B, reason: 'Never funded' });
  assert.equal(reqC.ok, true, `Close request for C failed: ${JSON.stringify(reqC.data)}`);
  const consC = await api(`/api/campaigns/${C}/close/consensus`, {});
  assert.equal(consC.ok, true, `Close consensus for C failed: ${JSON.stringify(consC.data)}`);
  const closureC = closureOf(await onChain(), C);
  assert.equal(closureC.statusName, 'CLOSED');
  assert.equal(closureC.amountMoved, 0);
  console.log('[PASS] A campaign with nothing left closes and moves 0');

  const intoClosed = await api(`/api/campaigns/${B}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: C, reason: 'into closed' });
  assert.ok(failedWith(intoClosed, 6018), `Moving SOL into a closed campaign must fail with 6018: ${JSON.stringify(intoClosed.data)}`);
  console.log('[PASS] SOL cannot be moved into a closed campaign (6018)');

  console.log('\nALL CLOSE-CAMPAIGN TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
