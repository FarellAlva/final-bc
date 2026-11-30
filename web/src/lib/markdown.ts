import type { Metric } from './charts';
import { shortHash } from './format';

const MAX_ROWS = 15;

/** Transaction costs as a Markdown table, for pasting into a report. */
export function metricsMarkdown(metrics: Metric[]): string {
  const rows = metrics
    .slice(0, MAX_ROWS)
    .map(
      (m, i) =>
        `| ${i + 1} | \`${m.opcode}\` | ${m.slot} | ${m.feeLamports} | ${m.latencyMs} ms | \`${shortHash(m.signature, 10, 3)}\` |`
    );
  return [
    '| No | Instruction | Slot | Fee (lamports) | Confirmation latency (ms) | Signature |',
    '| :-: | :--- | :-: | --: | --: | :--- |',
    ...rows
  ].join('\n');
}
