import { describe, expect, it } from 'vitest';
import { PriceScale } from '../src/core/scale/PriceScale';
import { decimalsFor, niceStep, priceTicks } from '../src/core/scale/priceTicks';
import { TimeScale } from '../src/core/scale/TimeScale';

const M = 60_000;

describe('TimeScale', () => {
  const make = () => {
    const ts = new TimeScale(M, { barSpacing: 10 });
    ts.setWidth(500);
    ts.scrollToTime(100 * M); // bar 100 centred on the right edge
    return ts;
  };

  it('maps time <-> x both ways', () => {
    const ts = make();
    expect(ts.timeToX(100 * M)).toBe(500);
    expect(ts.timeToX(99 * M)).toBe(490);
    for (const x of [0, 13.7, 250, 499]) expect(ts.timeToX(ts.xToTime(x))).toBeCloseTo(x, 9);
  });

  it('snaps x to the nearest bar time', () => {
    const ts = make();
    expect(ts.barTimeAtX(494)).toBe(99 * M); // 494 is nearer bar 99 (490) than bar 100 (500)
    expect(ts.barTimeAtX(496)).toBe(100 * M);
  });

  it('reports the visible window', () => {
    const ts = make();
    expect(ts.visibleBarCount()).toBe(50);
    expect(ts.visibleSlots()).toEqual({ from: 50, to: 100 });
    expect(ts.visibleTimes()).toEqual({ from: 50 * M, to: 100 * M });
  });

  it('pans: dragging right shows older bars', () => {
    const ts = make();
    ts.pan(100); // 100px = 10 bars
    expect(ts.rightSlot).toBe(90);
    ts.pan(-50);
    expect(ts.rightSlot).toBe(95);
  });

  it('zooms around the anchor without moving it', () => {
    const ts = make();
    const anchorX = 200;
    const before = ts.xToTime(anchorX);
    ts.zoom(2, anchorX);
    expect(ts.barSpacing).toBe(20);
    expect(ts.xToTime(anchorX)).toBeCloseTo(before, 6);
    ts.zoom(0.25, anchorX);
    expect(ts.xToTime(anchorX)).toBeCloseTo(before, 6);
  });

  it('clamps zoom and ignores bad factors', () => {
    const ts = make();
    ts.zoom(1e9);
    expect(ts.barSpacing).toBe(ts.maxBarSpacing);
    ts.zoom(1e-9);
    expect(ts.barSpacing).toBe(ts.minBarSpacing);
    const s = ts.state();
    ts.zoom(NaN);
    ts.zoom(-1);
    ts.zoom(0);
    expect(ts.state()).toEqual(s);
  });

  it('keeps the right-edge time on a timeframe switch', () => {
    const ts = make();
    const rightTime = ts.xToTime(ts.width);
    ts.setInterval(5 * M);
    expect(ts.xToTime(ts.width)).toBeCloseTo(rightTime, 6);
    expect(ts.barSpacing).toBe(10);
  });

  it('resize keeps the right edge (live edge stays in view)', () => {
    const ts = make();
    ts.setWidth(300);
    expect(ts.timeToX(100 * M)).toBe(300);
  });

  it('fit puts all bars on screen', () => {
    const ts = make();
    ts.fit(0, 49 * M); // 50 bars into 500px
    expect(ts.barSpacing).toBe(10);
    const v = ts.visibleTimes();
    expect(v.from).toBeLessThanOrEqual(-0.5 * M);
    expect(v.to).toBeGreaterThanOrEqual(49.5 * M);
  });

  it('constrain stops the user scrolling away from the data', () => {
    const ts = make();
    ts.pan(1e6); // far into the past
    ts.constrain(0, 100 * M, 5);
    expect(ts.rightSlot).toBe(5); // 5 bars of data still visible on the left side
    ts.pan(-1e7); // far into the future
    ts.constrain(0, 100 * M, 5);
    expect(ts.visibleSlots().from).toBe(95);
  });

  it('constrain leaves the view alone before the chart has a width', () => {
    // Found while switching the app over: it sets "latest bars + 8 empty slots" before first layout.
    const ts = new TimeScale(M);
    ts.restore({ intervalMs: M, width: 0, barSpacing: 6, rightSlot: 108 });
    ts.constrain(0, 100 * M, 5);
    expect(ts.rightSlot).toBe(108);
  });

  it('state() and restore() round-trip', () => {
    const ts = make();
    ts.zoom(1.7, 123);
    const other = new TimeScale(M);
    other.restore(ts.state());
    expect(other.state()).toEqual(ts.state());
  });

  it('rejects a bad interval', () => {
    expect(() => new TimeScale(0)).toThrow(RangeError);
    expect(() => new TimeScale(NaN)).toThrow(RangeError);
  });
});

