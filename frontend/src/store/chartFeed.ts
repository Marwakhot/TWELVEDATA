// Routes socket data straight into the ChartController (candles never go through React state),
// and keeps the chart's UI state (store/useChart.ts) in step with the live feed.
import { api, friendlyError } from '../api/rest';
import { socket, subKey } from '../api/socket';
import type { ChartSummary } from '../api/types';
import type { ChartController } from '../components/Chart/controller';
import { formatPrice } from '../lib/format';
import { notePendingTick, resetLatency } from '../lib/perf';
import { load, save } from '../lib/storage';
import { prefersReducedMotion, throttle } from '../lib/throttle';
import { analyseDrawing } from '../shared/analysis/drawings';
import { explainIndicator, type Explanation } from '../shared/analysis/explain';
import { TF_MS } from '../shared/analysis/time';
import type { Candle, Drawing, DrawingKind, DrawingPoint, Timeframe } from '../shared/types';
import { HORIZON_LABELS } from './labels';
import { useAlerts } from './useAlerts';
import { useChart } from './useChart';
import { friendlySymbolName, useMarket } from './useMarket';
import { usePractice } from './usePractice';
import { useScenario } from './useScenario';

let ctrl: ChartController | null = null;
let release: (() => void) | null = null;
let curKey = '';
let curSymbol = '';
let curTf: Timeframe = '1m';
let firstSnapshot = true;
let loadStart = 0;
let ref24: number | null = null;
let pendingSnapshot: { symbol: string; tf: Timeframe; candles: Candle[] } | null = null;
let historyAbort: AbortController | null = null;
let loadTimeout: ReturnType<typeof setTimeout> | null = null;
let localSeq = 1;
let introPlayed = load<boolean>('lmc.intro', false, 'session');

const practiceActive = () => usePractice.getState().active;

function indicatorString(): string {
  return useChart.getState().indicators.map((d) => d.spec.key).join(',');
}

const pushPrice = throttle((price: number) => {
  const changePct = ref24 ? ((price - ref24) / ref24) * 100 : useChart.getState().changePct;
  useChart.setState({ price, changePct });
}, 100);

function setRefFromSummary(s: ChartSummary | null) {
  if (!s || s.price === null) return;
  // Use the 24-hour change when it exists, else the 1-hour one, and record which so the label is honest.
  const period: '24h' | '1h' | null = s.change['24h'] != null ? '24h' : s.change['1h'] != null ? '1h' : null;
  if (period === null) {
    ref24 = null;
    useChart.setState({ changePeriod: null, changePct: null });
    return;
  }
  const ch = s.change[period] as number;
  ref24 = s.price / (1 + ch / 100);
  useChart.setState({ changePeriod: period });
  ctrl?.setAreaTone(ch >= 0);
}

function subscribeMain() {
  release?.();
  release = null;
  historyAbort?.abort();
  historyAbort = null;
  if (loadTimeout) clearTimeout(loadTimeout);
  loadTimeout = null;
  if (practiceActive()) return;
  const { symbol, tf } = useMarket.getState();
  curSymbol = symbol;
  curTf = tf;
  curKey = subKey(symbol, tf);
  firstSnapshot = true;
  loadStart = performance.now();
  ref24 = null;
  pushPrice.cancel();
  resetLatency();
  pendingSnapshot = null;
  useChart.setState({
    status: 'loading',
    error: null,
    summary: null,
    events: [],
    levels: null,
    drawings: [],
    selected: null,
    eventPop: null,
    hasMore: true,
    historyLoading: false,
    price: null,
    changePct: null,
    changePeriod: null,
    atLiveEdge: true,
  });
  ctrl?.load(symbol, tf, [], 'reset');
  release = socket.subscribe(symbol, tf, indicatorString());
  loadTimeout = setTimeout(() => {
    if (useChart.getState().status === 'loading' && curKey === subKey(symbol, tf)) {
      useChart.setState({ status: 'error', error: `Couldn't load ${friendlySymbolName(symbol)}. Try again.` });
    }
  }, 15_000);
}

function coneLabel(): string {
  const r = useScenario.getState().result;
  return r ? `Next ${HORIZON_LABELS[r.input.horizon]} · likely range` : '';
}

