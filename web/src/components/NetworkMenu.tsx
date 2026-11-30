import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronsUpDown } from 'lucide-react';
import { formatSol, shortHash } from '../lib/format';
import { useCluster } from './ClusterProvider';
import { useActions } from './Toasts';

const NETWORKS = [
  { label: 'Local network', rpcUrl: 'http://solana-svm:8899' },
  { label: 'Solana devnet', rpcUrl: 'https://api.devnet.solana.com' }
];

export function NetworkMenu() {
  const { snapshot, callApi } = useCluster();
  const { runAction, busy } = useActions();
  const rpcUrl = snapshot?.rpcUrl ?? '';
  const displayRpcUrl = snapshot?.publicRpcUrl || rpcUrl;
  const current = NETWORKS.find((n) => rpcUrl === n.rpcUrl) ?? (rpcUrl.includes('devnet') ? NETWORKS[1] : NETWORKS[0]);
  const devnet = snapshot?.onChain?.devnetStatus;

  return (
    <Menu.Root>
      <Menu.Trigger className="network-trigger" aria-label="Choose network">
        <span>
          Konsorsium Bencana
          <small>{snapshot ? current.label : 'Connecting…'}</small>
        </span>
        <ChevronsUpDown size={14} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" align="start" sideOffset={6}>
          <div className="menu-label">Network</div>
          {NETWORKS.map((n) => (
            <Menu.Item
              key={n.rpcUrl}
              className="menu-item"
              disabled={Boolean(busy)}
              onSelect={() =>
                runAction(`Switch to ${n.label.toLowerCase()}`, () => callApi('/api/cluster/switch-rpc', { rpcUrl: n.rpcUrl }), `Switched to ${n.label.toLowerCase()}`)
              }
            >
              {n.label}
              {n === current && <Check size={14} className="check" aria-label="current" />}
            </Menu.Item>
          ))}
          <div className="menu-sep" />
          <div className="menu-info">
            <span>
              RPC <span className="mono">{displayRpcUrl || 'not connected'}</span>
            </span>
            <span>Slot {snapshot?.onChain?.currentSlot?.toLocaleString() ?? 'unknown'}</span>
            <span>
              Devnet {devnet?.reachable ? `reachable, deployer holds ${formatSol(devnet.deployerDevnetBalance)}` : 'not reachable'}
            </span>
            <span>
              Deployer <span className="mono">{shortHash(snapshot?.deployerPubkey)}</span>
            </span>
          </div>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
