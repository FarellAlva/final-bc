import { describe, expect, it } from 'vitest';
import { activeCampaigns, campaignState, closeDestinations, receivedFromClosures } from './campaigns';

const camp = (campaignId: number, active = true) => ({ pda: `pda${campaignId}`, campaignId, active });
const closure = (campaignId: number, statusName: string, extra: Record<string, unknown> = {}) => ({
  campaign: `pda${campaignId}`,
  campaignId,
  statusName,
  approvalCount: 0,
  amountMoved: 0,
  destination: 'pda9',
  destinationCampaignId: 9,
  ...extra
});

describe('campaignState', () => {
  it('is active without a closure', () => {
    expect(campaignState(camp(1), [])).toEqual({ tone: 'ok', label: 'Active' });
  });

  it('counts votes while closing', () => {
    const c = closure(1, 'VOTING', { approvalCount: 3 });
    expect(campaignState(camp(1), [c])).toEqual({ tone: 'warn', label: 'Closing: 3 of 5 votes', closure: c });
  });

  it('shows a frozen close', () => {
    const c = closure(1, 'FROZEN');
    expect(campaignState(camp(1), [c])).toEqual({ tone: 'bad', label: 'Close frozen by BPK', closure: c });
  });

  it('shows a closed campaign', () => {
    const c = closure(1, 'CLOSED');
    expect(campaignState(camp(1, false), [c])).toEqual({ tone: 'off', label: 'Closed', closure: c });
  });
});

describe('campaign filters', () => {
  it('activeCampaigns drops closed campaigns', () => {
    expect(activeCampaigns([camp(1), camp(2, false), camp(3)]).map((c) => c.campaignId)).toEqual([1, 3]);
  });

  it('closeDestinations excludes the source and closed campaigns', () => {
    expect(closeDestinations([camp(1), camp(2, false), camp(3)], 1).map((c) => c.campaignId)).toEqual([3]);
  });
});

describe('receivedFromClosures', () => {
  it('sums finished closures into this campaign and ignores ones still voting', () => {
    const list = [
      closure(1, 'CLOSED', { amountMoved: 500 }),
      closure(2, 'CLOSED', { amountMoved: 250 }),
      closure(3, 'VOTING', { amountMoved: 0 }),
      closure(4, 'CLOSED', { amountMoved: 100, destination: 'pda8' })
    ];
    expect(receivedFromClosures('pda9', list)).toBe(750);
  });

  it('is 0 when nothing came in', () => {
    expect(receivedFromClosures('pda9', [])).toBe(0);
  });
});
