import { describe, expect, it } from 'vitest';
import { parseHash, routeQuery } from './router';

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
