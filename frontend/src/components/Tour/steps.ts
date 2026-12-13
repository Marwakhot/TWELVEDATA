// The onboarding tour's steps, in order. A step without a target is a centred card.
//
// Every step shows the real thing happening on live data: the tour types into the search box,
// clicks the timeframe buttons, draws with the Pro tools, replays a famous moment and makes a guess,
// asks the Scenario Lab a question and scrolls through the answer. It drives the same buttons and
// inputs a person would, and moves the spotlight (and a one-line caption) to whatever just changed.
// A step whose target never appears (e.g. a feature switched off on this server) is skipped.
import { create } from 'zustand';
import { api } from '../../api/rest';
import type { Drawing } from '../../shared/types';
import { useChart } from '../../store/useChart';
import { TF_LABEL, useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import { useScenario } from '../../store/useScenario';

export type Placement = 'auto' | 'top' | 'bottom' | 'left' | 'right';
export type TourRoute = '/home' | '/app' | '/practice' | '/scenario' | '/dev';
/** Which live readout the card shows under the text. */
export type LiveKind = 'price' | 'levels' | 'summary' | 'userdraw' | 'drawing' | 'practice' | 'scenario';
type Cleanup = () => void;

export interface TourStep {
  id: string;
  /** CSS selector of the element to spotlight first. The step's run can move the spotlight. */
  target?: string;
  /** The page this step happens on. */
  route?: TourRoute;
  /** The live example. Aborted when the step closes; may return a cleanup. */
  run?: (signal: AbortSignal) => void | Cleanup | Promise<void | Cleanup>;
  live?: LiveKind;
  title: string;
  body: string;
  /** Small keyboard hint shown under the text. */
  keys?: string;
  placement?: Placement;
  /** Extra room around the spotlight, in px. */
  pad?: number;
}

/** Name the tour's own agent drawing is signed with, so the live readout can find it. */
export const TOUR_AGENT = 'Openbell tour';

/** What the running step is pointing at and saying right now. Reset on every step. */
export const useTourState = create<{
  focus: string | HTMLElement | null;
  caption: string | null;
  drawnId: string | null;
  /** Set while the example waits for the person to press Next before its next action. */
  gate: (() => void) | null;
}>(() => ({ focus: null, caption: null, drawnId: null, gate: null }));

// ---------------------------------------------------------------- helpers for the live examples

const aborted = () => new DOMException('Tour step closed', 'AbortError');

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(aborted());
      },
      { once: true },
    );
  });
}

async function waitFor<T>(fn: () => T | null | undefined | false, ms = 6000, signal?: AbortSignal): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(100, signal);
  }
}

const $ = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);

/** Move the spotlight (and the caption) to something, scrolling it into view if needed. */
function spot(target: string | HTMLElement | null, caption?: string) {
  useTourState.setState({ focus: target, ...(caption !== undefined ? { caption } : {}) });
  const el = typeof target === 'string' ? $(target) : target;
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < 70 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

const say = (caption: string) => useTourState.setState({ caption });

/** Pause the example until the person presses Next, so there's time to see what happened. */
function waitNext(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(aborted());
    useTourState.setState({
      gate: () => {
        useTourState.setState({ gate: null });
        resolve();
      },
    });
    signal.addEventListener(
      'abort',
      () => {
        useTourState.setState({ gate: null });
        reject(aborted());
      },
      { once: true },
    );
  });
}

