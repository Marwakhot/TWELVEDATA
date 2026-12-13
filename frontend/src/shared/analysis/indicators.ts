// COPIED from backend/src/analysis/indicators.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Indicators: batch + incremental. Pure, shareable with the frontend.
//
// Every indicator has a small numeric "state" class with push(x) (commit a closed value) and
// peek(x) (value as if x were committed, without changing state). The batch functions simply run
// the same state over the series, so batch and incremental results are identical by construction.
import type { Candle } from '../types.js';

export type IndicatorKind = 'sma' | 'ema' | 'bb' | 'rsi' | 'macd' | 'atr' | 'activity' | 'volume';

export interface IndicatorSpec {
  kind: IndicatorKind;
  params: number[];
  /** Canonical key, e.g. "sma:20", "bb:20:2", "macd:12:26:9", "activity" */
  key: string;
}

export interface BandsValue {
  upper: number;
  middle: number;
  lower: number;
}

export interface MacdValue {
  macd: number;
  signal: number | null;
  histogram: number | null;
}

export type IndicatorValue = number | BandsValue | MacdValue | null;

export interface Incremental<V = IndicatorValue> {
  /** Commit a closed candle; returns the new value. O(1) (O(period) for windowed stats). */
  push(c: Candle): V;
  /** Value as if this (live) candle closed now. Does not change state. */
  peek(c: Candle): V;
  /** Latest committed value. */
  value(): V;
}

// ---------------------------------------------------------------- numeric states

export class SmaState {
  private buf: Float64Array;
  private idx = 0;
  private count = 0;
  private last: number | null = null;
  constructor(readonly period: number) {
    this.buf = new Float64Array(period);
  }
  private sumExcludingOldest(): number {
    let s = 0;
    if (this.count < this.period) {
      for (let i = 0; i < this.count; i++) s += this.buf[i];
      return s;
    }
    for (let i = 0; i < this.period; i++) if (i !== this.idx) s += this.buf[i];
    return s;
  }
  push(x: number): number | null {
    this.buf[this.idx] = x;
    this.idx = (this.idx + 1) % this.period;
    if (this.count < this.period) this.count++;
    if (this.count < this.period) {
      this.last = null;
      return null;
    }
    let s = 0;
    for (let i = 0; i < this.period; i++) s += this.buf[i];
    this.last = s / this.period;
    return this.last;
  }
  peek(x: number): number | null {
    if (this.count + 1 < this.period) return null;
    // When full, the oldest value sits at idx and would be overwritten.
    return (this.sumExcludingOldest() + x) / this.period;
  }
  value(): number | null {
    return this.last;
  }
}

export class EmaState {
  private readonly alpha: number;
  private count = 0;
  private seedSum = 0;
  private val: number | null = null;
  constructor(readonly period: number) {
    this.alpha = 2 / (period + 1);
  }
  push(x: number): number | null {
    if (this.val === null) {
      this.count++;
      this.seedSum += x;
      if (this.count === this.period) this.val = this.seedSum / this.period;
      return this.val;
    }
    this.val = this.val + this.alpha * (x - this.val);
    return this.val;
  }
  peek(x: number): number | null {
    if (this.val === null) return this.count + 1 === this.period ? (this.seedSum + x) / this.period : null;
    return this.val + this.alpha * (x - this.val);
  }
  value(): number | null {
    return this.val;
  }
}

