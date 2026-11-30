import { ActivityList } from '../components/ActivityList';
import { useCluster, useTamperedIds } from '../components/ClusterProvider';
import { PageHeader, Panel } from '../components/Layout';
import { StatusDot } from '../components/StatusDot';
import { StatusLine } from '../components/StatusLine';
import { TxChart } from '../components/TxChart';
import { ValidatorTable } from '../components/ValidatorTable';
import { anchorStatusText } from '../lib/anchor';
import { agoText, formatSol, shortHash } from '../lib/format';
import { navigate } from '../lib/router';
import { etherscanAddress, formatEth } from '../lib/sepolia';
import { leaderIndexOf } from '../lib/status';

const SEPOLIA_KINDS = ['SEPOLIA_DONATION_RECEIVED', 'SEPOLIA_LEDGER_ANCHORED'];

function SepoliaOverview() {
  const { snapshot, setSepoliaConfigOpen } = useCluster();
  const sepolia = snapshot?.sepolia;
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const events = snapshot?.events ?? [];
  const totals = Object.entries((sepolia?.totalsByCampaign ?? {}) as Record<string, string>);
  const donations: any[] = sepolia?.donations ?? [];
  const totalWei = sepolia?.totalWei ?? '0';
  const anchor = sepolia?.latestAnchor ?? null;
  const anchorStatus = anchorStatusText(anchor);
  const titleOf = (id: number) => campaigns.find((c) => c.campaignId === id)?.title ?? `Campaign ${id}`;

  const sepoliaTone = sepolia?.state === 'ok' ? 'ok' : sepolia?.state === 'misconfigured' || sepolia?.state === 'unreachable' ? 'bad' : 'warn';
  const sepoliaLabel =
    sepolia?.state === 'ok'
      ? `Tracking live on Ethereum Sepolia (chain 11155111)`
      : sepolia?.reachable && sepolia?.latestBlock
        ? `RPC reachable (block #${sepolia.latestBlock.toLocaleString()}), contract address not set`
        : sepolia?.state === 'misconfigured'
          ? `Misconfigured: ${sepolia.reason}`
          : sepolia?.state === 'unreachable'
            ? `Unreachable: ${sepolia.reason}`
            : 'Sepolia contract not configured';

  return (
    <>
      <PageHeader
        title="Ethereum Sepolia"
        context="Public testnet donations in SepoliaETH via MetaMask and verifiable Etherscan anchoring of the consortium ledger."
        actions={
          <>
            <button type="button" className="btn" onClick={() => setSepoliaConfigOpen(true)}>
              Configure Sepolia
            </button>
            <button type="button" className="btn" onClick={() => navigate('ledger')}>
              Anchor ledger
            </button>
            <button type="button" className="btn btn-primary" onClick={() => navigate('donations')}>
              Donate SepoliaETH
            </button>
          </>
        }
      />

      <dl className="strip">
        <div>
          <dt>Sepolia block</dt>
          <dd>
            {sepolia?.latestBlock ? sepolia.latestBlock.toLocaleString() : '—'} <span>chain 11155111</span>
          </dd>
        </div>
        <div>
          <dt>Sepolia donated</dt>
          <dd>
            {formatEth(totalWei).replace(' ETH', '')} <span>ETH</span>
          </dd>
        </div>
        <div>
          <dt>Recent donations</dt>
          <dd>
            {donations.length} <span>{donations.length === 1 ? 'tx' : 'txs'}</span>
          </dd>
        </div>
        <div>
          <dt>Ledger anchor</dt>
          <dd>
            {anchor ? `#${anchor.height}` : 'None'} <span>{anchor ? (anchor.matchesQuorum ? 'verified' : 'check') : 'not anchored'}</span>
          </dd>
        </div>
      </dl>

      <div className="grid-2">
        <div className="stack">
          <Panel
            title="Contract & tracking status"
            aside={
              <button type="button" className="btn btn-sm" onClick={() => setSepoliaConfigOpen(true)}>
                Settings
              </button>
            }
          >
            <div className="panel-body sepolia-summary">
              <StatusDot tone={sepoliaTone}>{sepoliaLabel}</StatusDot>
              <dl className="facts">
                <dt>Contract</dt>
                <dd className="mono">
                  {sepolia?.address ? (
                    <a href={etherscanAddress(sepolia.address)} target="_blank" rel="noreferrer">
                      {shortHash(sepolia.address, 10, 8)}
                    </a>
                  ) : (
                    'Not configured'
                  )}
                </dd>
                <dt>Owner</dt>
                <dd className="mono">
                  {sepolia?.owner ? (
                    <a href={etherscanAddress(sepolia.owner)} target="_blank" rel="noreferrer">
                      {shortHash(sepolia.owner, 10, 8)}
                    </a>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt>Deploy block</dt>
                <dd>{sepolia?.deployBlock ? sepolia.deployBlock.toLocaleString() : '—'}</dd>
                <dt>RPC</dt>
                <dd className="mono">{sepolia?.rpcUrl ?? '—'}</dd>
                <dt>Last polled</dt>
                <dd>{sepolia?.lastPolledAt ? agoText(sepolia.lastPolledAt) : '—'}</dd>
              </dl>
            </div>
          </Panel>

          <Panel title="SepoliaETH by campaign" aside={<a href="#/donations">Donate</a>}>
            {totals.length === 0 ? (
              <p className="empty">No SepoliaETH donations recorded yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th className="num">Total (ETH)</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.map(([id, wei]) => (
                    <tr key={id}>
                      <td>{titleOf(Number(id))}</td>
                      <td className="num">{formatEth(wei)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Latest ledger anchor" aside={<a href="#/ledger">Manage anchor</a>}>
            <div className="panel-body anchor-body">
              <StatusDot tone={anchorStatus.tone}>{anchorStatus.text}</StatusDot>
              {anchor ? (
                <dl className="facts">
                  <dt>Block</dt>
                  <dd>{anchor.height}</dd>
                  <dt>Hash</dt>
                  <dd className="mono">{shortHash(anchor.blockHash, 10, 8)}</dd>
                </dl>
              ) : (
                <p className="faint" style={{ margin: 0 }}>
                  Connect the owner MetaMask account on the Ledger anchor page to checkpoint the current ledger tip on Sepolia.
                </p>
              )}
            </div>
          </Panel>

          <Panel title="Recent Sepolia activity" aside={<a href="#/ledger">View records</a>}>
            <ActivityList
              events={events}
              kinds={SEPOLIA_KINDS}
              limit={8}
              empty="No Sepolia events recorded yet. Donate SepoliaETH or anchor the ledger to see activity here."
            />
          </Panel>
        </div>
      </div>
    </>
  );
}

export function OverviewPage() {
  const { snapshot, activeNetwork, activeRole } = useCluster();
  const tampered = useTamperedIds();

  if (activeNetwork === 'sepolia') return <SepoliaOverview />;

  const nodes = snapshot?.nodes ?? [];
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const proposals: any[] = snapshot?.onChain?.proposals ?? [];
  const events = (snapshot?.events ?? []).filter((e) => !SEPOLIA_KINDS.includes(e.kind));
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
          <ValidatorTable
            nodes={nodes}
            tampered={tampered}
            outOfSync={outOfSync}
            leaderIndex={leaderIndexOf(nodes)}
            activeNodeId={activeRole !== 'operator' ? activeRole : undefined}
          />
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