function syncCone() {
  if (!ctrl) return;
  const sc = useScenario.getState();
  const show = sc.showOnChart && !!sc.result && sc.result.input.symbol === curSymbol && !practiceActive();
  ctrl.setCone(show ? sc.result : null, coneLabel());
}

function pushAll() {
  if (!ctrl) return;
  const st = useChart.getState();
  const mode = useMarket.getState().mode;
  ctrl.setMode(mode);
  ctrl.setIndicators(st.indicators);
  ctrl.setLevels(st.levels, mode, st.showLevels);
  ctrl.setEvents(st.events);
  ctrl.setMarkersVisible(st.showMarkers);
  ctrl.setLogScale(st.logScale);
  ctrl.setDrawings(st.drawings);
  ctrl.setSelectedDrawing(st.selected?.id ?? null);
  ctrl.setTool(st.tool);
  syncCone();
}

function playIntroIfFirst() {
  if (introPlayed || !ctrl || prefersReducedMotion()) {
    if (!introPlayed) {
      introPlayed = true;
      save('lmc.intro', true, 'session');
    }
    return;
  }
  introPlayed = true;
  save('lmc.intro', true, 'session');
  useChart.setState({ introRunning: true });
  ctrl.playIntro(() => useChart.setState((s) => ({ introRunning: false, livePulse: s.livePulse + 1 })));
}

async function loadHistory() {
  const st = useChart.getState();
  if (!ctrl || st.historyLoading || !st.hasMore || st.status !== 'ready' || practiceActive()) return;
  const candles = ctrl.getCandles();
  if (!candles.length) return;
  const key = curKey;
  const symbol = curSymbol;
  const tf = curTf;
  historyAbort = new AbortController();
  useChart.setState({ historyLoading: true });
  try {
    const page = await api.candles(symbol, tf, { before: candles[0].t, limit: 500 }, historyAbort.signal);
    if (key !== curKey || !ctrl) return;
    const added = ctrl.prepend(page.candles);
    useChart.setState({ historyLoading: false, hasMore: page.hasMore && added > 0 });
    if (page.partial) {
      useAlerts.getState().pushToast({ kind: 'error', title: `Couldn't load all older ${friendlySymbolName(symbol)} history.`, body: 'The data provider did not answer. Scroll again to retry.' });
    }
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') return;
    useChart.setState({ historyLoading: false });
    if (key === curKey) {
      useAlerts.getState().pushToast({ kind: 'error', title: `Couldn't load older ${friendlySymbolName(symbol)} history.`, body: 'Scroll again to retry.' });
    }
  } finally {
    historyAbort = null;
  }
}

async function createDrawing(kind: DrawingKind, points: DrawingPoint[], at: { x: number; y: number }) {
  useChart.getState().setTool(null);
  const practice = usePractice.getState();
  const symbol = practice.active && practice.session ? practice.session.symbol : curSymbol;
  const text = kind === 'note' ? 'Note' : undefined;
  if (practice.active) {
    // DECISION: drawings made during practice stay local (the moment is in the past and not shared).
    const now = Date.now();
    const d: Drawing = {
      id: `local_${localSeq++}`,
      symbol,
      kind,
      points,
      text,
      author: { type: 'human', name: 'You' },
      createdAt: now,
      updatedAt: now,
    };
    d.analysis = analyseDrawing(d, ctrl?.getCandles() ?? []);
    useChart.setState((s) => ({ drawings: [...s.drawings, d], selected: { id: d.id, x: at.x, y: at.y, editing: kind === 'note' } }));
    return;
  }
  try {
    const r = await api.createDrawing({ symbol, kind, points, text, author: { type: 'human', name: 'You' } });
    if (r.drawing.symbol !== curSymbol) return;
    useChart.setState((s) => ({
      drawings: s.drawings.some((d) => d.id === r.drawing.id)
        ? s.drawings.map((d) => (d.id === r.drawing.id ? r.drawing : d))
        : [...s.drawings, r.drawing],
      selected: { id: r.drawing.id, x: at.x, y: at.y, editing: kind === 'note' },
    }));
  } catch (e) {
    useAlerts.getState().pushToast({ kind: 'error', title: "Couldn't save the drawing.", body: friendlyError(e) });
  }
}

