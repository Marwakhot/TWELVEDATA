// Read-side API logic shared by HTTP routes and MCP tools: quote, indicator series, chart state, explanations.
import { assetClassOf, assetName } from '../analysis/assets.js';
import { explainIndicator } from '../analysis/explain.js';
import { formatPct, formatPrice, pctChange, roundPct, roundPrice } from '../analysis/format.js';
import {
  compactValue,
  computeIndicator,
  parseIndicatorSpecs,
  toPoints,
  warmupBars,
  type IndicatorSpec,
  type IndicatorValue,
} from '../analysis/indicators.js';
import { change24h } from '../analysis/summary.js';
import { DAY, HOUR, TF_MS, indexAtOrBefore } from '../analysis/time.js';
import { ApiError } from '../errors.js';
import type { DrawingStore } from '../state/DrawingStore.js';
import type { Candle, FeedMode, Timeframe } from '../types.js';
import type { CandleEngine } from './CandleEngine.js';
import type { HistoryService } from './HistoryService.js';
import type { InsightService } from './InsightService.js';
import type { SymbolService } from './SymbolService.js';

export const DEFAULT_CHART_INDICATORS = 'ema:20,ema:50,rsi:14,macd:12:26:9,bb:20:2';

export interface ChartDeps {
  engine: CandleEngine;
  history: HistoryService;
  insight: InsightService;
  symbols: SymbolService;
  drawings: DrawingStore;
  feedFor: (symbol: string) => FeedMode;
}

function changeFrom(candles: readonly Candle[], target: number, price: number): number | null {
  if (!candles.length || candles[0].t > target) return null;
  const i = indexAtOrBefore(candles, target);
  return i < 0 ? null : pctChange(candles[i].c, price);
}

export class ChartService {
  constructor(private readonly d: ChartDeps) {}

  async quote(symbol: string) {
    await Promise.all((['1m', '5m', '1h'] as const).map((f) => this.d.history.ensureSeeded(symbol, f)));
    const m1 = this.d.engine.getCandles(symbol, '1m');
    const m5 = this.d.engine.getCandles(symbol, '5m');
    const h1 = this.d.engine.getCandles(symbol, '1h');
    const price = this.d.engine.lastPrice(symbol);
    if (price === undefined) {
      throw new ApiError(404, 'no_data', `No price data for ${symbol}.`, 'Check the symbol with /api/symbols/search?q=...');
    }
    const now = Date.now();
    const last = m1[m1.length - 1] ?? h1[h1.length - 1];
    const ref = last ? last.t : now;
    const ch1h = changeFrom(m1, ref - HOUR, price) ?? changeFrom(h1, ref - HOUR, price);
    // Same order as the 1m summary (1m, then 5m, then 1h), so both report the same 24h change.
    const ch24h = change24h([m1, m5, h1], ref, price);
    // High/low over the last 24 hours of real candles (not a calendar day, which differs per exchange).
    const since = ref - DAY;
    const last24 = [...h1.filter((c) => c.t >= since), ...m1.filter((c) => c.t >= since)];
    const dayHigh = last24.length ? Math.max(...last24.map((c) => c.h)) : null;
    const dayLow = last24.length ? Math.min(...last24.map((c) => c.l)) : null;
    const tick = this.d.engine.lastTick(symbol);
    const name = assetName(symbol);
    const status = this.d.symbols.marketStatus(symbol);
    const headline =
      ch24h !== null
        ? `${name} is at ${formatPrice(symbol, price)}, ${ch24h >= 0 ? 'up' : 'down'} ${formatPct(Math.abs(ch24h))} in 24 hours.`
        : `${name} is at ${formatPrice(symbol, price)}.`;
    return {
      symbol,
      name,
      assetClass: assetClassOf(symbol),
      price: roundPrice(symbol, price),
      changePct: { '1h': roundPct(ch1h), '24h': roundPct(ch24h) },
      dayHigh: dayHigh === null ? null : roundPrice(symbol, dayHigh),
      dayLow: dayLow === null ? null : roundPrice(symbol, dayLow),
      lastTickAt: tick?.receivedAt ?? null,
      lastTickTs: tick?.ts ?? null,
      marketStatus: { open: status.open, nextOpen: status.nextOpen, nextClose: status.nextClose },
      headline,
      feed: this.d.feedFor(symbol),
    };
  }

