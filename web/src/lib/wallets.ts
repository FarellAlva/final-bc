// Wallet discovery: EVM wallets announce themselves through EIP-6963; Phantom exposes a Solana provider.

export interface Eip6963Announcement {
  info: { rdns: string; name: string; icon: string };
  provider: any;
}

export interface WalletOption {
  id: string;
  kind: 'evm' | 'solana';
  name: string;
  icon?: string;
  installed: boolean;
  installUrl?: string;
  provider?: any;
}

export interface ConnectedWallet {
  kind: 'evm' | 'solana';
  name: string;
  address: string;
  provider: any;
}

const METAMASK = 'io.metamask';

/** MetaMask first (offered to install when missing), then other EVM wallets, then Phantom. */
export function buildWalletOptions(eip6963: Eip6963Announcement[], phantom: any | undefined): WalletOption[] {
  const evm = eip6963.map<WalletOption>((a) => ({
    id: a.info.rdns,
    kind: 'evm',
    name: a.info.name,
    icon: a.info.icon,
    installed: true,
    provider: a.provider
  }));
  const metamask = evm.find((w) => w.id === METAMASK) ?? {
    id: METAMASK,
    kind: 'evm' as const,
    name: 'MetaMask',
    installed: false,
    installUrl: 'https://metamask.io/download/'
  };
  const others = evm.filter((w) => w.id !== METAMASK);
  const phantomOption: WalletOption = phantom
    ? { id: 'phantom', kind: 'solana', name: 'Phantom', installed: true, provider: phantom }
    : { id: 'phantom', kind: 'solana', name: 'Phantom', installed: false, installUrl: 'https://phantom.com/download' };
  return [metamask, ...others, phantomOption];
}

/** Collects EIP-6963 announcements for a short moment after asking wallets to announce. */
export function discoverEip6963(timeoutMs = 300): Promise<Eip6963Announcement[]> {
  return new Promise((resolve) => {
    const found = new Map<string, Eip6963Announcement>();
    const onAnnounce = (e: Event) => {
      const detail = (e as CustomEvent).detail as Eip6963Announcement | undefined;
      if (detail?.info?.rdns) found.set(detail.info.rdns, detail);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    setTimeout(() => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      resolve([...found.values()]);
    }, timeoutMs);
  });
}

/** Phantom's Solana provider, if the extension is installed. */
export function phantomProvider(): any | undefined {
  const w = window as any;
  return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined);
}
