import type { DotTone } from '../components/StatusDot';
import { shortHash } from './format';
import type { ConnectedWallet } from './wallets';

/** Whether the "Anchor to Sepolia" button can be used, and the line explaining why not. */
export function anchorButtonState(
  wallet: ConnectedWallet | null,
  sepolia: { state: string; owner?: string } | undefined
): { enabled: boolean; hint: string } {
  if (!sepolia || sepolia.state !== 'ok') return { enabled: false, hint: 'Sepolia is not configured' };
  if (!wallet || wallet.kind !== 'evm') return { enabled: false, hint: 'Connect MetaMask to anchor' };
  if (!sepolia.owner || wallet.address.toLowerCase() !== sepolia.owner.toLowerCase()) {
    return { enabled: false, hint: `Only the contract owner (${shortHash(sepolia.owner ?? '')}) can anchor` };
  }
  return { enabled: true, hint: 'Anchor the current ledger tip on Sepolia' };
}

export function anchorStatusText(anchor: { height: number; matchesQuorum: boolean | null } | null): { tone: DotTone; text: string } {
  if (!anchor) return { tone: 'off', text: 'Nothing anchored yet' };
  if (anchor.matchesQuorum === true) return { tone: 'ok', text: `Matches the quorum ledger at block ${anchor.height}` };
  if (anchor.matchesQuorum === false) return { tone: 'bad', text: 'Does not match: the ledger changed after it was anchored' };
  return { tone: 'warn', text: `Block ${anchor.height} is not in the ledger yet` };
}
