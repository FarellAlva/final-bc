import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronsUpDown, Settings2 } from 'lucide-react';
import { shortHash } from '../lib/format';
import { isSepoliaRoute, navigate, useRoute } from '../lib/router';
import { useCluster, type NetworkView } from './ClusterProvider';
import { useActions } from './Toasts';

const NETWORKS: { id: NetworkView; label: string; sub: string }[] = [
  { id: 'local', label: 'Solana SVM', sub: 'Local escrow, proposals & PBFT' },
  { id: 'sepolia', label: 'Ethereum Sepolia', sub: 'ETH donations & ledger anchor' }
];

export function NetworkMenu() {
  const { snapshot, activeNetwork, setActiveNetwork, setSepoliaConfigOpen } = useCluster();
  const { route } = useRoute();
  const { notify } = useActions();
  const rpcUrl = snapshot?.rpcUrl ?? '';
  const displayRpcUrl = snapshot?.publicRpcUrl || rpcUrl;
  const sepolia = snapshot?.sepolia;
  const current = NETWORKS.find((n) => n.id === activeNetwork) ?? NETWORKS[0];

  const selectNetwork = (net: NetworkView) => {
    setActiveNetwork(net);
    if (net === 'sepolia') {
      if (!isSepoliaRoute(route)) navigate('overview');
      if (!sepolia || sepolia.state === 'not-configured') {
        notify({ tone: 'ok', text: 'Switched to Ethereum Sepolia — set your contract address to start tracking' });
        setSepoliaConfigOpen(true);
      } else {
        notify({ tone: 'ok', text: 'Switched to Ethereum Sepolia' });
      }
    } else {
      notify({ tone: 'ok', text: 'Switched to Solana SVM (local network)' });
    }
  };

  const sepoliaSummary = (() => {
    if (!sepolia) return 'checking…';
    if (sepolia.state === 'ok') {
      return sepolia.latestBlock ? `Block #${sepolia.latestBlock.toLocaleString()}` : 'Connected';
    }
    if (sepolia.state === 'misconfigured') return `Misconfigured (${sepolia.reason ?? 'check address'})`;
    if (sepolia.reachable && sepolia.latestBlock) {
      return `Block #${sepolia.latestBlock.toLocaleString()} (no contract)`;
    }
    if (sepolia.state === 'unreachable') return 'Unreachable';
    return 'Not configured';
  })();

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
            <Menu.Item key={n.id} className="menu-item" onSelect={() => selectNetwork(n.id)}>
              <span>
                {n.label}
                <span className="faint" style={{ display: 'block', fontSize: 11.5 }}>
                  {n.sub}
                </span>
              </span>
              {n.id === current.id && <Check size={14} className="check" aria-label="current" />}
            </Menu.Item>
          ))}
          {activeNetwork === 'sepolia' && (
            <>
              <Menu.Separator className="menu-sep" />
              <Menu.Item className="menu-item" onSelect={() => setSepoliaConfigOpen(true)}>
                <Settings2 size={14} aria-hidden="true" />
                Configure Sepolia tracking…
              </Menu.Item>
            </>
          )}
          <div className="menu-sep" />
          <div className="menu-info">
            {activeNetwork === 'sepolia' ? (
              <>
                <span>
                  Sepolia RPC <span className="mono">{sepolia?.rpcUrl || 'not set'}</span>
                </span>
                <span>{sepoliaSummary}</span>
                <span>
                  Contract <span className="mono">{shortHash(sepolia?.address)}</span>
                </span>
                <span>
                  Owner <span className="mono">{shortHash(sepolia?.owner)}</span>
                </span>
              </>
            ) : (
              <>
                <span>
                  Solana RPC <span className="mono">{displayRpcUrl || 'not connected'}</span>
                </span>
                <span>Slot {snapshot?.onChain?.currentSlot?.toLocaleString() ?? 'unknown'}</span>
                <span>
                  Deployer <span className="mono">{shortHash(snapshot?.deployerPubkey)}</span>
                </span>
              </>
            )}
          </div>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
