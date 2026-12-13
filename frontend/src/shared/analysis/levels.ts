// COPIED from backend/src/analysis/levels.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Support/resistance detection. Pure, shareable with the frontend.
import type { Candle } from '../types.js';
import { computeAtr } from './indicators.js';

export interface Level {
  price: number;
  kind: 'support' | 'resistance';
  touches: number;
  /** 0–1 */
  strength: number;
  /** ms UTC */
  lastTouchedAt: number;
}

export interface Levels {
  support: Level[];
  resistance: Level[];
}

export interface Pivot {
  i: number;
  t: number;
  price: number;
  type: 'high' | 'low';
}

/** Fractal swing highs/lows: a bar higher (lower) than `window` bars on each side. */
export function findPivots(candles: readonly Candle[], window = 3): Pivot[] {
  const out: Pivot[] = [];
  const n = candles.length;
  for (let i = window; i < n - window; i++) {
    const c = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - window; j <= i + window && (isHigh || isLow); j++) {
      if (j === i) continue;
      const o = candles[j];
      // strictly above the left side, at least equal to the right side (handles flat tops once)
      if (j < i ? o.h >= c.h : o.h > c.h) isHigh = false;
      if (j < i ? o.l <= c.l : o.l < c.l) isLow = false;
    }
    if (isHigh && c.h > c.l) out.push({ i, t: c.t, price: c.h, type: 'high' });
    if (isLow && c.h > c.l) out.push({ i, t: c.t, price: c.l, type: 'low' });
  }
  return out;
}

export function lastAtr(candles: readonly Candle[], period = 14): number | null {
  const a = computeAtr(candles, period);
  for (let i = a.length - 1; i >= 0; i--) if (a[i] !== null) return a[i];
  return null;
}

export interface LevelOptions {
  window?: number;
  maxPerSide?: number;
  /** Reference price (defaults to last close) */
  price?: number;
}

export function detectLevels(candles: readonly Candle[], opts: LevelOptions = {}): Levels {
  const n = candles.length;
  if (n < 10) return { support: [], resistance: [] };
  const window = opts.window ?? (n >= 200 ? 5 : 3);
  const maxPerSide = opts.maxPerSide ?? 3;
  const price = opts.price ?? candles[n - 1].c;
  const atr = lastAtr(candles) ?? price * 0.003;
  const tol = Math.max(0.3 * atr, price * 0.0005);

  const pivots = findPivots(candles, window).sort((a, b) => a.price - b.price);
  if (!pivots.length) return { support: [], resistance: [] };

  // Greedy clustering by price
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
    const lastT = Math.max(...cl.map((p) => p.t));
    const recency = lastIdx / (n - 1);
    const strength = 0.6 * (cl.length / maxTouches) + 0.4 * recency;
    return { price: avg, touches: cl.length, strength: Math.round(strength * 100) / 100, lastTouchedAt: lastT };
  });

  const support: Level[] = scored
    .filter((s) => s.price < price)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxPerSide)
    .sort((a, b) => b.price - a.price)
    .map((s) => ({ ...s, kind: 'support' as const }));
  const resistance: Level[] = scored
    .filter((s) => s.price > price)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxPerSide)
    .sort((a, b) => a.price - b.price)
    .map((s) => ({ ...s, kind: 'resistance' as const }));
  return { support, resistance };
}
