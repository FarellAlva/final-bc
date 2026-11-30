import { describe, expect, it } from 'vitest';
import {
  eventSentence,
  agoText,
  codeToText,
  explorerTxUrl,
  formatSol,
  friendlyError,
  nodeName,
  orgShortName,
  proposalStatus,
  securityScenarioTitle,
  shortHash
} from './format';

describe('formatSol', () => {
  it('shows two decimals with the unit', () => {
    expect(formatSol(1_400_000_000)).toBe('1.40 SOL');
  });
  it('treats missing amounts as zero', () => {
    expect(formatSol(undefined)).toBe('0.00 SOL');
  });
});

describe('shortHash', () => {
  it('keeps the head and tail of long values', () => {
    expect(shortHash('2bMyvkbo1M2UzhS8o5hTHgL9iBmzJtVnxYP3HB5QQZpv')).toBe('2bMyvk…QZpv');
  });
  it('shows a dash for missing values', () => {
    expect(shortHash(undefined)).toBe('—');
  });
  it('leaves short values alone', () => {
    expect(shortHash('abc')).toBe('abc');
  });
});

describe('orgShortName', () => {
  it('drops the list number and the role in brackets', () => {
    expect(orgShortName('4. BPK (Auditor)')).toBe('BPK');
    expect(orgShortName('6. Bank BUMN')).toBe('Bank BUMN');
    expect(orgShortName('7. Konsorsium NGO/PMI')).toBe('Konsorsium NGO/PMI');
  });
  it('returns an empty string when the name is missing', () => {
    expect(orgShortName(undefined)).toBe('');
  });
});

describe('nodeName', () => {
  it('maps validator ids to organisation names', () => {
    expect(nodeName('val-3-bpk')).toBe('BPK');
    expect(nodeName('val-6-ngo')).toBe('Konsorsium NGO/PMI');
  });
  it('falls back to the id for unknown nodes', () => {
    expect(nodeName('val-9-x')).toBe('val-9-x');
  });
});

describe('proposalStatus', () => {
  it('names each on-chain status in plain words', () => {
    expect(proposalStatus(0)).toEqual({ label: 'Waiting for votes', tone: 'warn' });
    expect(proposalStatus(1)).toEqual({ label: 'Paid to vendor', tone: 'ok' });
    expect(proposalStatus(2)).toEqual({ label: 'Frozen by auditors', tone: 'bad' });
    expect(proposalStatus(3)).toEqual({ label: 'Delivered', tone: 'ok' });
  });
  it('handles unknown codes', () => {
    expect(proposalStatus(9)).toEqual({ label: 'Unknown', tone: 'warn' });
  });
});

describe('eventSentence', () => {
  it('describes a committed block', () => {
    expect(eventSentence({ id: '1', kind: 'BLOCK_COMMITTED', ts: '', height: 5 })).toBe('Block 5 committed');
    expect(eventSentence({ id: '1', kind: 'BLOCK_COMMITTED', ts: '', height: 5, commitCount: 7 })).toBe(
      'Block 5 committed with 7 signatures'
    );
  });
  it('names the tampered validators from the watchdog alert', () => {
    expect(eventSentence({ id: '2', kind: 'WATCHDOG_TAMPER_ALERT', ts: '', tamperedNodes: ['val-3-bpk'] })).toBe(
      'Edited ledger detected on BPK'
    );
  });
  it('describes a donation with its amount and campaign', () => {
    expect(
      eventSentence({ id: '4', kind: 'DONATION_CONFIRMED', ts: '', amountLamports: 2_000_000_000, campaignId: 1 })
    ).toBe('Donation of 2.00 SOL received for campaign 1');
  });
  it('describes the campaign close steps', () => {
    expect(eventSentence({ id: '5', kind: 'CAMPAIGN_CLOSED', ts: '', campaignId: 3, destinationCampaignId: 4, amountLamports: 500_000_000 })).toBe(
      'Campaign 3 closed; 0.50 SOL moved to campaign 4'
    );
    expect(eventSentence({ id: '6', kind: 'CAMPAIGN_CLOSE_REQUESTED', ts: '', campaignId: 3, nodeId: 'val-0-bnpb' })).toBe(
      'BNPB asked to close campaign 3'
    );
    expect(eventSentence({ id: '7', kind: 'CAMPAIGN_CLOSE_FROZEN', ts: '', campaignId: 3 })).toBe(
      'BPK froze the close of campaign 3'
    );
  });
  it('describes Sepolia donations and anchors', () => {
    expect(eventSentence({ id: '8', kind: 'SEPOLIA_DONATION_RECEIVED', ts: '', amountWei: '50000000000000000', campaignId: 2 })).toBe(
      '0.0500 ETH donated on Sepolia to campaign 2'
    );
    expect(eventSentence({ id: '9', kind: 'SEPOLIA_LEDGER_ANCHORED', ts: '', height: 41 })).toBe('Ledger block 41 anchored on Sepolia');
    expect(eventSentence({ id: '10', kind: 'VALIDATOR_PROPOSAL_VOTE', ts: '', orgName: '1. BNPB', proposalId: 2, approvalCount: 3 })).toBe(
      'BNPB voted to approve proposal 2 (3 of 5)'
    );
    expect(eventSentence({ id: '11', kind: 'CAMPAIGN_CLOSE_VOTE', ts: '', nodeId: 'val-1-kemensos', campaignId: 1, approvalCount: 2 })).toBe(
      'Kemensos voted to close campaign 1 (2 of 5)'
    );
    expect(eventSentence({ id: '12', kind: 'CAMPAIGN_CLOSE_FROZEN', ts: '', nodeId: 'val-1-kemensos', campaignId: 1 })).toBe(
      'Kemensos froze the close of campaign 1'
    );
    expect(
      eventSentence({ id: '13', kind: 'AUDITOR_PROPOSAL_FREEZE_VOTE', ts: '', nodeId: 'val-1-kemensos', proposalId: 4, freezeVoteCount: 1 })
    ).toBe('Kemensos voted to freeze proposal 4 (1 of 2)');
    expect(eventSentence({ id: '14', kind: 'AUDITOR_PROPOSAL_FROZEN', ts: '', proposalId: 4 })).toBe(
      'Proposal 4 frozen by both auditors (2 of 2)'
    );
  });
  it('turns unknown kinds into readable text', () => {
    expect(eventSentence({ id: '3', kind: 'SOME_NEW_THING', ts: '' })).toBe('Some new thing');
  });
});

