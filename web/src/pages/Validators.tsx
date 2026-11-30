import { useState } from 'react';
import { ActivityList } from '../components/ActivityList';
import { useCluster, useTamperedIds } from '../components/ClusterProvider';
import { ConsensusRing } from '../components/ConsensusRing';
import { PageHeader, Panel } from '../components/Layout';
import { LedgerDialog } from '../components/LedgerDialog';
import { NodeMenu } from '../components/NodeMenu';
import { StatusDot } from '../components/StatusDot';
import { StatusLine } from '../components/StatusLine';
import { ValidatorTable } from '../components/ValidatorTable';
import { agoText } from '../lib/format';
import { leaderIndexOf } from '../lib/status';

const CONSENSUS_KINDS = ['PBFT_PACKET', 'BYZANTINE_REJECTED', 'VIEW_CHANGE', 'PBFT_VIEW_CHANGE_TRIGGERED', 'BLOCK_COMMITTED'];

export function ValidatorsPage() {
  const { snapshot, beams, activeRole } = useCluster();
  const tampered = useTamperedIds();
  const [ledgerOf, setLedgerOf] = useState<string | null>(null);
  const nodes = snapshot?.nodes ?? [];
  const audit = snapshot?.watchdog?.audit;
  const outOfSync: string[] = audit?.outOfSyncNodes ?? [];
  const leader = leaderIndexOf(nodes);
  const escrow = (snapshot?.onChain?.campaigns ?? []).reduce((s: number, c: any) => s + (c.escrowBalanceLamports ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Validators"
        context="Seven organisations run the PBFT consensus. Any 5 of 7 can approve a payment, so up to 2 can fail or misbehave."
      />
      <StatusLine />

      <div className="grid-2">
        <Panel title="All validators" aside={leader !== null ? `View ${nodes.reduce((m, n) => Math.max(m, Number(n.view ?? 0)), 0)}` : undefined}>
          <ValidatorTable
            nodes={nodes}
            tampered={tampered}
            outOfSync={outOfSync}
            leaderIndex={leader}
            activeNodeId={activeRole !== 'operator' ? activeRole : undefined}
            onOpenLedger={setLedgerOf}
            renderActions={(n) => <NodeMenu node={n} tampered={tampered.includes(n.nodeId)} onOpenLedger={() => setLedgerOf(n.nodeId)} />}
          />
          <p className="panel-note" style={{ borderTop: '1px solid var(--line-soft)' }}>
            <StatusDot tone={audit ? 'ok' : 'off'}>Watchdog</StatusDot>{' '}
            {audit
              ? `keeps a read-only copy and compared every ledger ${agoText(audit.checkedAt)}. Agreed block: ${audit.quorumHeight}.`
              : 'has not reported yet.'}
          </p>
        </Panel>

        <div className="stack">
          <Panel title="Consensus network">
            <div className="ring-wrap">
              <ConsensusRing
                nodes={nodes}
                beams={beams}
                tampered={tampered}
                outOfSync={outOfSync}
                leaderIndex={leader}
                escrowLamports={escrow}
                onSelect={setLedgerOf}
              />
            </div>
            <div className="legend">
              <StatusDot tone="ok">Healthy</StatusDot>
              <StatusDot tone="warn">Leader or behind</StatusDot>
              <StatusDot tone="bad">Problem</StatusDot>
              <StatusDot tone="off">Offline</StatusDot>
            </div>
          </Panel>
          <Panel title="Consensus messages">
            <ActivityList events={snapshot?.events ?? []} kinds={CONSENSUS_KINDS} limit={12} empty="No consensus messages yet. They appear when a block is proposed." />
          </Panel>
        </div>
      </div>

      <LedgerDialog nodeId={ledgerOf} onClose={() => setLedgerOf(null)} />
    </>
  );
}
