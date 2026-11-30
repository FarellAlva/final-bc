export type ThemeMode = 'light' | 'dark' | 'system';

const KEY = 'chainrelief-theme';
const MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function readTheme(): ThemeMode {
  try {
    const value = localStorage.getItem(KEY);
    return MODES.includes(value as ThemeMode) ? (value as ThemeMode) : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // Storage blocked (private window); the theme still applies for this visit.
  }
}

export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
}
