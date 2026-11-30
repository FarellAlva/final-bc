// Security test: a validator of a DIFFERENT consortium must not be able to vote on, or freeze,
// a close request of our consortium's campaign. Anyone can create a consortium (its PDA is
// seeded by any authority), so the contract must tie the campaign to the consortium it checks.
// Needs the full Docker stack (npm run docker:up).

import assert from 'node:assert/strict';
import fs from 'node:fs';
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

const GATEWAY = process.env.GATEWAY_URL || 'http://localhost:4000';
const RPC = process.env.SOLANA_RPC || 'http://localhost:8899';

async function api(path, body) {
  const res = await fetch(`${GATEWAY}${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && json.ok !== false, data: json };
}

const manifest = JSON.parse(fs.readFileSync(new URL('../keys/public-manifest.json', import.meta.url), 'utf8'));
const programId = new PublicKey(manifest['program-chainrelief'].pubkey);
const conn = new Connection(RPC, 'confirmed');

async function fund(kp) {
  const sig = await conn.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, 'confirmed');
}

/** Sends one instruction; returns the error text, or '' on success. */
async function send(ix, signers) {
  try {
    await sendAndConfirmTransaction(conn, new Transaction().add(ix), signers, { commitment: 'confirmed' });
    return '';
  } catch (err) {
    return String(err?.message ?? err);
  }
}

async function runTests() {
  console.log('=== Close campaign: cross-consortium attack tests ===');

  // Our consortium: a campaign with a close request waiting for votes.
  const x = await api('/api/campaigns', { title: 'Attack target X', location: 'Test', targetSol: 5 });
  const y = await api('/api/campaigns', { title: 'Attack dest Y', location: 'Test', targetSol: 5 });
  assert.ok(x.ok && y.ok, 'create campaigns');
  const X = x.data.campaignId;
  const Y = y.data.campaignId;
  await api('/api/donate', { campaignId: X, amountSol: 1, donorName: 'attack test' });
  const req = await api(`/api/campaigns/${X}/close`, { requesterNodeId: 'val-0-bnpb', destinationCampaignId: Y, reason: 'attack test' });
  assert.equal(req.ok, true, `close request: ${JSON.stringify(req.data)}`);
  const closure = req.data.closure;
  const campaignPda = new PublicKey(closure.campaign);
  const destinationPda = new PublicKey(closure.destination);
  const closurePda = new PublicKey(closure.pda);

  // The attacker's own consortium: 7 attacker keys, auditor in sector 2.
  const authority = Keypair.generate();
  const validators = Array.from({ length: 7 }, () => Keypair.generate());
  const sectors = [0, 0, 1, 2, 3, 3, 4];
  const [ngo, bpbd, vendor] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  await fund(authority);
  const [attackerConsortium] = PublicKey.findProgramAddressSync([Buffer.from('consortium'), authority.publicKey.toBuffer()], programId);
  const init = Buffer.alloc(1 + 359);
  init[0] = 0;
  validators.forEach((v, i) => {
    v.publicKey.toBuffer().copy(init, 1 + i * 33);
    init[1 + i * 33 + 32] = sectors[i];
  });
  ngo.publicKey.toBuffer().copy(init, 1 + 231);
  bpbd.publicKey.toBuffer().copy(init, 1 + 263);
  vendor.publicKey.toBuffer().copy(init, 1 + 295);
  validators[3].publicKey.toBuffer().copy(init, 1 + 327);
  const initErr = await send(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },
        { pubkey: attackerConsortium, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
      ],
      data: init
    }),
    [authority]
  );
  assert.equal(initErr, '', `attacker consortium init failed: ${initErr}`);
  console.log('[PASS] An attacker can create a separate consortium (expected; the PDA is open to any authority)');

  // Attack 1: vote on our closure with the attacker's validator and consortium.
  const voteErr = await send(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: validators[0].publicKey, isSigner: true, isWritable: false },
        { pubkey: attackerConsortium, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: true },
        { pubkey: destinationPda, isSigner: false, isWritable: true },
        { pubkey: closurePda, isSigner: false, isWritable: true }
      ],
      data: Buffer.from([10])
    }),
    [authority, validators[0]]
  );
  assert.ok(voteErr.includes('0x1771'), `A foreign validator's close vote must be rejected with InvalidPda (6001), got: ${voteErr || 'success'}`);
  console.log('[PASS] A validator of another consortium cannot vote on our close request');

  // Attack 2: freeze our closure with the attacker's auditor.
  const evidence = Buffer.alloc(33, 7);
  evidence[0] = 11;
  const freezeErr = await send(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: validators[3].publicKey, isSigner: true, isWritable: false },
        { pubkey: attackerConsortium, isSigner: false, isWritable: false },
        { pubkey: campaignPda, isSigner: false, isWritable: false },
        { pubkey: closurePda, isSigner: false, isWritable: true }
      ],
      data: evidence
    }),
    [authority, validators[3]]
  );
  assert.ok(freezeErr.includes('0x1771'), `A foreign auditor's freeze must be rejected with InvalidPda (6001), got: ${freezeErr || 'success'}`);
  console.log('[PASS] An auditor of another consortium cannot freeze our close request');

  const after = (await api('/api/snapshot')).data.onChain.closures.find((c) => c.campaignId === X);
  assert.equal(after.statusName, 'VOTING');
  assert.equal(after.approvalCount, 0, 'No foreign vote may be counted');
  console.log('[PASS] Our close request is untouched: still voting, 0 votes');

  console.log('\nALL CLOSE-CAMPAIGN ATTACK TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