function rsiFrom(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/** RSI with Wilder smoothing. */
export class RsiState {
  private prev: number | null = null;
  private n = 0;
  private gainSum = 0;
  private lossSum = 0;
  private avgGain: number | null = null;
  private avgLoss: number | null = null;
  private last: number | null = null;
  constructor(readonly period: number) {}
  private next(x: number): { avgGain: number | null; avgLoss: number | null; n: number; gainSum: number; lossSum: number } | null {
    if (this.prev === null) return null;
    const ch = x - this.prev;
    const g = ch > 0 ? ch : 0;
    const l = ch < 0 ? -ch : 0;
    if (this.avgGain === null || this.avgLoss === null) {
      const n = this.n + 1;
      const gainSum = this.gainSum + g;
      const lossSum = this.lossSum + l;
      if (n === this.period) return { avgGain: gainSum / this.period, avgLoss: lossSum / this.period, n, gainSum, lossSum };
      return { avgGain: null, avgLoss: null, n, gainSum, lossSum };
    }
    const p = this.period;
    return {
      avgGain: (this.avgGain * (p - 1) + g) / p,
      avgLoss: (this.avgLoss * (p - 1) + l) / p,
      n: this.n,
      gainSum: this.gainSum,
      lossSum: this.lossSum,
    };
  }
  push(x: number): number | null {
    const nx = this.next(x);
    this.prev = x;
    if (!nx) return (this.last = null);
    this.n = nx.n;
    this.gainSum = nx.gainSum;
    this.lossSum = nx.lossSum;
    this.avgGain = nx.avgGain;
    this.avgLoss = nx.avgLoss;
    this.last = nx.avgGain === null || nx.avgLoss === null ? null : rsiFrom(nx.avgGain, nx.avgLoss);
    return this.last;
  }
  peek(x: number): number | null {
    const nx = this.next(x);
    if (!nx || nx.avgGain === null || nx.avgLoss === null) return null;
    return rsiFrom(nx.avgGain, nx.avgLoss);
  }
  value(): number | null {
    return this.last;
  }
}

/** Bollinger Bands: SMA ± k × population standard deviation. */
export class BollingerState {
  private buf: Float64Array;
  private idx = 0;
  private count = 0;
  private last: BandsValue | null = null;
  constructor(readonly period: number, readonly k: number) {
    this.buf = new Float64Array(period);
  }
  private bands(values: number[]): BandsValue {
    const n = values.length;
    let s = 0;
    for (const v of values) s += v;
    const mean = s / n;
    let ss = 0;
    for (const v of values) ss += (v - mean) * (v - mean);
    const sd = Math.sqrt(ss / n);
    return { upper: mean + this.k * sd, middle: mean, lower: mean - this.k * sd };
  }
  /** Window values in chronological order, optionally with x appended (dropping the oldest). */
  private window(extra?: number): number[] {
    const out: number[] = [];
    if (this.count < this.period) {
      for (let i = 0; i < this.count; i++) out.push(this.buf[i]);
    } else {
      for (let i = 0; i < this.period; i++) out.push(this.buf[(this.idx + i) % this.period]);
    }
    if (extra !== undefined) {
      out.push(extra);
      if (out.length > this.period) out.shift();
    }
    return out;
  }
  push(x: number): BandsValue | null {
    this.buf[this.idx] = x;
    this.idx = (this.idx + 1) % this.period;
    if (this.count < this.period) this.count++;
    this.last = this.count < this.period ? null : this.bands(this.window());
    return this.last;
  }
  peek(x: number): BandsValue | null {
    if (this.count + 1 < this.period) return null;
    return this.bands(this.window(x));
  }
  value(): BandsValue | null {
    return this.last;
  }
}

export class MacdState {
  private fast: EmaState;
  private slow: EmaState;
  private signal: EmaState;
  private last: MacdValue | null = null;
  constructor(fast: number, slow: number, signal: number) {
    this.fast = new EmaState(fast);
    this.slow = new EmaState(slow);
    this.signal = new EmaState(signal);
  }
  push(x: number): MacdValue | null {
    const a = this.fast.push(x);
    const b = this.slow.push(x);
    if (a === null || b === null) return (this.last = null);
    const m = a - b;
    const s = this.signal.push(m);
    this.last = { macd: m, signal: s, histogram: s === null ? null : m - s };
    return this.last;
  }
  peek(x: number): MacdValue | null {
    const a = this.fast.peek(x);
    const b = this.slow.peek(x);
    if (a === null || b === null) return null;
    const m = a - b;
    const s = this.signal.peek(m);
    return { macd: m, signal: s, histogram: s === null ? null : m - s };
  }
  value(): MacdValue | null {
    return this.last;
  }
}

/** Average True Range with Wilder smoothing. */
export class AtrState {
  private prevClose: number | null = null;
  private n = 0;
  private trSum = 0;
  private atr: number | null = null;
  constructor(readonly period: number) {}
  private tr(c: Candle): number {
    if (this.prevClose === null) return c.h - c.l;
    return Math.max(c.h - c.l, Math.abs(c.h - this.prevClose), Math.abs(c.l - this.prevClose));
  }
  push(c: Candle): number | null {
    const tr = this.tr(c);
    this.prevClose = c.c;
    if (this.atr === null) {
      this.n++;
      this.trSum += tr;
      if (this.n === this.period) this.atr = this.trSum / this.period;
      return this.atr;
    }
    this.atr = (this.atr * (this.period - 1) + tr) / this.period;
    return this.atr;
  }
  peek(c: Candle): number | null {
    const tr = this.tr(c);
    if (this.atr === null) return this.n + 1 === this.period ? (this.trSum + tr) / this.period : null;
    return (this.atr * (this.period - 1) + tr) / this.period;
  }
  value(): number | null {
    return this.atr;
  }
}

// ---------------------------------------------------------------- candle-level incrementals

function closeBased<V>(state: { push(x: number): V; peek(x: number): V; value(): V }): Incremental<V> {
  return {
    push: (c) => state.push(c.c),
    peek: (c) => state.peek(c.c),
    value: () => state.value(),
  };
}

export function createSma(period: number): Incremental<number | null> {
  return closeBased(new SmaState(period));
}
export function createEma(period: number): Incremental<number | null> {
  return closeBased(new EmaState(period));
}
export function createRsi(period = 14): Incremental<number | null> {
  return closeBased(new RsiState(period));
}
export function createBollinger(period = 20, k = 2): Incremental<BandsValue | null> {
  return closeBased(new BollingerState(period, k));
}
export function createMacd(fast = 12, slow = 26, signal = 9): Incremental<MacdValue | null> {
  return closeBased(new MacdState(fast, slow, signal));
}
export function createAtr(period = 14): Incremental<number | null> {
  const s = new AtrState(period);
  return { push: (c) => s.push(c), peek: (c) => s.peek(c), value: () => s.value() };
}
export function createActivity(): Incremental<number | null> {
  let last: number | null = null;
  return { push: (c) => (last = c.n), peek: (c) => c.n, value: () => last };
}
export function createVolume(): Incremental<number | null> {
  let last: number | null = null;
  return { push: (c) => (last = c.v), peek: (c) => c.v, value: () => last };
}

function runBatch<V>(candles: readonly Candle[], inc: Incremental<V>): V[] {
  const out: V[] = new Array(candles.length);
  for (let i = 0; i < candles.length; i++) out[i] = inc.push(candles[i]);
  return out;
}

export const computeSma = (candles: readonly Candle[], period: number) => runBatch(candles, createSma(period));
export const computeEma = (candles: readonly Candle[], period: number) => runBatch(candles, createEma(period));
export const computeRsi = (candles: readonly Candle[], period = 14) => runBatch(candles, createRsi(period));
export const computeBollinger = (candles: readonly Candle[], period = 20, k = 2) => runBatch(candles, createBollinger(period, k));
export const computeMacd = (candles: readonly Candle[], fast = 12, slow = 26, signal = 9) =>
  runBatch(candles, createMacd(fast, slow, signal));
export const computeAtr = (candles: readonly Candle[], period = 14) => runBatch(candles, createAtr(period));

// ---------------------------------------------------------------- specs

const DEFAULT_PARAMS: Record<IndicatorKind, number[]> = {
  sma: [20],
  ema: [20],
  bb: [20, 2],
  rsi: [14],
  macd: [12, 26, 9],
  atr: [14],
  activity: [],
  volume: [],
};

const KIND_ALIASES: Record<string, IndicatorKind> = {
  sma: 'sma',
  ma: 'sma',
  ema: 'ema',
  bb: 'bb',
  bollinger: 'bb',
  bbands: 'bb',
  rsi: 'rsi',
  macd: 'macd',
  atr: 'atr',
  activity: 'activity',
  ticks: 'activity',
  volume: 'volume',
  vol: 'volume',
};

export class IndicatorSpecError extends Error {}

export function makeSpec(kind: IndicatorKind, params?: number[]): IndicatorSpec {
  const defaults = DEFAULT_PARAMS[kind];
  const p = defaults.map((d, i) => (params && params[i] !== undefined && Number.isFinite(params[i]) ? params[i] : d));
  for (let i = 0; i < p.length; i++) {
    const isK = kind === 'bb' && i === 1;
    if (isK ? !(p[i] > 0 && p[i] <= 10) : !(Number.isInteger(p[i]) && p[i] >= 1 && p[i] <= 500)) {
      throw new IndicatorSpecError(`Invalid parameter ${p[i]} for ${kind}`);
    }
  }
  if (kind === 'macd' && p[0] >= p[1]) throw new IndicatorSpecError('MACD fast period must be smaller than slow period');
  return { kind, params: p, key: p.length ? `${kind}:${p.join(':')}` : kind };
}

/** Parse "sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9,activity". Throws IndicatorSpecError. */
export function parseIndicatorSpecs(input: string | undefined | null): IndicatorSpec[] {
  if (!input) return [];
  const out: IndicatorSpec[] = [];
  const seen = new Set<string>();
  for (const raw of input.split(',')) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const [name, ...rest] = part.split(':');
    const kind = KIND_ALIASES[name];
    if (!kind) throw new IndicatorSpecError(`Unknown indicator "${name}". Use sma, ema, bb, rsi, macd, atr, activity or volume.`);
    const params = rest.map((x) => Number(x));
    if (params.some((x) => !Number.isFinite(x))) throw new IndicatorSpecError(`Bad parameters in "${part}"`);
    const spec = makeSpec(kind, params);
    if (!seen.has(spec.key)) {
      seen.add(spec.key);
      out.push(spec);
    }
  }
  if (out.length > 12) throw new IndicatorSpecError('At most 12 indicators per request');
  return out;
}

