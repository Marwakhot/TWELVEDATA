import { describe, expect, it } from 'vitest';
import { PriceScale } from '../src/core/scale/PriceScale.js';
import { logPriceTicks } from '../src/core/scale/priceTicks.js';

function scale(min: number, max: number, mode: 'linear' | 'log' = 'log') {
  const s = new PriceScale({ marginTop: 0, marginBottom: 0, mode });
  s.setHeight(400);
  s.setRange(min, max);
  return s;
}

describe('log price scale', () => {
  it('maps equal percentage moves to equal heights', () => {
    const s = scale(100, 10_000);
    expect(s.priceToY(100) - s.priceToY(1000)).toBeCloseTo(s.priceToY(1000) - s.priceToY(10_000), 6);
    expect(s.priceToY(10_000)).toBeCloseTo(0, 6);
    expect(s.priceToY(100)).toBeCloseTo(400, 6);
  });

  it('round-trips price -> y -> price', () => {
    const s = scale(0.5, 64_000);
    for (const p of [0.5, 1, 37.2, 999, 64_000]) expect(s.yToPrice(s.priceToY(p))).toBeCloseTo(p, 6);
  });

  it('falls back to linear when the range reaches zero or below', () => {
    const s = scale(-5, 5);
    expect(s.effectiveMode()).toBe('linear');
    expect(s.priceToY(0)).toBeCloseTo(200, 6);
  });

  it('switches mode at runtime', () => {
    const s = scale(100, 10_000, 'linear');
    expect(s.priceToY(1000)).toBeCloseTo(400 * (9000 / 9900), 6);
    s.setMode('log');
    expect(s.priceToY(1000)).toBeCloseTo(200, 6);
  });

  it('ticks are sorted, in range and at least minGap px apart', () => {
    const s = scale(10, 100_000);
    const t = s.ticks(30);
    expect(t.values.length).toBeGreaterThan(2);
    for (let i = 1; i < t.values.length; i++) {
      expect(t.values[i]).toBeGreaterThan(t.values[i - 1]);
      expect(Math.abs(s.priceToY(t.values[i - 1]) - s.priceToY(t.values[i]))).toBeGreaterThanOrEqual(30);
    }
    expect(t.values).toContain(1000);
  });

  it('a narrow range (under one decade) still gets labels', () => {
    const s = scale(60_000, 66_000);
    expect(s.ticks(30).values.length).toBeGreaterThan(3);
  });

  it('returns no ticks for invalid input', () => {
    expect(logPriceTicks(0, 10, (p) => p).values).toEqual([]);
    expect(logPriceTicks(10, 5, (p) => p).values).toEqual([]);
  });
});
