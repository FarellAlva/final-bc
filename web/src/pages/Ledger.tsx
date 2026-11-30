import { useState } from 'react';
import { useCluster } from '../components/ClusterProvider';
import { PageHeader, Panel } from '../components/Layout';
import { LedgerDialog } from '../components/LedgerDialog';
import { SepoliaAnchorPanel } from '../components/SepoliaPanels';
import { StatusDot, type DotTone } from '../components/StatusDot';
import { codeToText, explorerTxUrl, nodeName, orgShortName, shortHash } from '../lib/format';
import { etherscanTx, formatEth } from '../lib/sepolia';

const SEPOLIA_TX_TYPES = new Set(['SEPOLIA_DONATION_RECEIVED', 'SEPOLIA_LEDGER_ANCHORED']);

function verdict(status: string): { tone: DotTone; label: string } {
  switch (status) {
    case 'VERIFIED':
      return { tone: 'ok', label: 'Matches' };
    case 'TAMPERED':
      return { tone: 'bad', label: 'Edited' };
    case 'OUT_OF_SYNC':
      return { tone: 'warn', label: 'Behind' };
    case 'UNREACHABLE':
    case 'OFFLINE':
      return { tone: 'off', label: 'Unreachable' };
    default:
      return { tone: 'warn', label: status ? status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ') : 'Unknown' };
  }
}

export function LedgerPage() {
  const { snapshot, activeNetwork } = useCluster();
  const [ledgerOf, setLedgerOf] = useState<string | null>(null);
  const audit = snapshot?.watchdog?.audit;
  const reports: any[] = audit?.nodeReports ?? [];
  const allBlocks: any[] = [...(snapshot?.watchdog?.replicaBlocks ?? [])].reverse();
  const rpcUrl = snapshot?.rpcUrl ?? '';

  if (activeNetwork === 'sepolia') {
    const sepoliaBlocks = allBlocks.filter((b) => SEPOLIA_TX_TYPES.has(String(b.txType ?? '')));
    return (
      <>
        <PageHeader
          title="Sepolia ledger anchor"
          context="Anchor the consortium ledger hash onto Ethereum Sepolia so anyone can independently verify on Etherscan that history was not rewritten."
        />

        <SepoliaAnchorPanel />

        <Panel title="Sepolia events recorded in ledger" aside={sepoliaBlocks.length ? `${sepoliaBlocks.length} records, newest first` : undefined}>
          {sepoliaBlocks.length === 0 ? (
            <p className="empty">No Sepolia donations or anchors recorded yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th className="num">Block</th>
                    <th>Event</th>
                    <th>Details</th>
                    <th>Block hash</th>
                    <th>Sepolia transaction</th>
                  </tr>
                </thead>
                <tbody>
                  {sepoliaBlocks.map((b) => {
                    const p = b.payload ?? {};
                    const detail =
                      b.txType === 'SEPOLIA_DONATION_RECEIVED'
                        ? `${formatEth(String(p.amountWei ?? '0'))} to campaign ${p.campaignId ?? '?'}`
                        : `Anchored ledger block ${p.height ?? '?'}`;
                    return (
                      <tr key={b.blockHash}>
                        <td className="num">{b.height}</td>
                        <td>{codeToText(String(b.txType ?? ''))}</td>
                        <td>{detail}</td>
                        <td className="mono">{shortHash(b.blockHash, 8, 4)}</td>
                        <td className="mono">
                          {p.txHash ? (
                            <a href={etherscanTx(String(p.txHash))} target="_blank" rel="noreferrer">
                              {shortHash(String(p.txHash), 8, 6)}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </>
    );
  }

  const solanaBlocks = allBlocks.filter((b) => !SEPOLIA_TX_TYPES.has(String(b.txType ?? '')));

  return (
    <>
      <PageHeader
        title="Ledger"
        context="Every validator keeps its own copy of the block chain. The watchdog compares them all and flags any copy that was changed."
      />

      <Panel title="Ledgers compared by the watchdog" aside={audit ? `Agreed block ${audit.quorumHeight}` : undefined}>
        {reports.length === 0 ? (
          <p className="empty">The watchdog hasn't compared the ledgers yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Validator</th>
                  <th className="num">Block</th>
                  <th>Latest block hash</th>
                  <th>Result</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => {
                  const v = verdict(r.status);
                  return (
                    <tr key={r.nodeId}>
                      <td>{orgShortName(r.orgName) || nodeName(r.nodeId)}</td>
                      <td className="num">{r.reachable === false ? '—' : r.height}</td>
                      <td className="mono">{shortHash(r.tipHash, 10, 6)}</td>
                      <td>
                        <StatusDot tone={v.tone}>{v.label}</StatusDot>
                        {r.reason && v.tone !== 'ok' && <span className="faint"> &nbsp;{r.reason}</span>}
                      </td>
                      <td className="actions-cell">
                        <button type="button" className="btn btn-sm" onClick={() => setLedgerOf(r.nodeId)}>
                          View ledger
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Committed blocks" aside={solanaBlocks.length ? `${solanaBlocks.length} blocks, newest first` : undefined}>
        {solanaBlocks.length === 0 ? (
          <p className="empty">No blocks yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Block</th>
                  <th>Leader</th>
                  <th>Transaction</th>
                  <th>Previous hash</th>
                  <th>Block hash</th>
                  <th>Signatures</th>
                  <th>Solana transaction</th>
                </tr>
              </thead>
              <tbody>
                {solanaBlocks.map((b) => (
                  <tr key={b.blockHash}>
                    <td className="num">{b.height}</td>
                    <td>{b.height === 0 ? '—' : `${nodeName(b.leaderId)}, view ${b.view}`}</td>
                    <td>{codeToText(String(b.txType ?? ''))}</td>
                    <td className="mono">{shortHash(b.prevHash, 8, 4)}</td>
                    <td className="mono">{shortHash(b.blockHash, 8, 4)}</td>
                    <td>{b.height === 0 ? 'Genesis' : `${b.commits?.length ?? 0} of 7`}</td>
                    <td className="mono">
                      {b.solanaSignature ? (
                        <a href={explorerTxUrl(b.solanaSignature, rpcUrl)} target="_blank" rel="noreferrer">
                          {shortHash(b.solanaSignature)}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <LedgerDialog nodeId={ledgerOf} onClose={() => setLedgerOf(null)} />
    </>
  );
}
