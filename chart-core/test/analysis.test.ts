import { describe, expect, it } from 'vitest';
import { atr, detectLevels, findPivots } from '../src/core/analysis/levels';
import { movingAverage } from '../src/core/analysis/movingAverage';
import { mulberry32, simulateScenario, touchProbability } from '../src/core/analysis/scenario';
import type { Bar } from '../src/core/types';

const M = 60_000;

/** Price bouncing between a floor near 100 and a ceiling near 110. */
function rangeBound(n = 300): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const c = 105 + 5 * Math.sin((i / 20) * Math.PI);
    return { t: i * M, o: c - 0.2, h: c + 0.3, l: c - 0.3, c };
  });
}

describe('levels', () => {
  it('finds swing highs and lows', () => {
    const { highs, lows } = findPivots(rangeBound(), 3);
    expect(highs.length).toBeGreaterThan(5);
    expect(lows.length).toBeGreaterThan(5);
    for (const h of highs) expect(h.price).toBeGreaterThan(109);
    for (const l of lows) expect(l.price).toBeLessThan(101);
  });

  it('detects the floor and ceiling of a range, with touch counts', () => {
    const bars = rangeBound();
    const lv = detectLevels(bars, { price: 105 });
    expect(lv.resistance[0].price).toBeCloseTo(110.3, 0);
    expect(lv.support[0].price).toBeCloseTo(99.7, 0);
    expect(lv.resistance[0].touches).toBeGreaterThanOrEqual(5);
    expect(lv.tolerance).toBeGreaterThan(0);
    for (const s of lv.support) expect(s.strength).toBeLessThanOrEqual(1);
  });

  it('returns nothing for too little data', () => {
    expect(detectLevels(rangeBound(5)).support).toEqual([]);
  });

  it('atr is the average true range', () => {
    const flat = Array.from({ length: 30 }, (_, i) => ({ t: i * M, o: 10, h: 11, l: 9, c: 10 }));
    expect(atr(flat)).toBeCloseTo(2, 9);
    expect(atr(flat.slice(0, 10))).toBeNull();
  });
});

describe('scenario', () => {
  const rand = mulberry32(1);
  const closes: number[] = [100];
  for (let i = 1; i < 400; i++) closes.push(closes[i - 1] * Math.exp((rand() - 0.5) * 0.004));

  it('produces an ordered cone that widens with time', () => {
    const s = simulateScenario(closes, { horizonBars: 30, paths: 2000 })!;
    expect(s.steps).toHaveLength(31);
    expect(s.steps[0]).toMatchObject({ p5: 1, p95: 1 });
    for (const st of s.steps.slice(1)) {
      expect(st.p5).toBeLessThan(st.p25);
      expect(st.p25).toBeLessThan(st.p50);
      expect(st.p50).toBeLessThan(st.p75);
      expect(st.p75).toBeLessThan(st.p95);
    }
    const w = (k: number) => s.steps[k].p95 - s.steps[k].p5;
    expect(w(30)).toBeGreaterThan(w(5));
  });

  it('has no built-in direction (drift removed): median stays near the start', () => {
    const trending = closes.map((c, i) => c * Math.exp(i * 0.002)); // strong uptrend
    const s = simulateScenario(trending, { horizonBars: 30, paths: 4000 })!;
    expect(Math.abs(s.steps[30].p50 - 1)).toBeLessThan(0.003);
  });

  it('is deterministic for the same seed', () => {
    const a = simulateScenario(closes, { horizonBars: 10, seed: 42 })!;
    const b = simulateScenario(closes, { horizonBars: 10, seed: 42 })!;
    expect(a.steps).toEqual(b.steps);
  });

  it('touch probability: nearer levels are likelier, the start price is certain', () => {
    const s = simulateScenario(closes, { horizonBars: 30, paths: 2000 })!;
    const p0 = 100;
    expect(touchProbability(s, p0, p0)).toBe(1);
    const near = touchProbability(s, p0, p0 * 1.002);
    const far = touchProbability(s, p0, p0 * 1.02);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThanOrEqual(0);
    expect(touchProbability(s, p0, p0 * 0.998)).toBeGreaterThan(touchProbability(s, p0, p0 * 0.98));
  });

  it('needs enough history', () => {
    expect(simulateScenario(closes.slice(0, 20), { horizonBars: 10 })).toBeNull();
  });

  it('volatility multiplier 0 gives a flat cone', () => {
    const s = simulateScenario(closes, { horizonBars: 10, volMultiplier: 0 })!;
    expect(s.steps[10].p95).toBeCloseTo(1, 12);
  });
});

describe('moving average', () => {
  it('sma and ema with NaN warm-up', () => {
    const sma = movingAverage([1, 2, 3, 4, 5], 3, 'sma');
    expect(Number.isNaN(sma[1])).toBe(true);
    expect(Array.from(sma.slice(2))).toEqual([2, 3, 4]);
    const ema = movingAverage([1, 2, 3, 4, 5], 3, 'ema');
    expect(ema[2]).toBe(2);
    expect(ema[3]).toBe(3);
    expect(ema[4]).toBe(4);
  });
});
