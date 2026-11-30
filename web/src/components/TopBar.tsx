import { Menu as MenuIcon } from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { useCluster } from './ClusterProvider';
import { SettingsMenu } from './SettingsMenu';
import { WalletMenu } from './WalletMenu';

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
  const { wsConnected } = useCluster();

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
      <WalletMenu />
    </header>
  );
}
