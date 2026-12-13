// COPIED from backend/src/analysis/drawings.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Smart drawing analysis: touches, distance, projection, measure, snap. Pure, shareable with the frontend.
import type { Candle, Drawing, DrawingAnalysis, DrawingPoint } from '../types.js';
import { formatPct, formatPrice, pctChange, roundTo, times } from './format.js';
import { lastAtr } from './levels.js';
import { HOUR, humanDuration, indexAtOrBefore } from './time.js';

/** Typical spacing between candles (ms), robust to gaps. */
export function candleSpacing(candles: readonly Candle[]): number {
  if (candles.length < 2) return 60_000;
  const diffs: number[] = [];
  for (let i = Math.max(1, candles.length - 50); i < candles.length; i++) diffs.push(candles[i].t - candles[i - 1].t);
  diffs.sort((a, b) => a - b);
  return diffs[diffs.length >> 1] || 60_000;
}

function tolerance(candles: readonly Candle[], price: number): number {
  const atr = lastAtr(candles) ?? 0;
  return Math.max(price * 0.001, 0.25 * atr);
}

/** Price of a 2-point line at time t (flat when both points share a time). */
export function projectLine(points: readonly DrawingPoint[], t: number): number {
  const [a, b] = points;
  if (!b || b.t === a.t) return a.p;
  return a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
}

/** Count touch episodes: runs of consecutive touching candles count once. */
function countTouches(candles: readonly Candle[], from: number, lineAt: (t: number) => number, tol: number): number {
  let touches = 0;
  let inTouch = false;
  for (let i = from; i < candles.length; i++) {
    const c = candles[i];
    const lp = lineAt(c.t);
    const touching = Math.abs(c.h - lp) <= tol || Math.abs(c.l - lp) <= tol || (c.l <= lp && c.h >= lp);
    if (touching && !inTouch) touches++;
    inTouch = touching;
  }
  return touches;
}

function lastPrice(candles: readonly Candle[]): number | null {
  return candles.length ? candles[candles.length - 1].c : null;
}

export function analyseDrawing(d: Pick<Drawing, 'kind' | 'points' | 'symbol'>, candles: readonly Candle[], now = Date.now()): DrawingAnalysis | undefined {
  const base = { kind: d.kind, computedAt: now };
  const price = lastPrice(candles);
  const fp = (x: number) => formatPrice(d.symbol, x);
  switch (d.kind) {
    case 'note':
    case 'arrow':
      return undefined;

    case 'level': {
      const lv = d.points[0]?.p;
      if (lv === undefined || price === null) return { ...base, summary: 'Waiting for price data.' };
      const tol = tolerance(candles, lv);
      const touches = countTouches(candles, 0, () => lv, tol);
      const distancePct = pctChange(lv, price);
      // DECISION: "broken" = price is now on the other side of the level than where it was when drawn.
      const i0 = indexAtOrBefore(candles, d.points[0].t);
      const refClose = i0 >= 0 ? candles[i0].c : price;
      const refSide = Math.sign(refClose - lv);
      const nowSide = Math.sign(price - lv);
      const status: 'holding' | 'broken' = refSide !== 0 && nowSide !== 0 && refSide !== nowSide ? 'broken' : 'holding';
      const position = price > lv ? 'above' : price < lv ? 'below' : 'inside';
      const where = position === 'inside' ? 'right at this level' : `${formatPct(Math.abs(distancePct))} ${position} this level`;
      const summary = status === 'broken'
        ? `Price is ${where}; it broke through after ${times(touches)} touching it.`
        : touches > 0
          ? `Price is ${where}; it held ${times(touches)}.`
          : `Price is ${where}; it has not touched it yet.`;
      return { ...base, summary, distancePct: roundTo(distancePct, 2), touches, status, position };
    }

    case 'trendline': {
      if (d.points.length < 2 || price === null) return { ...base, summary: 'Waiting for price data.' };
      const [a, b] = [...d.points].sort((x, y) => x.t - y.t);
      const pts = [a, b];
      const last = candles[candles.length - 1];
      const projected = projectLine(pts, last.t);
      const tol = tolerance(candles, projected);
      const from = Math.max(0, indexAtOrBefore(candles, a.t));
      const touches = countTouches(candles, from, (t) => projectLine(pts, t), tol);
      const slopePerHour = b.t !== a.t ? ((b.p - a.p) / (b.t - a.t)) * HOUR : 0;
      const slopePctPerHour = a.p !== 0 ? (slopePerHour / a.p) * 100 : 0;
      // reference side: majority of closes between the two anchor points (or the close at b)
      let above = 0, below = 0;
      for (let i = from; i < candles.length && candles[i].t <= b.t; i++) {
        const diff = candles[i].c - projectLine(pts, candles[i].t);
        if (diff > 0) above++; else if (diff < 0) below++;
      }
      const position: 'above' | 'below' | 'inside' = price > projected ? 'above' : price < projected ? 'below' : 'inside';
      const refSide = above === below ? (position === 'inside' ? 'above' : position) : above > below ? 'above' : 'below';
      const status: 'holding' | 'broken' = position !== 'inside' && position !== refSide ? 'broken' : 'holding';
      const distancePct = pctChange(projected, price);
      const summary = `${touches > 0 ? `Touched ${times(touches)}` : 'Not touched yet'}, ${status === 'holding' ? 'still holding' : 'now broken'}; price is ${formatPct(Math.abs(distancePct))} ${position === 'inside' ? 'on' : position} the line (${fp(projected)} now).`;
      return {
        ...base, summary, touches, status, position,
        projectedPrice: projected,
        distancePct: roundTo(distancePct, 2),
        slopePctPerHour: roundTo(slopePctPerHour, 4),
      };
    }

    case 'zone': {
      if (d.points.length < 2 || price === null) return { ...base, summary: 'Waiting for price data.' };
      const top = Math.max(d.points[0].p, d.points[1].p);
      const bottom = Math.min(d.points[0].p, d.points[1].p);
      const startT = Math.min(d.points[0].t, d.points[1].t);
      const spacing = candleSpacing(candles);
      let inside = 0;
      let entries = 0;
      let wasInside = false;
      const from = Math.max(0, indexAtOrBefore(candles, startT));
      for (let i = from; i < candles.length; i++) {
        const c = candles[i].c;
        const isIn = c >= bottom && c <= top;
        if (isIn) inside++;
        if (isIn && !wasInside && i > from) entries++;
        wasInside = isIn;
      }
      const position: 'above' | 'below' | 'inside' = price > top ? 'above' : price < bottom ? 'below' : 'inside';
      const timeInsideMs = inside * spacing;
      const distancePct = position === 'above' ? pctChange(top, price) : position === 'below' ? pctChange(bottom, price) : 0;
      const where = position === 'inside' ? 'inside the zone' : `${formatPct(Math.abs(distancePct))} ${position} the zone`;
      const summary = `Price is ${where}; it spent ${humanDuration(timeInsideMs)} inside and entered it ${times(entries)}.`;
      return { ...base, summary, position, timeInsideMs, entries, distancePct: roundTo(distancePct, 2) };
    }

    case 'measure': {
      if (d.points.length < 2) return { ...base, summary: 'A measure needs two points.' };
      const m = measure(d.points[0], d.points[1], candleSpacing(candles));
      return { ...base, ...m };
    }
  }
}

