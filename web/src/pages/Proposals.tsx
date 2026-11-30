import { useEffect, useState } from 'react';
import { useCluster } from '../components/ClusterProvider';
import { FormDialog } from '../components/FormDialog';
import { PageHeader, Panel } from '../components/Layout';
import { PhotoCheck } from '../components/PhotoCheck';
import { StatusDot } from '../components/StatusDot';
import { useActions } from '../components/Toasts';
import { activeCampaigns } from '../lib/campaigns';
import { formatSol, proposalStatus, shortHash } from '../lib/format';
import type { AttestRole } from '../lib/proposals';
import { roleProposalActions, voterNames } from '../lib/roles';
import { navigate, useRoute } from '../lib/router';

const ROLE_LABEL: Record<AttestRole, string> = { vendor: 'vendor', ngo: 'NGO', bpbd: 'BPBD' };
const ROLE_TEXT: Record<string, string> = { VENDOR: 'vendor', NGO: 'NGO', BPBD: 'BPBD' };

export function ProposalsPage() {
  const { snapshot, callApi, activeRole } = useCluster();
  const { runAction, busy } = useActions();
  const { query } = useRoute();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const proposals: any[] = snapshot?.onChain?.proposals ?? [];
  const proofs: any[] = snapshot?.onChain?.proofs ?? [];
  const nodes = snapshot?.nodes ?? [];
  const actors = snapshot?.actors;

  const [open, setOpen] = useState(false);
  const [campaignId, setCampaignId] = useState('');
  const [amount, setAmount] = useState('0.75');
  const [description, setDescription] = useState('Pengadaan 400 Paket Pangan, Air Bersih & Obat Posko');
  const [photoHash, setPhotoHash] = useState('');
  const openCampaigns = activeCampaigns(campaigns);
  const selectedCampaign = campaignId || String(openCampaigns[0]?.campaignId ?? '');

  // Opened from the Overview "New proposal" button via #/proposals?new
  useEffect(() => {
    if (query.has('new')) {
      setOpen(true);
      navigate('proposals');
    }
  }, [query]);

  const create = () =>
    runAction(
      'Submit proposal',
      async () => {
        const r = await callApi('/api/proposals', { campaignId: Number(selectedCampaign), amountSol: Number(amount), description });
        setOpen(false);
        return r;
      },
      (r: any) => `Proposal ${r.proposalId} submitted. It needs 5 of 7 votes.`
    );

  const campaignOf = (p: any) => campaigns.find((c) => c.pda === p.campaign)?.campaignId ?? 1;

  return (
    <>
      <PageHeader
        title="Proposals"
        context={
          <>
            The NGO asks to pay a vendor from a campaign's escrow. Proposer, vendor and validators must be different accounts. Vendor
            wallet <span className="mono">{shortHash(actors?.verifiedVendor)}</span> holds {formatSol(snapshot?.onChain?.vendorBalanceLamports)}.
          </>
        }
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} disabled={openCampaigns.length === 0}>
            New proposal
          </button>
        }
      />

      <Panel title="All proposals" aside="Payment needs 5 of 7 votes, freeze needs 2 of 2 auditors, delivery needs 2 of 3 attestations">
        {proposals.length === 0 ? (
          <p className="empty">No proposals yet. Record a donation, then submit a proposal to pay a vendor.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Proposal</th>
                  <th>What it pays for</th>
                  <th className="num">Amount</th>
                  <th>Votes</th>
                  <th>Status</th>
                  <th>Delivery proof</th>
                  <th className="actions-cell">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {proposals.map((p) => {
                  const proof = proofs.find((x) => x.proposal === p.pda);
                  const cId = campaignOf(p);
                  const status = proposalStatus(p.status);
                  const actions = roleProposalActions(p, proof?.attestedRoles ?? [], activeRole, nodes);
                  const voters = voterNames(p.approvedValidatorIndices);
                  const freezeVoters = voterNames(actions.freezeVotedIndices);
                  return (
                    <tr key={p.pda}>
                      <td>
                        {p.proposalId}
                        <span className="faint"> &nbsp;campaign {cId}</span>
                      </td>
                      <td>{p.description}</td>
                      <td className="num">{formatSol(p.amountLamports)}</td>
                      <td>
                        <div>{p.approvalCount} of 5</div>
                        {voters.length > 0 && <div className="faint" style={{ fontSize: 12 }}>{voters.join(', ')}</div>}
                      </td>
                      <td>
                        <StatusDot tone={status.tone}>{status.label}</StatusDot>
                        {p.status === 0 && actions.freezeVoteCount > 0 && (
                          <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
                            Freeze: {actions.freezeVoteCount} of 2{freezeVoters.length > 0 ? ` (${freezeVoters.join(', ')})` : ''}
                          </div>
                        )}
                      </td>
                      <td>
                        {proof ? `${proof.attestationCount} of 3` : '0 of 3'}
                        {proof?.attestedRoles?.length ? (
                          <span className="faint"> &nbsp;{proof.attestedRoles.map((r: string) => ROLE_TEXT[r] ?? r).join(', ')}</span>
                        ) : null}
                      </td>
                      <td className="actions-cell">
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
                          {actions.canAutoQuorum && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                runAction(
                                  'Run vote and pay',
                                  () => callApi(`/api/proposals/${p.proposalId}/consensus`, { campaignId: cId }),
                                  `Proposal ${p.proposalId} approved, ${formatSol(p.amountLamports)} paid to the vendor`
                                )
                              }
                            >
                              Run vote and pay
                            </button>
                          )}
                          {actions.canSingleVote && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                runAction(
                                  `Approve as ${actions.validatorLabel}`,
                                  () =>
                                    callApi(`/api/proposals/${p.proposalId}/vote`, {
                                      campaignId: cId,
                                      validatorNodeId: activeRole
                                    }),
                                  (r: any) =>
                                    r?.disbursed
                                      ? `Proposal ${p.proposalId} reached 5 of 5 votes (${actions.validatorLabel}), ${formatSol(p.amountLamports)} paid to vendor`
                                      : `${actions.validatorLabel} approved proposal ${p.proposalId} (${r?.approvalCount ?? p.approvalCount + 1} of 5)`
                                )
                              }
                            >
                              Approve as {actions.validatorLabel}
                            </button>
                          )}
                          {actions.alreadyVoted && (
                            <StatusDot tone="ok">Voted ({actions.validatorLabel})</StatusDot>
                          )}
                          {actions.blockedReason && (
                            <button type="button" className="btn btn-sm" disabled title={actions.blockedReason}>
                              {actions.blockedReason}
                            </button>
                          )}
                          {actions.alreadyVotedFreeze && (
                            <StatusDot tone="bad">
                              Freeze voted ({actions.validatorLabel} · {actions.freezeVoteCount}/2)
                            </StatusDot>
                          )}
                          {actions.canFreeze && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={Boolean(busy)}
                              onClick={() => {
                                const auditorLabel = actions.validatorLabel ?? 'Auditors';
                                void runAction(
                                  'Freeze proposal',
                                  () =>
                                    callApi(`/api/proposals/${p.proposalId}/dispute`, {
                                      campaignId: cId,
                                      auditorNodeId: activeRole !== 'operator' ? activeRole : undefined,
                                      reason: `Possible price mark-up found by ${auditorLabel}`
                                    }),
                                  (r: any) =>
                                    r?.frozen
                                      ? `Proposal ${p.proposalId} frozen by both auditors (2 of 2)`
                                      : `${auditorLabel} voted to freeze proposal ${p.proposalId} (${r?.freezeVoteCount ?? actions.freezeVoteCount + 1} of 2 — needs second auditor)`
                                );
                              }}
                            >
                              {actions.mode === 'validator'
                                ? `Vote freeze (${actions.validatorLabel} · ${actions.freezeVoteCount}/2)`
                                : `Freeze (2/2 Auditors)`}
                            </button>
                          )}
                          {actions.attest.map((role) => (
                            <button
                              key={role}
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(busy)}
                              onClick={() =>
                                runAction(
                                  `Attest as ${ROLE_LABEL[role]}`,
                                  () =>
                                    callApi(`/api/proposals/${p.proposalId}/proof`, {
                                      campaignId: cId,
                                      actorRole: role,
                                      photoSha256Hex: proof?.photoSha256 || photoHash || undefined
                                    }),
                                  `Delivery attested by ${ROLE_LABEL[role]}`
                                )
                              }
                            >
                              Attest as {ROLE_LABEL[role]}
                            </button>
                          ))}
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

      <PhotoCheck proposals={proposals} proofs={proofs} onHash={setPhotoHash} />

      <FormDialog
        title="New proposal"
        description="The NGO proposes paying the verified vendor from a campaign's escrow."
        submitLabel="Submit proposal"
        open={open}
        onOpenChange={setOpen}
        onSubmit={create}
        busy={Boolean(busy)}
      >
        <label className="field">
          <span>Campaign</span>
          <select value={selectedCampaign} onChange={(e) => setCampaignId(e.target.value)}>
            {openCampaigns.map((c) => (
              <option key={c.pda} value={c.campaignId}>
                {c.campaignId}. {c.title} ({formatSol(c.escrowBalanceLamports)} available)
              </option>
            ))}
          </select>
        </label>
        <div className="form-row">
          <label className="field">
            <span>Amount (SOL)</span>
            <input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="field">
            <span>What it pays for</span>
            <input required value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
        </div>
      </FormDialog>
    </>
  );
}
