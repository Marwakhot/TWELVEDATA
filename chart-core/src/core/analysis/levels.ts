import type { Bar } from '../types.js';

// Floors (support) and ceilings (resistance), found automatically.
// Ported from the app's backend (analysis/levels.ts) so the chart and the API agree.
//
// Method: find swing highs/lows ("pivots": a bar higher/lower than `window` bars on each side),
// cluster pivots whose prices are within a tolerance, score clusters by how often price turned
// there and how recently, and keep the best few on each side of the current price.

export interface Level {
  price: number;
  kind: 'support' | 'resistance';
  /** How many swing points make up this level. */
  touches: number;
  /** 0..1: 60% how often price turned here, 40% how recently. */
  strength: number;
  lastTouchedAt: number;
}

export interface Levels {
  support: Level[];
  resistance: Level[];
  /** Half-width of a level's zone, in price units (based on recent volatility). */
  tolerance: number;
}

export interface LevelOptions {
  window?: number;
  maxPerSide?: number;
  /** Reference price; default last close. */
  price?: number;
}

interface Pivot {
  i: number;
  t: number;
  price: number;
}

export function findPivots(bars: readonly Bar[], window = 3): { highs: Pivot[]; lows: Pivot[] } {
  const highs: Pivot[] = [];
  const lows: Pivot[] = [];
  for (let i = window; i < bars.length - window; i++) {
    const c = bars[i];
    if (c.h <= c.l) continue;
    let isHigh = true;
    let isLow = true;
    for (let j = i - window; j <= i + window && (isHigh || isLow); j++) {
      if (j === i) continue;
      const o = bars[j];
      // strictly above the left side, at least equal to the right side: a flat top counts once
      if (j < i ? o.h >= c.h : o.h > c.h) isHigh = false;
      if (j < i ? o.l <= c.l : o.l < c.l) isLow = false;
    }
    if (isHigh) highs.push({ i, t: c.t, price: c.h });
    if (isLow) lows.push({ i, t: c.t, price: c.l });
  }
  return { highs, lows };
}

/** Average true range over the last `period` bars (Wilder's smoothing). */
export function atr(bars: readonly Bar[], period = 14): number | null {
  if (bars.length <= period) return null;
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trueRange(bars[i], bars[i - 1]);
  let value = sum / period;
  for (let i = period + 1; i < bars.length; i++) value = (value * (period - 1) + trueRange(bars[i], bars[i - 1])) / period;
  return value;
}

function trueRange(b: Bar, prev: Bar): number {
  return Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
}

export function detectLevels(bars: readonly Bar[], opts: LevelOptions = {}): Levels {
  const n = bars.length;
  const empty = (tolerance = 0): Levels => ({ support: [], resistance: [], tolerance });
  if (n < 10) return empty();
  const window = opts.window ?? (n >= 200 ? 5 : 3);
  const maxPerSide = opts.maxPerSide ?? 3;
  const price = opts.price ?? bars[n - 1].c;
  const vol = atr(bars) ?? price * 0.003;
  const tol = Math.max(0.3 * vol, price * 0.0005);

  const { highs, lows } = findPivots(bars, window);
  const pivots = [...highs, ...lows].sort((a, b) => a.price - b.price);
  if (!pivots.length) return empty(tol);

  // Greedy clustering by price: walk up the sorted pivots, start a new cluster when the next
  // pivot is further than `tol` from the running mean.
  const clusters: Pivot[][] = [];
  let cur: Pivot[] = [];
  let mean = 0;
  for (const p of pivots) {
    if (cur.length && Math.abs(p.price - mean) <= tol) {
      cur.push(p);
      mean += (p.price - mean) / cur.length;
    } else {
      if (cur.length) clusters.push(cur);
      cur = [p];
      mean = p.price;
    }
  }
  if (cur.length) clusters.push(cur);

  const maxTouches = Math.max(...clusters.map((c) => c.length));
  const scored = clusters.map((cl) => {
    const avg = cl.reduce((s, p) => s + p.price, 0) / cl.length;
    const lastIdx = Math.max(...cl.map((p) => p.i));
    const strength = 0.6 * (cl.length / maxTouches) + 0.4 * (lastIdx / (n - 1));
    return { price: avg, touches: cl.length, strength: Math.round(strength * 100) / 100, lastTouchedAt: Math.max(...cl.map((p) => p.t)) };
  });

  const pick = (side: typeof scored, kind: Level['kind']): Level[] =>
    side
      .sort((a, b) => b.strength - a.strength)
      .slice(0, maxPerSide)
      .sort((a, b) => (kind === 'support' ? b.price - a.price : a.price - b.price))
      .map((s) => ({ ...s, kind }));

  return {
    support: pick(scored.filter((s) => s.price < price - tol * 0.5), 'support'),
    resistance: pick(scored.filter((s) => s.price > price + tol * 0.5), 'resistance'),
    tolerance: tol,
  };
}
