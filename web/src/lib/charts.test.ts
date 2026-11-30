import { describe, expect, it } from 'vitest';
import { costByInstruction, latencySeries } from './charts';

describe('latencySeries', () => {
  it('returns nothing when there are no transactions', () => {
    expect(latencySeries([])).toEqual([]);
  });

  it('orders transactions oldest first by slot and keeps their latency and instruction', () => {
    expect(
      latencySeries([
        { opcode: 'RotateValidator', slot: 183, latencyMs: 418, feeLamports: 30000, signature: 'c' },
        { opcode: 'Donate', slot: 120, latencyMs: 410, feeLamports: 5000, signature: 'a' },
        { opcode: 'ApproveProposal', slot: 150, latencyMs: 395, feeLamports: 5000, signature: 'b' }
      ])
    ).toEqual([
      { slot: 120, latencyMs: 410, instruction: 'Donate' },
      { slot: 150, latencyMs: 395, instruction: 'ApproveProposal' },
      { slot: 183, latencyMs: 418, instruction: 'RotateValidator' }
    ]);
  });

  it('skips entries without a numeric slot or latency', () => {
    expect(latencySeries([{ opcode: 'X', slot: Number.NaN, latencyMs: 1, feeLamports: 0, signature: 's' }])).toEqual([]);
  });
});

describe('costByInstruction', () => {
  it('averages latency and fee per instruction, most frequent first', () => {
    expect(
      costByInstruction([
        { opcode: 'Donate', slot: 1, latencyMs: 400, feeLamports: 5000, signature: 'a' },
        { opcode: 'ApproveProposal', slot: 2, latencyMs: 500, feeLamports: 10000, signature: 'b' },
        { opcode: 'Donate', slot: 3, latencyMs: 420, feeLamports: 5000, signature: 'c' }
      ])
    ).toEqual([
      { instruction: 'Donate', count: 2, avgLatencyMs: 410, avgFeeLamports: 5000 },
      { instruction: 'ApproveProposal', count: 1, avgLatencyMs: 500, avgFeeLamports: 10000 }
    ]);
  });
  it('returns nothing for no transactions', () => {
    expect(costByInstruction([])).toEqual([]);
  });
});
