// "The chart explains itself": deterministic, template-based summary. No LLM calls.
// Pure, shareable with the frontend.
import type { Candle, FeedMode, Timeframe } from '../types.js';
import { assetName } from './assets.js';
import type { MarketEvent } from './events.js';
import { formatPct, formatPrice, pctChange, roundPct, roundPrice, times } from './format.js';
import { computeAtr, computeEma, computeRsi } from './indicators.js';
import type { Level, Levels } from './levels.js';
import { DAY, HOUR, TF_MS, indexAtOrBefore } from './time.js';

export type TrendDirection = 'up' | 'down' | 'sideways';
export type TrendStrength = 'strong' | 'moderate' | 'weak';
export type MomentumState = 'overbought' | 'strong' | 'neutral' | 'weak' | 'oversold' | 'unknown';
export type VolatilityState = 'high' | 'normal' | 'low' | 'unknown';

export interface ChartSummary {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  asOf: number;
  feed: FeedMode;
  price: number | null;
  /** percent changes */
  change: { '1h': number | null; '24h': number | null; visibleRange: number | null };
  trend: { direction: TrendDirection; strength: TrendStrength; basis: string };
  momentum: { rsi: number | null; state: MomentumState };
  volatility: { atrPct: number | null; state: VolatilityState };
  keyLevels: Levels;
  recentEvents: MarketEvent[];
  headline: string;
  plainEnglish: string[];
  disclaimer: string;
}

export interface SummaryOptions {
  feed?: FeedMode;
  now?: number;
  /** Visible range the person is looking at (ms). Defaults to the last 100 candles. */
  visibleFrom?: number;
  visibleTo?: number;
  /**
   * Longer-timeframe candles for the same symbol, finest first (see `fallbackTimeframes`). Used for
   * the 24h change when this timeframe's candles don't reach back 24 hours (e.g. 1,000 one-minute
   * bars cover ~17 h), so /summary agrees with /quote.
   */
  fallbackCandles?: readonly (readonly Candle[])[];
}

/**
 * Timeframes to fall back on, finest first, when `tf` candles don't reach back 24 hours.
 * 5m before 1h: a 5-minute bar is at most 5 minutes off "exactly 24 h ago", an hourly one up to an hour.
 */
export function fallbackTimeframes(tf: Timeframe): Timeframe[] {
  const ms = TF_MS[tf];
  if (ms < TF_MS['5m']) return ['5m', '1h'];
  if (ms < TF_MS['1h']) return ['1h'];
  return [];
}

/** 24h change from the first series (finest first) that reaches back far enough; null if none does. */
export function change24h(series: readonly (readonly Candle[])[], ref: number, price: number): number | null {
  for (const c of series) {
    const v = changeAt(c, ref - DAY, price);
    if (v !== null) return v;
  }
  return null;
}

export const DISCLAIMER = 'Describes what the chart shows. Not financial advice.';

/** All sentence templates in one table, so wording is easy to tweak. */
export const TEMPLATES = {
  headline: {
    upStrong: (n: string, ch: string, per: string) => `${n} is up ${ch} ${per} and climbing fast.`,
    up: (n: string, ch: string, per: string) => `${n} is up ${ch} ${per}.`,
    downStrong: (n: string, ch: string, per: string) => `${n} is down ${ch} ${per} and falling fast.`,
    down: (n: string, ch: string, per: string) => `${n} is down ${ch} ${per}.`,
    flat: (n: string, _ch: string, per: string) => `${n} has barely moved ${per}.`,
    noData: (n: string) => `Not enough data yet to describe ${n}.`,
  },
  period: {
    '1h': 'in the last hour',
    '24h': 'in the last 24 hours',
    visibleRange: 'over this view',
  },
  trend: {
    upStrong: 'The price has been making higher highs, so buyers are in control.',
    up: 'The price is above its recent averages, so the trend leans up.',
    downStrong: 'The price has been making lower lows, so sellers are in control.',
    down: 'The price is below its recent averages, so the trend leans down.',
    sideways: 'The price is moving sideways, with no clear direction.',
  },
  rsi: {
    overbought: (v: string) => `RSI is ${v}, so it has risen quickly; moves like this often cool off.`,
    oversold: (v: string) => `RSI is ${v}, so it has fallen quickly; drops like this often bounce.`,
    strong: (v: string) => `RSI is ${v}: buyers have the upper hand, but it is not stretched yet.`,
    weak: (v: string) => `RSI is ${v}: sellers have the upper hand, but it is not stretched yet.`,
    neutral: (v: string) => `RSI is ${v}, which is neutral: neither stretched up nor down.`,
  },
  level: {
    support: (p: string, t: number) => `The nearest floor is around ${p}, where buyers stepped in ${times(t)}.`,
    resistance: (p: string, t: number) => `The nearest ceiling is around ${p}, where sellers pushed back ${times(t)}.`,
  },
  volatility: {
    high: 'Price swings are bigger than usual right now, so expect sharp moves.',
    low: 'Price is unusually calm right now; quiet spells often end with a bigger move.',
    normal: 'Price swings are about normal for this market.',
  },
} as const;

