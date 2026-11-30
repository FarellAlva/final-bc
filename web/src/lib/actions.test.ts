import { describe, expect, it } from 'vitest';
import { createActionRunner, type Toast } from './actions';

describe('createActionRunner', () => {
  it('shows the gateway error and clears the busy state when an action fails', async () => {
    const toasts: Toast[] = [];
    const busy: (string | null)[] = [];
    const run = createActionRunner((t) => toasts.push(t), (b) => busy.push(b));
    await run('Freeze proposal', async () => {
      throw new Error('Proposal is not in voting');
    }, 'Proposal frozen');
    expect(toasts).toEqual([{ tone: 'bad', text: 'Freeze proposal failed: Proposal is not in voting' }]);
    expect(busy).toEqual(['Freeze proposal', null]);
  });

  it('builds the success message from the result', async () => {
    const toasts: Toast[] = [];
    const run = createActionRunner((t) => toasts.push(t), () => {});
    await run('Record donation', async () => ({ id: 3 }), (r) => `Donation ${r.id} recorded`);
    expect(toasts).toEqual([{ tone: 'ok', text: 'Donation 3 recorded' }]);
  });

  it('turns contract errors into plain words', async () => {
    const toasts: Toast[] = [];
    const run = createActionRunner((t) => toasts.push(t), () => {});
    await run('Run vote and pay', async () => {
      throw new Error('Container val-0-bnpb failed on-chain vote: Simulation failed. custom program error: 0x177b.\nLogs: [...]');
    }, 'ok');
    expect(toasts[0].text).toBe("Run vote and pay failed: The contract rejected it: the proposal isn't in a state that allows this (error 6011)");
  });

  it('describes a non-Error rejection', async () => {
    const toasts: Toast[] = [];
    const run = createActionRunner((t) => toasts.push(t), () => {});
    await run('Run test', async () => {
      throw 'timeout';
    }, 'done');
    expect(toasts[0].text).toBe('Run test failed: timeout');
  });
});
