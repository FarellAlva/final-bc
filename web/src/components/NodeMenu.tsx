import * as Menu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal } from 'lucide-react';
import { orgShortName } from '../lib/format';
import type { NodeView } from '../lib/status';
import { useCluster } from './ClusterProvider';
import { useActions } from './Toasts';

export function NodeMenu({ node, tampered, onOpenLedger }: { node: NodeView; tampered: boolean; onOpenLedger: () => void }) {
  const { callApi } = useCluster();
  const { runAction, busy } = useActions();
  const name = orgShortName(node.orgName);
  const setMode = (mode: string) => () => callApi(`/api/nodes/${node.nodeId}/mode`, { mode });

  return (
    <Menu.Root>
      <Menu.Trigger className="btn btn-quiet" aria-label={`Actions for ${name}`}>
        <MoreHorizontal size={16} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" align="end" sideOffset={4}>
          <Menu.Item className="menu-item" onSelect={onOpenLedger}>
            View ledger
          </Menu.Item>
          <Menu.Separator className="menu-sep" />
          {node.online ? (
            <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => runAction(`Stop ${name}`, setMode('offline'), `${name} stopped`)}>
              Stop validator
            </Menu.Item>
          ) : (
            <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => runAction(`Start ${name}`, setMode('healthy'), `${name} started`)}>
              Start validator
            </Menu.Item>
          )}
          {node.mode === 'byzantine' ? (
            <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => runAction(`Heal ${name}`, setMode('healthy'), `${name} votes honestly again`)}>
              Make honest again
            </Menu.Item>
          ) : (
            <Menu.Item
              className="menu-item"
              disabled={Boolean(busy) || !node.online}
              onSelect={() => runAction(`Make ${name} dishonest`, setMode('byzantine'), `${name} now sends conflicting votes`)}
            >
              Send conflicting votes
            </Menu.Item>
          )}
          <Menu.Separator className="menu-sep" />
          {tampered ? (
            <Menu.Item
              className="menu-item"
              disabled={Boolean(busy)}
              onSelect={() => runAction(`Repair ${name}`, () => callApi(`/api/nodes/${node.nodeId}/repair`, {}), `${name}'s ledger repaired from quorum`)}
            >
              Repair ledger from quorum
            </Menu.Item>
          ) : (
            <Menu.Item
              className="menu-item"
              disabled={Boolean(busy) || !node.online}
              onSelect={() => runAction(`Edit ${name}'s ledger`, () => callApi(`/api/nodes/${node.nodeId}/tamper`, {}), `${name}'s ledger edited`)}
            >
              Edit ledger directly
            </Menu.Item>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
