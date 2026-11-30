import { useCluster } from '../components/ClusterProvider';
import { PageHeader, Panel } from '../components/Layout';
import { StatusDot } from '../components/StatusDot';
import { useActions } from '../components/Toasts';
import { clockTime, friendlyError, securityScenarioTitle, shortHash } from '../lib/format';

const TESTS = [
  {
    title: 'Too many validators from one sector',
    what: 'Tries to register a third government validator. The contract allows at most 2 per sector, so it must reject this.',
    path: '/api/security/test-sector-collusion',
    done: 'Rejected by the contract: too many validators from one sector'
  },
  {
    title: 'NGO acting as its own vendor',
    what: 'Tries to set up a proposal where the NGO is also the vendor it pays. The contract must reject this conflict of interest.',
    path: '/api/security/test-conflict-of-interest',
    done: 'Rejected by the contract: NGO acting as its own vendor'
  },
  {
    title: 'Replacing a compromised key',
    what: 'Revokes a leaked validator key and registers a new one. This needs approval from 5 of 7 validators on Solana.',
    path: '/api/security/test-key-rotation',
    done: 'Compromised key replaced with 5 of 7 approvals'
  }
];

export function SecurityTestsPage() {
  const { snapshot, callApi } = useCluster();
  const { runAction, busy } = useActions();
  const reports: any[] = snapshot?.securityReports ?? [];

  return (
    <>
      <PageHeader
        title="Security tests"
        context="Each test sends a real attack or recovery transaction to the smart contract and records how it responded."
      />

      <Panel title="Tests">
        <ul className="log">
          {TESTS.map((t) => (
            <li key={t.path} style={{ alignItems: 'center' }}>
              <div>
                <strong style={{ fontWeight: 600 }}>{t.title}</strong>
                <div className="muted" style={{ maxWidth: '72ch' }}>
                  {t.what}
                </div>
              </div>
              <button
                type="button"
                className="btn"
                disabled={Boolean(busy)}
                onClick={() =>
                  runAction(`Run "${t.title.toLowerCase()}"`, () => callApi(t.path, {}), (r: any) => `${t.done} (${r?.report?.latencyMs ?? '?'} ms)`)
                }
              >
                {busy === `Run "${t.title.toLowerCase()}"` ? 'Running…' : 'Run test'}
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Results" aside={reports.length ? `${reports.length} runs, newest first` : undefined}>
        {reports.length === 0 ? (
          <p className="empty">No tests have run yet. Run one above to see what the contract did.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Result</th>
                  <th className="num">Time</th>
                  <th>Evidence</th>
                  <th className="num">Ran at</th>
                </tr>
              </thead>
              <tbody>
                {reports.slice(0, 12).map((r) => (
                  <tr key={r.id}>
                    <td>{securityScenarioTitle(String(r.scenario ?? ''))}</td>
                    <td>
                      <StatusDot tone={r.mitigated ? 'ok' : 'bad'}>{r.mitigated ? 'Stopped' : 'Not stopped'}</StatusDot>
                    </td>
                    <td className="num">{r.latencyMs} ms</td>
                    <td style={{ maxWidth: 460 }}>
                      {r.onChainError ? (
                        <span className="muted">{friendlyError(String(r.onChainError))}</span>
                      ) : (
                        <span className="mono">{(r.signatures ?? []).map((s: string) => shortHash(s)).join(', ')}</span>
                      )}
                    </td>
                    <td className="num faint">{clockTime(r.ts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
