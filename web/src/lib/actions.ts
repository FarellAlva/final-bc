import { friendlyError } from './format';

export interface Toast {
  tone: 'ok' | 'bad';
  text: string;
}

export type SuccessMessage<T> = string | ((result: T) => string);

export type ActionRunner = <T>(action: string, fn: () => Promise<T>, success: SuccessMessage<T>) => Promise<void>;

export function createActionRunner(push: (toast: Toast) => void, setBusy: (action: string | null) => void): ActionRunner {
  return async (action, fn, success) => {
    setBusy(action);
    try {
      const result = await fn();
      push({ tone: 'ok', text: typeof success === 'function' ? success(result) : success });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      push({ tone: 'bad', text: `${action} failed: ${friendlyError(message)}` });
    } finally {
      setBusy(null);
    }
  };
}
