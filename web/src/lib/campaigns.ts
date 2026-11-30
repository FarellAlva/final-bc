import type { DotTone } from '../components/StatusDot';

export interface CampaignLike {
  pda: string;
  campaignId: number;
  active: boolean;
}

export interface ClosureLike {
  campaign: string;
  campaignId: number | null;
  statusName: string;
  approvalCount: number;
  amountMoved: number;
  destination: string;
  destinationCampaignId: number | null;
}

const QUORUM = 5;

/** Status label for a campaign, from its latest close request if it has one. */
export function campaignState<C extends ClosureLike>(
  campaign: CampaignLike,
  closures: C[]
): { tone: DotTone; label: string; closure?: C } {
  const closure = closures.find((c) => c.campaign === campaign.pda);
  if (closure?.statusName === 'CLOSED' || (!campaign.active && closure)) return { tone: 'off', label: 'Closed', closure };
  if (closure?.statusName === 'VOTING') {
    return { tone: 'warn', label: `Closing: ${closure.approvalCount} of ${QUORUM} votes`, closure };
  }
  if (closure?.statusName === 'FROZEN') return { tone: 'bad', label: 'Close frozen by BPK', closure };
  if (!campaign.active) return { tone: 'off', label: 'Closed' };
  return { tone: 'ok', label: 'Active' };
}

export function activeCampaigns<C extends CampaignLike>(campaigns: C[]): C[] {
  return campaigns.filter((c) => c.active);
}

/** Campaigns that can receive the leftover SOL of `sourceId`. */
export function closeDestinations<C extends CampaignLike>(campaigns: C[], sourceId: number): C[] {
  return campaigns.filter((c) => c.active && c.campaignId !== sourceId);
}

/** Lamports a campaign received from finished closes of other campaigns. */
export function receivedFromClosures(campaignPda: string, closures: ClosureLike[]): number {
  return closures
    .filter((c) => c.statusName === 'CLOSED' && c.destination === campaignPda)
    .reduce((sum, c) => sum + (c.amountMoved ?? 0), 0);
}
