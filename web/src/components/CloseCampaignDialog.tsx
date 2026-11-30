import { useEffect, useState } from 'react';
import { closeDestinations } from '../lib/campaigns';
import { formatSol, orgShortName } from '../lib/format';
import { nodeBlockedReason, validatorRoleById } from '../lib/roles';
import { useCluster } from './ClusterProvider';
import { FormDialog } from './FormDialog';
import { useActions } from './Toasts';

export function CloseCampaignDialog({ campaign, onClose }: { campaign: any | null; onClose: () => void }) {
  const { snapshot, callApi, activeRole } = useCluster();
  const { runAction, busy } = useActions();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const allNodes = snapshot?.nodes ?? [];
  const validators = allNodes.filter((n: any) => n.online && n.mode === 'healthy');
  const destinations = campaign ? closeDestinations(campaigns, campaign.campaignId) : [];
  const activeValidator = validatorRoleById(activeRole);
  const blocked = activeValidator ? nodeBlockedReason(activeValidator, allNodes) : null;

  const [requester, setRequester] = useState('val-0-bnpb');
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!campaign) return;
    setReason('');
    setDestination('');
    if (activeValidator) {
      setRequester(activeValidator.id);
    } else if (!validators.some((v: any) => v.nodeId === 'val-0-bnpb')) {
      setRequester(validators[0]?.nodeId ?? '');
    } else {
      setRequester('val-0-bnpb');
    }
    // Reset only when a different campaign is opened or active role changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign?.campaignId, activeRole]);

  const effectiveRequester = activeValidator ? activeValidator.id : requester;
  const target = destination || String(destinations[0]?.campaignId ?? '');
  const leftover = campaign?.escrowBalanceLamports ?? 0;

  const submit = () =>
    runAction(
      'Request close',
      async () => {
        const r = await callApi(`/api/campaigns/${campaign.campaignId}/close`, {
          requesterNodeId: effectiveRequester,
          destinationCampaignId: Number(target),
          reason
        });
        onClose();
        return r;
      },
      `Close requested for campaign ${campaign?.campaignId}${activeValidator ? ` by ${activeValidator.label}` : ''}`
    );

  return (
    <FormDialog
      title={campaign ? `Close campaign ${campaign.campaignId}` : 'Close campaign'}
      description="Closing stops new donations and payments. The campaign stays visible; nothing is deleted."
      submitLabel="Request close"
      open={Boolean(campaign)}
      onOpenChange={(o) => !o && onClose()}
      onSubmit={submit}
      busy={Boolean(busy)}
      submitDisabled={destinations.length === 0 || !effectiveRequester || Boolean(blocked)}
    >
      {activeValidator ? (
        <div className="field">
          <span>Requested by</span>
          <strong>
            {activeValidator.label} ({activeValidator.sector})
          </strong>
          {blocked && <small style={{ color: 'var(--bad)' }}>{blocked} — switch validator or restore node first.</small>}
        </div>
      ) : (
        <label className="field">
          <span>Requested by</span>
          <select value={requester} onChange={(e) => setRequester(e.target.value)}>
            {validators.map((v: any) => (
              <option key={v.nodeId} value={v.nodeId}>
                {orgShortName(v.orgName)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>Move leftover SOL to</span>
        {destinations.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Create another campaign first; the leftover SOL needs somewhere to go.
          </p>
        ) : (
          <select value={target} onChange={(e) => setDestination(e.target.value)}>
            {destinations.map((c: any) => (
              <option key={c.pda} value={c.campaignId}>
                {c.campaignId}. {c.title}
              </option>
            ))}
          </select>
        )}
      </label>
      <label className="field">
        <span>Reason</span>
        <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Relief work finished" />
      </label>
      <p className="muted" style={{ margin: 0 }}>
        {formatSol(leftover)} will move. 5 of 7 validators must approve; the requester cannot vote.
      </p>
    </FormDialog>
  );
}
