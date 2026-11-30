import { describe, expect, it } from 'vitest';
import { anchorButtonState, anchorStatusText } from './anchor';

const OWNER = '0xAbCd000000000000000000000000000000001234';
const okSepolia = { state: 'ok', owner: OWNER };
const evm = (address: string) => ({ kind: 'evm' as const, name: 'MetaMask', address, provider: {} });

describe('anchorButtonState', () => {
  it('needs Sepolia to be configured', () => {
    expect(anchorButtonState(evm(OWNER), { state: 'not-configured' })).toEqual({ enabled: false, hint: 'Sepolia is not configured' });
    expect(anchorButtonState(evm(OWNER), undefined)).toEqual({ enabled: false, hint: 'Sepolia is not configured' });
  });
  it('needs MetaMask connected', () => {
    expect(anchorButtonState(null, okSepolia)).toEqual({ enabled: false, hint: 'Connect MetaMask to anchor' });
    expect(anchorButtonState({ kind: 'solana', name: 'Phantom', address: 'So1', provider: {} }, okSepolia)).toEqual({
      enabled: false,
      hint: 'Connect MetaMask to anchor'
    });
  });
  it('only the contract owner can anchor', () => {
    expect(anchorButtonState(evm('0x9999000000000000000000000000000000009999'), okSepolia)).toEqual({
      enabled: false,
      hint: 'Only the contract owner (0xAbCd…1234) can anchor'
    });
  });
  it('is enabled for the owner, compared without case', () => {
    expect(anchorButtonState(evm(OWNER.toLowerCase()), okSepolia)).toEqual({ enabled: true, hint: 'Anchor the current ledger tip on Sepolia' });
  });
});

describe('anchorStatusText', () => {
  it('describes each anchor state', () => {
    expect(anchorStatusText(null)).toEqual({ tone: 'off', text: 'Nothing anchored yet' });
    expect(anchorStatusText({ height: 41, matchesQuorum: true })).toEqual({ tone: 'ok', text: 'Matches the quorum ledger at block 41' });
    expect(anchorStatusText({ height: 41, matchesQuorum: false })).toEqual({
      tone: 'bad',
      text: 'Does not match: the ledger changed after it was anchored'
    });
    expect(anchorStatusText({ height: 41, matchesQuorum: null })).toEqual({ tone: 'warn', text: 'Block 41 is not in the ledger yet' });
  });
});
