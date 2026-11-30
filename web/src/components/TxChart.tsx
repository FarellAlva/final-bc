import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { latencySeries, type Metric } from '../lib/charts';

export const chartAxis = { fontSize: 11, fill: 'var(--faint)', fontFamily: 'var(--font)' };
export const chartTooltip = {
  background: 'var(--panel)',
  border: '1px solid var(--line)',
  borderRadius: 5,
  fontSize: 12.5,
  color: 'var(--ink)'
};

export function TxChart({ metrics }: { metrics: Metric[] }) {
  const data = latencySeries(metrics);
  if (data.length === 0) {
    return <p className="empty">No transactions yet. Record a donation to see one here.</p>;
  }
  return (
    <div className="panel-body" style={{ height: 180 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 4 }}>
          <CartesianGrid stroke="var(--line-soft)" vertical={false} />
          <XAxis dataKey="slot" tick={chartAxis} tickLine={false} axisLine={{ stroke: 'var(--line)' }} minTickGap={28} />
          <YAxis tick={chartAxis} tickLine={false} axisLine={false} width={60} unit=" ms" />
          <Tooltip
            cursor={{ stroke: 'var(--line)' }}
            contentStyle={chartTooltip}
            formatter={(value, _name, item) => [`${value} ms`, (item?.payload as { instruction?: string })?.instruction ?? '']}
            labelFormatter={(slot) => `Slot ${slot}`}
          />
          <Line type="monotone" dataKey="latencyMs" stroke="var(--accent)" strokeWidth={1.6} dot={data.length < 4} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
