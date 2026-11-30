import { Menu as MenuIcon, Wallet } from 'lucide-react';
import { shortHash } from '../lib/format';
import type { ThemeMode } from '../lib/theme';
import { useCluster } from './ClusterProvider';
import { SettingsMenu } from './SettingsMenu';
import { useActions } from './Toasts';

export function TopBar({
  title,
  theme,
  onTheme,
  onToggleNav
}: {
  title: string;
  theme: ThemeMode;
  onTheme: (mode: ThemeMode) => void;
  onToggleNav: () => void;
}) {
  const { wsConnected, wallet, setWallet } = useCluster();
  const { notify } = useActions();

  const connectWallet = async () => {
    const provider = (window as any).solana || (window as any).phantom?.solana;
    if (!provider) {
      notify({ tone: 'bad', text: 'No Solana wallet found. Install Phantom or Solflare, or use Record donation instead.' });
      return;
    }
    try {
      const resp = await provider.connect();
      const key = resp.publicKey.toString();
      setWallet(key);
      notify({ tone: 'ok', text: `Wallet connected: ${shortHash(key)}` });
    } catch (err: any) {
      notify({ tone: 'bad', text: `Connect wallet failed: ${err?.message ?? 'request was rejected'}` });
    }
  };

  return (
    <header className="topbar">
      <button type="button" className="btn btn-quiet menu-toggle" aria-label="Open navigation" onClick={onToggleNav}>
        <MenuIcon size={18} />
      </button>
      <span className="where">{title}</span>
      <span className="spacer" />
      <span className="live" role="status">
        <span className={`dot ${wsConnected ? 'dot-ok' : 'dot-bad'}`}>{wsConnected ? 'Live' : 'Reconnecting'}</span>
      </span>
      <SettingsMenu theme={theme} onTheme={onTheme} />
      <button type="button" className="btn" onClick={connectWallet}>
        <Wallet size={15} strokeWidth={1.75} aria-hidden="true" />
        {wallet ? shortHash(wallet) : 'Connect wallet'}
      </button>
    </header>
  );
}
