import type { ReactNode } from 'react';
import { orgShortName, SECTOR_NAMES } from '../lib/format';
import type { NodeView } from '../lib/status';
import { StatusDot, type DotTone } from './StatusDot';

export function nodeState(node: NodeView, tampered: string[], outOfSync: string[] = []): { tone: DotTone; label: string } {
  if (!node.online) return { tone: 'off', label: 'Offline' };
  if (tampered.includes(node.nodeId)) return { tone: 'bad', label: 'Ledger edited' };
  if (node.mode === 'byzantine') return { tone: 'bad', label: 'Conflicting votes' };
  if (outOfSync.includes(node.nodeId)) return { tone: 'warn', label: 'Behind' };
  return { tone: 'ok', label: 'Healthy' };
}

export function ValidatorTable({
  nodes,
  tampered,
  outOfSync,
  leaderIndex,
  activeNodeId,
  renderActions,
  onOpenLedger
}: {
  nodes: NodeView[];
  tampered: string[];
  outOfSync: string[];
  leaderIndex: number | null;
  activeNodeId?: string;
  renderActions?: (node: NodeView) => ReactNode;
  onOpenLedger?: (nodeId: string) => void;
}) {
  if (nodes.length === 0) return <p className="empty">Waiting for the validators to report in.</p>;
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>Organisation</th>
            <th>Sector</th>
            <th>Status</th>
            <th className="num">Block</th>
            <th className="num">Response</th>
            {renderActions && <th className="actions-cell"><span className="visually-hidden">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {nodes.map((n) => {
            const state = nodeState(n, tampered, outOfSync);
            const name = orgShortName(n.orgName);
            return (
              <tr key={n.nodeId}>
                <td>
                  {onOpenLedger ? (
                    <a href="#" onClick={(e) => { e.preventDefault(); onOpenLedger(n.nodeId); }}>
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                  {n.online && leaderIndex === n.nodeIndex && <span className="leader-mark">leader</span>}
                  {activeNodeId === n.nodeId && <span className="you-mark">you</span>}
                </td>
                <td>{SECTOR_NAMES[n.sector] ?? '—'}</td>
                <td>
                  <StatusDot tone={state.tone}>{state.label}</StatusDot>
                </td>
                <td className="num">{n.online ? n.blockHeight : '—'}</td>
                <td className="num">{n.online && typeof n.latencyMs === 'number' ? `${n.latencyMs} ms` : '—'}</td>
                {renderActions && <td className="actions-cell">{renderActions(n)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