/** Type into a React-controlled input one letter at a time, like a person. */
async function typeInto(el: HTMLInputElement, text: string, signal: AbortSignal) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  el.focus({ preventScroll: true });
  setValue.call(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  for (let k = 1; k <= text.length; k++) {
    await sleep(110, signal);
    setValue.call(el, text.slice(0, k));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function chooseOption(el: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const buttonWithText = (scope: string, text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find((b) => b.textContent?.trim() === text) ?? null;

// ---------------------------------------------------------------- the live examples

/** Home: slide through each market's card, one per Next. */
async function slideHomeCards(signal: AbortSignal) {
  const next = await waitFor(() => $<HTMLButtonElement>('[aria-label="Next market"]'), 6000, signal);
  if (!next) return;
  say('One card per market. Press Next to slide.');
  for (let k = 0; k < 3; k++) {
    await waitNext(signal);
    if (next.disabled) break;
    next.click();
    say(`Market ${k + 2}: live price and today’s story.`);
  }
}

/** Charts: type a market into the search box, pick it, and show the chart change. */
async function searchAndSwitch(signal: AbortSignal) {
  const m = useMarket.getState();
  if (m.symbol === 'ETH/USD') m.setSymbol('BTC/USD');
  const input = await waitFor(() => $<HTMLInputElement>('.search-input'), 6000, signal);
  if (!input) return;
  await sleep(800, signal);
  say('Typing “Ethereum”…');
  await typeInto(input, 'Ethereum', signal);
  const item = await waitFor(
    () => [...document.querySelectorAll<HTMLButtonElement>('.search-item')].find((b) => b.textContent?.includes('ETH/USD')),
    8000,
    signal,
  );
  if (!item) return;
  spot('.search-pop', 'Here are the results. Next picks Ethereum.');
  await waitNext(signal);
  item.click();
  await sleep(300, signal);
  spot('.chart-area', 'The chart changed to Ethereum.');
  await waitNext(signal);
  spot('.chart-header .ch-left', 'Its live price, right here.');
}

/** Charts: click 1H, show the chart, then 1M and watch the live candle move. */
async function switchTimeframes(signal: AbortSignal) {
  const click = (tf: '1m' | '1h') => {
    const b = buttonWithText('.tf-seg', TF_LABEL[tf]);
    if (b) b.click();
    else useMarket.getState().setTf(tf);
  };
  await waitFor(() => $('.tf-seg'), 6000, signal);
  say(`Next clicks ${TF_LABEL['1h']}.`);
  await waitNext(signal);
  click('1h');
  await sleep(400, signal);
  spot('.chart-area', '1 candle = 1 hour. You see the bigger trend.');
  await waitNext(signal);
  spot('.tf-seg', `Next clicks ${TF_LABEL['1m']}.`);
  await waitNext(signal);
  click('1m');
  await sleep(400, signal);
  spot('.chart-area', '1 candle = 1 minute. Watch the last one move live.');
}

/** Draw a trend line with the Pro toolbar's own tool: pick it, then press, drag and release. */
async function drawWithTool(signal: AbortSignal): Promise<Cleanup | void> {
  const m = useMarket.getState();
  if (m.mode !== 'pro') m.setMode('pro');
  const host = await waitFor(() => $('.chart-host'), 6000, signal);
  const ready = await waitFor(() => !!$('.toolbar') && useChart.getState().price != null, 6000, signal);
  if (!host || !ready) return;
  await sleep(400, signal);
  const before = new Set(useChart.getState().drawings.map((d) => d.id));
  spot('.toolbar', 'Trend line tool, picked.');
  useChart.getState().setTool('trendline');
  await waitNext(signal);
  spot('.main', 'Dragging across the chart…');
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
  const n = 28;
  for (let k = 1; k <= n; k++) {
    await sleep(60, signal);
    fire('pointermove', { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  fire('pointerup', b);
  const d = await waitFor(() => useChart.getState().drawings.find((x) => !before.has(x.id) && x.kind === 'trendline'), 6000, signal);
  if (useChart.getState().tool) useChart.getState().setTool(null);
  if (!d) return;
  useTourState.setState({ drawnId: d.id });
  say('Saved, and checked against the live price.');
  return () => {
    void api.deleteDrawing(d.id).catch(() => {});
    useChart.setState((s) => ({ drawings: s.drawings.filter((x) => x.id !== d.id), selected: null }));
  };
}

/** An agent adds a real shared drawing at a detected level through the API; removed when the step ends. */
async function agentDraws(signal: AbortSignal): Promise<Cleanup | void> {
  const symbol = useMarket.getState().symbol;
  const levels = await waitFor(
    () => {
      const l = useChart.getState().levels;
      return l && (l.support.length || l.resistance.length) ? l : null;
    },
    6000,
    signal,
  );
  const lvl = levels?.support[0] ?? levels?.resistance[0];
  if (!lvl) return;
  let drawing: Drawing | null = null;
  try {
    drawing = (
      await api.createDrawing({
        symbol,
        kind: 'level',
        points: [{ t: Date.now(), p: lvl.price }],
        text: levels?.support[0] ? 'Nearest support' : 'Nearest resistance',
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

/** Practice: pick a famous moment, play the replay, guess, and see the reveal. One action per Next. */
async function practiceRound(signal: AbortSignal) {
  const p = usePractice.getState();
  if (p.active) p.exit();
  void p.loadStories();
  const select = await waitFor(() => {
    const s = $<HTMLSelectElement>('.pr-story select');
    return s && s.options.length > 1 ? s : null;
  }, 8000, signal);
  if (!select) return;
  spot('.side-card.practice', 'Next picks a famous moment.');
  await waitNext(signal);
  const famous = [...select.options].find((o) => /covid|ftx|merge/i.test(o.text)) ?? select.options[1];
  chooseOption(select, famous.value);
  await sleep(500, signal);
  buttonWithText('.pr-story', 'Replay')?.click();
  if (!(await waitFor(() => usePractice.getState().active, 10000, signal))) return;
  await sleep(500, signal);

  spot('.chart-area', `“${famous.text}”. The future is hidden. Next plays it.`);
  await waitNext(signal);
  $<HTMLButtonElement>('.pr-play')?.click();
  say('Playing the real candles…');
  await sleep(4000, signal);
  if (usePractice.getState().playing) $<HTMLButtonElement>('.pr-play')?.click();

  const up = await waitFor(() => $<HTMLButtonElement>('.practice-guess .btn-up:not(:disabled)'), 6000, signal);
  if (!up) return;
  spot('.practice-guess', 'Paused. Up or down? Next guesses Up.');
  await waitNext(signal);
  up.click();
  spot('.chart-area', 'Revealing what really happened…');
  const res = await waitFor(() => $('.practice-result'), 15000, signal);
  if (!res) return;
  spot('.practice-result', res.classList.contains('win') ? 'Right! It went up.' : 'Wrong: it didn’t go up.');
}

/** Scenario Lab: type a question in the box (or use the form), then walk down the answer. */
async function scenarioRun(signal: AbortSignal) {
  await waitFor(() => useScenario.getState().askEnabled !== null, 6000, signal);
  const input = useScenario.getState().askEnabled ? await waitFor(() => $<HTMLInputElement>('#scn-ask-in'), 4000, signal) : null;
  const firstSeed = useScenario.getState().result?.seed ?? null;
  if (input) {
    spot('.scn-ask', 'Typing a question…');
    await sleep(700, signal);
    await typeInto(input, '1,000 dirhams in Bitcoin for a week?', signal);
    say('Next sends it.');
    await waitNext(signal);
    $<HTMLButtonElement>('.scn-ask-row button[type="submit"]')?.click();
    say('Running thousands of futures…');
  } else {
    spot('.scn-build', 'Next runs AED 1,000 in Bitcoin, 1 week.');
    await waitNext(signal);
    useScenario.getState().tryExample();
  }
  const done = await waitFor(() => {
    const s = useScenario.getState();
    return !s.loading && !s.asking && s.result && s.result.seed !== firstSeed ? s.result : null;
  }, 20000, signal);
  if (!done) return;
  if (input) {
    spot('.scn-ask', 'How it read your question, plus an AI summary.');
    await waitNext(signal);
  }
  const sections = [...document.querySelectorAll<HTMLElement>('.scn-main > *')].filter((el) => el.offsetHeight > 40);
  const words = ['The range of outcomes.', 'Each dot is one possible future.', 'What it means, in plain words.', 'More detail.'];
  for (let k = 0; k < sections.length; k++) {
    spot(sections[k], words[Math.min(k, words.length - 1)]);
    if (k < sections.length - 1) await waitNext(signal);
  }
}

/** Dev: the features board, a broken feed, and the event log. One action per Next. */
async function devTour(signal: AbortSignal) {
  const sma = await waitFor(() => buttonWithText('.dev-controls', 'SMA 20'), 8000, signal);
  if (!sma) return;
  spot('.dev-controls', 'The features board. Next turns on SMA 20.');
  await waitNext(signal);
  sma.click();
  spot('.dev-chart-card', 'SMA 20 is on the chart.');
  await waitNext(signal);
  spot('.dev-controls', 'Next makes the feed miss 6 bars.');
  await waitNext(signal);
  $<HTMLButtonElement>('.dev-controls button[title*="misses 6 bars"]')?.click();
  spot('.dev-chart-card', 'The gap is found and shaded.');
  await waitNext(signal);
  spot('.dev-controls', 'Next sends bad data.');
  await waitNext(signal);
  $<HTMLButtonElement>('.dev-controls button[title*="NaN"]')?.click();
  await sleep(500, signal);
  spot('.dev-log-card', 'The event log: bad data rejected.');
}

// ---------------------------------------------------------------- the steps

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    route: '/home',
    title: 'Welcome to Openbell',
    body: 'Watch every feature work on live prices. Press Next to go on.',
  },
  {
    id: 'home',
    route: '/home',
    target: '.band-main',
    run: slideHomeCards,
    title: 'Your news, right here',
    body: 'Your latest market news, at a glance.',
  },
  {
    id: 'header',
    route: '/app',
    target: '.chart-header .ch-left',
    run: () => useMarket.getState().setSymbol('BTC/USD'),
    live: 'price',
    title: 'Live prices',
    body: 'Bitcoin, live. Watch the price change.',
  },
  {
    id: 'search',
    route: '/app',
    target: '.search',
    run: searchAndSwitch,
    live: 'price',
    title: 'Find any market',
    body: 'Type any coin, stock or currency.',
    placement: 'bottom',
  },
  {
    id: 'timeframes',
    route: '/app',
    target: '.tf-seg',
    run: switchTimeframes,
    live: 'price',
    title: 'Timeframes',
    body: 'How much time each candle covers.',
    keys: '1 – 6',
  },
  {
    id: 'chart',
    route: '/app',
    target: '.chart-area',
    live: 'levels',
    title: 'Floors and ceilings',
    body: 'Prices where the market keeps turning:',
    keys: 'Double-click to reset',
    placement: 'left',
    pad: 4,
  },
  {
    id: 'summary',
    route: '/app',
    target: '.summary-bar',
    live: 'summary',
    title: 'One-line summary',
    body: 'The chart in one line, kept up to date:',
  },
  {
    id: 'mode',
    route: '/app',
    target: '[aria-label="Chart mode"]',
    run: () => useMarket.getState().setMode('pro'),
    title: 'Simple or Pro',
    body: 'Pro is on: drawing tools and indicators.',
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
    body: 'Drawn with the Trend line tool.',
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
    title: 'AI agents draw too',
    body: 'An AI agent just marked a level, live.',
    placement: 'left',
    pad: 4,
  },
  {
    id: 'practice',
    route: '/practice',
    target: '.side-card.practice',
    run: practiceRound,
    live: 'practice',
    title: 'Practice',
    body: 'Replay a real moment. Guess what came next.',
    placement: 'left',
  },
  {
    id: 'scenario',
    route: '/scenario',
    target: '.scn-head',
    run: scenarioRun,
    live: 'scenario',
    title: 'Scenario Lab',
    body: 'Ask what could happen to your money.',
    placement: 'bottom',
  },
  {
    id: 'command',
    route: '/app',
    target: '.cmd-btn',
    title: 'Command bar',
    body: 'Jump anywhere in a few keys.',
    keys: 'Ctrl K  ·  ⌘K',
    placement: 'bottom',
  },
  {
    id: 'dev',
    route: '/dev',
    target: '.dev-controls',
    run: devTour,
    title: 'Dev: engine stress test',
    body: 'A test feed we break on purpose.',
    placement: 'bottom',
  },
  {
    id: 'done',
    route: '/app',
    title: 'You’re all set',
    body: 'All back how it was. Replay the tour from the bottom of the page.',
  },
];
