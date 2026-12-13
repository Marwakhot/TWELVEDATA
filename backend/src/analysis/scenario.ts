// Scenario Lab: Monte Carlo with bootstrap resampling of historical log returns.
// Pure, shareable with the frontend. All heavy maths in typed arrays.
import type { Candle, Timeframe } from '../types.js';
import { formatMoney } from './format.js';
import { DAY, HOUR, TF_MS, WEEK } from './time.js';

export type Horizon = '1h' | '1d' | '1w' | '1m';

export const HORIZON_MS: Record<Horizon, number> = { '1h': HOUR, '1d': DAY, '1w': WEEK, '1m': 30 * DAY };
/** Candle timeframe used for each horizon. */
export const HORIZON_BAR_TF: Record<Horizon, Timeframe> = { '1h': '1m', '1d': '15m', '1w': '1h', '1m': '4h' };
export const HORIZON_LABEL: Record<Horizon, string> = { '1h': '1 hour', '1d': '1 day', '1w': '1 week', '1m': '1 month' };

export interface ScenarioInput {
  symbol: string;
  amount: number;
  currency: string;
  horizon: Horizon;
  stopLossPct?: number;
  takeProfitPct?: number;
  /** Multiplier on historical volatility: 1 = as is, 2 = twice as volatile, 0 = no movement. */
  volatilityOverride?: number;
  paths: number;
  seed?: number;
}

export interface ScenarioContext {
  /** Closed candles at HORIZON_BAR_TF[horizon], ascending */
  candles: readonly Candle[];
  assetName: string;
  quoteCurrency: string;
  /** units of `currency` per 1 unit of quote currency */
  fxRate: number;
  now: number;
}

export interface ScenarioOutcomes {
  p5: number; p10: number; p25: number; p50: number; p75: number; p90: number; p95: number;
  mean: number;
  probProfit: number;
  probLoss: number;
}

