// Story markers: big moves, level breaks, crosses, RSI extremes, activity spikes, session highs/lows.
// Pure, shareable with the frontend.
import type { Candle, Timeframe } from '../types.js';
import { assetName } from './assets.js';
import { formatPct, formatPrice, roundPrice } from './format.js';
import { computeAtr, computeEma, computeMacd, computeRsi } from './indicators.js';
import { detectLevels, type Levels } from './levels.js';
import { DAY, HOUR, TF_MS, humanDuration } from './time.js';

export type EventKind =
  | 'big_move'
  | 'level_break'
  | 'ema_cross'
  | 'macd_cross'
  | 'rsi_extreme'
  | 'activity_spike'
  | 'session_high'
  | 'session_low';

export interface MarketEvent {
  id: string;
  /** ms UTC, open time of the candle where it happened */
  t: number;
  kind: EventKind;
  severity: 1 | 2 | 3;
  /** ≤ 8 words */
  title: string;
  /** One plain-English sentence */
  detail: string;
  price: number;
  direction?: 'up' | 'down';
}

export interface EventOptions {
  /** How many of the latest bars to scan (default 300) */
  scanBars?: number;
  /** Bars in the N-bar move check (default 10) */
  nBars?: number;
  /** Max events returned (default 50) */
  limit?: number;
  /** Pre-computed levels to check breaks against; default: detected from older bars */
  levels?: Levels;
}

export const EVENT_LIMIT = 50;

type NewEvent = Omit<MarketEvent, 'id'> & { idSuffix?: string };

/** What every detector needs: who the series is about, and how to record an event. */
interface Ctx {
  symbol: string;
  name: string;
  tfMs: number;
  candles: readonly Candle[];
  push: (e: NewEvent) => void;
}

/** The candle being scanned, the one before it, and how big a move has to be to count. */
interface Bar {
  i: number;
  c: Candle;
  prev: Candle;
  thr: number;
}

type Dir = 'up' | 'down';
type Texts = Record<Dir, { title: string; detail: string }>;

export function detectEvents(symbol: string, tf: Timeframe, candles: readonly Candle[], opts: EventOptions = {}): MarketEvent[] {
  const n = candles.length;
  if (n < 3) return [];
  const N = opts.nBars ?? 10;
  const start = Math.max(1, n - (opts.scanBars ?? 300));
  const tfMs = TF_MS[tf];
  const events: MarketEvent[] = [];
  const ctx: Ctx = {
    symbol,
    name: assetName(symbol),
    tfMs,
    candles,
    push: ({ idSuffix, ...e }) => events.push({ id: `${e.kind}:${e.t}${idSuffix ?? ''}`, ...e, price: roundPrice(symbol, e.price) }),
  };

  const atr = computeAtr(candles, 14);
  const ema20 = computeEma(candles, 20);
  const ema50 = computeEma(candles, 50);
  const macd = computeMacd(candles, 12, 26, 9);
  const rsi = computeRsi(candles, 14);
  const threshold = (i: number) => {
    const a = atr[i - 1] ?? atr[i];
    return Math.max(a !== null && a !== undefined ? 2.5 * a : 0, 0.015 * candles[i - 1].c);
  };

  // Levels established before the most recent 30 bars; breaks are only reported for those recent bars.
  const breakFrom = Math.max(start, n - 30);
  const levels = opts.levels ?? (n > 80 ? detectLevels(candles.slice(0, n - 30)) : { support: [], resistance: [] });

  // Edge-triggered state: the N-bar move fires once when it starts, session extremes at most once per 30 bars.
  let lastNbarHit = start - 1 >= N && Math.abs(candles[start - 1].c - candles[start - 1 - N].c) >= threshold(start - 1);
  let lastSessionIdx = -Infinity;

  for (let i = start; i < n; i++) {
    const bar: Bar = { i, c: candles[i], prev: candles[i - 1], thr: threshold(i) };
    const singleHit = bigMove(ctx, bar);
    if (i >= N) lastNbarHit = nBarMove(ctx, bar, N, lastNbarHit, singleHit);
    if (i >= breakFrom) levelBreaks(ctx, bar, levels);
    emaCross(ctx, bar, ema20, ema50);
    macdCross(ctx, bar, macd);
    rsiExtreme(ctx, bar, rsi);
    if (i >= 21) activitySpike(ctx, bar);
    if (tfMs <= HOUR && i - lastSessionIdx >= 30 && sessionExtreme(ctx, bar)) lastSessionIdx = i;
  }

  events.sort((a, b) => a.t - b.t);
  return events.slice(-(opts.limit ?? EVENT_LIMIT));
}

