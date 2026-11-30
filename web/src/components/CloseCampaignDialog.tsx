import { useEffect, useState } from 'react';
import { closeDestinations } from '../lib/campaigns';
import { formatSol, orgShortName } from '../lib/format';
import { useCluster } from './ClusterProvider';
import { FormDialog } from './FormDialog';
import { useActions } from './Toasts';

export function CloseCampaignDialog({ campaign, onClose }: { campaign: any | null; onClose: () => void }) {
  const { snapshot, callApi } = useCluster();
  const { runAction, busy } = useActions();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const validators = (snapshot?.nodes ?? []).filter((n: any) => n.online && n.mode === 'healthy');
  const destinations = campaign ? closeDestinations(campaigns, campaign.campaignId) : [];

  const [requester, setRequester] = useState('val-0-bnpb');
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!campaign) return;
    setReason('');
    setDestination('');
    if (!validators.some((v: any) => v.nodeId === 'val-0-bnpb')) setRequester(validators[0]?.nodeId ?? '');
    // Reset only when a different campaign is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign?.campaignId]);

  const target = destination || String(destinations[0]?.campaignId ?? '');
  const leftover = campaign?.escrowBalanceLamports ?? 0;

  const submit = () =>
    runAction(
      'Request close',
      async () => {
        const r = await callApi(`/api/campaigns/${campaign.campaignId}/close`, {
          requesterNodeId: requester,
          destinationCampaignId: Number(target),
          reason
        });
        onClose();
        return r;
      },
      `Close requested for campaign ${campaign?.campaignId}`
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
      submitDisabled={destinations.length === 0 || !requester}
    >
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
