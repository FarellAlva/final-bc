import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTheme, saveTheme } from './theme';

afterEach(() => vi.unstubAllGlobals());

describe('theme storage', () => {
  it('defaults to light when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      }
    });
    expect(readTheme()).toBe('light');
    expect(() => saveTheme('dark')).not.toThrow();
  });

  it('returns a saved theme', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v)
    });
    saveTheme('dark');
    expect(readTheme()).toBe('dark');
  });

  it('ignores a value that is not a theme', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'purple', setItem: () => {} });
    expect(readTheme()).toBe('light');
  });
});