const KIND_WORD: Record<DrawingKind, string> = {
  level: 'a level',
  trendline: 'a trend line',
  zone: 'a zone',
  measure: 'a measurement',
  note: 'a note',
  arrow: 'an arrow',
};

export const chartFeed = {
  attach(c: ChartController) {
    ctrl = c;
    c.on({
      liveEdge: (atLiveEdge) => useChart.setState({ atLiveEdge }),
      needHistory: () => void loadHistory(),
      click: (hit) => {
        const st = useChart.getState();
        if (hit.kind === 'drawing') st.select({ id: hit.drawing.id, x: hit.x, y: hit.y });
        else if (hit.kind === 'event') st.setEventPop({ event: hit.event, x: hit.x, y: hit.y });
        else if (st.selected || st.eventPop) useChart.setState({ selected: null, eventPop: null });
      },
      createDrawing: (kind, points, at) => void createDrawing(kind, points, at),
      panes: (panes) => useChart.setState({ panes }),
      userInteract: () => ctrl?.cancelIntro(),
    });
    if (pendingSnapshot) {
      c.load(pendingSnapshot.symbol, pendingSnapshot.tf, pendingSnapshot.candles, 'reset');
      pendingSnapshot = null;
    }
    pushAll();
  },

  detach(c: ChartController) {
    if (ctrl === c) ctrl = null;
  },

  controller(): ChartController | null {
    return ctrl;
  },

  retry() {
    subscribeMain();
  },

  scrollToNow() {
    ctrl?.scrollToNow();
  },

  enterPractice(symbol: string, tf: Timeframe, context: Candle[]) {
    release?.();
    release = null;
    curKey = '';
    curSymbol = symbol;
    curTf = tf;
    historyAbort?.abort();
    if (loadTimeout) clearTimeout(loadTimeout);
    ref24 = null;
    useChart.setState({
      status: 'ready',
      error: null,
      events: [],
      levels: null,
      drawings: [],
      selected: null,
      eventPop: null,
      tool: null,
      price: context.length ? context[context.length - 1].c : null,
      changePct: null,
      changePeriod: null,
    });
    ctrl?.load(symbol, tf, context, 'reset');
    ctrl?.setEvents([]);
    ctrl?.setLevels(null, useMarket.getState().mode, false);
    ctrl?.setDrawings([]);
    syncCone();
  },

  practiceBar(c: Candle) {
    if (!practiceActive()) return;
    ctrl?.queueBar(c);
    pushPrice(c.c);
  },

  exitPractice() {
    subscribeMain();
    syncCone();
  },

  /** Plain-English explanation of an indicator, computed locally with the shared explain.ts. */
  explain(id: string): Explanation | null {
    const def = useChart.getState().indicators.find((d) => d.id === id);
    const last = ctrl?.lastBar();
    if (!def || !ctrl || !last) return null;
    const value = ctrl.latestValue(id);
    const kind = def.spec.kind === 'volume' && ctrl.isActivity(id) ? 'activity' : def.spec.kind;
    return explainIndicator(kind, value, { symbol: curSymbol, price: last.c, spec: def.spec });
  },

  analyse(d: Drawing) {
    return d.analysis ?? analyseDrawing(d, ctrl?.getCandles() ?? []);
  },
};

/** Wire socket + store subscriptions. Returns cleanup. */
export function startChartFeed(): () => void {
  const sendIndicators = throttle(() => {
    if (curKey && !practiceActive()) socket.setIndicators(curSymbol, curTf, indicatorString());
  }, 500);
  const offs = [...listenToSocket(), ...syncStoresToChart(sendIndicators)];
  subscribeMain();

  return () => {
    for (const o of offs) o();
    sendIndicators.cancel();
    pushPrice.cancel();
    release?.();
    release = null;
    historyAbort?.abort();
    if (loadTimeout) clearTimeout(loadTimeout);
  };
}

