import { formatEth } from './sepolia';

const LAMPORTS_PER_SOL = 1_000_000_000;

export interface ClusterEvent {
  id: string;
  kind: string;
  ts: string;
  orgName?: string;
  [key: string]: unknown;
}

export type Tone = 'ok' | 'warn' | 'bad';

export const SECTOR_NAMES: readonly string[] = ['Government', 'Philanthropy', 'Auditor', 'Finance', 'Civil society'];

const NODE_NAMES: Record<string, string> = {
  'val-0-bnpb': 'BNPB',
  'val-1-kemensos': 'Kemensos',
  'val-2-baznas': 'BAZNAS',
  'val-3-bpk': 'BPK',
  'val-4-ojk': 'OJK',
  'val-5-bank': 'Bank BUMN',
  'val-6-ngo': 'Konsorsium NGO/PMI',
  'watchdog-univ': 'Watchdog'
};

export function formatSol(lamports?: number): string {
  const value = typeof lamports === 'number' && Number.isFinite(lamports) ? lamports : 0;
  return `${(value / LAMPORTS_PER_SOL).toFixed(2)} SOL`;
}

export function shortHash(value?: string, head = 6, tail = 4): string {
  if (!value) return '—';
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function orgShortName(orgName?: string): string {
  if (!orgName) return '';
  return orgName.replace(/^\d+\.\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
}

export function nodeName(nodeId?: string): string {
  if (!nodeId) return '';
  return NODE_NAMES[nodeId] ?? nodeId;
}

export function proposalStatus(status: number): { label: string; tone: Tone } {
  switch (status) {
    case 0:
      return { label: 'Waiting for votes', tone: 'warn' };
    case 1:
      return { label: 'Paid to vendor', tone: 'ok' };
    case 2:
      return { label: 'Frozen by auditors', tone: 'bad' };
    case 3:
      return { label: 'Delivered', tone: 'ok' };
    default:
      return { label: 'Unknown', tone: 'warn' };
  }
}

const ACRONYMS = new Set(['ngo', 'bpk', 'bpbd', 'bnpb', 'pbft', 'crl', 'sol', 'pda', 'sha', 'ojk']);

/** "BPK_AUDITOR_FREEZE" → "BPK auditor freeze". */
export function codeToText(code: string): string {
  const words = code.toLowerCase().replace(/[_-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const text = words.map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w)).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const humanize = codeToText;

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function names(ids: unknown): string {
  if (!Array.isArray(ids)) return '';
  const list = ids.map((id) => nodeName(String(id)));
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

export function eventSentence(ev: ClusterEvent): string {
  const who = orgShortName(ev.orgName);
  const height = num(ev.height);
  switch (ev.kind) {
    case 'BLOCK_COMMITTED': {
      const count = num(ev.commitCount);
      return `Block ${height ?? '?'} committed${count !== undefined ? ` with ${count} signatures` : ''}`;
    }
    case 'PBFT_PACKET':
      return `${who || 'A validator'} sent ${humanize(String(ev.step ?? 'a message')).toLowerCase()}`;
    case 'VIEW_CHANGE': {
      const view = num(ev.newView);
      return `${who || 'A validator'} moved to view ${view ?? '?'}`;
    }
    case 'PBFT_VIEW_CHANGE_TRIGGERED': {
      const view = num(ev.newView);
      return `Leader ${nodeName(String(ev.oldLeader ?? ''))} failed, ${nodeName(String(ev.newLeader ?? ''))} leads view ${view ?? '?'}`;
    }
    case 'BYZANTINE_REJECTED':
      return `${who || 'A validator'} rejected a forged ${humanize(String(ev.step ?? 'message')).toLowerCase()} message`;
    case 'NODE_MODE_CHANGED':
      return `${who || 'A validator'} switched to ${String(ev.mode ?? 'a new')} mode`;
    case 'LEDGER_TAMPER_INJECTED':
      return `${who || 'A validator'}'s ledger was edited at block ${height ?? '?'}`;
    case 'WATCHDOG_TAMPER_ALERT': {
      const list = names(ev.tamperedNodes);
      return list ? `Edited ledger detected on ${list}` : 'Edited ledger detected';
    }
    case 'LEDGER_REPAIRED_FROM_QUORUM':
      return `${who || 'A validator'}'s ledger was repaired from quorum`;
    case 'DONATION_CONFIRMED': {
      const campaign = num(ev.campaignId);
      return `Donation of ${formatSol(num(ev.amountLamports))} received${campaign !== undefined ? ` for campaign ${campaign}` : ''}`;
    }
    case 'CAMPAIGN_CREATED_ONCHAIN': {
      const campaign = num(ev.campaignId);
      return `Campaign ${campaign ?? '?'} created on-chain`;
    }
    case 'CAMPAIGN_CLOSE_REQUESTED':
      return `${nodeName(String(ev.nodeId ?? '')) || 'A validator'} asked to close campaign ${num(ev.campaignId) ?? '?'}`;
    case 'CAMPAIGN_CLOSE_VOTE': {
      const count = num(ev.approvalCount);
      return `${who || nodeName(String(ev.nodeId ?? '')) || 'A validator'} voted to close campaign ${num(ev.campaignId) ?? '?'}${count !== undefined ? ` (${count} of 5)` : ''}`;
    }
    case 'CAMPAIGN_CLOSE_FROZEN':
      return `${who || nodeName(String(ev.nodeId ?? '')) || 'BPK'} froze the close of campaign ${num(ev.campaignId) ?? '?'}`;
    case 'CAMPAIGN_CLOSED':
      return `Campaign ${num(ev.campaignId) ?? '?'} closed; ${formatSol(num(ev.amountLamports))} moved to campaign ${num(ev.destinationCampaignId) ?? '?'}`;
    case 'VALIDATOR_PROPOSAL_VOTE': {
      const count = num(ev.approvalCount);
      const paid = ev.disbursed ? ', paid out' : '';
      return `${who || nodeName(String(ev.nodeId ?? '')) || 'A validator'} voted to approve proposal ${num(ev.proposalId) ?? '?'}${count !== undefined ? ` (${count} of 5${paid})` : ''}`;
    }
    case 'AUDITOR_PROPOSAL_FREEZE_VOTE': {
      const count = num(ev.freezeVoteCount);
      return `${who || nodeName(String(ev.nodeId ?? '')) || 'An auditor'} voted to freeze proposal ${num(ev.proposalId) ?? '?'}${count !== undefined ? ` (${count} of 2)` : ''}`;
    }
    case 'AUDITOR_PROPOSAL_FROZEN':
      return `Proposal ${num(ev.proposalId) ?? '?'} frozen by both auditors (2 of 2)`;
    case 'SEPOLIA_DONATION_RECEIVED':
      return `${formatEth(String(ev.amountWei ?? '0'))} donated on Sepolia to campaign ${num(ev.campaignId) ?? '?'}`;
    case 'SEPOLIA_LEDGER_ANCHORED':
      return `Ledger block ${num(ev.height) ?? '?'} anchored on Sepolia`;
    case 'SOLANA_CONSORTIUM_INITIALIZED':
      return 'Consortium registered on Solana';
    case 'SOLANA_VOTE_SIGNED': {
      const proposal = num(ev.proposalId);
      return `${who || 'A validator'} signed its vote${proposal !== undefined ? ` on proposal ${proposal}` : ''}`;
    }
    case 'SECURITY_ATTACK_MITIGATED':
      return `Security test passed: ${securityScenarioTitle(String(ev.scenario ?? '')).toLowerCase()}`;
    case 'SECURITY_CRL_ROTATED':
      return 'Compromised validator key replaced';
    default:
      return humanize(ev.kind);
  }
}

/** ChainReliefError codes from programs/chainrelief/src/state.rs, in plain words. */
const CONTRACT_ERRORS: Record<number, string> = {
  6000: 'the instruction data is invalid',
  6001: 'an account address is wrong',
  6002: 'it already exists',
  6003: "it hasn't been set up yet",
  6004: 'the sector is unknown',
  6005: 'more than 2 validators in one sector',
  6006: 'a validator is listed twice',
  6007: 'two roles belong to the same party',
  6008: "this account isn't allowed to do that",
  6009: 'not enough validator approvals',
  6010: 'this validator already voted',
  6011: "the proposal isn't in a state that allows this",
  6012: 'not enough funds in escrow',
  6013: 'the amount is invalid',
  6014: "the photo hash doesn't match the recorded proof",
  6015: 'this role already attested',
  6016: 'a required hash is missing',
  6017: 'this campaign is closed',
  6018: 'the receiving campaign must be a different, active campaign',
  6019: 'this campaign already has a close request in progress or is closed'
};

/** Turns gateway and Solana errors into one readable line, without raw program logs. */
export function friendlyError(message: string): string {
  const match = /custom program error:\s*(0x[0-9a-f]+)/i.exec(message);
  if (match) {
    const code = parseInt(match[1], 16);
    const reason = CONTRACT_ERRORS[code];
    return reason ? `The contract rejected it: ${reason} (error ${code})` : `The contract rejected it (error ${code})`;
  }
  const first = message.split('\n')[0].trim();
  return first.length > 160 ? `${first.slice(0, 157)}…` : first;
}

export function explorerTxUrl(signature: string, rpcUrl: string): string {
  const base = `https://explorer.solana.com/tx/${signature}`;
  if (rpcUrl.includes('devnet.solana.com')) return `${base}?cluster=devnet`;
  const isRemoteDomain =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';
  const customRpc = isRemoteDomain ? `${window.location.origin}/rpc` : 'http://localhost:8899';
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(customRpc)}`;
}

export function agoText(ts: string, now: number = Date.now()): string {
  const then = Date.parse(ts);
  if (Number.isNaN(then)) return '—';
  const seconds = Math.floor((now - then) / 1000);
  if (seconds < 1) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

/** Local wall-clock time, e.g. "14:31". */
export function clockTime(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function securityScenarioTitle(scenario: string): string {
  if (/kolusi sektor/i.test(scenario)) return 'Too many validators from one sector';
  if (/konflik kepentingan/i.test(scenario)) return 'NGO acting as its own vendor';
  if (/rotasi kunci/i.test(scenario)) return 'Replacing a compromised key';
  return scenario.replace(/^(kritik sosial\s+)?(boss|af)\s*\d+\s*:\s*/i, '').trim();
}

export async function sha256HexBrowser(input: ArrayBuffer | string): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
