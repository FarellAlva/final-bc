import { useCluster, useTamperedIds } from '../components/ClusterProvider';
import { ActivityList } from '../components/ActivityList';
import { PageHeader, Panel } from '../components/Layout';
import { StatusLine } from '../components/StatusLine';
import { TxChart } from '../components/TxChart';
import { ValidatorTable } from '../components/ValidatorTable';
import { formatSol } from '../lib/format';
import { navigate } from '../lib/router';
import { leaderIndexOf } from '../lib/status';

export function OverviewPage() {
  const { snapshot } = useCluster();
  const tampered = useTamperedIds();
  const nodes = snapshot?.nodes ?? [];
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const proposals: any[] = snapshot?.onChain?.proposals ?? [];
  const events = snapshot?.events ?? [];
  const outOfSync: string[] = snapshot?.watchdog?.audit?.outOfSyncNodes ?? [];

  const online = nodes.filter((n) => n.online).length;
  const escrow = campaigns.reduce((sum, c) => sum + (c.escrowBalanceLamports ?? 0), 0);
  const paid = campaigns.reduce((sum, c) => sum + (c.totalDisbursed ?? 0), 0);
  const waiting = proposals.filter((p) => p.status === 0).length;
  const first = campaigns[0];

  return (
    <>
      <PageHeader
        title="Overview"
        context={
          first
            ? `Donations for campaign ${first.campaignId}, ${first.title}${campaigns.length > 1 ? `, and ${campaigns.length - 1} more` : ''}`
            : 'No campaigns yet'
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => navigate('donations')}>
              Record donation
            </button>
            <button type="button" className="btn btn-primary" onClick={() => navigate('proposals', 'new')}>
              New proposal
            </button>
          </>
        }
      />

      <StatusLine />

      <dl className="strip">
        <div>
          <dt>Validators online</dt>
          <dd>
            {online} <span>of 7, 5 needed</span>
          </dd>
        </div>
        <div>
          <dt>Held in escrow</dt>
          <dd>
            {formatSol(escrow).replace(' SOL', '')} <span>SOL</span>
          </dd>
        </div>
        <div>
          <dt>Paid to vendors</dt>
          <dd>
            {formatSol(paid).replace(' SOL', '')} <span>SOL</span>
          </dd>
        </div>
        <div>
          <dt>Waiting for votes</dt>
          <dd>
            {waiting} <span>{waiting === 1 ? 'proposal' : 'proposals'}</span>
          </dd>
        </div>
      </dl>

      <div className="grid-2">
        <Panel title="Validators" aside={<a href="#/validators">Manage validators</a>}>
          <ValidatorTable nodes={nodes} tampered={tampered} outOfSync={outOfSync} leaderIndex={leaderIndexOf(nodes)} />
        </Panel>
        <div className="stack">
          <Panel title="Confirmation time" aside="Recent Solana transactions">
            <TxChart metrics={snapshot?.metrics ?? []} />
          </Panel>
          <Panel title="Recent activity" aside={<a href="#/ledger">View ledger</a>}>
            <ActivityList events={events} limit={6} />
          </Panel>
        </div>
      </div>
    </>
  );
}
