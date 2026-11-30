import type { BeamPacket } from '../hooks/useRealtimeCluster';
import { formatSol, nodeName } from '../lib/format';
import type { NodeView } from '../lib/status';
import { nodeState } from './ValidatorTable';

const W = 340;
const H = 300;
const CX = W / 2;
const CY = H / 2;
const R = 112;

const SHORT: Record<string, string> = { 'Bank BUMN': 'Bank', 'Konsorsium NGO/PMI': 'NGO/PMI' };

const TONE_COLOR = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', off: 'var(--faint)' } as const;

function point(i: number) {
  const angle = -Math.PI / 2 + (2 * Math.PI * i) / 7;
  return { x: CX + R * Math.cos(angle), y: CY + R * Math.sin(angle) };
}

export function ConsensusRing({
  nodes,
  beams,
  tampered,
  outOfSync,
  leaderIndex,
  escrowLamports,
  onSelect
}: {
  nodes: NodeView[];
  beams: BeamPacket[];
  tampered: string[];
  outOfSync: string[];
  leaderIndex: number | null;
  escrowLamports: number;
  onSelect: (nodeId: string) => void;
}) {
  const points = Array.from({ length: 7 }, (_, i) => point(i));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxHeight: 320, display: 'block' }} role="img" aria-label="Consensus network of seven validators">
      <g stroke="var(--line)" strokeWidth="1">
        {points.map((a, i) =>
          points.slice(i + 1).map((b, j) => <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} opacity="0.7" />)
        )}
      </g>

      <g>
        {beams.map((beam) => {
          const src = points[beam.sourceIndex];
          if (!src) return null;
          return points.map((dst, idx) =>
            idx === beam.sourceIndex ? null : (
              <line
                key={`${beam.id}-${idx}`}
                className="beam"
                x1={src.x}
                y1={src.y}
                x2={dst.x}
                y2={dst.y}
                stroke={beam.byzantine ? 'var(--bad)' : 'var(--accent)'}
                strokeWidth="1.5"
              />
            )
          );
        })}
      </g>

      <circle cx={CX} cy={CY} r="38" fill="var(--panel)" stroke="var(--line)" />
      <text x={CX} y={CY - 5} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
        Escrow
      </text>
      <text x={CX} y={CY + 11} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">
        {formatSol(escrowLamports)}
      </text>

      {points.map((pt, idx) => {
        const node = nodes.find((n) => n.nodeIndex === idx);
        const state = node ? nodeState(node, tampered, outOfSync) : { tone: 'off' as const, label: 'Unknown' };
        const isLeader = Boolean(node?.online) && leaderIndex === idx;
        const name = node ? nodeName(node.nodeId) : `V${idx}`;
        const label = SHORT[name] ?? name;
        const below = pt.y > CY;
        return (
          <g
            key={idx}
            className="ring-node"
            role="button"
            tabIndex={0}
            aria-label={`${name}: ${state.label}${isLeader ? ', leader' : ''}. Open ledger.`}
            onClick={() => node && onSelect(node.nodeId)}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && node) {
                e.preventDefault();
                onSelect(node.nodeId);
              }
            }}
          >
            <circle
              cx={pt.x}
              cy={pt.y}
              r="15"
              fill="var(--panel)"
              stroke={isLeader && state.tone === 'ok' ? 'var(--warn)' : TONE_COLOR[state.tone]}
              strokeWidth="2.25"
              strokeDasharray={state.tone === 'off' ? '3 3' : undefined}
            />
            <text x={pt.x} y={pt.y + 4} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={state.tone === 'off' ? 'var(--faint)' : 'var(--ink)'}>
              {node?.online ? node.blockHeight : '–'}
            </text>
            <text x={pt.x} y={below ? pt.y + 31 : pt.y - 22} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {label}
              {isLeader ? ' (leader)' : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
