import { useEffect, useState } from 'react';

export const ROUTES = [
  'overview',
  'validators',
  'ledger',
  'campaigns',
  'donations',
  'proposals',
  'security',
  'costs'
] as const;

export const SEPOLIA_ROUTES = ['overview', 'donations', 'ledger'] as const;

export type Route = (typeof ROUTES)[number];

export function isSepoliaRoute(route: Route): boolean {
  return (SEPOLIA_ROUTES as readonly string[]).includes(route);
}

export function routeForNetwork(route: Route, network: 'local' | 'sepolia'): Route {
  if (network === 'sepolia' && !isSepoliaRoute(route)) return 'overview';
  return route;
}

function pathPart(hash: string): string {
  return hash.replace(/^#\/?/, '').split('?')[0];
}

export function parseHash(hash: string): Route {
  const name = pathPart(hash);
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'overview';
}

export function routeQuery(hash: string): URLSearchParams {
  const query = hash.split('?')[1] ?? '';
  return new URLSearchParams(query);
}

export function navigate(route: Route, query = ''): void {
  window.location.hash = `#/${route}${query ? `?${query}` : ''}`;
}

export function useRoute(): { route: Route; query: URLSearchParams } {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return { route: parseHash(hash), query: routeQuery(hash) };
}