export interface MeasureResult {
  summary: string;
  changeAbs: number;
  changePct: number;
  bars: number;
  durationMs: number;
}

export function measure(from: DrawingPoint, to: DrawingPoint, barMs: number): MeasureResult {
  const changeAbs = to.p - from.p;
  const changePct = pctChange(from.p, to.p);
  const durationMs = Math.abs(to.t - from.t);
  const bars = barMs > 0 ? Math.round(durationMs / barMs) : 0;
  const summary = `${formatPct(changePct, 1, true)} in ${humanDuration(durationMs)} (${bars} candle${bars === 1 ? '' : 's'}).`;
  return { summary, changeAbs: roundTo(changeAbs, 8), changePct: roundTo(changePct, 3), bars, durationMs };
}

export interface SnapResult {
  t: number;
  p: number;
  snapped: boolean;
  to?: 'high' | 'low' | 'open' | 'close';
}

/** Move a point to the nearest high/low (or open/close) within 0.3% of the candle at t (or its neighbours). */
export function snapPoint(point: DrawingPoint, candles: readonly Candle[], maxPct = 0.3): SnapResult {
  if (!candles.length) return { ...point, snapped: false };
  let i = indexAtOrBefore(candles, point.t);
  if (i < 0) i = 0;
  let best: SnapResult | null = null;
  let bestDist = Infinity;
  for (const j of [i, i - 1, i + 1]) {
    if (j < 0 || j >= candles.length) continue;
    const c = candles[j];
    const timePenalty = j === i ? 0 : 0.5; // prefer the candle under the cursor
    for (const [key, val] of [['high', c.h], ['low', c.l], ['open', c.o], ['close', c.c]] as const) {
      const distPct = (Math.abs(val - point.p) / Math.abs(point.p || 1)) * 100;
      const extremaBonus = key === 'high' || key === 'low' ? 0 : 0.05;
      const score = distPct + timePenalty * distPct + extremaBonus;
      if (distPct <= maxPct && score < bestDist) {
        bestDist = score;
        best = { t: c.t, p: val, snapped: true, to: key };
      }
    }
  }
  return best ?? { ...point, snapped: false };
}
