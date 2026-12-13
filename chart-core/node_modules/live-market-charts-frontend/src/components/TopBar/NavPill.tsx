import { IconChartAreaLine, IconCode, IconTool, IconFlask, IconHome2, IconTarget } from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import { navigate, useRoute, type Path } from '../../lib/router';

const ITEMS: { to: Path; label: string; icon: typeof IconFlask; title?: string }[] = [
  { to: '/home', label: 'Home', icon: IconHome2 },
  { to: '/app', label: 'Charts', icon: IconChartAreaLine },
  { to: '/practice', label: 'Practice', icon: IconTarget },
  { to: '/scenario', label: 'Scenario Lab', icon: IconFlask },
  { to: '/agents', label: 'For agents', icon: IconCode },
  { to: '/dev', label: 'Dev', icon: IconTool, title: 'Just for dev purposes' },
];

/** Floating dark pill that switches between the app's main views. */
export function NavPill() {
  const route = useRoute();
  const go = (to: Path) => (e: MouseEvent) => {
    e.preventDefault();
    navigate(to);
  };
  return (
    <nav className="navpill" aria-label="Views">
      {ITEMS.map(({ to, label, icon: Icon, title }) => {
        const on = route === (to === '/home' ? 'dash' : to.slice(1));
        return (
          <a key={to} href={to} className={`navpill-item${on ? ' on' : ''}${title ? ' navpill-dev' : ''}`} title={title} aria-current={on ? 'page' : undefined} onClick={go(to)}>
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
          </a>
        );
      })}
    </nav>
  );
}
