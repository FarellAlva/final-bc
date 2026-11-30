import { describe, expect, it } from 'vitest';
import { metricsMarkdown } from './markdown';

const one = { opcode: 'Donate', slot: 42, feeLamports: 5000, latencyMs: 410, signature: '3RDPSDW8JFaZ3TtrEYMrNdm7Wk1Zz9Zf' };

describe('metricsMarkdown', () => {
  it('writes a header, an alignment row and one row per transaction', () => {
    expect(metricsMarkdown([one]).split('\n')).toEqual([
      '| No | Instruction | Slot | Fee (lamports) | Confirmation latency (ms) | Signature |',
      '| :-: | :--- | :-: | --: | --: | :--- |',
      '| 1 | `Donate` | 42 | 5000 | 410 ms | `3RDPSDW8JF…9Zf` |'
    ]);
  });

  it('keeps at most 15 rows', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...one, slot: i }));
    expect(metricsMarkdown(many).split('\n')).toHaveLength(17);
  });

  it('still writes the header when there are no transactions', () => {
    expect(metricsMarkdown([]).split('\n')).toHaveLength(2);
  });
});