/** Socket → chart and stores: one small handler per message type. Returns the unsubscribe functions. */
function listenToSocket(): (() => void)[] {
  return [
    socket.onStatus((connected) => {
      useMarket.setState({ connected, hasConnected: useMarket.getState().hasConnected || connected });
      // Our own server is unreachable: nothing on screen is live any more. The next snapshot sets the real state.
      if (!connected) useMarket.setState({ feed: 'disconnected', feedDetail: null });
      if (connected && useChart.getState().status === 'error') useChart.setState({ status: 'loading', error: null });
    }),

    socket.on('snapshot', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      if (loadTimeout) clearTimeout(loadTimeout);
      loadTimeout = null;
      const first = firstSnapshot;
      firstSnapshot = false;
      if (ctrl) ctrl.load(m.symbol, m.tf, m.candles, first ? 'reset' : 'merge');
      else pendingSnapshot = { symbol: m.symbol, tf: m.tf, candles: m.candles };
      const last = m.candles[m.candles.length - 1];
      setRefFromSummary(m.summary);
      const mode = useMarket.getState().mode;
      useChart.setState((s) => ({
        status: 'ready',
        error: null,
        summary: m.summary,
        events: m.events,
        levels: m.levels,
        drawings: m.drawings,
        price: last ? last.c : s.price,
        changePct: last && ref24 ? ((last.c - ref24) / ref24) * 100 : null,
        loadMs: first ? Math.round(performance.now() - loadStart) : s.loadMs,
      }));
      useMarket.setState({ feed: m.feed, feedDetail: m.feedDetail ?? null, marketStatus: m.marketStatus });
      ctrl?.setEvents(m.events);
      ctrl?.setLevels(m.levels, mode, useChart.getState().showLevels);
      syncCone();
      if (first) playIntroIfFirst();
    }),

    socket.on('candle', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      // Sparse feeds (replay, quiet markets): also time server send → paint from candle messages.
      notePendingTick({ ts: m.sentAt, receivedAt: m.sentAt, arrivedAt: Date.now() }, true);
      ctrl?.queueBar(m.candle, true); // the server's candle is the official version
      pushPrice(m.candle.c);
    }),

    socket.on('candle:close', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      ctrl?.queueBar(m.candle, true); // the closed candle is final: always wins
    }),

    socket.on('tick', (m) => {
      if (m.symbol !== curSymbol || practiceActive() || !curKey) return;
      const arrivedAt = Date.now();
      notePendingTick({ ts: m.ts, receivedAt: m.receivedAt, arrivedAt });
      // Paint the tick into the live candle right away (the server's candle message follows and corrects it).
      const last = ctrl?.liveBar();
      // The tick belongs to the live candle when it falls inside it (works for any grid, e.g. 09:30 sessions).
      if (last && m.ts >= last.t && m.ts < last.t + TF_MS[curTf]) {
        ctrl!.queueBar({ ...last, h: Math.max(last.h, m.price), l: Math.min(last.l, m.price), c: m.price });
      }
      pushPrice(m.price);
    }),

    socket.on('summary', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      setRefFromSummary(m.summary);
      useChart.setState({ summary: m.summary });
    }),

    socket.on('event', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      const cur = useChart.getState().events;
      if (cur.some((e) => e.id === m.event.id)) return;
      const events = [...cur, m.event].slice(-50);
      useChart.setState({ events });
      ctrl?.setEvents(events, [m.event.id]);
    }),

    socket.on('levels', (m) => {
      if (subKey(m.symbol, m.tf) !== curKey || practiceActive()) return;
      useChart.setState({ levels: m.levels });
      ctrl?.setLevels(m.levels, useMarket.getState().mode, useChart.getState().showLevels);
    }),

    socket.on('drawing:upsert', (m) => {
      if (m.symbol !== curSymbol || practiceActive() || !curKey) return;
      const d = m.drawing;
      const cur = useChart.getState().drawings;
      const exists = cur.some((x) => x.id === d.id);
      useChart.setState({ drawings: exists ? cur.map((x) => (x.id === d.id ? d : x)) : [...cur, d] });
      if (!exists && d.author.type === 'agent') {
        ctrl?.drawings.animateIn(d.id);
        const at = d.points[0] ? ` at ${formatPrice(d.symbol, d.points[0].p)}` : '';
        useAlerts.getState().pushToast({ kind: 'agent', title: `🤖 ${d.author.name} added ${KIND_WORD[d.kind]}${at}.`, body: d.analysis?.summary });
      }
    }),

    socket.on('drawing:delete', (m) => {
      if (m.symbol !== curSymbol || practiceActive()) return;
      const st = useChart.getState();
      if (!st.drawings.some((d) => d.id === m.id)) return;
      useChart.setState({ drawings: st.drawings.filter((d) => d.id !== m.id), selected: st.selected?.id === m.id ? null : st.selected });
    }),

    socket.on('status', (m) => {
      const ms = useMarket.getState();
      if (m.symbol) {
        // Per-symbol news: first live tick, provider rejection, rejection cleared.
        if (m.symbol === curSymbol) useMarket.setState({ feed: m.feed, feedDetail: m.detail ?? null });
        return;
      }
      // Whole live connection changed.
      if (!m.connected) {
        if (ms.feed !== 'rejected') useMarket.setState({ feed: m.feed === 'connecting' ? 'connecting' : 'disconnected', feedDetail: null });
      } else if (ms.feed === 'disconnected' || ms.feed === 'connecting') {
        // Reconnected: wait for this symbol's first live tick (the server sends a per-symbol status), unless closed.
        useMarket.setState({ feed: ms.marketStatus && !ms.marketStatus.open ? 'closed' : 'connecting' });
      }
    }),

    socket.on('error', (m) => {
      if (m.code === 'not_owner') {
        // We changed or removed someone else's drawing locally; the server refused. Put the
        // server's drawings back so this screen matches everyone else's.
        useAlerts.getState().pushToast({ kind: 'info', title: 'That drawing belongs to someone else', body: 'You can change or delete only drawings you made.' });
        const sym = curSymbol;
        void api
          .drawings(sym)
          .then((r) => {
            if (sym === curSymbol && !practiceActive()) useChart.setState({ drawings: r.drawings });
          })
          .catch(() => undefined);
        return;
      }
      if (useChart.getState().status === 'loading' && curKey) {
        if (loadTimeout) clearTimeout(loadTimeout);
        useChart.setState({ status: 'error', error: `Couldn't load ${friendlySymbolName(curSymbol)}. ${m.message}` });
      } else {
        console.warn('[socket]', m.code, m.message);
      }
    }),
  ];
}

