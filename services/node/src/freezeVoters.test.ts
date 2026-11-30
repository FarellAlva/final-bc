import { describe, expect, it } from 'vitest';
import { pickFreezeAuditors, type FreezeAuditorCandidate } from './freezeVoters.js';

const candidates = (overrides: Record<number, Partial<FreezeAuditorCandidate>> = {}): FreezeAuditorCandidate[] => [
  { index: 0, id: 'val-0-bnpb', orgName: '1. BNPB', sector: 0, online: true, mode: 'healthy', ...overrides[0] },
  { index: 1, id: 'val-1-kemensos', orgName: '2. Kemensos (Auditor)', sector: 2, online: true, mode: 'healthy', ...overrides[1] },
  { index: 2, id: 'val-2-baznas', orgName: '3. BAZNAS', sector: 1, online: true, mode: 'healthy', ...overrides[2] },
  { index: 3, id: 'val-3-bpk', orgName: '4. BPK (Auditor)', sector: 2, online: true, mode: 'healthy', ...overrides[3] },
  { index: 4, id: 'val-4-ojk', orgName: '5. OJK', sector: 3, online: true, mode: 'healthy', ...overrides[4] },
  { index: 5, id: 'val-5-bank', orgName: '6. Bank BUMN', sector: 3, online: true, mode: 'healthy', ...overrides[5] },
  { index: 6, id: 'val-6-ngo', orgName: '7. Konsorsium NGO/PMI', sector: 4, online: true, mode: 'healthy', ...overrides[6] }
];

describe('pickFreezeAuditors', () => {
  it('picks a single requested auditor and rejects non-auditors or duplicates', () => {
    expect(pickFreezeAuditors(candidates(), [], 'val-1-kemensos')).toEqual([1]);
    expect(pickFreezeAuditors(candidates(), [1], 'val-3-bpk')).toEqual([3]);
    expect(() => pickFreezeAuditors(candidates(), [1], 'val-1-kemensos')).toThrow('already voted to freeze');
    expect(() => pickFreezeAuditors(candidates(), [], 'val-0-bnpb')).toThrow('is not an auditor');
  });

  it('rejects offline or byzantine single auditors', () => {
    expect(() => pickFreezeAuditors(candidates({ 1: { online: false } }), [], 'val-1-kemensos')).toThrow('offline');
    expect(() => pickFreezeAuditors(candidates({ 3: { mode: 'byzantine' } }), [], 'val-3-bpk')).toThrow('conflicting-votes');
  });

  it('picks both auditors in operator mode, or only the remaining auditor after 1/2', () => {
    expect(pickFreezeAuditors(candidates(), [])).toEqual([1, 3]);
    expect(pickFreezeAuditors(candidates(), [1])).toEqual([3]);
    expect(pickFreezeAuditors(candidates(), [1, 3])).toEqual([]);
  });

  it('throws in operator mode if either remaining auditor is offline or byzantine', () => {
    expect(() => pickFreezeAuditors(candidates({ 1: { online: false } }), [])).toThrow(
      'Both auditors must be online and healthy to freeze a proposal'
    );
    expect(() => pickFreezeAuditors(candidates({ 3: { mode: 'byzantine' } }), [1])).toThrow(
      'Both auditors must be online and healthy to freeze a proposal'
    );
  });
});