  /** Indicator series aligned with the candle page. Fetches extra warm-up candles so the first values are valid. */
  async indicators(symbol: string, tf: Timeframe, specsStr: string | undefined, opts: { before?: number; limit?: number }) {
    const specs = this.parseSpecs(specsStr ?? DEFAULT_CHART_INDICATORS);
    const limit = Math.max(1, Math.min(2000, opts.limit ?? 500));
    const warm = Math.max(0, ...specs.map(warmupBars));
    // DECISION: request limit + warm-up in one page (≤ 2000) so values match the live chart closely.
    const page = await this.d.history.getCandles(symbol, tf, { before: opts.before, limit: Math.min(2000, limit + warm) });
    const all = page.candles;
    const start = Math.max(0, all.length - limit);
    const candles = all.slice(start);
    const out: Record<string, { kind: string; params: number[]; points: ReturnType<typeof toPoints> }> = {};
    for (const spec of specs) {
      const values = computeIndicator(all, spec).slice(start);
      out[spec.key] = { kind: spec.kind, params: spec.params, points: toPoints(spec, candles, values) };
    }
    return {
      symbol,
      timeframe: tf,
      t: candles.map((c) => c.t),
      indicators: out,
      hasMore: page.hasMore || start > 0,
      nextBefore: candles.length ? candles[0].t : null,
    };
  }

  parseSpecs(s: string): IndicatorSpec[] {
    try {
      return parseIndicatorSpecs(s);
    } catch (e) {
      throw new ApiError(400, 'bad_indicators', e instanceof Error ? e.message : String(e), 'Example: indicators=sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9');
    }
  }

  latest(symbol: string, tf: Timeframe, specs: IndicatorSpec[]): Record<string, IndicatorValue> {
    const raw = this.d.engine.latestIndicators(symbol, tf, specs);
    const out: Record<string, IndicatorValue> = {};
    for (const s of specs) out[s.key] = compactValue(s, raw[s.key] ?? null);
    return out;
  }

  async explain(symbol: string, tf: Timeframe, indicator: string) {
    const [spec] = this.parseSpecs(indicator || 'rsi');
    if (!spec) throw new ApiError(400, 'bad_indicators', 'Name one indicator, e.g. indicator=rsi');
    await this.d.history.ensureSeeded(symbol, tf);
    const price = this.d.engine.lastPrice(symbol);
    if (price === undefined) throw new ApiError(404, 'no_data', `No price data for ${symbol}.`);
    const value = this.latest(symbol, tf, [spec])[spec.key];
    const ex = explainIndicator(spec.kind, value, { symbol, price, spec });
    return { symbol, timeframe: tf, ...ex, headline: `${ex.title}: ${ex.meaning}` };
  }

