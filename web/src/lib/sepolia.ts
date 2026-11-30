// MetaMask on Sepolia: network switching and display helpers.

export const SEPOLIA_CHAIN_ID_HEX = '0xaa36a7'; // 11155111
const ETHERSCAN = 'https://sepolia.etherscan.io';

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

/** Makes sure MetaMask is on Sepolia, adding the network if MetaMask does not know it. */
export async function ensureSepolia(provider: Eip1193): Promise<void> {
  const current = String(await provider.request({ method: 'eth_chainId' })).toLowerCase();
  if (current === SEPOLIA_CHAIN_ID_HEX) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }] });
  } catch (err: any) {
    if (err?.code !== 4902) throw new Error('Switch MetaMask to Sepolia to continue');
    try {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: SEPOLIA_CHAIN_ID_HEX,
            chainName: 'Sepolia',
            nativeCurrency: { name: 'Sepolia ETH', symbol: 'SepoliaETH', decimals: 18 },
            rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'],
            blockExplorerUrls: [ETHERSCAN]
          }
        ]
      });
    } catch {
      throw new Error('Switch MetaMask to Sepolia to continue');
    }
  }
}

/** "1.2345 ETH": 4 decimals, rounded down. */
export function formatEth(wei: string | bigint): string {
  const units = BigInt(wei) / 100_000_000_000_000n; // 1e14 wei = 0.0001 ETH
  const whole = units / 10_000n;
  const frac = (units % 10_000n).toString().padStart(4, '0');
  return `${whole}.${frac} ETH`;
}

export const etherscanTx = (hash: string) => `${ETHERSCAN}/tx/${hash}`;
export const etherscanAddress = (address: string) => `${ETHERSCAN}/address/${address}`;
