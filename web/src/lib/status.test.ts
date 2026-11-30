import { describe, expect, it } from 'vitest';
import { computeStatus, leaderIndexOf, type NodeView } from './status';

const IDS = ['val-0-bnpb', 'val-1-kemensos', 'val-2-baznas', 'val-3-bpk', 'val-4-ojk', 'val-5-bank', 'val-6-ngo'];
const ORGS = ['1. BNPB', '2. Kemensos', '3. BAZNAS', '4. BPK (Auditor)', '5. OJK', '6. Bank BUMN', '7. Konsorsium NGO/PMI'];

function node(i: number, over: Partial<NodeView> = {}): NodeView {
  return { nodeId: IDS[i], orgName: ORGS[i], nodeIndex: i, sector: 0, online: true, mode: 'healthy', blockHeight: 5, ...over };
}

const all7 = IDS.map((_, i) => node(i));

describe('leaderIndexOf', () => {
  it('derives the leader from the highest view among online validators', () => {
    const nodes = all7.map((n, i) => ({ ...n, view: i === 2 ? 10 : 2, online: i !== 2 }));
    expect(leaderIndexOf(nodes)).toBe(2);
  });
  it('returns null before any validator reports', () => {
    expect(leaderIndexOf([])).toBeNull();
  });
});

describe('computeStatus', () => {
  it('reports agreement when every validator is healthy', () => {
    expect(computeStatus(all7, [])).toEqual({
      tone: 'ok',
      headline: 'All 7 validators agree on block 5.',
      detail: 'The watchdog found no edited ledgers.'
    });
  });

  it('reports the loss of quorum, including before any data arrives', () => {
    expect(computeStatus([], [])).toEqual({
      tone: 'bad',
      headline: 'Only 0 of 7 validators are online.',
      detail: "The network can't approve anything until 5 are back."
    });
    const three = all7.map((n, i) => (i < 4 ? { ...n, online: false, mode: 'offline' as const } : n));
    expect(computeStatus(three, []).headline).toBe('Only 3 of 7 validators are online.');
  });

  it('puts a tampered ledger first and mentions other problems', () => {
    const withOffline = all7.map((n, i) => (i === 6 ? { ...n, online: false, mode: 'offline' as const } : n));
    expect(computeStatus(withOffline, ['val-3-bpk'])).toEqual({
      tone: 'bad',
      headline: "BPK's ledger no longer matches the other validators.",
      detail: 'Konsorsium NGO/PMI is offline. 6 of 7 still reach quorum.',
      repairNodeId: 'val-3-bpk'
    });
  });

  it('says the rest still agree when only the ledger is wrong', () => {
    expect(computeStatus(all7, ['val-3-bpk']).detail).toBe('The other 6 validators still agree.');
  });

  it('mentions a validator that is behind alongside a tampered ledger', () => {
    const lagging = all7.map((n, i) => (i === 0 ? { ...n, blockHeight: 8 } : n));
    expect(computeStatus(lagging, ['val-3-bpk'], ['val-0-bnpb']).detail).toBe('BNPB is behind at block 8. 7 of 7 still reach quorum.');
  });

  it('warns about a dishonest validator while quorum holds', () => {
    const byz = all7.map((n, i) => (i === 1 ? { ...n, mode: 'byzantine' as const } : n));
    expect(computeStatus(byz, [])).toEqual({
      tone: 'warn',
      headline: '7 of 7 validators are online, quorum still holds.',
      detail: 'Kemensos is sending conflicting votes.'
    });
  });

  it('warns when a validator is behind the others', () => {
    const behind = all7.map((n, i) => (i === 0 ? { ...n, blockHeight: 8 } : { ...n, blockHeight: 20 }));
    expect(computeStatus(behind, [], ['val-0-bnpb'])).toEqual({
      tone: 'warn',
      headline: '6 of 7 validators agree on block 20.',
      detail: 'BNPB is behind at block 8.'
    });
  });

  it('warns about an offline validator while quorum holds', () => {
    const off = all7.map((n, i) => (i === 0 ? { ...n, online: false, mode: 'offline' as const } : n));
    expect(computeStatus(off, [])).toEqual({
      tone: 'warn',
      headline: '6 of 7 validators are online, quorum still holds.',
      detail: 'BNPB is offline.'
    });
  });
});
