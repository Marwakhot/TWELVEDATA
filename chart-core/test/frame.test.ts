import { describe, expect, it } from 'vitest';
import { CandleStore } from '../src/core/data/CandleStore';
import { computeFrame, computeLayout, visibleIndexRange } from '../src/core/frame';
import { PriceScale } from '../src/core/scale/PriceScale';
import { TimeScale } from '../src/core/scale/TimeScale';

const M = 60_000;
/** Fake text measurement: 7px per character, like a small monospace font. */
const measure = (s: string) => s.length * 7;

function setup(price: (i: number) => number, count = 200) {
  const store = new CandleStore();
  store.setHistory(Array.from({ length: count }, (_, i) => ({ t: i * M, o: price(i), h: price(i) + 1, l: price(i) - 1, c: price(i) })));
  const time = new TimeScale(M, { barSpacing: 10 });
  time.scrollToTime((count - 1) * M, 2);
  return { store, time, price: new PriceScale() };
}

describe('computeLayout', () => {
  it('splits the canvas into plot + price axis + time axis', () => {
    const l = computeLayout(800, 400, 60, 26);
    expect(l.plot).toEqual({ x: 0, y: 0, w: 740, h: 374 });
    expect(l.priceAxis).toEqual({ x: 740, y: 0, w: 60, h: 374 });
    expect(l.timeAxis).toEqual({ x: 0, y: 374, w: 740, h: 26 });
  });

  it('never produces negative sizes', () => {
    const l = computeLayout(30, 10, 60, 26);
    expect(l.plot.w).toBeGreaterThanOrEqual(0);
    expect(l.plot.h).toBeGreaterThanOrEqual(0);
  });
});

describe('computeFrame', () => {
  it('only selects the bars that are on screen (plus one each side)', () => {
    const { store, time } = setup(() => 100);
    time.setWidth(500); // 50 bars visible
    const r = visibleIndexRange(store, time);
    expect(r.end - r.start).toBeLessThanOrEqual(53);
    expect(r.end).toBe(200);
  });

  it('autoscales the price axis to the visible bars only', () => {
    // Old bars are far higher than recent ones; the visible window must not include them.
    const { store, time, price } = setup((i) => (i < 100 ? 1000 : 100 + (i % 5)));
    computeFrame(800, 400, store, time, price, measure);
    expect(price.max).toBeLessThan(200);
    expect(price.min).toBeGreaterThan(90);
  });

  it('sizes the price axis to its widest label', () => {
    const small = setup(() => 5);
    const big = setup(() => 123456.78);
    const f1 = computeFrame(800, 400, small.store, small.time, small.price, measure);
    const f2 = computeFrame(800, 400, big.store, big.time, big.price, measure);
    expect(f2.layout.priceAxis.w).toBeGreaterThan(f1.layout.priceAxis.w);
    expect(f1.layout.plot.w + f1.layout.priceAxis.w).toBe(800);
    expect(small.time.width).toBe(f1.layout.plot.w); // the time scale uses the final plot width
  });

  it('does not shrink the axis for a tiny label change (no layout jump)', () => {
    const { store, time, price } = setup(() => 100);
    const first = computeFrame(800, 400, store, time, price, measure);
    const wide = first.layout.priceAxis.w + 5; // pretend the previous frame was slightly wider
    const next = computeFrame(800, 400, store, time, price, measure, {}, wide);
    expect(next.layout.priceAxis.w).toBe(wide);
  });

  it('does shrink when the saving is large', () => {
    const { store, time, price } = setup(() => 100);
    const next = computeFrame(800, 400, store, time, price, measure, {}, 200);
    expect(next.layout.priceAxis.w).toBeLessThan(200);
  });

  it('copes with an empty store', () => {
    const store = new CandleStore();
    const time = new TimeScale(M);
    const price = new PriceScale();
    const f = computeFrame(800, 400, store, time, price, measure);
    expect(f.visible).toEqual({ start: 0, end: 0 });
    expect(f.layout.plot.w).toBeGreaterThan(0);
  });
});
