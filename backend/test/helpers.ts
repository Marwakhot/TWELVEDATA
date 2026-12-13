import { mulberry32 } from '../src/analysis/scenario.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Candle } from '../src/types.js';
import { FixtureFeed } from './fixtures/FixtureFeed.js';
import { FixtureRest } from './fixtures/FixtureRest.js';

export const T0 = Date.UTC(2024, 0, 1, 0, 0, 0); // Monday 00:00 UTC
export const MIN = 60_000;

/** Candles from closes; h/l = max/min(o,c) ± wick. */
export function candlesFromCloses(closes: number[], opts: { start?: number; tfMs?: number; wick?: number } = {}): Candle[] {
  const start = opts.start ?? T0;
  const tfMs = opts.tfMs ?? MIN;
  const wick = opts.wick ?? 0;
  return closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1];
    return { t: start + i * tfMs, o, h: Math.max(o, c) + wick, l: Math.min(o, c) - wick, c, v: null, n: 10, closed: true };
  });
}

export function randomWalk(n: number, seed = 42, start = 100, volPct = 0.5): number[] {
  const r = mulberry32(seed);
  const out: number[] = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    p *= 1 + ((r() - 0.5) * 2 * volPct) / 100;
    out.push(p);
  }
  return out;
}

/** App wired to test-only fixtures: a fake live feed and fake REST history. The real app has neither. */
export async function buildTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({
    TWELVEDATA_API_KEY: 'test-key',
    WARM_SYMBOLS: 'BTC/USD',
    LOG_LEVEL: 'silent',
    PORT: '0',
    API_RATE_PER_MIN: '10000',
    ADMIN_TOKEN: 'secret',
    ...env,
  });
  const live = new FixtureFeed();
  const built = await buildApp(config, { logger: false, rest: new FixtureRest(), liveAdapter: live });
  await built.start();
  return Object.assign(built, { live });
}

export function waitFor<T>(fn: () => T | undefined | null | false, timeoutMs = 5000, everyMs = 20): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      let v: T | undefined | null | false;
      try {
        v = fn();
      } catch (e) {
        return reject(e);
      }
      if (v) return resolve(v);
      if (Date.now() - started > timeoutMs) return reject(new Error('waitFor timed out'));
      setTimeout(tick, everyMs);
    };
    tick();
  });
}