/** A single candle that moved (close to close) or swung (high to low) much more than usual. Returns whether it fired. */
function bigMove({ symbol, name, tfMs, push }: Ctx, { c, prev, thr }: Bar): boolean {
  const closeMove = c.c - prev.c;
  const range = c.h - c.l;
  const span = humanDuration(tfMs);
  if (Math.abs(closeMove) >= thr) {
    const pct = (closeMove / prev.c) * 100;
    const up = pct > 0;
    push({
      t: c.t, kind: 'big_move', severity: Math.abs(closeMove) >= 2 * thr ? 3 : 2, direction: up ? 'up' : 'down',
      title: `${up ? 'Jumped' : 'Dropped'} ${formatPct(Math.abs(pct))} in ${span}`,
      detail: `${name} ${up ? 'rose' : 'fell'} ${formatPct(Math.abs(pct))} in a single ${span} candle, a much bigger move than usual.`,
      price: c.c,
    });
    return true;
  }
  if (range >= thr && c.l > 0) {
    const pct = (range / c.l) * 100;
    push({
      t: c.t, kind: 'big_move', severity: 2,
      title: `Swung ${formatPct(pct)} in ${span}`,
      detail: `${name} swung ${formatPct(pct)} between its high and low within one candle, then settled near ${formatPrice(symbol, c.c)}.`,
      price: c.c,
    });
    return true;
  }
  return false;
}

/** A big move over the last N candles, reported once when it starts (not on every candle while it lasts). Returns the new hit state. */
function nBarMove({ name, tfMs, candles, push }: Ctx, { i, c, thr }: Bar, N: number, wasHit: boolean, singleHit: boolean): boolean {
  const base = candles[i - N].c;
  const ch = c.c - base;
  const hit = Math.abs(ch) >= thr;
  if (hit && !wasHit && !singleHit) {
    const pct = (ch / base) * 100;
    const up = pct > 0;
    push({
      t: c.t, kind: 'big_move', severity: Math.abs(ch) >= 2 * thr ? 3 : 2, direction: up ? 'up' : 'down', idSuffix: `:${N}`,
      title: `${up ? 'Rose' : 'Dropped'} ${formatPct(Math.abs(pct))} in ${humanDuration(N * tfMs)}`,
      detail: `${name} ${up ? 'climbed' : 'fell'} ${formatPct(Math.abs(pct))} over the last ${humanDuration(N * tfMs)}, faster than it usually moves.`,
      price: c.c,
    });
  }
  return hit;
}

/** A close through a known floor (down) or ceiling (up). */
function levelBreaks({ symbol, name, push }: Ctx, { c, prev }: Bar, levels: Levels) {
  const times = (k: number) => `${k} time${k === 1 ? '' : 's'}`;
  for (const lv of levels.support) {
    if (prev.c >= lv.price && c.c < lv.price) {
      push({
        t: c.t, kind: 'level_break', severity: 2, direction: 'down', idSuffix: `:${Math.round(lv.price * 1e6)}`,
        title: `Broke below support near ${formatPrice(symbol, lv.price)}`,
        detail: `${name} closed below ${formatPrice(symbol, lv.price)}, a floor where buyers had stepped in ${times(lv.touches)} before.`,
        price: c.c,
      });
    }
  }
  for (const lv of levels.resistance) {
    if (prev.c <= lv.price && c.c > lv.price) {
      push({
        t: c.t, kind: 'level_break', severity: 2, direction: 'up', idSuffix: `:${Math.round(lv.price * 1e6)}`,
        title: `Broke above resistance near ${formatPrice(symbol, lv.price)}`,
        detail: `${name} closed above ${formatPrice(symbol, lv.price)}, a ceiling where sellers had pushed back ${times(lv.touches)} before.`,
        price: c.c,
      });
    }
  }
}

/** Record the up or down version of a crossing event, if one happened on this candle. */
function pushCross({ push }: Ctx, { c }: Bar, kind: EventKind, dir: Dir | null, texts: Texts) {
  if (dir) push({ t: c.t, kind, severity: 1, direction: dir, ...texts[dir], price: c.c });
}

/** The 20-candle average crossing the 50-candle average. */
function emaCross(ctx: Ctx, bar: Bar, ema20: readonly (number | null)[], ema50: readonly (number | null)[]) {
  const a0 = ema20[bar.i - 1], b0 = ema50[bar.i - 1], a1 = ema20[bar.i], b1 = ema50[bar.i];
  if (a0 === null || b0 === null || a1 === null || b1 === null) return;
  pushCross(ctx, bar, 'ema_cross', a0 <= b0 && a1 > b1 ? 'up' : a0 >= b0 && a1 < b1 ? 'down' : null, {
    up: { title: 'Short-term trend turned up', detail: 'The 20-candle average crossed above the 50-candle average, so recent prices are now stronger than the longer trend.' },
    down: { title: 'Short-term trend turned down', detail: 'The 20-candle average crossed below the 50-candle average, so recent prices are now weaker than the longer trend.' },
  });
}

