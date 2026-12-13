// Right-hand column: on the Charts tab, "Market" (insight cards above the watchlist) or
// "Feed health" (how the chart engine treated every live update); the practice game on the Practice tab.
import { useState } from 'react';
import { InsightCards } from '../Insights/InsightCards';
import { FeedHealth } from './FeedHealth';
import { Practice } from './Practice';
import { Watchlist } from './Watchlist';

type Panel = 'market' | 'health';

export function Sidebar({ view }: { view: 'app' | 'practice' }) {
  const [panel, setPanel] = useState<Panel>('market');
  if (view === 'practice') {
    return (
      <aside className="sidebar" aria-label="Practice">
        <Practice />
      </aside>
    );
  }
  return (
    <aside className="sidebar" aria-label={panel === 'market' ? 'Insights and watchlist' : 'Feed health'}>
      <div className="seg side-tabs" role="tablist" aria-label="Sidebar">
        <button role="tab" id="side-tab-market" aria-selected={panel === 'market'} aria-controls="side-panel" onClick={() => setPanel('market')}>
          Market
        </button>
        <button role="tab" id="side-tab-health" aria-selected={panel === 'health'} aria-controls="side-panel" onClick={() => setPanel('health')}>
          Feed health
        </button>
      </div>
      <div id="side-panel" role="tabpanel" aria-labelledby={panel === 'market' ? 'side-tab-market' : 'side-tab-health'} className="side-panel">
        {panel === 'market' ? (
          <>
            <InsightCards />
            <Watchlist />
          </>
        ) : (
          <FeedHealth />
        )}
      </div>
    </aside>
  );
}
