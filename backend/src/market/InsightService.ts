// Wraps the pure analysis code around live candles: levels, story markers, summaries, drawing re-analysis.
// Recomputes on candle close for watched symbol/timeframes and broadcasts changes on the bus.
import type { FastifyBaseLogger } from 'fastify';
import { analyseDrawing } from '../analysis/drawings.js';
import { EVENT_LIMIT, detectEvents, type MarketEvent } from '../analysis/events.js';
import { detectLevels, type Levels } from '../analysis/levels.js';
import { fallbackTimeframes, roundLevels, summarize, type ChartSummary } from '../analysis/summary.js';
import { TIMEFRAMES } from '../analysis/time.js';
import type { Bus } from '../bus.js';
import type { Candle, Drawing, DrawingAnalysis, FeedMode, Timeframe } from '../types.js';
import type { CandleEngine } from './CandleEngine.js';

interface KeyState {
  version: string;
  levels: Levels;
  events: Map<string, MarketEvent>;
  initialized: boolean;
}

export interface InsightDeps {
  engine: CandleEngine;
  bus: Bus;
  log: FastifyBaseLogger;
  feedFor: (symbol: string) => FeedMode;
  refreshDrawings: (symbol: string) => void;
}

const key = (symbol: string, tf: Timeframe) => `${symbol}|${tf}`;

/** Pick candles for analysing a drawing: the finest timeframe whose buffer covers the drawing's first point. */
export function candlesForDrawing(engine: CandleEngine, d: Pick<Drawing, 'symbol' | 'points'>): Candle[] {
  const firstT = Math.min(...d.points.map((p) => p.t));
  let fallback: Candle[] = [];
  for (const tf of TIMEFRAMES) {
    const c = engine.getCandles(d.symbol, tf);
    if (!c.length) continue;
    if (c[0].t <= firstT) return c;
    if (!fallback.length || c[0].t < fallback[0].t) fallback = c;
  }
  return fallback;
}

export function analyseWithEngine(engine: CandleEngine, d: Drawing): DrawingAnalysis | undefined {
  return analyseDrawing(d, candlesForDrawing(engine, d));
}

export class InsightService {
  private watched = new Map<string, number>();
  private state = new Map<string, KeyState>();
  private lastSummarySig = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private unsubs: (() => void)[] = [];

  constructor(private readonly d: InsightDeps) {}

  start() {
    this.unsubs.push(
      this.d.bus.on('candle:close', ({ symbol, tf }) => {
        const k = key(symbol, tf);
        if (this.watched.has(k)) this.recompute(symbol, tf, true);
        if (tf === '1m') this.d.refreshDrawings(symbol);
      }),
    );
    this.timer = setInterval(() => this.summaryLoop(), 1000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const u of this.unsubs) u();
    this.unsubs = [];
  }

  watch(symbol: string, tf: Timeframe) {
    const k = key(symbol, tf);
    this.watched.set(k, (this.watched.get(k) ?? 0) + 1);
  }

  unwatch(symbol: string, tf: Timeframe) {
    const k = key(symbol, tf);
    const n = (this.watched.get(k) ?? 0) - 1;
    if (n > 0) this.watched.set(k, n);
    else {
      this.watched.delete(k);
      this.lastSummarySig.delete(k);
    }
  }

  watchedKeys(): string[] {
    return [...this.watched.keys()];
  }

  private recompute(symbol: string, tf: Timeframe, emit: boolean): KeyState {
    const k = key(symbol, tf);
    const all = this.d.engine.getCandles(symbol, tf);
    const closed = all.length && !all[all.length - 1].closed ? all.slice(0, -1) : all;
    const lastT = closed.length ? closed[closed.length - 1].t : 0;
    const version = `${lastT}|${closed.length}|${closed.length ? closed[closed.length - 1].c : 0}`;
    let st = this.state.get(k);
    if (st && st.version === version) return st;

    const price = all.length ? all[all.length - 1].c : undefined;
    const levels = roundLevels(symbol, detectLevels(closed, { price }));
    const detected = detectEvents(symbol, tf, closed);
    const prevLevels = st ? JSON.stringify(st.levels) : '';
    if (!st) {
      st = { version, levels, events: new Map(), initialized: false };
      this.state.set(k, st);
    }
    st.version = version;
    st.levels = levels;
    const fresh: MarketEvent[] = [];
    for (const e of detected) {
      if (!st.events.has(e.id)) {
        st.events.set(e.id, e);
        fresh.push(e);
      }
    }
    // keep the latest EVENT_LIMIT by time
    if (st.events.size > EVENT_LIMIT) {
      const sorted = [...st.events.values()].sort((a, b) => a.t - b.t).slice(-EVENT_LIMIT);
      st.events = new Map(sorted.map((e) => [e.id, e]));
    }
    if (emit && st.initialized) {
      for (const e of fresh) if (st.events.has(e.id)) this.d.bus.emit('event', { symbol, tf, event: e });
      if (prevLevels && prevLevels !== JSON.stringify(levels)) this.d.bus.emit('levels', { symbol, tf, levels });
    }
    st.initialized = true;
    if (this.state.size > 400) {
      for (const sk of this.state.keys()) {
        if (!this.watched.has(sk)) this.state.delete(sk);
        if (this.state.size <= 300) break;
      }
    }
    return st;
  }

  levels(symbol: string, tf: Timeframe): Levels {
    return this.recompute(symbol, tf, false).levels;
  }

  events(symbol: string, tf: Timeframe, limit = EVENT_LIMIT): MarketEvent[] {
    const st = this.recompute(symbol, tf, false);
    return [...st.events.values()].sort((a, b) => a.t - b.t).slice(-limit);
  }

  summary(symbol: string, tf: Timeframe, opts: { visibleFrom?: number; visibleTo?: number; candles?: Candle[] } = {}): ChartSummary {
    const st = this.recompute(symbol, tf, false);
    const candles = opts.candles ?? this.d.engine.getCandles(symbol, tf);
    const events = [...st.events.values()].sort((a, b) => a.t - b.t);
    return summarize(symbol, tf, candles, st.levels, events, {
      feed: this.d.feedFor(symbol),
      visibleFrom: opts.visibleFrom,
      visibleTo: opts.visibleTo,
      fallbackCandles: fallbackTimeframes(tf).map((f) => this.d.engine.getCandles(symbol, f)),
    });
  }

  private summaryLoop() {
    for (const k of this.watched.keys()) {
      const [symbol, tf] = k.split('|') as [string, Timeframe];
      try {
        if (!this.d.engine.hasSymbol(symbol)) continue;
        const s = this.summary(symbol, tf);
        const sig = `${s.headline}|${s.trend.direction}|${s.trend.strength}|${s.momentum.state}|${s.volatility.state}|${s.feed}`;
        if (this.lastSummarySig.get(k) !== sig) {
          this.lastSummarySig.set(k, sig);
          this.d.bus.emit('summary', { symbol, tf, summary: s });
        }
      } catch (e) {
        this.d.log.warn({ k, err: e instanceof Error ? e.message : String(e) }, 'summary loop failed');
      }
    }
  }
}
