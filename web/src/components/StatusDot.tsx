import type { ReactNode } from 'react';

export type DotTone = 'ok' | 'warn' | 'bad' | 'off';

export function StatusDot({ tone, children }: { tone: DotTone; children: ReactNode }) {
  return <span className={`dot dot-${tone}`}>{children}</span>;
}