export function createIndicator(spec: IndicatorSpec): Incremental<IndicatorValue> {
  const p = spec.params;
  switch (spec.kind) {
    case 'sma': return createSma(p[0]);
    case 'ema': return createEma(p[0]);
    case 'bb': return createBollinger(p[0], p[1]);
    case 'rsi': return createRsi(p[0]);
    case 'macd': return createMacd(p[0], p[1], p[2]);
    case 'atr': return createAtr(p[0]);
    case 'activity': return createActivity();
    case 'volume': return createVolume();
  }
}

export function computeIndicator(candles: readonly Candle[], spec: IndicatorSpec): IndicatorValue[] {
  return runBatch(candles, createIndicator(spec));
}

/** Candles needed before values are meaningful (used to fetch warm-up history). */
export function warmupBars(spec: IndicatorSpec): number {
  switch (spec.kind) {
    case 'sma':
    case 'bb':
      return spec.params[0];
    case 'ema':
    case 'rsi':
    case 'atr':
      return spec.params[0] * 3;
    case 'macd':
      return spec.params[1] * 3 + spec.params[2];
    default:
      return 0;
  }
}

export type IndicatorPoint =
  | { t: number; value: number | null }
  | { t: number; upper: number | null; middle: number | null; lower: number | null }
  | { t: number; macd: number | null; signal: number | null; histogram: number | null };

