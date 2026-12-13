import { IconLoader2, IconMaximize } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { socket } from './api/socket';
import { ChartHeader } from './components/ChartHeader/ChartHeader';
import { ChartView } from './components/Chart/ChartView';
import { DrawingToolbar, TOOLS } from './components/DrawingToolbar/DrawingToolbar';
import { Intro } from './components/Intro/Intro';
import { Footer } from './components/Footer/Footer';
import { ShortcutsHelp } from './components/Help/ShortcutsHelp';
import { Tour, TOUR_DONE_KEY } from './components/Tour/Tour';
import { Sidebar } from './components/Sidebar/Sidebar';
import { SummaryBar } from './components/SummaryBar/SummaryBar';
import { Toasts } from './components/Toasts/Toasts';
import { TopBar } from './components/TopBar/TopBar';
import { isTypingTarget } from './lib/hooks';
import { load } from './lib/storage';
import { useRoute } from './lib/router';
import { startAlerts } from './store/useAlerts';
import { startChartFeed } from './store/chartFeed';
import { useChart } from './store/useChart';
import { startWatchlist, TF_PRO, useMarket } from './store/useMarket';
import { startPracticeFeed, usePractice } from './store/usePractice';
import { startScenarioFeed } from './store/useScenario';
import { useUi } from './store/useUi';

const CommandBar = lazy(() => import('./components/CommandBar/CommandBar'));
const AgentsPage = lazy(() => import('./pages/AgentsPage'));
const ScenarioPage = lazy(() => import('./pages/ScenarioPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const DevPage = lazy(() => import('./pages/DevPage'));

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setCommandOpen(!ui.commandOpen);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (ui.commandOpen) return;
      const chart = useChart.getState();
      const market = useMarket.getState();
      const practice = usePractice.getState();
      if (e.key === 'Escape') {
        if (chart.tool) chart.setTool(null);
        if (chart.selected || chart.eventPop) useChart.setState({ selected: null, eventPop: null });
        if (ui.helpOpen) ui.setHelpOpen(false);
        return;
      }
      if (isTypingTarget(e.target)) return;
      const k = e.key;
      if (k >= '1' && k <= '6' && !practice.active) {
        market.setTf(TF_PRO[Number(k) - 1]);
        return;
      }
      if (k === ' ' && practice.active) {
        e.preventDefault();
        practice.togglePlay();
        return;
      }
      if (k === 'ArrowRight' && practice.active) {
        e.preventDefault();
        void practice.step();
        return;
      }
      if (k === 'ArrowLeft' && practice.active) {
        e.preventDefault();
        practice.pause();
        return;
      }
      if ((k === 'Delete' || k === 'Backspace') && chart.selected) {
        e.preventDefault();
        chart.deleteDrawing(chart.selected.id);
        return;
      }
      const lower = k.toLowerCase();
      if (lower === 'p') return market.toggleMode();
      if (lower === 'f') return market.setFocus(!market.focus);
      if (k === '?') return ui.setHelpOpen(!ui.helpOpen);
      const tool = TOOLS.find((t) => t.key.toLowerCase() === lower);
      if (tool && market.mode === 'pro') chart.setTool(chart.tool === tool.kind ? null : tool.kind);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function Reconnecting() {
  const connected = useMarket((s) => s.connected);
  const hasConnected = useMarket((s) => s.hasConnected);
  // Don't flash a banner during the first quick connect.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (connected) {
      setLate(false);
      return;
    }
    const t = setTimeout(() => setLate(true), hasConnected ? 300 : 1500);
    return () => clearTimeout(t);
  }, [connected, hasConnected]);
  if (connected || !late) return null;
  return (
    <div className="reconnecting" role="status">
      <IconLoader2 size={15} className="spin" aria-hidden="true" />
      {hasConnected ? 'Reconnecting…' : 'Connecting to live data…'}
    </div>
  );
}

/** Soft drifting colour behind the glass cards. */
function Aura() {
  return (
    <div className="aura" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

function MainApp({ view }: { view: 'dash' | 'app' | 'practice' | 'scenario' | 'dev' }) {
  const mode = useMarket((s) => s.mode);
  const focus = useMarket((s) => s.focus);
  const setFocus = useMarket((s) => s.setFocus);
  const commandOpen = useUi((s) => s.commandOpen);
  const helpOpen = useUi((s) => s.helpOpen);
  const tourOpen = useUi((s) => s.tourOpen);
  useShortcuts();

  // First visit to the Charts view: offer the tour once the page has settled.
  useEffect(() => {
    if (view !== 'app' || load(TOUR_DONE_KEY, false)) return;
    const t = setTimeout(() => {
      if (!useUi.getState().tourOpen) useUi.getState().setTourOpen(true);
    }, 1200);
    return () => clearTimeout(t);
  }, [view]);

  // Leaving the Practice tab ends the replay, so the Charts tab is always live.
  useEffect(() => {
    if (view !== 'practice' && usePractice.getState().active) usePractice.getState().exit();
  }, [view]);

  useEffect(() => {
    socket.start();
    void useMarket.getState().loadMarkets();
    const offs = [startChartFeed(), startWatchlist(), startAlerts(), startScenarioFeed(), startPracticeFeed()];
    return () => offs.forEach((o) => o());
  }, []);

  return (
    <div className="app">
      <Aura />
      <Reconnecting />
      <TopBar />
      {/* The chart stays mounted under the Scenario Lab so switching back is instant. */}
      <main className={`main ${mode}${focus ? ' focus' : ''}`} hidden={view === 'scenario' || view === 'dash' || view === 'dev'}>
        {mode === 'pro' && !focus && <DrawingToolbar />}
        <div className="center-col">
          <section className="chart-col card rv" aria-label="Chart">
            <ChartHeader />
            <SummaryBar />
            <ChartView />
          </section>
        </div>
        {!focus && <Sidebar view={view === 'practice' ? 'practice' : 'app'} />}
      </main>
      {view === 'dash' && (
        <Suspense fallback={<div className="page-loading">Loading…</div>}>
          <HomePage />
        </Suspense>
      )}
      {view === 'scenario' && (
        <Suspense fallback={<div className="page-loading">Loading…</div>}>
          <ScenarioPage />
        </Suspense>
      )}
      {view === 'dev' && (
        <Suspense fallback={<div className="page-loading">Loading…</div>}>
          <DevPage />
        </Suspense>
      )}
      <Footer />
      <Toasts />
      {focus && (
        <button className="btn btn-sm focus-exit" onClick={() => setFocus(false)}>
          <IconMaximize size={14} /> Exit focus (F)
        </button>
      )}
      {commandOpen && (
        <Suspense fallback={null}>
          <CommandBar />
        </Suspense>
      )}
      {helpOpen && <ShortcutsHelp />}
      {tourOpen && <Tour />}
    </div>
  );
}

export default function App() {
  const route = useRoute();
  return (
    <>
      <Intro />
      {route === 'agents' ? (
        <Suspense fallback={<div className="page-loading">Loading…</div>}>
          <AgentsPage />
        </Suspense>
      ) : (
        <MainApp view={route === 'scenario' || route === 'practice' || route === 'dash' || route === 'dev' ? route : 'app'} />
      )}
    </>
  );
}
