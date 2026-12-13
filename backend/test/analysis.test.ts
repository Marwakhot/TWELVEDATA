import { describe, expect, it } from 'vitest';
import { analyseDrawing, measure, projectLine, snapPoint } from '../src/analysis/drawings.js';
import { detectEvents } from '../src/analysis/events.js';
import { detectLevels } from '../src/analysis/levels.js';
import { summarize } from '../src/analysis/summary.js';
import type { Candle, Drawing } from '../src/types.js';
import { MIN, T0, candlesFromCloses } from './helpers.js';

/** Bounces between ~100 (support) and ~110, ending mid-range. */
function bouncingSeries(n = 200): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(105 + 5 * Math.cos((i / 20) * Math.PI)); // period 40 bars
  return out;
}

describe('levels', () => {
  it('finds an obvious support and resistance', () => {
    const closes = bouncingSeries(210); // ends near 105
    const c = candlesFromCloses(closes, { wick: 0.2 });
    const lv = detectLevels(c);
    expect(lv.support.length).toBeGreaterThan(0);
    expect(lv.resistance.length).toBeGreaterThan(0);
    const s = lv.support[0];
    expect(Math.abs(s.price - 99.8)).toBeLessThan(1);
    expect(s.touches).toBeGreaterThanOrEqual(3);
    expect(s.strength).toBeGreaterThan(0);
    expect(s.strength).toBeLessThanOrEqual(1);
    expect(Math.abs(lv.resistance[0].price - 110.2)).toBeLessThan(1);
  });
});

describe('events', () => {
  it('detects a big drop', () => {
    const closes = bouncingSeries(120);
    closes.push(closes[closes.length - 1] * 0.9); // −10% in one candle
    const c = candlesFromCloses(closes, { wick: 0.2 });
    const ev = detectEvents('BTC/USD', '1m', c);
    // (the bouncing fixture also has legitimate 10-bar swings; we want the single-candle crash at the end)
    const drop = ev.find((e) => e.kind === 'big_move' && e.direction === 'down' && e.t === c[c.length - 1].t);
    expect(drop).toBeDefined();
    expect(drop!.title).toMatch(/^Dropped \d+(\.\d)?% in 1 minute$/);
    expect(drop!.title.split(' ').length).toBeLessThanOrEqual(8);
    expect(drop!.severity).toBe(3);
  });

  it('detects a support break', () => {
    const closes = bouncingSeries(200);
    // last 30 bars: settle mid-range, then close below the ~100 floor
    for (let i = 0; i < 25; i++) closes.push(104);
    closes.push(101, 100.5, 97);
    const c = candlesFromCloses(closes, { wick: 0.2 });
    const ev = detectEvents('BTC/USD', '1m', c);
    expect(ev.some((e) => e.kind === 'level_break' && e.direction === 'down')).toBe(true);
  });

  it('ids are stable across runs', () => {
    const c = candlesFromCloses(bouncingSeries(150), { wick: 0.2 });
    expect(detectEvents('BTC/USD', '1m', c).map((e) => e.id)).toEqual(detectEvents('BTC/USD', '1m', c).map((e) => e.id));
  });
});

describe('summary', () => {
  const up = candlesFromCloses(Array.from({ length: 200 }, (_, i) => 100 + 0.5 * i - (i % 3 === 0 ? 0.3 : 0)), { wick: 0.1 });

  it('an up-trend gives direction "up" and the overbought sentence', () => {
    const s = summarize('BTC/USD', '1m', up, detectLevels(up), []);
    expect(s.trend.direction).toBe('up');
    expect(s.momentum.state).toBe('overbought');
    expect(s.plainEnglish.some((l) => l.includes('risen quickly'))).toBe(true);
    expect(s.plainEnglish.length).toBeLessThanOrEqual(3);
    expect(s.headline).toMatch(/^Bitcoin is up/);
    expect(s.disclaimer).toMatch(/Not financial advice/);
  });

  it('never more than 3 plain-English lines', () => {
    const c = candlesFromCloses(bouncingSeries(300), { wick: 0.2 });
    const s = summarize('ETH/USD', '5m', c, detectLevels(c), []);
    expect(s.plainEnglish.length).toBeLessThanOrEqual(3);
    expect(s.plainEnglish.length).toBeGreaterThan(0);
  });

  it('handles empty input', () => {
    const s = summarize('BTC/USD', '1m', [], { support: [], resistance: [] }, []);
    expect(s.price).toBeNull();
    expect(s.plainEnglish).toEqual([]);
  });
});

describe('drawings', () => {
  // three dips to ~100, price now 102.1
  const closes: number[] = [];
  for (let k = 0; k < 3; k++) closes.push(106, 104, 102, 100.05, 102, 104, 106);
  closes.push(104, 102.1);
  const candles = candlesFromCloses(closes, { wick: 0 });

  const level: Drawing = {
    id: 'd1', symbol: 'BTC/USD', kind: 'level', points: [{ t: T0, p: 100 }],
    author: { type: 'human', name: 'you' }, createdAt: 0, updatedAt: 0,
  };

  it('level: touches, distance, status', () => {
    const a = analyseDrawing(level, candles)!;
    expect(a.touches).toBe(3);
    expect(a.distancePct).toBeCloseTo(2.1, 1);
    expect(a.status).toBe('holding');
    expect(a.position).toBe('above');
    expect(a.summary).toBe('Price is 2.1% above this level; it held 3 times.');
  });

  it('trendline: projection to now', () => {
    const pts = [{ t: T0, p: 100 }, { t: T0 + 10 * MIN, p: 110 }];
    expect(projectLine(pts, T0 + 20 * MIN)).toBeCloseTo(120, 9);
    const c = candlesFromCloses(Array.from({ length: 30 }, (_, i) => 100 + i + 0.5), { wick: 0.6 });
    const a = analyseDrawing({ ...level, kind: 'trendline', points: [{ t: T0, p: 100 }, { t: T0 + 10 * MIN, p: 110 }] }, c)!;
    expect(a.projectedPrice).toBeCloseTo(129, 6);
    expect(a.slopePctPerHour).toBeCloseTo(60, 6);
    expect(a.touches).toBeGreaterThanOrEqual(1);
    expect(a.status).toBe('holding');
  });

  it('measure maths', () => {
    const m = measure({ t: T0, p: 100 }, { t: T0 + 3 * 3_600_000, p: 104.2 }, 5 * MIN);
    expect(m.changePct).toBeCloseTo(4.2, 6);
    expect(m.changeAbs).toBeCloseTo(4.2, 6);
    expect(m.bars).toBe(36);
    expect(m.summary).toBe('+4.2% in 3 hours (36 candles).');
  });

  it('snap to the nearest high/low', () => {
    const c: Candle[] = [{ t: T0, o: 100, h: 105, l: 99, c: 103, v: null, n: 1, closed: true }];
    expect(snapPoint({ t: T0 + 10_000, p: 104.8 }, c)).toMatchObject({ t: T0, p: 105, snapped: true, to: 'high' });
    expect(snapPoint({ t: T0, p: 99.1 }, c)).toMatchObject({ p: 99, snapped: true, to: 'low' });
    expect(snapPoint({ t: T0, p: 110 }, c).snapped).toBe(false);
  });

  it('notes have no analysis', () => {
    expect(analyseDrawing({ ...level, kind: 'note' }, candles)).toBeUndefined();
  });
});
