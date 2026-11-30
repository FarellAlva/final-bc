import { describe, expect, it } from 'vitest';
import { photoVerdict, proposalActions } from './proposals';

describe('photoVerdict', () => {
  it('confirms a matching photo', () => {
    expect(photoVerdict('aa', { photoSha256: 'aa' })).toEqual({ tone: 'ok', text: 'Matches the proof recorded on-chain.' });
  });
  it('flags a changed photo', () => {
    expect(photoVerdict('ab', { photoSha256: 'aa' })).toEqual({
      tone: 'bad',
      text: "Doesn't match the proof recorded on-chain. The file may have been changed."
    });
  });
  it('explains when no proof exists yet', () => {
    expect(photoVerdict('aa', null).tone).toBe('warn');
  });
});

describe('proposalActions', () => {
  it('offers voting and freezing while waiting for votes', () => {
    expect(proposalActions(0, [])).toEqual({ vote: true, freeze: true, attest: [] });
  });
  it('offers attestations for roles that have not signed after payment', () => {
    expect(proposalActions(1, ['VENDOR'])).toEqual({ vote: false, freeze: false, attest: ['ngo', 'bpbd'] });
  });
  it('offers nothing for frozen proposals', () => {
    expect(proposalActions(2, [])).toEqual({ vote: false, freeze: false, attest: [] });
  });
  it('still lets the remaining role attest after delivery', () => {
    expect(proposalActions(3, ['VENDOR', 'BPBD'])).toEqual({ vote: false, freeze: false, attest: ['ngo'] });
  });
});
