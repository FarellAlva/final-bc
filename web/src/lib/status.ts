import { orgShortName, type Tone } from './format';

export interface NodeView {
  nodeId: string;
  orgName: string;
  nodeIndex: number;
  sector: number;
  online: boolean;
  mode: 'healthy' | 'byzantine' | 'offline';
  blockHeight: number;
  latencyMs?: number;
  isLeader?: boolean;
  view?: number;
  tipHash?: string;
  phase?: string;
}

export interface StatusLine {
  tone: Tone;
  headline: string;
  detail: string;
  repairNodeId?: string;
}

const TOTAL = 7;
const QUORUM = 5;

function nameOf(node: NodeView): string {
  return orgShortName(node.orgName) || node.nodeId;
}

function problemSentences(nodes: NodeView[], skipIds: string[] = []): string[] {
  return nodes
    .filter((n) => !skipIds.includes(n.nodeId))
    .flatMap((n) => {
      if (!n.online) return [`${nameOf(n)} is offline.`];
      if (n.mode === 'byzantine') return [`${nameOf(n)} is sending conflicting votes.`];
      return [];
    });
}

export function computeStatus(nodes: NodeView[], tamperedNodeIds: string[], outOfSyncIds: string[] = []): StatusLine {
  const online = nodes.filter((n) => n.online);

  if (online.length < QUORUM) {
    return {
      tone: 'bad',
      headline: `Only ${online.length} of ${TOTAL} validators are online.`,
      detail: `The network can't approve anything until ${QUORUM} are back.`
    };
  }

  const tampered = nodes.find((n) => tamperedNodeIds.includes(n.nodeId));
  if (tampered) {
    const others = [
      ...problemSentences(nodes, [tampered.nodeId]),
      ...online
        .filter((n) => n.nodeId !== tampered.nodeId && outOfSyncIds.includes(n.nodeId))
        .map((n) => `${nameOf(n)} is behind at block ${n.blockHeight}.`)
    ];
    return {
      tone: 'bad',
      headline: `${nameOf(tampered)}'s ledger no longer matches the other validators.`,
      detail: others.length
        ? `${others.join(' ')} ${online.length} of ${TOTAL} still reach quorum.`
        : `The other ${TOTAL - 1} validators still agree.`,
      repairNodeId: tampered.nodeId
    };
  }

  const problems = problemSentences(nodes);
  if (problems.length) {
    return {
      tone: 'warn',
      headline: `${online.length} of ${TOTAL} validators are online, quorum still holds.`,
      detail: problems.join(' ')
    };
  }

  const height = Math.max(...online.map((n) => n.blockHeight));
  const behind = online.filter((n) => outOfSyncIds.includes(n.nodeId));
  if (behind.length) {
    return {
      tone: 'warn',
      headline: `${online.length - behind.length} of ${TOTAL} validators agree on block ${height}.`,
      detail: behind
        .map((n) => `${nameOf(n)} is behind at block ${n.blockHeight}.`)
        .join(' ')
    };
  }

  return {
    tone: 'ok',
    headline: `All ${TOTAL} validators agree on block ${height}.`,
    detail: 'The watchdog found no edited ledgers.'
  };
}

/** The PBFT leader is view mod 7, using the highest view any online validator has reached. */
export function leaderIndexOf(nodes: NodeView[]): number | null {
  const online = nodes.filter((n) => n.online);
  if (online.length === 0) return null;
  const view = Math.max(...online.map((n) => Number(n.view ?? 0)));
  return view % TOTAL;
}