export interface ScenarioResult {
  input: ScenarioInput;
  seed: number;
  asOf: number;
  basedOn: string;
  headline: string;
  position: { priceAtStart: number; quoteCurrency: string; fxRate: number; units: number };
  outcomes: ScenarioOutcomes;
  stopLoss: { hitProbability: number } | null;
  takeProfit: { hitProbability: number } | null;
  dots: { value: number; outcome: 'gain' | 'loss' | 'flat' }[];
  cone: { t: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  plainEnglish: { typical: string; good: string; bad: string; rule?: string; howItWorks: string };
  computeMs: number;
}

export class ScenarioError extends Error {}

/** Small fast seeded PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Linear-interpolated percentile of an ascending typed array, q in [0,1]. */
export function percentileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (!n) return NaN;
  if (n === 1) return sorted[0];
  const pos = Math.min(Math.max(q, 0), 1) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, n - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

export function runScenario(input: ScenarioInput, ctx: ScenarioContext): ScenarioResult {
  const started = performance.now();
  const closes = ctx.candles.map((c) => c.c).filter((x) => Number.isFinite(x) && x > 0);
  if (closes.length < 31) throw new ScenarioError(`Not enough history for ${ctx.assetName} (need at least 31 candles, have ${closes.length}).`);
  if (!(input.amount > 0)) throw new ScenarioError('Amount must be greater than zero.');

  const barTf = HORIZON_BAR_TF[input.horizon];
  const barMs = TF_MS[barTf];
  const steps = Math.max(1, Math.round(HORIZON_MS[input.horizon] / barMs));
  const paths = Math.max(1, Math.floor(input.paths));
  const seed = (input.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
  const rand = mulberry32(seed);

  // 1) log returns, demeaned (zero drift), scaled by the volatility override
  const nr = closes.length - 1;
  const rets = new Float64Array(nr);
  let mean = 0;
  for (let i = 0; i < nr; i++) {
    rets[i] = Math.log(closes[i + 1] / closes[i]);
    mean += rets[i];
  }
  mean /= nr;
  const scale = input.volatilityOverride ?? 1;
  for (let i = 0; i < nr; i++) rets[i] = (rets[i] - mean) * scale;

  // 2) checkpoints for the cone (~30 points + start)
  const nCp = Math.min(30, steps);
  const cpSteps = new Int32Array(nCp);
  for (let k = 0; k < nCp; k++) cpSteps[k] = Math.max(1, Math.round(((k + 1) / nCp) * steps));
  const cone = new Float64Array(nCp * paths);

  const amount = input.amount;
  const slLevel = input.stopLossPct ? amount * (1 - input.stopLossPct / 100) : -Infinity;
  const tpLevel = input.takeProfitPct ? amount * (1 + input.takeProfitPct / 100) : Infinity;
  const finals = new Float64Array(paths);
  let slHits = 0;
  let tpHits = 0;

  // 3) simulate
  for (let p = 0; p < paths; p++) {
    let logp = 0;
    let value = amount;
    let exited = false;
    let cp = 0;
    for (let s = 1; s <= steps; s++) {
      if (!exited) {
        logp += rets[(rand() * nr) | 0];
        value = amount * Math.exp(logp);
        // 4) stop-loss / take-profit: exit at the first touch.
        // DECISION: exits fill exactly at the rule level (no gap slippage) so "your 10% rule" means 10%.
        if (value <= slLevel) {
          value = slLevel;
          exited = true;
          slHits++;
        } else if (value >= tpLevel) {
          value = tpLevel;
          exited = true;
          tpHits++;
        }
      }
      while (cp < nCp && cpSteps[cp] === s) {
        cone[cp * paths + p] = value;
        cp++;
      }
    }
    finals[p] = value;
  }

  // 5) statistics
  const sorted = finals.slice().sort();
  let sum = 0;
  let profit = 0;
  let loss = 0;
  const eps = amount * 1e-9;
  for (let i = 0; i < paths; i++) {
    sum += finals[i];
    if (finals[i] > amount + eps) profit++;
    else if (finals[i] < amount - eps) loss++;
  }
  const q = (x: number) => r2(percentileSorted(sorted, x));
  const outcomes: ScenarioOutcomes = {
    p5: q(0.05), p10: q(0.1), p25: q(0.25), p50: q(0.5), p75: q(0.75), p90: q(0.9), p95: q(0.95),
    mean: r2(sum / paths),
    probProfit: r4(profit / paths),
    probLoss: r4(loss / paths),
  };

  const dots: ScenarioResult['dots'] = [];
  for (let i = 0; i < 100; i++) {
    const v = percentileSorted(sorted, (i + 0.5) / 100);
    dots.push({ value: r2(v), outcome: v > amount + eps ? 'gain' : v < amount - eps ? 'loss' : 'flat' });
  }

  const coneOut: ScenarioResult['cone'] = [{ t: ctx.now, p5: r2(amount), p25: r2(amount), p50: r2(amount), p75: r2(amount), p95: r2(amount) }];
  const col = new Float64Array(paths);
  for (let k = 0; k < nCp; k++) {
    for (let p = 0; p < paths; p++) col[p] = cone[k * paths + p];
    col.sort();
    coneOut.push({
      t: ctx.now + cpSteps[k] * barMs,
      p5: r2(percentileSorted(col, 0.05)),
      p25: r2(percentileSorted(col, 0.25)),
      p50: r2(percentileSorted(col, 0.5)),
      p75: r2(percentileSorted(col, 0.75)),
      p95: r2(percentileSorted(col, 0.95)),
    });
  }

  const cur = input.currency;
  const fm = (x: number) => formatMoney(x, cur);
  const slProb = input.stopLossPct ? slHits / paths : null;
  const tpProb = input.takeProfitPct ? tpHits / paths : null;
  let rule: string | undefined;
  if (slProb !== null) {
    rule = Math.round(slProb * 100) === 0
      ? `Your ${input.stopLossPct}% safety rule would almost never have kicked in (less than 1 in 100 times).`
      : `About ${Math.round(slProb * 100)} out of 100 times, your ${input.stopLossPct}% safety rule would have kicked in.`;
    if (tpProb !== null) rule += ` Your ${input.takeProfitPct}% profit target was reached about ${Math.round(tpProb * 100)} out of 100 times.`;
  } else if (tpProb !== null) {
    rule = `About ${Math.round(tpProb * 100)} out of 100 times, your ${input.takeProfitPct}% profit target would have been reached.`;
  }

  const price = closes[closes.length - 1];
  const horizonLabel = HORIZON_LABEL[input.horizon];
  const basedOn = `last ${closes.length} × ${barTf} candles`;
  return {
    input,
    seed,
    asOf: ctx.now,
    basedOn,
    headline: `${fm(amount)} in ${ctx.assetName} for ${horizonLabel}: half the simulated futures ended between ${fm(outcomes.p25)} and ${fm(outcomes.p75)}.`,
    position: {
      priceAtStart: price,
      quoteCurrency: ctx.quoteCurrency,
      fxRate: ctx.fxRate,
      units: amount / ctx.fxRate / price,
    },
    outcomes,
    stopLoss: slProb === null ? null : { hitProbability: r4(slProb) },
    takeProfit: tpProb === null ? null : { hitProbability: r4(tpProb) },
    dots,
    cone: coneOut,
    plainEnglish: {
      typical: `In the middle half of the simulated futures you'd have between ${fm(outcomes.p25)} and ${fm(outcomes.p75)}.`,
      good: `1 in 10 chance you'd have more than ${fm(outcomes.p90)}.`,
      bad: `1 in 10 chance you'd have less than ${fm(outcomes.p10)}.`,
      ...(rule ? { rule } : {}),
      howItWorks: `Based on how much ${ctx.assetName}'s price has moved recently (${basedOn}), replayed ${paths.toLocaleString('en-US')} times in random order. This shows a range of possibilities, not a prediction or advice.`,
    },
    computeMs: Math.round((performance.now() - started) * 10) / 10,
  };
}
