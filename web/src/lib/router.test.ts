import { describe, expect, it } from 'vitest';
import { parseHash, routeForNetwork, routeQuery } from './router';

describe('parseHash', () => {
  it('reads the page from the hash', () => {
    expect(parseHash('#/proposals')).toBe('proposals');
  });
  it('falls back to the overview for empty or unknown hashes', () => {
    expect(parseHash('')).toBe('overview');
    expect(parseHash('#/nope')).toBe('overview');
  });
  it('ignores a query after the page name', () => {
    expect(parseHash('#/proposals?new')).toBe('proposals');
  });
});

describe('routeQuery', () => {
  it('reads flags after the page name', () => {
    expect(routeQuery('#/proposals?new').has('new')).toBe(true);
    expect(routeQuery('#/proposals').has('new')).toBe(false);
  });
});

describe('routeForNetwork', () => {
  it('keeps all routes in local Solana mode', () => {
    expect(routeForNetwork('proposals', 'local')).toBe('proposals');
    expect(routeForNetwork('validators', 'local')).toBe('validators');
  });
  it('keeps Sepolia routes and falls back to overview for Solana-only routes', () => {
    expect(routeForNetwork('overview', 'sepolia')).toBe('overview');
    expect(routeForNetwork('donations', 'sepolia')).toBe('donations');
    expect(routeForNetwork('ledger', 'sepolia')).toBe('ledger');
    expect(routeForNetwork('proposals', 'sepolia')).toBe('overview');
    expect(routeForNetwork('validators', 'sepolia')).toBe('overview');
  });
});
