import { describe, expect, it } from 'vitest';
import { canFreeze, roleClosureActions, roleProposalActions, voterNames } from './roles';
import type { NodeView } from './status';

const HEALTHY_NODES: NodeView[] = [
  { nodeId: 'val-0-bnpb', orgName: '1. BNPB', nodeIndex: 0, sector: 0, online: true, mode: 'healthy', blockHeight: 5 },
  { nodeId: 'val-1-kemensos', orgName: '2. Kemensos (Auditor)', nodeIndex: 1, sector: 2, online: true, mode: 'healthy', blockHeight: 5 },
  { nodeId: 'val-2-baznas', orgName: '3. BAZNAS', nodeIndex: 2, sector: 1, online: true, mode: 'byzantine', blockHeight: 5 },
  { nodeId: 'val-3-bpk', orgName: '4. BPK (Auditor)', nodeIndex: 3, sector: 2, online: true, mode: 'healthy', blockHeight: 5 },
  { nodeId: 'val-4-ojk', orgName: '5. OJK', nodeIndex: 4, sector: 3, online: false, mode: 'offline', blockHeight: 5 }
];

describe('canFreeze', () => {
  it('allows operator, BPK, and Kemensos auditors to freeze', () => {
    expect(canFreeze('operator')).toBe(true);
    expect(canFreeze('val-1-kemensos')).toBe(true);
    expect(canFreeze('val-3-bpk')).toBe(true);
    expect(canFreeze('val-0-bnpb')).toBe(false);
    expect(canFreeze('val-6-ngo')).toBe(false);
  });
});

describe('voterNames', () => {
  it('maps validator indices to short names', () => {
    expect(voterNames([0, 3, 5])).toEqual(['BNPB', 'BPK', 'Bank BUMN']);
    expect(voterNames([])).toEqual([]);
  });
});

describe('roleProposalActions', () => {
  it('keeps auto-quorum and freeze in operator mode', () => {
    const r = roleProposalActions({ status: 0, approvedValidatorIndices: [] }, [], 'operator', HEALTHY_NODES);
    expect(r).toMatchObject({ mode: 'operator', canAutoQuorum: true, canSingleVote: false, canFreeze: true });
  });

  it('lets a healthy validator vote once and hides freeze for non-BPK', () => {
    const first = roleProposalActions({ status: 0, approvedValidatorIndices: [] }, [], 'val-0-bnpb', HEALTHY_NODES);
    expect(first).toMatchObject({ mode: 'validator', validatorLabel: 'BNPB', canSingleVote: true, alreadyVoted: false, canFreeze: false });

    const after = roleProposalActions({ status: 0, approvedValidatorIndices: [0] }, [], 'val-0-bnpb', HEALTHY_NODES);
    expect(after).toMatchObject({ canSingleVote: false, alreadyVoted: true });
  });

  it('allows BPK and Kemensos auditors to both vote and freeze, and tracks 2-of-2 freeze votes', () => {
    const bpk = roleProposalActions({ status: 0, approvedValidatorIndices: [0], freezeVotedValidatorIndices: [] }, [], 'val-3-bpk', HEALTHY_NODES);
    expect(bpk).toMatchObject({ canSingleVote: true, canFreeze: true, alreadyVotedFreeze: false, freezeVoteCount: 0 });

    const bpkAfterFreezeVote = roleProposalActions(
      { status: 0, approvedValidatorIndices: [0], freezeVotedValidatorIndices: [3], freezeVoteCount: 1 },
      [],
      'val-3-bpk',
      HEALTHY_NODES
    );
    expect(bpkAfterFreezeVote).toMatchObject({ canFreeze: false, alreadyVotedFreeze: true, freezeVoteCount: 1 });

    const kemensosSecondVote = roleProposalActions(
      { status: 0, approvedValidatorIndices: [0], freezeVotedValidatorIndices: [3], freezeVoteCount: 1 },
      [],
      'val-1-kemensos',
      HEALTHY_NODES
    );
    expect(kemensosSecondVote).toMatchObject({ canSingleVote: true, canFreeze: true, alreadyVotedFreeze: false, freezeVoteCount: 1 });
  });

  it('blocks voting when the logged-in validator is offline or byzantine', () => {
    const off = roleProposalActions({ status: 0, approvedValidatorIndices: [] }, [], 'val-4-ojk', HEALTHY_NODES);
    expect(off.canSingleVote).toBe(false);
    expect(off.blockedReason).toContain('offline');

    const byz = roleProposalActions({ status: 0, approvedValidatorIndices: [] }, [], 'val-2-baznas', HEALTHY_NODES);
    expect(byz.canSingleVote).toBe(false);
    expect(byz.blockedReason).toContain('conflicting-votes');
  });
});

describe('roleClosureActions', () => {
  const votingClosure = { statusName: 'VOTING', requesterIndex: 0, approvedValidatorIndices: [3] };

  it('blocks the close requester from voting on their own request', () => {
    const r = roleClosureActions(votingClosure, 'val-0-bnpb', HEALTHY_NODES);
    expect(r).toMatchObject({ isRequester: true, canSingleVote: false, canFreeze: false });
  });

  it('marks validators who already voted and still lets BPK freeze', () => {
    const r = roleClosureActions(votingClosure, 'val-3-bpk', HEALTHY_NODES);
    expect(r).toMatchObject({ alreadyVoted: true, canSingleVote: false, canFreeze: true });
  });

  it('offers auto-collect and freeze in operator mode', () => {
    const r = roleClosureActions(votingClosure, 'operator', HEALTHY_NODES);
    expect(r).toMatchObject({ mode: 'operator', canCollectAll: true, canFreeze: true });
  });
});