/** Stores → controller: push UI changes (mode, symbol, indicators, drawings, cone) into the chart. */
function syncStoresToChart(sendIndicators: () => void): (() => void)[] {
  return [
    useMarket.subscribe((s, prev) => {
      if (s.mode !== prev.mode) {
        if (s.mode === 'simple' && useChart.getState().tool) useChart.getState().setTool(null);
        ctrl?.setMode(s.mode);
        const st = useChart.getState();
        ctrl?.setLevels(practiceActive() ? null : st.levels, s.mode, st.showLevels);
      }
      if (s.symbol !== prev.symbol || s.tf !== prev.tf) {
        if (practiceActive()) usePractice.getState().exit();
        else subscribeMain();
      }
    }),

    useChart.subscribe((s, prev) => {
      if (!ctrl) return;
      if (s.indicators !== prev.indicators) {
        save('lmc.indicators', s.indicators.map((d) => d.spec.key));
        ctrl.setIndicators(s.indicators);
        sendIndicators();
      }
      if (s.drawings !== prev.drawings) ctrl.setDrawings(s.drawings);
      if (s.selected?.id !== prev.selected?.id) ctrl.setSelectedDrawing(s.selected?.id ?? null);
      if (s.tool !== prev.tool) ctrl.setTool(s.tool);
      if (s.showLevels !== prev.showLevels) ctrl.setLevels(practiceActive() ? null : s.levels, useMarket.getState().mode, s.showLevels);
      if (s.showMarkers !== prev.showMarkers) ctrl.setMarkersVisible(s.showMarkers);
      if (s.logScale !== prev.logScale) ctrl.setLogScale(s.logScale);
    }),

    useScenario.subscribe((s, prev) => {
      if (s.result !== prev.result || s.showOnChart !== prev.showOnChart) syncCone();
    }),
  ];
}
