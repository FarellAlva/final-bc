import * as Menu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { CloseCampaignDialog } from '../components/CloseCampaignDialog';
import { useCluster } from '../components/ClusterProvider';
import { FormDialog } from '../components/FormDialog';
import { PageHeader, Panel } from '../components/Layout';
import { StatusDot } from '../components/StatusDot';
import { useActions } from '../components/Toasts';
import { campaignState, receivedFromClosures } from '../lib/campaigns';
import { formatSol } from '../lib/format';
import { roleClosureActions, validatorRoleById, voterNames } from '../lib/roles';

export function CampaignsPage() {
  const { snapshot, callApi, activeRole } = useCluster();
  const { runAction, busy } = useActions();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const closures: any[] = snapshot?.onChain?.closures ?? [];
  const nodes = snapshot?.nodes ?? [];
  const activeValidator = validatorRoleById(activeRole);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('Tanggap Darurat Gempa & Tsunami Pesisir');
  const [location, setLocation] = useState('Sulawesi Tengah');
  const [target, setTarget] = useState('8');
  const [showClosed, setShowClosed] = useState(false);
  const [closing, setClosing] = useState<any | null>(null);
  const [freezing, setFreezing] = useState<any | null>(null);
  const [evidence, setEvidence] = useState('');

  const closedCount = campaigns.filter((c) => !c.active).length;
  const visible = showClosed ? campaigns : campaigns.filter((c) => c.active);

  const create = () =>
    runAction(
      'Create campaign',
      async () => {
        const r = await callApi('/api/campaigns', {
          title,
          location,
          targetSol: Number(target),
          validatorNodeId: activeValidator ? activeValidator.id : undefined
        });
        setOpen(false);
        return r;
      },
      (r: any) => `Campaign ${r.campaignId} created on-chain${activeValidator ? ` by ${activeValidator.label}` : ''}`
    );

  const collectVotes = (c: any) =>
    runAction(
      `Collect close votes for campaign ${c.campaignId}`,
      () => callApi(`/api/campaigns/${c.campaignId}/close/consensus`, {}),
      (r: any) =>
        `Campaign ${c.campaignId} closed; ${formatSol(r?.closure?.amountMoved ?? 0)} moved to campaign ${r?.closure?.destinationCampaignId ?? '?'}`
    );

  const voteClose = (c: any, label: string) =>
    runAction(
      `Approve close as ${label}`,
      () => callApi(`/api/campaigns/${c.campaignId}/close/vote`, { validatorNodeId: activeRole }),
      (r: any) =>
        r?.closed
          ? `Campaign ${c.campaignId} closed by ${label}; ${formatSol(r?.closure?.amountMoved ?? 0)} moved to campaign ${r?.closure?.destinationCampaignId ?? '?'}`
          : `${label} voted to close campaign ${c.campaignId} (${r?.closure?.approvalCount ?? '?'} of 5)`
    );

  const freezeAuditorLabel = activeValidator?.isAuditor ? activeValidator.label : 'BPK';
  const freeze = () =>
    runAction(
      'Freeze close',
      async () => {
        const r = await callApi(`/api/campaigns/${freezing.campaignId}/close/freeze`, {
          evidence,
          auditorNodeId: activeValidator?.isAuditor ? activeValidator.id : undefined
        });
        setFreezing(null);
        setEvidence('');
        return r;
      },
      `Close frozen by ${freezeAuditorLabel}`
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

      <Panel
        title="All campaigns"
        aside={
          closedCount > 0 ? (
            <label className="check">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
              Show closed campaigns ({closedCount})
            </label>
          ) : undefined
        }
      >
        {visible.length === 0 ? (
          <p className="empty">
            {campaigns.length === 0 ? 'No campaigns yet. Create one to start collecting donations.' : 'All campaigns are closed.'}
          </p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th className="num">No.</th>
                  <th style={{ minWidth: 220 }}>Campaign</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Status</th>
                  <th>Location</th>
                  <th className="num">Target</th>
                  <th className="num">Donated</th>
                  <th className="num">Paid out</th>
                  <th className="num">Held in escrow</th>
                  <th>Progress</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map((c) => {
                  const pct = c.targetLamports ? Math.min(100, Math.round(((c.totalDonated ?? 0) / c.targetLamports) * 100)) : 0;
                  const state = campaignState(c, closures);
                  const received = receivedFromClosures(c.pda, closures);
                  const voting = state.closure?.statusName === 'VOTING';
                  const closeActs = roleClosureActions(state.closure, activeRole, nodes);
                  const closeVoters = voterNames(state.closure?.approvedValidatorIndices);
                  return (
                    <tr key={c.pda}>
                      <td className="num">{c.campaignId}</td>
                      <td>
                        {c.title}
                        {state.label === 'Closed' && state.closure && (
                          <div className="muted">
                            Moved {formatSol(state.closure.amountMoved)} to campaign {state.closure.destinationCampaignId ?? '?'}
                          </div>
                        )}
                        {received > 0 && <div className="muted">Includes {formatSol(received)} from closed campaigns</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <StatusDot tone={state.tone}>{state.label}</StatusDot>
                        {voting && closeVoters.length > 0 && (
                          <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
                            {closeVoters.join(', ')}
                          </div>
                        )}
                      </td>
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
                      <td className="actions-cell">
                        {c.active && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                            {closeActs.canSingleVote && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={Boolean(busy)}
                                onClick={() => voteClose(c, closeActs.validatorLabel!)}
                              >
                                Approve close ({closeActs.validatorLabel})
                              </button>
                            )}
                            {closeActs.isRequester && <span className="faint" style={{ fontSize: 12 }}>Requested close</span>}
                            {closeActs.alreadyVoted && <StatusDot tone="ok">Voted</StatusDot>}
                            {closeActs.blockedReason && (
                              <button type="button" className="btn btn-sm" disabled title={closeActs.blockedReason}>
                                {closeActs.blockedReason}
                              </button>
                            )}
                            {(!voting || closeActs.canCollectAll || closeActs.canFreeze) && (
                              <Menu.Root>
                                <Menu.Trigger className="btn btn-quiet" aria-label={`Actions for campaign ${c.campaignId}`}>
                                  <MoreHorizontal size={16} />
                                </Menu.Trigger>
                                <Menu.Portal>
                                  <Menu.Content className="menu" align="end" sideOffset={4}>
                                    {voting ? (
                                      <>
                                        {closeActs.canCollectAll && (
                                          <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => collectVotes(c)}>
                                            Collect votes
                                          </Menu.Item>
                                        )}
                                        {closeActs.canFreeze && (
                                          <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => setFreezing(c)}>
                                            Freeze close ({freezeAuditorLabel})
                                          </Menu.Item>
                                        )}
                                      </>
                                    ) : (
                                      <Menu.Item className="menu-item" disabled={Boolean(busy)} onSelect={() => setClosing(c)}>
                                        Close campaign…
                                      </Menu.Item>
                                    )}
                                  </Menu.Content>
                                </Menu.Portal>
                              </Menu.Root>
                            )}
                          </div>
                        )}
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
        description={
          activeValidator
            ? `${activeValidator.label} proposes and signs it, the validators agree on it with PBFT, then it is created on Solana.`
            : 'An active validator proposes it, the consortium agrees with PBFT, then it is created on Solana.'
        }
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
            <input required type="number" min="0.1" step="0.1" value={target} onChange={(e) => setTarget(e.target.value)} />
          </label>
        </div>
      </FormDialog>

      <CloseCampaignDialog campaign={closing} onClose={() => setClosing(null)} />

      <FormDialog
        title={freezing ? `Freeze the close of campaign ${freezing.campaignId}` : 'Freeze close'}
        description={`The ${freezeAuditorLabel} auditor stops this close request. Validators can ask again once the issue is settled.`}
        submitLabel="Freeze close"
        open={Boolean(freezing)}
        onOpenChange={(o) => !o && setFreezing(null)}
        onSubmit={freeze}
        busy={Boolean(busy)}
      >
        <label className="field">
          <span>Evidence</span>
          <input required value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Unsettled vendor invoice" />
        </label>
      </FormDialog>
    </>
  );
}
