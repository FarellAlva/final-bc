export interface VoterCandidate {
  index: number;
  online: boolean;
  mode: string;
}

/**
 * Picks the validators that will sign a campaign-close approval: online, healthy, and not in
 * `excluded` (the requester, plus anyone who already voted when a vote is retried).
 */
export function pickCloseVoters(nodes: VoterCandidate[], excluded: number[], needed: number): number[] {
  const usable = nodes
    .filter((n) => n.online && n.mode === 'healthy' && !excluded.includes(n.index))
    .map((n) => n.index)
    .sort((a, b) => a - b);
  if (usable.length < needed) {
    throw new Error(`Only ${usable.length} validators can vote; ${needed} are needed`);
  }
  return usable.slice(0, needed);
}