function changeOver(candles: readonly Candle[], ms: number, price: number): number | null {
  if (!candles.length) return null;
  const last = candles[candles.length - 1];
  const target = last.t + (last.closed ? 0 : 0) - ms;
  if (candles[0].t > target) return null;
  const i = indexAtOrBefore(candles, target);
  if (i < 0) return null;
  return pctChange(candles[i].c, price);
}

/** Change from the close of the candle at or before `target` to `price`; null when the data doesn't reach back. */
function changeAt(candles: readonly Candle[], target: number, price: number): number | null {
  if (!candles.length || candles[0].t > target) return null;
  const i = indexAtOrBefore(candles, target);
  return i < 0 ? null : pctChange(candles[i].c, price);
}

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function momentumState(rsi: number | null): MomentumState {
  if (rsi === null) return 'unknown';
  if (rsi > 70) return 'overbought';
  if (rsi < 30) return 'oversold';
  if (rsi >= 60) return 'strong';
  if (rsi <= 40) return 'weak';
  return 'neutral';
}

export function summarize(
  symbol: string,
  tf: Timeframe,
  candles: readonly Candle[],
  levels: Levels,
  events: readonly MarketEvent[],
  opts: SummaryOptions = {},
): ChartSummary {
  const name = assetName(symbol);
  const now = opts.now ?? Date.now();
  const feed = opts.feed ?? 'live';
  const base = {
    symbol, name, timeframe: tf, asOf: now, feed,
    keyLevels: levels,
    recentEvents: events.slice(-5),
    disclaimer: DISCLAIMER,
  };
  if (!candles.length) {
    return {
      ...base, price: null,
      change: { '1h': null, '24h': null, visibleRange: null },
      trend: { direction: 'sideways', strength: 'weak', basis: 'no data' },
      momentum: { rsi: null, state: 'unknown' },
      volatility: { atrPct: null, state: 'unknown' },
      headline: TEMPLATES.headline.noData(name),
      plainEnglish: [],
    };
  }

  const n = candles.length;
  const last = candles[n - 1];
  const price = last.c;

  // --- changes
  const tfMs = TF_MS[tf];
  const ch1h = tfMs <= HOUR ? changeOver(candles, HOUR, price) : null;
  const ch24h =
    tfMs <= DAY ? (changeOver(candles, DAY, price) ?? change24h(opts.fallbackCandles ?? [], last.t, price)) : null;
  const from = opts.visibleFrom ?? candles[Math.max(0, n - 100)].t;
  const to = opts.visibleTo ?? last.t;
  const visible = candles.filter((c) => c.t >= from && c.t <= to);
  const chVis = visible.length ? pctChange(visible[0].o, visible[visible.length - 1].c) : null;

  // --- indicators
  const ema20 = computeEma(candles, 20);
  const ema50 = computeEma(candles, 50);
  const rsiS = computeRsi(candles, 14);
  const atrS = computeAtr(candles, 14);
  const e20 = ema20[n - 1];
  const e50 = ema50[n - 1];
  const e20prev = n > 5 ? ema20[n - 6] : null;
  const rsi = rsiS[n - 1];
  const atr = atrS[n - 1];

  // --- structure: rising highs / lows over two 10-bar windows
  let hh = false, hl = false, lh = false, ll = false;
  if (n >= 20) {
    const a = candles.slice(n - 20, n - 10);
    const b = candles.slice(n - 10);
    const maxA = Math.max(...a.map((c) => c.h)), maxB = Math.max(...b.map((c) => c.h));
    const minA = Math.min(...a.map((c) => c.l)), minB = Math.min(...b.map((c) => c.l));
    hh = maxB > maxA; hl = minB > minA; lh = maxB < maxA; ll = minB < minA;
  }

  // --- trend
  let direction: TrendDirection = 'sideways';
  let strength: TrendStrength = 'weak';
  const basis: string[] = [];
  if (e20 !== null && e50 !== null) {
    const slopeUp = e20prev !== null ? e20 > e20prev : true;
    const slopeDown = e20prev !== null ? e20 < e20prev : true;
    if (price > e20 && e20 > e50) {
      direction = 'up';
      basis.push('price above EMA20 > EMA50');
      strength = hh && hl && slopeUp ? 'strong' : 'moderate';
      if (hh && hl) basis.push('rising highs and lows');
    } else if (price < e20 && e20 < e50) {
      direction = 'down';
      basis.push('price below EMA20 < EMA50');
      strength = lh && ll && slopeDown ? 'strong' : 'moderate';
      if (lh && ll) basis.push('falling highs and lows');
    } else {
      basis.push('price between its averages');
    }
  } else if (chVis !== null) {
    // Not enough bars for EMA50: fall back to the visible change
    direction = chVis > 0.5 ? 'up' : chVis < -0.5 ? 'down' : 'sideways';
    strength = direction === 'sideways' ? 'weak' : 'moderate';
    basis.push('few candles; based on visible change');
  }

  // --- momentum & volatility
  const mState = momentumState(rsi);
  const atrPct = atr !== null && price > 0 ? (atr / price) * 100 : null;
  let vState: VolatilityState = 'unknown';
  if (atrPct !== null) {
    const hist: number[] = [];
    for (let i = Math.max(14, n - 200); i < n; i++) {
      const a = atrS[i];
      if (a !== null && candles[i].c > 0) hist.push((a / candles[i].c) * 100);
    }
    const med = median(hist);
    vState = !Number.isFinite(med) || med === 0 ? 'normal' : atrPct > 1.5 * med ? 'high' : atrPct < 0.67 * med ? 'low' : 'normal';
  }

  // --- headline
  const pick: { ch: number | null; key: keyof typeof TEMPLATES.period } =
    tfMs <= 15 * 60_000 && ch1h !== null ? { ch: ch1h, key: '1h' }
      : tfMs <= 4 * HOUR && ch24h !== null ? { ch: ch24h, key: '24h' }
        : { ch: chVis, key: 'visibleRange' };
  const per = TEMPLATES.period[pick.key];
  let headline: string;
  if (pick.ch === null || Math.abs(pick.ch) < 0.1) {
    headline = TEMPLATES.headline.flat(name, '', per);
  } else {
    const chTxt = formatPct(Math.abs(pick.ch));
    const up = pick.ch > 0;
    const fast = strength === 'strong' && direction === (up ? 'up' : 'down');
    headline = up
      ? (fast ? TEMPLATES.headline.upStrong : TEMPLATES.headline.up)(name, chTxt, per)
      : (fast ? TEMPLATES.headline.downStrong : TEMPLATES.headline.down)(name, chTxt, per);
  }

  // --- plain English (max 3 lines)
  const lines: string[] = [];
  if (direction === 'up') lines.push(strength === 'strong' ? TEMPLATES.trend.upStrong : TEMPLATES.trend.up);
  else if (direction === 'down') lines.push(strength === 'strong' ? TEMPLATES.trend.downStrong : TEMPLATES.trend.down);
  else lines.push(TEMPLATES.trend.sideways);

  if (rsi !== null) {
    const v = String(Math.round(rsi));
    if (mState === 'neutral' && vState !== 'normal' && vState !== 'unknown') lines.push(TEMPLATES.volatility[vState]);
    else if (mState !== 'unknown') lines.push(TEMPLATES.rsi[mState](v));
  } else if (vState === 'high' || vState === 'low') {
    lines.push(TEMPLATES.volatility[vState]);
  }

  const nearest = nearestLevel(levels, price);
  if (nearest) {
    lines.push(TEMPLATES.level[nearest.kind](formatPrice(symbol, nearest.price), nearest.touches));
  }

  return {
    ...base,
    price: roundPrice(symbol, price),
    change: { '1h': roundPct(ch1h), '24h': roundPct(ch24h), visibleRange: roundPct(chVis) },
    trend: { direction, strength, basis: basis.join(', ') },
    momentum: { rsi: rsi === null ? null : Math.round(rsi * 10) / 10, state: mState },
    volatility: { atrPct: roundPct(atrPct, 3), state: vState },
    keyLevels: roundLevels(symbol, levels),
    headline,
    plainEnglish: lines.slice(0, 3),
  };
}

export function nearestLevel(levels: Levels, price: number): Level | undefined {
  const all = [...levels.support, ...levels.resistance];
  let best: Level | undefined;
  for (const l of all) if (!best || Math.abs(l.price - price) < Math.abs(best.price - price)) best = l;
  return best;
}

export function roundLevels(symbol: string, levels: Levels): Levels {
  const f = (l: Level): Level => ({ ...l, price: roundPrice(symbol, l.price) });
  return { support: levels.support.map(f), resistance: levels.resistance.map(f) };
}
