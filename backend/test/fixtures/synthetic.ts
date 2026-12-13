// TEST FIXTURE ONLY: deterministic made-up prices for offline tests. Never used by the app.
// Price is a pure function of (symbol, time), so any page of history is consistent with any other.
import { assetClassOf } from '../../src/analysis/assets.js';
import { MINUTE } from '../../src/analysis/time.js';
import type { AssetClass, Candle } from '../../src/types.js';

const BASE: Record<string, number> = {
  'BTC/USD': 97000, 'ETH/USD': 3600, 'SOL/USD': 210, 'XRP/USD': 2.3, 'BNB/USD': 700, 'DOGE/USD': 0.4, 'ADA/USD': 1.05,
  AAPL: 245, MSFT: 445, NVDA: 135, TSLA: 420, AMZN: 225, GOOGL: 190, META: 620,
  'EUR/USD': 1.05, 'GBP/USD': 1.27, 'USD/JPY': 152, 'USD/CHF': 0.89, 'AUD/USD': 0.64,
  'XAU/USD': 2680, 'XAG/USD': 31, 'WTI/USD': 70,
  SPY: 600, QQQ: 520, GLD: 245, IWM: 235, SPX: 6050, IXIC: 19900, DJI: 44000,
};

const VOL: Record<AssetClass, number> = { crypto: 1, stock: 0.6, forex: 0.15, commodity: 0.4, etf: 0.5, index: 0.45 };

// [period in minutes, amplitude in log units]
const WAVES: [number, number][] = [
  [13, 0.0012], [47, 0.0025], [180, 0.006], [660, 0.01], [3312, 0.025], [12960, 0.05], [53280, 0.09], [230400, 0.18],
];

function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Uniform [0,1) from two integers. */
export function hash2(a: number, b: number): number {
  let h = Math.imul((a ^ 0x9e3779b9) | 0, 0x85ebca6b) ^ Math.imul((b + 0x7f4a7c15) | 0, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hashNormal(a: number, b: number): number {
  const u1 = Math.max(1e-12, hash2(a, b * 2));
  const u2 = hash2(a ^ 0x5bd1e995, b * 2 + 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export interface SynthModel {
  seed: number;
  base: number;
  vol: number;
  phases: number[];
  cls: AssetClass;
}

const models = new Map<string, SynthModel>();

export function synthModel(symbol: string): SynthModel {
  let m = models.get(symbol);
  if (m) return m;
  const seed = strHash(symbol);
  const cls = assetClassOf(symbol);
  const base = BASE[symbol] ?? 10 + hash2(seed, 1) * 490;
  m = { seed, base, vol: VOL[cls], phases: WAVES.map((_, i) => hash2(seed, 100 + i) * Math.PI * 2), cls };
  models.set(symbol, m);
  return m;
}

const JUMP_BLOCK = 6 * 60 * MINUTE;
const JUMP_RISE = 4 * MINUTE;
const JUMP_DECAY = 3 * 60 * MINUTE;

function jumpComponent(m: SynthModel, t: number): number {
  const b = Math.floor(t / JUMP_BLOCK);
  let sum = 0;
  for (let k = b - 3; k <= b; k++) {
    if (hash2(m.seed ^ 0xabcdef, k) > 0.35) continue; // ~35% of blocks contain a jump
    const tc = k * JUMP_BLOCK + hash2(m.seed ^ 0x1234, k) * JUMP_BLOCK;
    if (t < tc - 5 * JUMP_RISE) continue;
    const size = (0.012 + hash2(m.seed ^ 0x777, k) * 0.025) * (hash2(m.seed ^ 0x999, k) < 0.5 ? -1 : 1);
    const rise = 1 / (1 + Math.exp(-(t - tc) / JUMP_RISE));
    const decay = t > tc ? Math.exp(-(t - tc) / JUMP_DECAY) : 1;
    sum += size * rise * decay;
  }
  return sum;
}

/** Deterministic price at time t (ms). */
export function synthPrice(symbol: string, t: number): number {
  const m = synthModel(symbol);
  const minutes = t / MINUTE;
  let x = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const [period, amp] = WAVES[i];
    x += amp * Math.sin((2 * Math.PI * minutes) / period + m.phases[i]);
  }
  const mi = Math.floor(minutes);
  const frac = minutes - mi;
  const noise = hashNormal(m.seed, mi) * (1 - frac) + hashNormal(m.seed, mi + 1) * frac;
  x += 0.0006 * noise;
  x += jumpComponent(m, t);
  return m.base * Math.exp(m.vol * x);
}

/** Deterministic candle for [t, t + tfMs). */
export function synthCandle(symbol: string, t: number, tfMs: number): Candle {
  const m = synthModel(symbol);
  const S = 8;
  const o = synthPrice(symbol, t);
  const c = synthPrice(symbol, t + tfMs);
  let h = Math.max(o, c);
  let l = Math.min(o, c);
  for (let k = 1; k < S; k++) {
    const p = synthPrice(symbol, t + (k * tfMs) / S);
    if (p > h) h = p;
    if (p < l) l = p;
  }
  const idx = Math.floor(t / MINUTE);
  const wickScale = 0.0004 * m.vol * Math.sqrt(Math.max(1, tfMs / MINUTE)) ** 0.5;
  h *= 1 + hash2(m.seed ^ 0x51, idx) * wickScale;
  l *= 1 - hash2(m.seed ^ 0x52, idx) * wickScale;
  const hasVolume = m.cls === 'stock' || m.cls === 'etf';
  const v = hasVolume ? Math.round(2e5 * (0.5 + hash2(m.seed ^ 0x53, idx)) * (tfMs / MINUTE) ** 0.85) : null;
  return { t, o, h, l, c, v, n: 0, closed: true };
}
