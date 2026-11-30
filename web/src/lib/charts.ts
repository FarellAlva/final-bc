export interface Metric {
  opcode: string;
  slot: number;
  latencyMs: number;
  feeLamports: number;
  signature: string;
  explorerUrl?: string;
}

export interface LatencyPoint {
  slot: number;
  latencyMs: number;
  instruction: string;
}

/** Recent Solana transactions, oldest first, for the confirmation-time chart. */
export function latencySeries(metrics: Metric[]): LatencyPoint[] {
  return metrics
    .filter((m) => Number.isFinite(m.slot) && Number.isFinite(m.latencyMs))
    .map((m) => ({ slot: m.slot, latencyMs: m.latencyMs, instruction: m.opcode }))
    .sort((a, b) => a.slot - b.slot);
}

export interface InstructionCost {
  instruction: string;
  count: number;
  avgLatencyMs: number;
  avgFeeLamports: number;
}

/** Average confirmation time and fee per smart-contract instruction, most frequent first. */
export function costByInstruction(metrics: Metric[]): InstructionCost[] {
  const groups = new Map<string, { count: number; latency: number; fee: number }>();
  for (const m of metrics) {
    const g = groups.get(m.opcode) ?? { count: 0, latency: 0, fee: 0 };
    g.count += 1;
    g.latency += m.latencyMs;
    g.fee += m.feeLamports;
    groups.set(m.opcode, g);
  }
  return [...groups.entries()]
    .map(([instruction, g]) => ({
      instruction,
      count: g.count,
      avgLatencyMs: Math.round(g.latency / g.count),
      avgFeeLamports: Math.round(g.fee / g.count)
    }))
    .sort((a, b) => b.count - a.count);
}
