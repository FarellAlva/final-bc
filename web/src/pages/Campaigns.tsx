import { useState } from 'react';
import { useCluster } from '../components/ClusterProvider';
import { FormDialog } from '../components/FormDialog';
import { PageHeader, Panel } from '../components/Layout';
import { useActions } from '../components/Toasts';
import { formatSol } from '../lib/format';

export function CampaignsPage() {
  const { snapshot, callApi } = useCluster();
  const { runAction, busy } = useActions();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('Tanggap Darurat Gempa & Tsunami Pesisir');
  const [location, setLocation] = useState('Sulawesi Tengah');
  const [target, setTarget] = useState('8');

  const create = () =>
    runAction(
      'Create campaign',
      async () => {
        const r = await callApi('/api/campaigns', { title, location, targetSol: Number(target) });
        setOpen(false);
        return r;
      },
      (r: any) => `Campaign ${r.campaignId} created on-chain`
    );

  return (
    <>
      <PageHeader
        title="Campaigns"
        context="Each campaign has its own escrow account on Solana. Donations stay there until 5 of 7 validators approve a payment."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
            New campaign
          </button>
        }
      />

      <Panel title="All campaigns">
        {campaigns.length === 0 ? (
          <p className="empty">No campaigns yet. Create one to start collecting donations.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th className="num">No.</th>
                  <th>Campaign</th>
                  <th>Location</th>
                  <th className="num">Target</th>
                  <th className="num">Donated</th>
                  <th className="num">Paid out</th>
                  <th className="num">Held in escrow</th>
                  <th>Progress</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const pct = c.targetLamports ? Math.min(100, Math.round(((c.totalDonated ?? 0) / c.targetLamports) * 100)) : 0;
                  return (
                    <tr key={c.pda}>
                      <td className="num">{c.campaignId}</td>
                      <td>{c.title}</td>
                      <td>{c.location}</td>
                      <td className="num">{formatSol(c.targetLamports)}</td>
                      <td className="num">{formatSol(c.totalDonated)}</td>
                      <td className="num">{formatSol(c.totalDisbursed)}</td>
                      <td className="num">{formatSol(c.escrowBalanceLamports)}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="progress" aria-hidden="true">
                            <span style={{ width: `${pct}%` }} />
                          </div>
                          <span className="muted">{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <FormDialog
        title="New campaign"
        description="BNPB proposes it, the validators agree on it with PBFT, then it is created on Solana."
        submitLabel="Create campaign"
        open={open}
        onOpenChange={setOpen}
        onSubmit={create}
        busy={Boolean(busy)}
      >
        <label className="field">
          <span>Name</span>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="form-row">
          <label className="field">
            <span>Location</span>
            <input required value={location} onChange={(e) => setLocation(e.target.value)} />
          </label>
          <label className="field">
            <span>Target (SOL)</span>
            <input required type="number" min="0.1" step="0.5" value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
        </div>
      </FormDialog>
    </>
  );
}
