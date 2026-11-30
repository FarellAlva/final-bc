import { describe, expect, it } from 'vitest';
import { SEPOLIA_CHAIN_ID_HEX, ensureSepolia, etherscanAddress, etherscanTx, formatEth } from './sepolia';

function fakeProvider(behaviour: (method: string) => unknown) {
  const calls: string[] = [];
  return {
    calls,
    request: async ({ method }: { method: string }) => {
      calls.push(method);
      const r = behaviour(method);
      if (r instanceof Error) throw r;
      return r;
    }
  };
}
const rpcError = (code: number) => Object.assign(new Error(`rpc ${code}`), { code });

describe('ensureSepolia', () => {
  it('does nothing when MetaMask is already on Sepolia', async () => {
    const p = fakeProvider((m) => (m === 'eth_chainId' ? SEPOLIA_CHAIN_ID_HEX : null));
    await ensureSepolia(p);
    expect(p.calls).toEqual(['eth_chainId']);
  });

  it('switches network when on another chain', async () => {
    const p = fakeProvider((m) => (m === 'eth_chainId' ? '0x1' : null));
    await ensureSepolia(p);
    expect(p.calls).toEqual(['eth_chainId', 'wallet_switchEthereumChain']);
  });

  it('adds Sepolia when MetaMask does not know it (4902)', async () => {
    const p = fakeProvider((m) => (m === 'eth_chainId' ? '0x1' : m === 'wallet_switchEthereumChain' ? rpcError(4902) : null));
    await ensureSepolia(p);
    expect(p.calls).toEqual(['eth_chainId', 'wallet_switchEthereumChain', 'wallet_addEthereumChain']);
  });

  it('explains what to do when the user refuses', async () => {
    const p = fakeProvider((m) => (m === 'eth_chainId' ? '0x1' : rpcError(4001)));
    await expect(ensureSepolia(p)).rejects.toThrow('Switch MetaMask to Sepolia to continue');
  });
});

describe('Sepolia formatting', () => {
  it('formats wei as ETH with 4 decimals', () => {
    expect(formatEth('1234500000000000000')).toBe('1.2345 ETH');
    expect(formatEth(50000000000000000n)).toBe('0.0500 ETH');
    expect(formatEth('0')).toBe('0.0000 ETH');
  });
  it('links to Sepolia Etherscan', () => {
    expect(etherscanTx('0xabc')).toBe('https://sepolia.etherscan.io/tx/0xabc');
    expect(etherscanAddress('0xdef')).toBe('https://sepolia.etherscan.io/address/0xdef');
  });
});
