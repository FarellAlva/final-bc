import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { nodeName } from '../lib/format';
import { useCluster } from './ClusterProvider';
import { StatusDot } from './StatusDot';

export function LedgerDialog({ nodeId, onClose }: { nodeId: string | null; onClose: () => void }) {
  const { snapshot } = useCluster();
  const ledger = nodeId ? snapshot?.ledgers?.[nodeId] : null;
  const node = snapshot?.nodes.find((n) => n.nodeId === nodeId);
  const name = nodeName(nodeId ?? '');
  const valid = ledger?.integrity?.valid !== false;

  return (
    <Dialog.Root open={Boolean(nodeId)} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog wide">
          <div className="dialog-head">
            <div>
              <Dialog.Title>{name}'s ledger</Dialog.Title>
              <Dialog.Description>
                The blocks stored in this validator's own Docker volume, <span className="mono">cr-{nodeId}</span>.
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-quiet" aria-label="Close">
              <X size={16} />
            </Dialog.Close>
          </div>
          {ledger && node?.online !== false ? (
            <div className="stack" style={{ gap: 12 }}>
              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                <StatusDot tone={valid ? 'ok' : 'bad'}>
                  {valid ? 'Hash chain valid' : `Hash chain broken${ledger.integrity?.reason ? `: ${ledger.integrity.reason}` : ''}`}
                </StatusDot>
                <span className="muted">{ledger.blocks?.length ?? 0} blocks</span>
              </div>
              <pre className="code-block">{JSON.stringify(ledger.blocks ?? [], null, 2)}</pre>
            </div>
          ) : (
            <p className="empty">This validator is offline, so its ledger can't be read.</p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
