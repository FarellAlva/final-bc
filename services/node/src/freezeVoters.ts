export interface FreezeAuditorCandidate {
  index: number;
  id: string;
  orgName: string;
  sector: number;
  online: boolean;
  mode: string;
}

export const FREEZE_QUORUM = 2;

/**
 * Picks the Sector-2 auditor indices that should sign a proposal freeze vote.
 * - With `requestedNodeId` (single auditor role): validates that auditor and returns its index.
 * - Without `requestedNodeId` (operator mode): returns the remaining healthy auditors needed to reach 2-of-2.
 */
export function pickFreezeAuditors(
  candidates: FreezeAuditorCandidate[],
  alreadyVotedIndices: number[],
  requestedNodeId?: string
): number[] {
  if (requestedNodeId) {
    const candidate = candidates.find((c) => c.id === requestedNodeId);
    if (!candidate || candidate.sector !== 2) {
      throw new Error(`Validator ${requestedNodeId} is not an auditor`);
    }
    if (!candidate.online) {
      throw new Error(`${candidate.orgName} is offline`);
    }
    if (candidate.mode === 'byzantine') {
      throw new Error(`${candidate.orgName} is in conflicting-votes mode`);
    }
    if (alreadyVotedIndices.includes(candidate.index)) {
      throw new Error(`${candidate.orgName} already voted to freeze this proposal`);
    }
    return [candidate.index];
  }

  const remainingNeeded = Math.max(0, FREEZE_QUORUM - alreadyVotedIndices.length);
  if (remainingNeeded === 0) return [];

  const auditors = candidates.filter((c) => c.sector === 2 && !alreadyVotedIndices.includes(c.index));
  const usable = auditors
    .filter((c) => c.online && c.mode === 'healthy')
    .map((c) => c.index)
    .sort((a, b) => a - b);

  if (usable.length < remainingNeeded) {
    const unavailable = auditors
      .filter((c) => !c.online || c.mode !== 'healthy')
      .map((c) => `${c.orgName} (${c.online ? 'conflicting-votes' : 'offline'})`);
    const detail = unavailable.length ? `: ${unavailable.join(', ')}` : '';
    throw new Error(`Both auditors must be online and healthy to freeze a proposal${detail}`);
  }

  return usable.slice(0, remainingNeeded);
}
