import { useCallback, useEffect, useState } from 'react';

export type Route = 'home' | 'play' | 'results' | 'stats';

const ROUTE_TO_HASH: Record<Route, string> = {
  home: '#/',
  play: '#/play',
  results: '#/results',
  stats: '#/stats',
};

export function routeFromHash(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase();
  if (clean === 'play') return 'play';
  if (clean === 'results') return 'results';
  if (clean === 'stats') return 'stats';
  return 'home';
}

/** Tiny hash router: works on any static host (no server rewrites needed). */
export function useHashRoute(): { route: Route; navigate: (route: Route) => void } {
  const [route, setRoute] = useState<Route>(() =>
    typeof window === 'undefined' ? 'home' : routeFromHash(window.location.hash),
  );

  useEffect(() => {
    const onChange = () => setRoute(routeFromHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((next: Route) => {
    const hash = ROUTE_TO_HASH[next];
    if (window.location.hash === hash) {
      setRoute(next);
      return;
    }
    window.location.hash = hash;
  }, []);

  return { route, navigate };
}