describe('PriceScale', () => {
  const make = () => {
    const ps = new PriceScale({ marginTop: 0.1, marginBottom: 0.1 });
    ps.setHeight(100);
    ps.setRange(0, 80);
    return ps;
  };

  it('maps price <-> y with margins (y grows downward)', () => {
    const ps = make();
    expect(ps.priceToY(80)).toBe(10); // max sits at the top margin
    expect(ps.priceToY(0)).toBe(90); // min at the bottom margin
    expect(ps.priceToY(40)).toBe(50);
    for (const y of [0, 7, 50, 100]) expect(ps.priceToY(ps.yToPrice(y))).toBeCloseTo(y, 9);
  });

  it('widens a flat range instead of dividing by zero', () => {
    const ps = make();
    ps.setRange(100, 100);
    expect(ps.max).toBeGreaterThan(ps.min);
    expect(Number.isFinite(ps.priceToY(100))).toBe(true);
    expect(ps.priceToY(100)).toBeCloseTo(50, 9);
    ps.setRange(0, 0);
    expect(ps.max - ps.min).toBe(2);
  });

  it('swaps reversed bounds and ignores non-finite input', () => {
    const ps = make();
    ps.setRange(10, 5);
    expect([ps.min, ps.max]).toEqual([5, 10]);
    ps.setRange(NaN, 1);
    expect([ps.min, ps.max]).toEqual([5, 10]);
  });

  it('autoscale(null) keeps the current range', () => {
    const ps = make();
    ps.autoscale(null);
    expect([ps.min, ps.max]).toEqual([0, 80]);
    ps.autoscale({ min: 2, max: 3 });
    expect([ps.min, ps.max]).toEqual([2, 3]);
  });

  it('ticks cover the visible range (including margins) and stay inside it', () => {
    const ps = make();
    const t = ps.ticks(20);
    const low = ps.yToPrice(100);
    const high = ps.yToPrice(0);
    expect(t.values.length).toBeGreaterThan(1);
    for (const v of t.values) {
      expect(v).toBeGreaterThanOrEqual(low);
      expect(v).toBeLessThanOrEqual(high);
    }
  });
});

describe('price ticks', () => {
  it('picks human steps', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(1.3)).toBe(2);
    expect(niceStep(2.2)).toBe(2.5);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(130)).toBe(200);
    expect(niceStep(0.0003)).toBeCloseTo(0.0005, 12);
  });

  it('knows how many decimals a step needs', () => {
    expect(decimalsFor(100)).toBe(0);
    expect(decimalsFor(2.5)).toBe(1);
    expect(decimalsFor(0.05)).toBe(2);
    expect(decimalsFor(0.0025)).toBe(4);
  });

  it('produces clean values with no float noise', () => {
    const t = priceTicks(1.0712, 1.0841, 300, 30);
    expect(t.values.length).toBeGreaterThan(2);
    for (const v of t.values) expect(String(v).length).toBeLessThan(8); // no 1.0750000000000002
    for (let i = 1; i < t.values.length; i++) expect(t.values[i] - t.values[i - 1]).toBeCloseTo(t.step, 10);
  });

  it('respects the minimum pixel gap', () => {
    const t = priceTicks(0, 1000, 300, 30);
    expect(t.values.length).toBeLessThanOrEqual(11);
  });

  it('returns nothing for an empty or inverted range', () => {
    expect(priceTicks(5, 5, 100).values).toEqual([]);
    expect(priceTicks(1, 2, 0).values).toEqual([]);
  });
});
