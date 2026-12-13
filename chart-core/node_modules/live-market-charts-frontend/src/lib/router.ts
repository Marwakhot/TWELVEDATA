// Tiny path router: "/" and "/home" (overview), "/app" (charts), "/practice" (game), "/scenario" (Scenario Lab), "/dev" (dev only) and "/agents".
// Falls back to "#/app", "#/practice", "#/scenario" and "#/agents" for hosts without SPA rewrites.
import { useEffect, useState } from 'react';

export type Route = 'dash' | 'app' | 'practice' | 'scenario' | 'dev' | 'agents';
export type Path = '/home' | '/app' | '/practice' | '/scenario' | '/dev' | '/agents';

const ROUTE_OF: Record<Path, Route> = { '/home': 'dash', '/app': 'app', '/practice': 'practice', '/scenario': 'scenario', '/dev': 'dev', '/agents': 'agents' };

function current(): Route {
  const p = window.location.pathname.replace(/\/+$/, '');
  const h = window.location.hash;
  if (p.endsWith('/agents') || h === '#/agents') return 'agents';
  if (p.endsWith('/practice') || h === '#/practice') return 'practice';
  if (p.endsWith('/dev') || h === '#/dev') return 'dev';
  if (p.endsWith('/scenario') || h === '#/scenario') return 'scenario';
  if (p.endsWith('/app') || h === '#/app') return 'app';
  // "/" and "/home" both open the overview.
  return 'dash';
}

export function navigate(to: Path) {
  if (current() === ROUTE_OF[to]) return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(current);
  useEffect(() => {
    const on = () => setRoute(current());
    window.addEventListener('popstate', on);
    window.addEventListener('hashchange', on);
    return () => {
      window.removeEventListener('popstate', on);
      window.removeEventListener('hashchange', on);
    };
  }, []);
  return route;
}
