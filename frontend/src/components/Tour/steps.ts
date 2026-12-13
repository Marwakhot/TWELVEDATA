// The onboarding tour's steps, in order. A step without a target is a centred card.
//
// Every step shows the real thing happening: it switches markets, changes the timeframe, has an
// agent draw on the chart, starts a practice replay and runs a Scenario Lab simulation, all on
// live data from the backend. Nothing in the tour is staged or simulated by the tour itself.
// A step whose target never appears (e.g. the sentence box when no LLM key is set) is skipped.
import { create } from 'zustand';
import { api } from '../../api/rest';
import type { Drawing } from '../../shared/types';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import { useScenario } from '../../store/useScenario';

export type Placement = 'auto' | 'top' | 'bottom' | 'left' | 'right';
export type TourRoute = '/app' | '/practice' | '/scenario' | '/dev';
/** Which live readout the card shows under the text. */
export type LiveKind = 'price' | 'levels' | 'summary' | 'userdraw' | 'drawing' | 'practice' | 'scenario' | 'ask';
type Cleanup = () => void;

export interface TourStep {
  id: string;
  /** CSS selector of the element to spotlight. */
  target?: string;
  /** The page this step happens on. */
  route?: TourRoute;
  /** Runs when the step opens: the live example. May return a cleanup for when the step closes. */
  run?: () => void | Cleanup | Promise<void | Cleanup>;
  live?: LiveKind;
  title: string;
  body: string;
  /** Small keyboard hint shown under the text. */
  keys?: string;
  placement?: Placement;
  /** Extra room around the spotlight, in px. */
  pad?: number;
}

/** Name the tour's own drawing is signed with, so the live readout can find it. */
export const TOUR_AGENT = 'Openbell tour';

/** What the tour itself made, so the live readout can show it. */
export const useTourState = create<{ drawnId: string | null }>(() => ({ drawnId: null }));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(fn: () => T | null | undefined, ms = 5000): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(100);
  }
}

/** Ask the backend to add a real shared drawing at a level it detected, then remove it when the step ends. */
async function agentDraws(): Promise<Cleanup | void> {
  const symbol = useMarket.getState().symbol;
  const levels = await waitFor(() => {
    const l = useChart.getState().levels;
    return l && (l.support.length || l.resistance.length) ? l : null;
  });
  const lvl = levels?.support[0] ?? levels?.resistance[0];
  if (!lvl) return;
  const isSupport = !!levels?.support[0];
  let drawing: Drawing | null = null;
  try {
    drawing = (
      await api.createDrawing({
        symbol,
        kind: 'level',
        points: [{ t: Date.now(), p: lvl.price }],
        text: isSupport ? 'Nearest support' : 'Nearest resistance',
        author: { type: 'agent', name: TOUR_AGENT },
      })
    ).drawing;
  } catch {
    return;
  }
  return () => {
    if (drawing) void api.deleteDrawing(drawing.id).catch(() => {});
  };
}

/**
 * Draw a trend line with the Pro toolbar's own tool: pick the tool, then press, drag and release on
 * the chart like a mouse would. It goes through the same code as a person drawing (snapping to
 * candles, saving to the server, analysis), so the line is real. Removed when the step ends.
 */
