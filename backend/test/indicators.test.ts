import { describe, expect, it } from 'vitest';
import {
  computeBollinger,
  computeEma,
  computeIndicator,
  computeMacd,
  computeRsi,
  computeSma,
  createIndicator,
  parseIndicatorSpecs,
  type IndicatorValue,
} from '../src/analysis/indicators.js';
import { candlesFromCloses, randomWalk } from './helpers.js';

function close(a: IndicatorValue, b: IndicatorValue, eps = 1e-9) {
  if (a === null || b === null) {
    expect(a).toBe(b);
    return;
  }
  if (typeof a === 'number') {
    expect(Math.abs(a - (b as number))).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(a)));
    return;
  }
  const ar = a as unknown as Record<string, number | null>;
  const br = b as unknown as Record<string, number | null>;
  for (const k of Object.keys(ar)) {
    if (ar[k] === null || br[k] === null) expect(ar[k]).toBe(br[k]);
    else expect(Math.abs(ar[k]! - br[k]!)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(ar[k]!)));
  }
}

describe('indicators: hand-computed fixtures', () => {
  it('SMA', () => {
    const c = candlesFromCloses([1, 2, 3, 4, 5, 6]);
    expect(computeSma(c, 3)).toEqual([null, null, 2, 3, 4, 5]);
  });

  it('EMA seeded with SMA', () => {
    const c = candlesFromCloses([1, 2, 3, 4, 5]);
    expect(computeEma(c, 3)).toEqual([null, null, 2, 3, 4]);
  });

  it('RSI with Wilder smoothing', () => {
    const c = candlesFromCloses([1, 2, 3, 2, 3]);
    const r = computeRsi(c, 2);
    expect(r[0]).toBeNull();
    expect(r[1]).toBeNull();
    expect(r[2]).toBeCloseTo(100, 9);
    expect(r[3]).toBeCloseTo(50, 9);
    expect(r[4]).toBeCloseTo(75, 9);
  });

  it('Bollinger Bands (population sd)', () => {
    const c = candlesFromCloses([1, 2, 3]);
    const b = computeBollinger(c, 3, 2)[2]!;
    const sd = Math.sqrt(2 / 3);
    expect(b.middle).toBeCloseTo(2, 12);
    expect(b.upper).toBeCloseTo(2 + 2 * sd, 12);
    expect(b.lower).toBeCloseTo(2 - 2 * sd, 12);
  });

  it('MACD = EMA(fast) − EMA(slow), signal = EMA of MACD', () => {
    const closes = [10, 11, 12, 11, 13, 14, 13, 15, 16, 15, 17];
    const c = candlesFromCloses(closes);
    const m = computeMacd(c, 3, 5, 2);
    const f = computeEma(c, 3);
    const s = computeEma(c, 5);
    const macdLine: number[] = [];
    for (let i = 0; i < c.length; i++) {
      if (s[i] === null) {
        expect(m[i]).toBeNull();
        continue;
      }
      expect(m[i]!.macd).toBeCloseTo(f[i]! - s[i]!, 12);
      macdLine.push(f[i]! - s[i]!);
    }
    // signal: EMA(2) of the macd line, seeded with the mean of the first 2 values
    const first = c.findIndex((_, i) => s[i] !== null);
    expect(m[first]!.signal).toBeNull();
    const seed = (macdLine[0] + macdLine[1]) / 2;
    expect(m[first + 1]!.signal).toBeCloseTo(seed, 12);
    const next = seed + (2 / 3) * (macdLine[2] - seed);
    expect(m[first + 2]!.signal).toBeCloseTo(next, 12);
    expect(m[first + 2]!.histogram).toBeCloseTo(macdLine[2] - next, 12);
  });

  it('warm-up values are null', () => {
    const c = candlesFromCloses(randomWalk(60));
    const sma = computeSma(c, 20);
    expect(sma.slice(0, 19).every((x) => x === null)).toBe(true);
    expect(sma[19]).not.toBeNull();
    const rsi = computeRsi(c, 14);
    expect(rsi.slice(0, 14).every((x) => x === null)).toBe(true);
    expect(rsi[14]).not.toBeNull();
  });
});

describe('indicators: incremental equals batch', () => {
  const candles = candlesFromCloses(randomWalk(1000, 7, 97000, 0.3), { wick: 5 });
  const specs = parseIndicatorSpecs('sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9,atr:14,activity,volume');

  for (const spec of specs) {
    it(`${spec.key}: push() and peek() match batch to 1e-9`, () => {
      const batch = computeIndicator(candles, spec);
      const inc = createIndicator(spec);
      for (let i = 0; i < candles.length; i++) {
        const peeked = inc.peek(candles[i]);
        close(peeked, batch[i]);
        const pushed = inc.push(candles[i]);
        close(pushed, batch[i]);
        close(inc.value(), batch[i]);
      }
    });
  }

  it('peek does not change state', () => {
    const spec = parseIndicatorSpecs('rsi:14')[0];
    const a = createIndicator(spec);
    const b = createIndicator(spec);
    for (let i = 0; i < 100; i++) {
      a.peek({ ...candles[i], c: candles[i].c * 1.1 });
      a.peek(candles[i]);
      close(a.push(candles[i]), b.push(candles[i]));
    }
  });
});

describe('indicator spec parsing', () => {
  it('parses the compact string', () => {
    const s = parseIndicatorSpecs('sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9');
    expect(s.map((x) => x.key)).toEqual(['sma:20', 'ema:50', 'bb:20:2', 'rsi:14', 'macd:12:26:9']);
    expect(parseIndicatorSpecs('rsi')[0].key).toBe('rsi:14');
  });
  it('rejects bad specs', () => {
    expect(() => parseIndicatorSpecs('foo:3')).toThrow();
    expect(() => parseIndicatorSpecs('sma:0')).toThrow();
    expect(() => parseIndicatorSpecs('macd:26:12:9')).toThrow();
  });
});
