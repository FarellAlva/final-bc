import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, Settings } from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { useCluster } from './ClusterProvider';

const THEMES: { mode: ThemeMode; label: string }[] = [
  { mode: 'light', label: 'Light' },
  { mode: 'dark', label: 'Dark' },
  { mode: 'system', label: 'Match system' }
];

const SPEEDS = [
  { ms: 250, label: 'Every 0.25 s' },
  { ms: 500, label: 'Every 0.5 s' },
  { ms: 1500, label: 'Every 1.5 s' }
];

export function SettingsMenu({ theme, onTheme }: { theme: ThemeMode; onTheme: (mode: ThemeMode) => void }) {
  const { pollMs, setPollMs } = useCluster();
  return (
    <Menu.Root>
      <Menu.Trigger className="btn btn-quiet" aria-label="Settings">
        <Settings size={16} strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" align="end" sideOffset={6}>
          <div className="menu-label">Theme</div>
          {THEMES.map((t) => (
            <Menu.Item key={t.mode} className="menu-item" onSelect={() => onTheme(t.mode)}>
              {t.label}
              {theme === t.mode && <Check size={14} className="check" aria-label="selected" />}
            </Menu.Item>
          ))}
          <div className="menu-sep" />
          <div className="menu-label">Refresh data</div>
          {SPEEDS.map((s) => (
            <Menu.Item key={s.ms} className="menu-item" onSelect={() => setPollMs(s.ms)}>
              {s.label}
              {pollMs === s.ms && <Check size={14} className="check" aria-label="selected" />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
