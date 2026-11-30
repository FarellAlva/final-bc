import { useState, type ChangeEvent } from 'react';
import { sha256HexBrowser } from '../lib/format';
import { photoVerdict } from '../lib/proposals';
import { Panel } from './Layout';
import { StatusDot } from './StatusDot';

export function PhotoCheck({ proposals, proofs, onHash }: { proposals: any[]; proofs: any[]; onHash?: (hash: string) => void }) {
  const [proposalId, setProposalId] = useState('');
  const [file, setFile] = useState<{ name: string; size: number; hash: string } | null>(null);

  const selectedId = proposalId || String(proposals[0]?.proposalId ?? '');
  const proposal = proposals.find((p) => String(p.proposalId) === selectedId);
  const proof = proposal ? proofs.find((pr) => pr.proposal === proposal.pda) : null;

  const verdict = file ? photoVerdict(file.hash, proof) : null;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const hash = await sha256HexBrowser(await f.arrayBuffer());
    setFile({ name: f.name, size: f.size, hash });
    onHash?.(hash);
  };

  return (
    <Panel title="Check a delivery photo" aside="The file never leaves this browser">
      <div className="panel-body form">
        <div className="form-row">
          <label className="field">
            <span>Proposal</span>
            <select value={selectedId} onChange={(e) => setProposalId(e.target.value)} disabled={proposals.length === 0}>
              {proposals.length === 0 && <option value="">No proposals yet</option>}
              {proposals.map((p) => (
                <option key={p.pda} value={p.proposalId}>
                  Proposal {p.proposalId}: {p.description}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Photo or handover document</span>
            <input type="file" onChange={onFile} />
          </label>
        </div>
        {file && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="muted">
              {file.name}, {(file.size / 1024).toFixed(1)} KB
            </span>
            <span className="mono" style={{ wordBreak: 'break-all' }}>
              SHA-256 {file.hash}
            </span>
            {verdict && <StatusDot tone={verdict.tone}>{verdict.text}</StatusDot>}
          </div>
        )}
      </div>
    </Panel>
  );
}
