import { describe, expect, it } from 'vitest';
import {
  anchorPayload,
  readyToRecord,
  donationPayload,
  eventKey,
  mergeSepoliaConfig,
  parseDeployment,
  recordedSepoliaKeys,
  totalSepoliaWei,
  unseenEvents
} from './sepoliaCore.js';

const ABI = [{ type: 'function', name: 'donate' }];
const HASH = 'ab'.repeat(32);

describe('parseDeployment', () => {
  it('accepts a filled-in Sepolia deployment', () => {
    const r = parseDeployment({ chainId: 11155111, address: '0x' + '1'.repeat(40), deployBlock: 7, abi: ABI });
    expect(r).toEqual({ ok: true, deployment: { chainId: 11155111, address: '0x' + '1'.repeat(40), deployBlock: 7, abi: ABI } });
  });
  it('explains what is missing', () => {
    expect(parseDeployment({ chainId: 11155111, address: '', deployBlock: 0, abi: ABI })).toEqual({ ok: false, reason: 'no contract address yet' });
    expect(parseDeployment({ chainId: 1, address: '0x' + '1'.repeat(40), deployBlock: 0, abi: ABI })).toEqual({ ok: false, reason: 'wrong chain id 1' });
    expect(parseDeployment({ chainId: 11155111, address: '0x' + '1'.repeat(40), deployBlock: 0 })).toEqual({ ok: false, reason: 'missing ABI' });
    expect(parseDeployment(null)).toEqual({ ok: false, reason: 'no contract address yet' });
  });
});

describe('event dedupe', () => {
  const events = [
    { txHash: '0xaa', logIndex: 0 },
    { txHash: '0xaa', logIndex: 1 },
    { txHash: '0xbb', logIndex: 0 }
  ];

  it('keys events by transaction and log index', () => {
    expect(eventKey('0xaa', 1)).toBe('0xaa:1');
  });

  it('skips events the ledger already recorded, e.g. after a gateway restart', () => {
    const blocks = [
      { txType: 'SEPOLIA_DONATION_RECEIVED', payload: { eventKey: '0xaa:0' } },
      { txType: 'SEPOLIA_LEDGER_ANCHORED', payload: { eventKey: '0xbb:0' } },
      { txType: 'CREATE_CAMPAIGN', payload: { eventKey: '0xaa:1' } }
    ];
    const recorded = recordedSepoliaKeys(blocks);
    expect([...recorded].sort()).toEqual(['0xaa:0', '0xbb:0']);
    expect(unseenEvents(events, recorded)).toEqual([{ txHash: '0xaa', logIndex: 1 }]);
  });
});

describe('donationPayload', () => {
  const ev = { txHash: '0xcc', logIndex: 2, campaignId: 3, donor: '0xD0', amountWei: 50000000000000000n, noteHash: '0x' + HASH };

  it('records an active campaign', () => {
    expect(donationPayload(ev, [{ campaignId: 3, active: true }])).toEqual({
      eventKey: '0xcc:2',
      txHash: '0xcc',
      campaignId: 3,
      donor: '0xD0',
      amountWei: '50000000000000000',
      noteHash: '0x' + HASH,
      campaignStatus: 'active'
    });
  });
  it('flags closed and unknown campaigns', () => {
    expect(donationPayload(ev, [{ campaignId: 3, active: false }]).campaignStatus).toBe('closed');
    expect(donationPayload(ev, []).campaignStatus).toBe('unknown');
  });
});

describe('anchorPayload', () => {
  const ev = { txHash: '0xdd', logIndex: 0, height: 41, blockHash: '0x' + HASH.toUpperCase(), anchoredBy: '0xOwner' };

  it('matches the quorum ledger block at that height, ignoring case and 0x', () => {
    expect(anchorPayload(ev, (h) => (h === 41 ? HASH : undefined))).toEqual({
      eventKey: '0xdd:0',
      txHash: '0xdd',
      height: 41,
      blockHash: '0x' + HASH.toUpperCase(),
      anchoredBy: '0xOwner',
      matchesQuorum: true
    });
  });
  it('reports a mismatch when the ledger changed', () => {
    expect(anchorPayload(ev, () => 'ff'.repeat(32)).matchesQuorum).toBe(false);
  });
  it('is null when the height is not in the ledger', () => {
    expect(anchorPayload(ev, () => undefined).matchesQuorum).toBeNull();
  });
});

describe('readyToRecord', () => {
  it('waits until both the ledgers and the Solana campaigns are loaded', () => {
    const blocks = [{ txType: 'GENESIS_CONSORTIUM_CHARTER', payload: {} }];
    expect(readyToRecord([], [])).toBe(false);
    expect(readyToRecord(blocks, null)).toBe(false);
    expect(readyToRecord(blocks, [])).toBe(true);
  });
});

describe('mergeSepoliaConfig', () => {
  const base = { chainId: 11155111, address: '', deployBlock: 0, abi: ABI };
  const defaultRpc = 'https://ethereum-sepolia-rpc.publicnode.com';

  it('merges runtime overrides while preserving base ABI and chainId', () => {
    const addr = '0x' + 'a'.repeat(40);
    const r = mergeSepoliaConfig(base, { address: addr, deployBlock: 7500123, rpcUrl: 'https://rpc.sepolia.org' }, defaultRpc);
    expect(r).toEqual({
      ok: true,
      config: { rpcUrl: 'https://rpc.sepolia.org', address: addr, deployBlock: 7500123, chainId: 11155111, abi: ABI }
    });
  });

  it('allows clearing contract address back to empty string', () => {
    const r = mergeSepoliaConfig({ ...base, address: '0x' + '1'.repeat(40) }, { address: '' }, defaultRpc);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.address).toBe('');
  });

  it('rejects malformed addresses, RPC URLs, and negative deploy blocks', () => {
    expect(mergeSepoliaConfig(base, { address: '0x123' }, defaultRpc).ok).toBe(false);
    expect(mergeSepoliaConfig(base, { rpcUrl: 'ftp://bad' }, defaultRpc).ok).toBe(false);
    expect(mergeSepoliaConfig(base, { deployBlock: -5 }, defaultRpc).ok).toBe(false);
  });
});

describe('totalSepoliaWei', () => {
  it('sums campaign wei amounts using bigint precision', () => {
    expect(totalSepoliaWei({ 1: '100000000000000000', 2: '250000000000000000' })).toBe('350000000000000000');
    expect(totalSepoliaWei({})).toBe('0');
  });
});