async function drawWithTool(): Promise<Cleanup | void> {
  const m = useMarket.getState();
  if (m.mode !== 'pro') m.setMode('pro');
  const host = await waitFor(() => document.querySelector<HTMLElement>('.chart-host'));
  const ready = await waitFor(() => document.querySelector('.toolbar') && (useChart.getState().price != null ? true : null), 6000);
  if (!host || !ready) return;
  await sleep(400);
  const before = new Set(useChart.getState().drawings.map((d) => d.id));
  useChart.getState().setTool('trendline'); // the Trend line button lights up in the toolbar
  await sleep(800);
  const r = host.getBoundingClientRect();
  const a = { x: r.left + r.width * 0.3, y: r.top + r.height * 0.62 };
  const b = { x: r.left + r.width * 0.7, y: r.top + r.height * 0.3 };
  const fire = (type: string, p: { x: number; y: number }) =>
    host.dispatchEvent(
      new PointerEvent(type, {
        clientX: p.x,
        clientY: p.y,
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
      }),
    );
  fire('pointerdown', a);
  const steps = 28;
  for (let k = 1; k <= steps; k++) {
    await sleep(35); // slow enough to watch the line being drawn
    fire('pointermove', { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
  }
  fire('pointerup', b);
  const d = await waitFor(() => useChart.getState().drawings.find((x) => !before.has(x.id) && x.kind === 'trendline'), 6000);
  if (useChart.getState().tool) useChart.getState().setTool(null);
  if (!d) return;
  useTourState.setState({ drawnId: d.id });
  return () => {
    useTourState.setState({ drawnId: null });
    void api.deleteDrawing(d.id).catch(() => {});
    useChart.setState((s) => ({ drawings: s.drawings.filter((x) => x.id !== d.id), selected: null }));
  };
}

/** Dev page: break the simulated feed on purpose using its own buttons. */
async function breakDevFeed(): Promise<void> {
  const btn = (title: string) => document.querySelector<HTMLButtonElement>(`.dev-controls button[title*="${title}"]`);
  const skip = await waitFor(() => btn('misses 6 bars'), 6000);
  if (!skip) return;
  await sleep(1200);
  skip.click();
  await sleep(2200);
  btn('NaN, high below low')?.click();
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    route: '/app',
    title: 'Welcome to Openbell',
    body: 'Live market charts that explain themselves. In this tour every feature runs for real: live prices, a real practice replay and a real simulation. Watch them happen. It takes about two minutes, and everything goes back how it was at the end.',
  },
  {
    id: 'header',
    route: '/app',
    target: '.chart-header .ch-left',
    run: () => useMarket.getState().setSymbol('BTC/USD'),
    live: 'price',
    title: 'Live prices, as they happen',
    body: 'We opened Bitcoin, which trades around the clock. The price below is coming in live from the market right now. Watch it change.',
  },
  {
    id: 'search',
    route: '/app',
    target: '.search',
    run: () => useMarket.getState().setSymbol('ETH/USD'),
    live: 'price',
    title: 'Find any market',
    body: 'Search a coin, currency pair or stock by name or ticker. We just switched to Ethereum the same way, and its live price is already streaming in.',
    placement: 'bottom',
  },
  {
    id: 'timeframes',
    route: '/app',
    target: '.tf-seg',
    run: () => useMarket.getState().setTf('5m'),
    title: 'Pick a timeframe',
    body: 'Each candle can be one minute up to one day. We just switched to 5 minutes: each candle on the chart now covers five minutes of real trading.',
    keys: '1 – 6',
  },
  {
    id: 'chart',
    route: '/app',
    target: '.chart-area',
    live: 'levels',
    title: 'Floors and ceilings, found for you',
    body: 'Drag to move through time, scroll or pinch to zoom, hover to read any candle. The chart finds the prices where the market keeps turning, from its real recent candles:',
    keys: 'Double-click to reset',
    placement: 'left',
    pad: 4,
  },
  {
    id: 'summary',
    route: '/app',
    target: '.summary-bar',
    live: 'summary',
    title: 'What is happening, in one line',
    body: 'A plain-English summary of this chart, rewritten as new candles close. This is what it says right now:',
  },
  {
    id: 'mode',
    route: '/app',
    target: '[aria-label="Chart mode"]',
    run: () => useMarket.getState().setMode('pro'),
    title: 'Simple or Pro',
    body: 'Simple keeps things clean. We just switched to Pro, which adds drawing tools (trend lines, levels, zones, notes) and indicators.',
    keys: 'P',
    placement: 'bottom',
  },
  {
    id: 'draw',
    route: '/app',
    target: '.main',
    run: drawWithTool,
    live: 'userdraw',
    title: 'Draw with the tools',
    body: 'Watch: we picked the Trend line tool on the left and dragged across the chart, just like you would with a mouse. The line snaps to real candles, is saved, and gets checked against the live price. It is removed when you move on.',
    keys: 'T  ·  L  ·  Z  ·  M  ·  N',
    placement: 'bottom',
    pad: 0,
  },
  {
    id: 'agent',
    route: '/app',
    target: '.chart-area',
    run: agentDraws,
    live: 'drawing',
    title: 'AI agents draw on the same chart',
    body: 'Agents use the same chart through our API. Our tour agent just asked the server to mark the nearest level it detected, and the line arrived live, for everyone watching this market. It is removed when you move on.',
    placement: 'left',
    pad: 4,
  },
  {
    id: 'sidebar',
    route: '/app',
    target: '.sidebar',
    title: 'Insights, watchlist and feed health',
    body: 'Market shows insights and the markets you watch, with live prices. Feed health shows how every live update was handled, so you can tell a quiet market from a broken feed.',
    placement: 'left',
  },
  {
    id: 'practice',
    route: '/practice',
    target: '.practice-banner',
    run: () => void usePractice.getState().start('random'),
    live: 'practice',
    title: 'Practice on real history',
    body: 'Practice drops you into a real moment from the past, with the future hidden. Guess up or down, then the real candles are revealed. We just started one for you.',
    placement: 'bottom',
  },
  {
    id: 'scenario',
    route: '/scenario',
    target: '.scn-grid',
    run: () => useScenario.getState().tryExample(),
    live: 'scenario',
    title: 'What could happen to your money',
    body: 'The Scenario Lab replays the way the price has really moved recently, thousands of times over, to show the range of outcomes. We just ran it for AED 1,000 in Bitcoin over a week:',
    placement: 'right',
  },
  {
    id: 'ask',
    route: '/scenario',
    target: '.scn-ask',
    run: async () => {
      const ok = await waitFor(() => useScenario.getState().askEnabled !== null && !useScenario.getState().loading, 6000);
      if (ok && useScenario.getState().askEnabled) await useScenario.getState().ask('What about Ethereum for a month?');
    },
    live: 'ask',
    title: 'Ask in a sentence',
    body: 'Or just type what you want to know, and follow up in plain words. We just asked “What about Ethereum for a month?”:',
    placement: 'bottom',
  },
  {
    id: 'command',
    route: '/app',
    target: '.cmd-btn',
    title: 'Do anything from the keyboard',
    body: 'The command bar jumps to a market, a timeframe or a view in a few keystrokes.',
    keys: 'Ctrl K  ·  ⌘K',
    placement: 'bottom',
  },
  {
    id: 'dev',
    route: '/dev',
    target: '.dev-chart-card',
    run: breakDevFeed,
    title: 'For developers: the engine under stress',
    body: 'The Dev tab is the one place that uses a made-up feed, on purpose: it breaks the data to prove the chart engine copes. We just made it miss 6 bars (watch the gap get found and shaded) and then sent bad data (NaN prices, high below low), which the engine rejects. The log shows every decision.',
    placement: 'bottom',
  },
  {
    id: 'done',
    route: '/app',
    title: 'You’re all set',
    body: 'That’s the tour. Your market, timeframe and mode are back how you had them. You can take the tour again any time from the button at the bottom of the page. Nothing you do here can cost you money.',
  },
];
