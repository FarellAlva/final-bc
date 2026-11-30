import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useCluster } from '../components/ClusterProvider';
import { PageHeader, Panel } from '../components/Layout';
import { useActions } from '../components/Toasts';
import { chartAxis, chartTooltip } from '../components/TxChart';
import { costByInstruction, type Metric } from '../lib/charts';
import { explorerTxUrl, shortHash } from '../lib/format';
import { metricsMarkdown } from '../lib/markdown';

function CostBars({ data, dataKey, unit }: { data: any[]; dataKey: string; unit: string }) {
  return (
    <div className="panel-body" style={{ height: Math.max(140, data.length * 30 + 40) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }}>
          <CartesianGrid stroke="var(--line-soft)" horizontal={false} />
          <XAxis type="number" tick={chartAxis} tickLine={false} axisLine={false} unit={unit} />
          <YAxis type="category" dataKey="instruction" tick={chartAxis} tickLine={false} axisLine={false} width={150} interval={0} />
          <Tooltip
            cursor={{ fill: 'var(--accent-soft)' }}
            contentStyle={chartTooltip}
            formatter={(value, _n, item) => [`${Number(value).toLocaleString()}${unit}`, `average of ${(item?.payload as any)?.count}`]}
          />
          <Bar dataKey={dataKey} fill="var(--accent)" barSize={12} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TxCostsPage() {
  const { snapshot } = useCluster();
  const { notify } = useActions();
  const metrics: Metric[] = snapshot?.metrics ?? [];
  const grouped = costByInstruction(metrics);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(metricsMarkdown(metrics));
      notify({ tone: 'ok', text: 'Markdown table copied' });
    } catch (err: any) {
      notify({ tone: 'bad', text: `Copy as Markdown table failed: ${err?.message ?? 'clipboard is not available'}` });
    }
  };

  return (
    <>
      <PageHeader
        title="Transaction costs"
        context="What each smart-contract instruction costs in fees and how long Solana takes to confirm it."
        actions={
          <button type="button" className="btn" onClick={copy} disabled={metrics.length === 0}>
            Copy as Markdown table
          </button>
        }
      />

      {grouped.length > 0 && (
        <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
          <Panel title="Average confirmation time">
            <CostBars data={grouped} dataKey="avgLatencyMs" unit=" ms" />
          </Panel>
          <Panel title="Average fee" aside="lamports">
            <CostBars data={grouped} dataKey="avgFeeLamports" unit="" />
          </Panel>
        </div>
      )}

      <Panel title="Recent transactions" aside={metrics.length ? `${metrics.length} most recent` : undefined}>
        {metrics.length === 0 ? (
          <p className="empty">No transactions yet. Record a donation or run a security test to see costs here.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Instruction</th>
                  <th className="num">Slot</th>
                  <th className="num">Fee (lamports)</th>
                  <th className="num">Confirmation</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.signature}>
                    <td>{m.opcode}</td>
                    <td className="num">{m.slot}</td>
                    <td className="num">{m.feeLamports.toLocaleString()}</td>
                    <td className="num">{m.latencyMs} ms</td>
                    <td className="mono">
                      <a href={m.explorerUrl ?? explorerTxUrl(m.signature, snapshot?.rpcUrl ?? '')} target="_blank" rel="noreferrer">
                        {shortHash(m.signature, 8, 6)}
                      </a>
                    </td>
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
