import { describe, expect, it } from 'vitest';
import { pickCloseVoters } from './closeVoters.js';

const nodes = (overrides: Record<number, Partial<{ online: boolean; mode: string }>> = {}) =>
  Array.from({ length: 7 }, (_, index) => ({ index, online: true, mode: 'healthy', ...overrides[index] }));

describe('pickCloseVoters', () => {
  it('excludes the requester', () => {
    expect(pickCloseVoters(nodes(), [0], 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('skips offline and byzantine validators', () => {
    expect(pickCloseVoters(nodes({ 1: { online: false } }), [0], 5)).toEqual([2, 3, 4, 5, 6]);
    expect(pickCloseVoters(nodes({ 3: { mode: 'byzantine' } }), [0], 5)).toEqual([1, 2, 4, 5, 6]);
  });

  it('on a retry, asks only validators that have not voted yet, for the votes still missing', () => {
    expect(pickCloseVoters(nodes(), [0, 1, 2], 3)).toEqual([3, 4, 5]);
  });

  it('throws when fewer validators can vote than are needed', () => {
    expect(() => pickCloseVoters(nodes({ 1: { online: false }, 2: { mode: 'byzantine' } }), [0], 5)).toThrow(
      'Only 4 validators can vote; 5 are needed'
    );
  });
});
