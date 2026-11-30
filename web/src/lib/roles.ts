import { proposalActions, type AttestRole } from './proposals';
import type { NodeView } from './status';

export type ValidatorRoleId =
  | 'val-0-bnpb'
  | 'val-1-kemensos'
  | 'val-2-baznas'
  | 'val-3-bpk'
  | 'val-4-ojk'
  | 'val-5-bank'
  | 'val-6-ngo';

export type RoleId = 'operator' | ValidatorRoleId;

export interface ValidatorRoleSpec {
  id: ValidatorRoleId;
  index: number;
  label: string;
  sector: string;
  isAuditor?: boolean;
}

export const VALIDATOR_ROLES: readonly ValidatorRoleSpec[] = [
  { id: 'val-0-bnpb', index: 0, label: 'BNPB', sector: 'Government' },
  { id: 'val-1-kemensos', index: 1, label: 'Kemensos', sector: 'Auditor', isAuditor: true },
  { id: 'val-2-baznas', index: 2, label: 'BAZNAS', sector: 'Philanthropy' },
  { id: 'val-3-bpk', index: 3, label: 'BPK', sector: 'Auditor', isAuditor: true },
  { id: 'val-4-ojk', index: 4, label: 'OJK', sector: 'Finance' },
  { id: 'val-5-bank', index: 5, label: 'Bank BUMN', sector: 'Finance' },
  { id: 'val-6-ngo', index: 6, label: 'NGO/PMI', sector: 'Civil society' }
];

const ROLE_STORAGE_KEY = 'chainrelief.role';
const VALID_ROLE_IDS = new Set<string>(['operator', ...VALIDATOR_ROLES.map((r) => r.id)]);

export function readRole(): RoleId {
  try {
    const raw = localStorage.getItem(ROLE_STORAGE_KEY);
    if (raw && VALID_ROLE_IDS.has(raw)) return raw as RoleId;
  } catch {
    // storage unavailable
  }
  return 'operator';
}

export function saveRole(role: RoleId): void {
  try {
    localStorage.setItem(ROLE_STORAGE_KEY, role);
  } catch {
    // storage unavailable
  }
}

export function validatorRoleById(role: RoleId): ValidatorRoleSpec | null {
  return VALIDATOR_ROLES.find((r) => r.id === role) ?? null;
}

export function roleLabel(role: RoleId): string {
  if (role === 'operator') return 'Operator (All)';
  const spec = validatorRoleById(role);
  return spec ? (spec.isAuditor ? `${spec.label} · Auditor` : spec.label) : role;
}

export function canFreeze(role: RoleId): boolean {
  if (role === 'operator') return true;
  return Boolean(validatorRoleById(role)?.isAuditor);
}

export function voterNames(indices: number[] | undefined): string[] {
  if (!Array.isArray(indices)) return [];
  return indices
    .map((i) => VALIDATOR_ROLES.find((r) => r.index === i)?.label)
    .filter((x): x is string => Boolean(x));
}

export function nodeBlockedReason(role: ValidatorRoleSpec, nodes: NodeView[]): string | null {
  const node = nodes.find((n) => n.nodeId === role.id || n.nodeIndex === role.index);
  if (!node) return null;
  if (!node.online) return `${role.label} is offline`;
  if (node.mode === 'byzantine') return `${role.label} is in conflicting-votes mode`;
  return null;
}

export interface RoleProposalActionState {
  mode: 'operator' | 'validator';
  validatorLabel?: string;
  canAutoQuorum: boolean;
  canSingleVote: boolean;
  alreadyVoted: boolean;
  blockedReason: string | null;
  canFreeze: boolean;
  alreadyVotedFreeze: boolean;
  freezeVoteCount: number;
  freezeVotedIndices: number[];
  attest: AttestRole[];
}

export function roleProposalActions(
  proposal: {
    status: number;
    approvedValidatorIndices?: number[];
    freezeVotedValidatorIndices?: number[];
    freezeVoteCount?: number;
  },
  attestedRoles: string[],
  role: RoleId,
  nodes: NodeView[]
): RoleProposalActionState {
  const base = proposalActions(proposal.status, attestedRoles);
  const freezeVotedIndices = Array.isArray(proposal.freezeVotedValidatorIndices) ? proposal.freezeVotedValidatorIndices : [];
  const freezeVoteCount =
    typeof proposal.freezeVoteCount === 'number' ? proposal.freezeVoteCount : freezeVotedIndices.length;
  const spec = validatorRoleById(role);
  if (!spec) {
    return {
      mode: 'operator',
      canAutoQuorum: base.vote,
      canSingleVote: false,
      alreadyVoted: false,
      blockedReason: null,
      canFreeze: base.freeze,
      alreadyVotedFreeze: false,
      freezeVoteCount,
      freezeVotedIndices,
      attest: base.attest
    };
  }
  const alreadyVoted = Array.isArray(proposal.approvedValidatorIndices) && proposal.approvedValidatorIndices.includes(spec.index);
  const alreadyVotedFreeze = base.freeze && Boolean(spec.isAuditor) && freezeVotedIndices.includes(spec.index);
  const nodeBlocked = nodeBlockedReason(spec, nodes);
  const blocked = base.vote && !alreadyVoted ? nodeBlocked : null;
  return {
    mode: 'validator',
    validatorLabel: spec.label,
    canAutoQuorum: false,
    canSingleVote: base.vote && !alreadyVoted && !blocked,
    alreadyVoted: base.vote && alreadyVoted,
    blockedReason: blocked,
    canFreeze: base.freeze && canFreeze(role) && !alreadyVotedFreeze && !nodeBlocked,
    alreadyVotedFreeze,
    freezeVoteCount,
    freezeVotedIndices,
    attest: base.attest
  };
}

export interface RoleClosureActionState {
  mode: 'operator' | 'validator';
  validatorLabel?: string;
  canCollectAll: boolean;
  canSingleVote: boolean;
  isRequester: boolean;
  alreadyVoted: boolean;
  blockedReason: string | null;
  canFreeze: boolean;
}

export function roleClosureActions(
  closure: { statusName?: string; requesterIndex?: number; approvedValidatorIndices?: number[] } | null | undefined,
  role: RoleId,
  nodes: NodeView[]
): RoleClosureActionState {
  const voting = closure?.statusName === 'VOTING';
  const spec = validatorRoleById(role);
  if (!spec) {
    return {
      mode: 'operator',
      canCollectAll: voting,
      canSingleVote: false,
      isRequester: false,
      alreadyVoted: false,
      blockedReason: null,
      canFreeze: voting
    };
  }
  const isRequester = voting && closure?.requesterIndex === spec.index;
  const alreadyVoted = voting && Array.isArray(closure?.approvedValidatorIndices) && closure.approvedValidatorIndices.includes(spec.index);
  const nodeBlocked = nodeBlockedReason(spec, nodes);
  const blocked = voting && !isRequester && !alreadyVoted ? nodeBlocked : null;
  return {
    mode: 'validator',
    validatorLabel: spec.label,
    canCollectAll: false,
    canSingleVote: voting && !isRequester && !alreadyVoted && !blocked,
    isRequester,
    alreadyVoted,
    blockedReason: blocked,
    canFreeze: voting && canFreeze(role) && !nodeBlocked
  };
}
