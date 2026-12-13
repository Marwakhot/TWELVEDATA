import { describe, expect, it } from 'vitest';
import { runScenario, type ScenarioInput } from '../src/analysis/scenario.js';
import { candlesFromCloses, randomWalk } from './helpers.js';

const candles = candlesFromCloses(randomWalk(500, 3, 97000, 0.8), { tfMs: 3_600_000 });
const ctx = { candles, assetName: 'Bitcoin', quoteCurrency: 'USD', fxRate: 3.6725, now: 1_765_612_340_000 };
const base: ScenarioInput = { symbol: 'BTC/USD', amount: 1000, currency: 'AED', horizon: '1w', paths: 2000, seed: 12345 };

describe('Scenario Lab', () => {
  it('same seed gives the same output', () => {
    const a = runScenario(base, ctx);
    const b = runScenario(base, ctx);
    expect(a.outcomes).toEqual(b.outcomes);
    expect(a.dots).toEqual(b.dots);
    expect(a.cone).toEqual(b.cone);
    expect(a.seed).toBe(12345);
  });

  it('percentiles are ordered and there are 100 dots', () => {
    const r = runScenario(base, ctx);
    const o = r.outcomes;
    expect(o.p5).toBeLessThanOrEqual(o.p10);
    expect(o.p10).toBeLessThanOrEqual(o.p25);
    expect(o.p25).toBeLessThanOrEqual(o.p50);
    expect(o.p50).toBeLessThanOrEqual(o.p75);
    expect(o.p75).toBeLessThanOrEqual(o.p90);
    expect(o.p90).toBeLessThanOrEqual(o.p95);
    expect(r.dots).toHaveLength(100);
    for (let i = 1; i < 100; i++) expect(r.dots[i].value).toBeGreaterThanOrEqual(r.dots[i - 1].value);
    expect(r.cone.length).toBeGreaterThanOrEqual(25);
    for (const p of r.cone) {
      expect(p.p5).toBeLessThanOrEqual(p.p25);
      expect(p.p25).toBeLessThanOrEqual(p.p50);
      expect(p.p50).toBeLessThanOrEqual(p.p75);
      expect(p.p75).toBeLessThanOrEqual(p.p95);
    }
    expect(r.plainEnglish.typical).toMatch(/^In the middle half of the simulated futures you'd have between AED [\d,]+ and AED [\d,]+\.$/);
    expect(r.position.units).toBeCloseTo(1000 / 3.6725 / candles[candles.length - 1].c, 12);
  });

  it('zero volatility gives every outcome equal to the amount', () => {
    const r = runScenario({ ...base, volatilityOverride: 0 }, ctx);
    for (const k of ['p5', 'p25', 'p50', 'p75', 'p95'] as const) expect(r.outcomes[k]).toBe(1000);
    expect(r.dots.every((d) => d.value === 1000 && d.outcome === 'flat')).toBe(true);
    expect(r.outcomes.probProfit).toBe(0);
  });

  it('stop-loss probability is between 0 and 1 and mentioned in plain English', () => {
    const r = runScenario({ ...base, stopLossPct: 5, takeProfitPct: 5 }, ctx);
    expect(r.stopLoss!.hitProbability).toBeGreaterThanOrEqual(0);
    expect(r.stopLoss!.hitProbability).toBeLessThanOrEqual(1);
    expect(r.takeProfit!.hitProbability).toBeGreaterThanOrEqual(0);
    expect(r.stopLoss!.hitProbability + r.takeProfit!.hitProbability).toBeLessThanOrEqual(1);
    expect(r.outcomes.p5).toBeGreaterThanOrEqual(950 - 0.01);
    expect(r.outcomes.p95).toBeLessThanOrEqual(1050 + 0.01);
    expect(r.plainEnglish.rule).toMatch(/out of 100 times, your 5% safety rule/);
  });

  it('runs 2,000 paths in under 150 ms', () => {
    runScenario({ ...base, horizon: '1m' }, ctx); // warm up the JIT
    const started = performance.now();
    runScenario({ ...base, horizon: '1m', seed: 99 }, ctx);
    expect(performance.now() - started).toBeLessThan(150);
  });

  it('rejects too little history', () => {
    expect(() => runScenario(base, { ...ctx, candles: candles.slice(0, 10) })).toThrow(/Not enough history/);
  });
});