describe('agoText', () => {
  it('says how long ago something happened', () => {
    const now = Date.parse('2026-11-29T14:00:10Z');
    expect(agoText('2026-11-29T14:00:08Z', now)).toBe('2 s ago');
    expect(agoText('2026-11-29T13:58:10Z', now)).toBe('2 min ago');
  });
  it('says "just now" for future or very recent times and "—" for bad input', () => {
    const now = Date.parse('2026-11-29T14:00:10Z');
    expect(agoText('2026-11-29T14:00:11Z', now)).toBe('just now');
    expect(agoText('nope', now)).toBe('—');
  });
});

describe('securityScenarioTitle', () => {
  it('replaces course labels with plain test names', () => {
    expect(securityScenarioTitle('BOSS 1: Kolusi Sektor (> 2 Validator Pemerintah)')).toBe(
      'Too many validators from one sector'
    );
    expect(securityScenarioTitle('KRITIK SOSIAL AF3: Konflik Kepentingan (NGO = Vendor)')).toBe(
      'NGO acting as its own vendor'
    );
    expect(securityScenarioTitle('BOSS 3: Pencabutan & Rotasi Kunci Validator Bocor (CRL 5/7 Quorum)')).toBe(
      'Replacing a compromised key'
    );
  });
  it('strips a course prefix from scenarios it does not know', () => {
    expect(securityScenarioTitle('BOSS 4: Something else')).toBe('Something else');
  });
});

describe('explorerTxUrl', () => {
  it('links devnet transactions to the devnet explorer', () => {
    expect(explorerTxUrl('SIG', 'https://api.devnet.solana.com')).toBe('https://explorer.solana.com/tx/SIG?cluster=devnet');
  });
  it('links local transactions through a custom RPC on localhost', () => {
    expect(explorerTxUrl('SIG', 'http://solana-svm:8899')).toBe(
      'https://explorer.solana.com/tx/SIG?cluster=custom&customUrl=http%3A%2F%2Flocalhost%3A8899'
    );
  });
});

describe('codeToText', () => {
  it('turns codes into sentence case and keeps acronyms', () => {
    expect(codeToText('BPK_AUDITOR_FREEZE')).toBe('BPK auditor freeze');
    expect(codeToText('NGO_PROPOSAL_REGISTERED')).toBe('NGO proposal registered');
    expect(codeToText('APPROVE_AND_DISBURSE_ESCROW')).toBe('Approve and disburse escrow');
  });
  it('handles empty input', () => {
    expect(codeToText('')).toBe('');
  });
});

describe('friendlyError', () => {
  const raw = (code: string) =>
    `Simulation failed. \nMessage: Transaction simulation failed: Error processing Instruction 0: custom program error: ${code}. \nLogs: \n[\n  "Program log: Boss 1 Anti-Collusion triggered: sector 0 exceeds max quota 2"\n]. \nCatch the \`SendTransactionError\``;

  it('names the contract error instead of showing raw logs', () => {
    expect(friendlyError(raw('0x1775'))).toBe('The contract rejected it: more than 2 validators in one sector (error 6005)');
    expect(friendlyError(`Container val-1-kemensos failed on-chain vote: ${raw('0x177b')}`)).toBe(
      "The contract rejected it: the proposal isn't in a state that allows this (error 6011)"
    );
  });
  it('names the campaign close errors', () => {
    expect(friendlyError(raw('0x1781'))).toBe('The contract rejected it: this campaign is closed (error 6017)');
    expect(friendlyError(raw('0x1782'))).toBe(
      'The contract rejected it: the receiving campaign must be a different, active campaign (error 6018)'
    );
    expect(friendlyError(raw('0x1783'))).toBe(
      'The contract rejected it: this campaign already has a close request in progress or is closed (error 6019)'
    );
  });
  it('never leaks course labels from program logs', () => {
    expect(friendlyError(raw('0x1775'))).not.toMatch(/boss/i);
  });
  it('keeps the first line of other errors', () => {
    expect(friendlyError('HTTP 500\nstack trace')).toBe('HTTP 500');
  });
  it('handles unknown contract codes', () => {
    expect(friendlyError(raw('0x1'))).toBe('The contract rejected it (error 1)');
  });
});
