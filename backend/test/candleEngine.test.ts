import { describe, expect, it } from 'vitest';
import { TIMEFRAMES, bucketStart } from '../src/analysis/time.js';
import { Bus } from '../src/bus.js';
import { CandleEngine } from '../src/market/CandleEngine.js';
import type { Candle, Tick, Timeframe } from '../src/types.js';
import { MIN, T0 } from './helpers.js';

function setup() {
  const bus = new Bus();
  const closes: { tf: Timeframe; candle: Candle }[] = [];
  const updates: { tf: Timeframe; candle: Candle }[] = [];
  bus.on('candle:close', (e) => closes.push(e));
  bus.on('candle:update', (e) => updates.push(e));
  const engine = new CandleEngine({ bus });
  const tick = (ts: number, price: number, receivedAt = ts): Tick => ({ symbol: 'BTC/USD', price, ts, receivedAt, source: 'live' });
  return { bus, engine, closes, updates, tick };
}

describe('CandleEngine', () => {
  it('builds OHLC and tick count from ticks', () => {
    const { engine, tick } = setup();
    for (const [dt, p] of [[0, 100], [10_000, 105], [20_000, 95], [59_999, 102]] as const) engine.onTick(tick(T0 + dt, p));
    const [c] = engine.getCandles('BTC/USD', '1m');
    expect(c).toMatchObject({ t: T0, o: 100, h: 105, l: 95, c: 102, n: 4, closed: false, v: null });
  });

  it('closes the candle at the bucket boundary and emits candle:close', () => {
    const { engine, tick, closes } = setup();
    engine.onTick(tick(T0 + 59_999, 100));
    engine.onTick(tick(T0 + 60_000, 101));
    const m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1).toHaveLength(2);
    expect(m1[0].closed).toBe(true);
    expect(m1[1]).toMatchObject({ t: T0 + MIN, o: 101, n: 1, closed: false });
    expect(closes.filter((c) => c.tf === '1m').map((c) => c.candle.t)).toEqual([T0]);
  });

  it('updates every timeframe in one pass with correct buckets', () => {
    const { engine, tick } = setup();
    const ts = Date.UTC(2024, 0, 10, 13, 47, 31); // Wednesday
    engine.onTick(tick(ts, 50));
    for (const tf of TIMEFRAMES) {
      const c = engine.getCandles('BTC/USD', tf);
      expect(c).toHaveLength(1);
      expect(c[0].t).toBe(bucketStart(ts, tf));
    }
    expect(engine.getCandles('BTC/USD', '5m')[0].t).toBe(Date.UTC(2024, 0, 10, 13, 45));
    expect(engine.getCandles('BTC/USD', '4h')[0].t).toBe(Date.UTC(2024, 0, 10, 12));
    expect(engine.getCandles('BTC/USD', '1d')[0].t).toBe(Date.UTC(2024, 0, 10));
    expect(engine.getCandles('BTC/USD', '1w')[0].t).toBe(Date.UTC(2024, 0, 8)); // Monday
  });

  it('never invents candles for quiet periods', () => {
    const { engine, tick } = setup();
    engine.onTick(tick(T0 + 5_000, 100));
    engine.onTick(tick(T0 + 10_000, 103));
    engine.onTick(tick(T0 + 3 * MIN + 1_000, 99));
    const m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1.map((c) => c.t)).toEqual([T0, T0 + 3 * MIN]);
    expect(m1[0]).toMatchObject({ c: 103, closed: true });
    expect(m1[1]).toMatchObject({ o: 99, closed: false });
  });

  it('applies late ticks within 2 s to the previous candle and drops older ones', () => {
    const { engine, tick, closes } = setup();
    engine.onTick(tick(T0 + 30_000, 100));
    engine.onTick(tick(T0 + 60_500, 101, T0 + 60_500));
    const before = closes.length;
    engine.onTick(tick(T0 + 59_000, 110, T0 + 61_000)); // late but within 2 s of the boundary
    let m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1[0]).toMatchObject({ h: 110, c: 110, n: 2, closed: true });
    expect(closes.length).toBeGreaterThan(before); // re-emitted
    engine.onTick(tick(T0 + 59_500, 90, T0 + 63_000)); // too late
    m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1[0]).toMatchObject({ l: 100, c: 110, n: 2 });
    expect(m1[1]).toMatchObject({ c: 101, n: 1 });
  });

  it('uses UTC day and ISO week boundaries for 1d and 1w', () => {
    const { engine, tick } = setup();
    const sunday = Date.UTC(2024, 0, 7, 23, 59, 59);
    const monday = Date.UTC(2024, 0, 8, 0, 0, 1);
    engine.onTick(tick(sunday, 100));
    engine.onTick(tick(monday, 101));
    const d = engine.getCandles('BTC/USD', '1d');
    const w = engine.getCandles('BTC/USD', '1w');
    expect(d.map((c) => c.t)).toEqual([Date.UTC(2024, 0, 7), Date.UTC(2024, 0, 8)]);
    expect(w.map((c) => c.t)).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 8)]);
  });

  it('closes finished candles on the clock (without opening flat ones) and seeds from history', () => {
    const { engine, tick } = setup();
    const hist: Candle[] = Array.from({ length: 5 }, (_, i) => ({ t: T0 + i * MIN, o: 1, h: 2, l: 0.5, c: 1.5, v: 10, n: 0, closed: true }));
    engine.onTick(tick(T0 + 5 * MIN + 1000, 1.6));
    engine.seed('BTC/USD', '1m', hist);
    let m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1.map((c) => c.t)).toEqual([0, 1, 2, 3, 4, 5].map((i) => T0 + i * MIN));
    expect(m1[5].closed).toBe(false);
    engine.roll(T0 + 6 * MIN + 2500);
    m1 = engine.getCandles('BTC/USD', '1m');
    expect(m1[5].closed).toBe(true);
    expect(m1).toHaveLength(6);
  });

  it('keeps ring buffers bounded', () => {
    const bus = new Bus();
    const engine = new CandleEngine({ bus, cap: 50 });
    for (let i = 0; i < 120; i++) engine.onTick({ symbol: 'X/USD', price: 10 + i, ts: T0 + i * MIN, receivedAt: T0 + i * MIN, source: 'live' });
    expect(engine.getCandles('X/USD', '1m')).toHaveLength(50);
  });
});