function r(x: number | null | undefined, d = 8): number | null {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

/** Turn values into API points aligned with candle times (nulls during warm-up). */
export function toPoints(spec: IndicatorSpec, candles: readonly Candle[], values: readonly IndicatorValue[]): IndicatorPoint[] {
  return candles.map((c, i) => valueToPoint(spec, c.t, values[i]));
}

export function valueToPoint(spec: IndicatorSpec, t: number, v: IndicatorValue): IndicatorPoint {
  if (spec.kind === 'bb') {
    const b = v as BandsValue | null;
    return { t, upper: r(b?.upper), middle: r(b?.middle), lower: r(b?.lower) };
  }
  if (spec.kind === 'macd') {
    const m = v as MacdValue | null;
    return { t, macd: r(m?.macd), signal: r(m?.signal), histogram: r(m?.histogram) };
  }
  return { t, value: r(v as number | null) };
}

/** Compact latest value for messages: number | {upper,middle,lower} | {macd,signal,histogram} | null */
export function compactValue(spec: IndicatorSpec, v: IndicatorValue): IndicatorValue {
  if (v === null) return null;
  if (typeof v === 'number') return r(v);
  const { t: _t, ...rest } = valueToPoint(spec, 0, v) as Record<string, number | null>;
  return rest as unknown as IndicatorValue;
}