  /** Everything the chart shows, for agents. */
  async chartState(symbol: string, tf: Timeframe, opts: { from?: number; to?: number; indicators?: string; verbose?: boolean }) {
    const specs = this.parseSpecs(opts.indicators ?? DEFAULT_CHART_INDICATORS);
    // Short timeframes don't reach back 24 h; longer series (5m, 1h) fill in the 24h change.
    await this.d.history.ensureSeeded24h(symbol, tf);
    const all = this.d.engine.getCandles(symbol, tf);
    let visible: Candle[];
    if (opts.from !== undefined || opts.to !== undefined) {
      const to = opts.to ?? (all.length ? all[all.length - 1].t : Date.now());
      const from = opts.from ?? to - 100 * TF_MS[tf];
      if (from > to) throw new ApiError(400, 'bad_range', '`from` must be before `to`.');
      visible = await this.d.history.getWindow(symbol, tf, from, to);
    } else {
      visible = all.slice(-100);
    }
    const lastAll = all[all.length - 1];
    const visibleTo = visible.length ? visible[visible.length - 1].t : undefined;
    const isLive = !lastAll || visibleTo === undefined || visibleTo >= lastAll.t;

    // For a view in the past, analyse candles up to its right edge (memory if it covers enough, else the view itself).
    const upTo = isLive ? all : all.filter((c) => c.t <= visibleTo!);
    const pastBase = upTo.length >= 50 ? upTo : visible;

    // indicator values at the right edge of the view
    let indicatorValues: Record<string, IndicatorValue>;
    if (isLive) {
      indicatorValues = this.latest(symbol, tf, specs);
    } else {
      const base = pastBase;
      indicatorValues = {};
      for (const s of specs) {
        const v = computeIndicator(base, s);
        indicatorValues[s.key] = compactValue(s, v[v.length - 1] ?? null);
      }
    }
    const price = isLive ? this.d.engine.lastPrice(symbol) ?? lastAll?.c ?? null : visible[visible.length - 1]?.c ?? null;
    if (price === null) throw new ApiError(404, 'no_data', `No price data for ${symbol}.`, 'Check the symbol with /api/symbols/search?q=...');
    const indicators: Record<string, { value: IndicatorValue; title: string; meaning: string; whatToWatch: string }> = {};
    for (const s of specs) {
      const ex = explainIndicator(s.kind, indicatorValues[s.key], { symbol, price, spec: s });
      indicators[s.key] = { value: indicatorValues[s.key], title: ex.title, meaning: ex.meaning, whatToWatch: ex.whatToWatch };
    }

    const summary = this.d.insight.summary(symbol, tf, {
      visibleFrom: visible[0]?.t,
      visibleTo,
      candles: isLive ? undefined : pastBase,
    });
    const levels = this.d.insight.levels(symbol, tf);
    const allEvents = this.d.insight.events(symbol, tf);
    const inView = visible.length ? allEvents.filter((e) => e.t >= visible[0].t && e.t <= visible[visible.length - 1].t) : [];
    const events = (inView.length ? inView : allEvents).slice(-(opts.verbose ? 50 : 10));

    let stats: Record<string, number | null> | null = null;
    if (visible.length) {
      let hi = -Infinity, lo = Infinity, hiAt = 0, loAt = 0, act = 0, vol = 0, hasVol = false;
      for (const c of visible) {
        if (c.h > hi) { hi = c.h; hiAt = c.t; }
        if (c.l < lo) { lo = c.l; loAt = c.t; }
        act += c.n;
        if (c.v !== null) { vol += c.v; hasVol = true; }
      }
      const first = visible[0];
      const lastV = visible[visible.length - 1];
      stats = {
        from: first.t,
        to: lastV.t,
        candles: visible.length,
        open: roundPrice(symbol, first.o),
        high: roundPrice(symbol, hi),
        low: roundPrice(symbol, lo),
        close: roundPrice(symbol, lastV.c),
        changePct: roundPct(pctChange(first.o, lastV.c)),
        rangePct: roundPct(pctChange(lo, hi)),
        highAt: hiAt,
        lowAt: loAt,
        avgActivityTicks: Math.round((act / visible.length) * 10) / 10,
        totalVolume: hasVol ? vol : null,
      };
    }

    const status = this.d.symbols.marketStatus(symbol);
    const result: Record<string, unknown> = {
      symbol,
      name: assetName(symbol),
      assetClass: assetClassOf(symbol),
      timeframe: tf,
      feed: this.d.feedFor(symbol),
      marketStatus: { open: status.open, nextOpen: status.nextOpen, nextClose: status.nextClose, headline: status.headline },
      headline: summary.headline,
      plainEnglish: summary.plainEnglish,
      price: roundPrice(symbol, price),
      visible: stats,
      summary: {
        change: summary.change,
        trend: summary.trend,
        momentum: summary.momentum,
        volatility: summary.volatility,
      },
      indicators,
      keyLevels: levels,
      events,
      drawings: this.d.drawings.list(symbol),
      disclaimer: summary.disclaimer,
    };
    if (opts.verbose) result.candles = visible.slice(-500);
    return result;
  }
}