/** MACD crossing its signal line (the histogram changing sign). */
function macdCross(ctx: Ctx, bar: Bar, macd: readonly ({ histogram: number | null } | null | undefined)[]) {
  const h0 = macd[bar.i - 1]?.histogram ?? null;
  const h1 = macd[bar.i]?.histogram ?? null;
  if (h0 === null || h1 === null) return;
  pushCross(ctx, bar, 'macd_cross', h0 <= 0 && h1 > 0 ? 'up' : h0 >= 0 && h1 < 0 ? 'down' : null, {
    up: { title: 'Momentum turned up', detail: 'MACD crossed above its signal line: short-term momentum is now stronger than its recent average.' },
    down: { title: 'Momentum turned down', detail: 'MACD crossed below its signal line: short-term momentum is now weaker than its recent average.' },
  });
}

/** RSI entering overbought (above 70) or oversold (below 30). */
function rsiExtreme(ctx: Ctx, bar: Bar, rsi: readonly (number | null)[]) {
  const r0 = rsi[bar.i - 1], r1 = rsi[bar.i];
  if (r0 === null || r1 === null) return;
  pushCross(ctx, bar, 'rsi_extreme', r0 <= 70 && r1 > 70 ? 'up' : r0 >= 30 && r1 < 30 ? 'down' : null, {
    up: { title: 'RSI rose above 70', detail: `${ctx.name} has risen fast; above 70 is often called overbought and can come before a pause.` },
    down: { title: 'RSI fell below 30', detail: `${ctx.name} has fallen fast; below 30 is often called oversold and can come before a bounce.` },
  });
}

/** Volume (or tick count when volume is unknown) jumping above 3x its 20-candle average; only the first candle of a spike. */
function activitySpike({ candles, push }: Ctx, { i, c, prev }: Bar) {
  const metric = (x: Candle) => (x.v !== null && x.v !== undefined ? x.v : x.n);
  const avgBefore = (end: number) => {
    let sum = 0;
    for (let j = end - 20; j < end; j++) sum += metric(candles[j]);
    return sum / 20;
  };
  const avg = avgBefore(i);
  const prevAvg = avgBefore(i - 1);
  const prevSpike = prevAvg > 0 && metric(prev) > 3 * prevAvg;
  const m = metric(c);
  if (avg > 0 && m > 3 * avg && !prevSpike) {
    const x = m / avg;
    push({
      t: c.t, kind: 'activity_spike', severity: 2,
      title: `Activity spiked to ${x.toFixed(1)}× normal`,
      detail: `Trading activity jumped to about ${x.toFixed(1)} times its recent average, so something got traders' attention.`,
      price: c.c,
    });
  }
}

/** A new 24-hour high or low (the first candle that makes it). Returns whether it fired. */
function sessionExtreme({ symbol, name, candles, push }: Ctx, { i, c }: Bar): boolean {
  if (isNewExtreme(candles, i, 'high') && !isNewExtreme(candles, i - 1, 'high')) {
    push({
      t: c.t, kind: 'session_high', severity: 2, direction: 'up',
      title: 'New 24-hour high',
      detail: `${name} reached ${formatPrice(symbol, c.h)}, its highest price in the last 24 hours.`,
      price: c.h,
    });
    return true;
  }
  if (isNewExtreme(candles, i, 'low') && !isNewExtreme(candles, i - 1, 'low')) {
    push({
      t: c.t, kind: 'session_low', severity: 2, direction: 'down',
      title: 'New 24-hour low',
      detail: `${name} fell to ${formatPrice(symbol, c.l)}, its lowest price in the last 24 hours.`,
      price: c.l,
    });
    return true;
  }
  return false;
}

/** Is candle i's high (or low) beyond every candle of the 24 hours before it? False without a full 24 h of history. */
function isNewExtreme(candles: readonly Candle[], i: number, kind: 'high' | 'low'): boolean {
  const t0 = candles[i].t - DAY;
  if (candles[0].t > t0) return false;
  let ext = kind === 'high' ? -Infinity : Infinity;
  for (let j = i - 1; j >= 0 && candles[j].t >= t0; j--) {
    ext = kind === 'high' ? Math.max(ext, candles[j].h) : Math.min(ext, candles[j].l);
  }
  if (!Number.isFinite(ext)) return false;
  return kind === 'high' ? candles[i].h > ext : candles[i].l < ext;
}
