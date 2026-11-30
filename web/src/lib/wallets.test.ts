import { describe, expect, it } from 'vitest';
import { buildWalletOptions } from './wallets';

const metamask = { info: { rdns: 'io.metamask', name: 'MetaMask', icon: 'data:mm' }, provider: { id: 'mm' } };
const rabby = { info: { rdns: 'io.rabby', name: 'Rabby Wallet', icon: 'data:rb' }, provider: { id: 'rb' } };
const phantom = { isPhantom: true };

describe('buildWalletOptions', () => {
  it('offers install links when no wallet is installed', () => {
    expect(buildWalletOptions([], undefined)).toEqual([
      { id: 'io.metamask', kind: 'evm', name: 'MetaMask', installed: false, installUrl: 'https://metamask.io/download/' },
      { id: 'phantom', kind: 'solana', name: 'Phantom', installed: false, installUrl: 'https://phantom.com/download' }
    ]);
  });

  it('lists MetaMask first, then other EVM wallets, then Phantom', () => {
    const options = buildWalletOptions([rabby, metamask], phantom);
    expect(options.map((o) => [o.id, o.kind, o.installed])).toEqual([
      ['io.metamask', 'evm', true],
      ['io.rabby', 'evm', true],
      ['phantom', 'solana', true]
    ]);
    expect(options[0]).toMatchObject({ name: 'MetaMask', icon: 'data:mm', provider: metamask.provider });
    expect(options[2].provider).toBe(phantom);
  });

  it('still offers MetaMask to install when only another EVM wallet is present', () => {
    const options = buildWalletOptions([rabby], undefined);
    expect(options.map((o) => [o.id, o.installed])).toEqual([
      ['io.metamask', false],
      ['io.rabby', true],
      ['phantom', false]
    ]);
  });
});
