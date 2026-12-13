import { describe, expect, it } from 'vitest';
import { ChartModel } from '../src/core/ChartModel';
import type { Bar } from '../src/core/types';

const M = 60_000;
const measure = (s: string) => s.length * 7;
const bar = (i: number, c = 100, step = M): Bar => ({ t: i * step, o: c, h: c + 1, l: c - 1, c });
const history = (n: number, step = M) => Array.from({ length: n }, (_, i) => bar(i, 100 + (i % 7), step));

/** A model with 300 bars, laid out at 800x400 like a real chart. */
function setup() {
  const m = new ChartModel({ intervalMs: M, barSpacing: 10, rightOffsetBars: 5 });
  m.setHistory(history(300));
  m.frame(800, 400, measure);
  return m;
}

describe('ChartModel: live following', () => {
  it('first load lands on the live edge with the right offset', () => {
    const m = setup();
    expect(m.isAtLiveEdge()).toBe(true);
    expect(m.time.rightSlot).toBe(299 + 5);
  });

  it('follows new bars while the user is at the live edge', () => {
    const m = setup();
    expect(m.update(bar(300)).result).toBe('appended');
    expect(m.time.rightSlot).toBe(300 + 5);
    expect(m.isAtLiveEdge()).toBe(true);
  });

  it('does NOT move the view when the user is reading history', () => {
    const m = setup();
    m.pan(3000); // 300 bars back
    const before = m.time.rightSlot;
    expect(m.isAtLiveEdge()).toBe(false);
    m.update(bar(300));
    expect(m.time.rightSlot).toBe(before);
  });

  it('updating the live bar does not move the view', () => {
    const m = setup();
    const before = m.time.rightSlot;
    expect(m.update({ t: 299 * M, o: 105, h: 106.5, l: 104, c: 106.2 }).result).toBe('updated');
    expect(m.time.rightSlot).toBe(before);
  });

  it('jumps across a gap when following', () => {
    const m = setup();
    m.update(bar(310)); // 10 slots later (missing 300..309)
    expect(m.time.rightSlot).toBe(310 + 5);
  });

  it('merge appends follow too', () => {
    const m = setup();
    const r = m.merge([bar(299), bar(300), bar(301)]);
    expect(r.appended).toBe(2);
    expect(m.time.rightSlot).toBe(301 + 5);
  });
});

describe('ChartModel: timeframe switch', () => {
  it('stays live when it was live', () => {
    const m = setup();
    m.setHistory(history(100, 5 * M), 5 * M);
    expect(m.intervalMs).toBe(5 * M);
    expect(m.time.rightSlot).toBe(99 + 5);
    expect(m.isAtLiveEdge()).toBe(true);
  });

  it('keeps the same moment on screen when browsing history', () => {
    const m = setup();
    m.pan(2000); // 200 bars back
    const rightTime = m.time.slotToTime(m.time.rightSlot);
    m.setHistory(history(100, 5 * M), 5 * M);
    expect(m.time.slotToTime(m.time.rightSlot)).toBeCloseTo(rightTime, 6);
  });
});

describe('ChartModel: view limits', () => {
  it('cannot be panned away from the data', () => {
    const m = setup();
    m.pan(1e7);
    expect(m.time.rightSlot).toBeGreaterThanOrEqual(3);
    m.pan(-1e8);
    expect(m.time.visibleSlots().from).toBeLessThanOrEqual(299);
  });

  it('zoom with no anchor keeps the newest bar in place when live', () => {
    const m = setup();
    const x = m.time.timeToX(299 * M);
    m.zoom(2);
    expect(m.time.timeToX(299 * M)).toBeCloseTo(x, 6);
    m.zoom(0.3);
    expect(m.time.timeToX(299 * M)).toBeCloseTo(x, 6);
  });

  it('resetView restores the default zoom and goes live', () => {
    const m = setup();
    m.zoom(3, 100);
    m.pan(5000);
    m.resetView();
    expect(m.time.barSpacing).toBe(10);
    expect(m.isAtLiveEdge()).toBe(true);
  });

  it('fitContent shows every bar', () => {
    const m = setup();
    m.fitContent();
    const v = m.time.visibleSlots();
    expect(v.from).toBeLessThanOrEqual(0);
    expect(v.to).toBeGreaterThanOrEqual(299);
  });

  it('view state round-trips', () => {
    const m = setup();
    m.zoom(1.5, 200);
    m.pan(300);
    const s = m.viewState();
    const other = setup();
    other.setViewState(s);
    expect(other.viewState()).toEqual(s);
  });
});

describe('ChartModel: crosshair', () => {
  it('snaps to the bar under the pointer and reads the price at the pointer', () => {
    const m = setup();
    const plotW = m.time.width;
    const x = plotW - 5 * 10 - 3; // 3px left of the newest bar's centre
    m.setPointer(x, 200);
    const ch = m.crosshair()!;
    expect(ch.time).toBe(299 * M);
    expect(ch.x).toBeCloseTo(m.time.timeToX(299 * M), 9);
    expect(ch.bar?.t).toBe(299 * M);
    expect(ch.price).toBeCloseTo(m.price.yToPrice(200), 9);
  });

  it('reports no bar over a gap or past the newest bar', () => {
    const m = setup();
    m.setPointer(m.time.width - 10, 100); // in the empty right offset
    expect(m.crosshair()!.bar).toBeUndefined();
  });

  it('is null off the plot (over the axes) and after clearPointer', () => {
    const m = setup();
    m.setPointer(m.time.width + 5, 100); // on the price axis
    expect(m.crosshair()).toBeNull();
    m.setPointer(10, 395); // on the time axis
    expect(m.crosshair()).toBeNull();
    m.setPointer(10, 10);
    expect(m.crosshair()).not.toBeNull();
    m.clearPointer();
    expect(m.crosshair()).toBeNull();
  });
});

describe('ChartModel: scroll limit keeps the chart readable', () => {
  it('a hard fling into the past still leaves 20% of the plot filled with bars', () => {
    const m = setup(); // 800px wide plot minus axis, 10px bars
    m.pan(1e7);
    const v = m.time.visibleSlots();
    const visibleData = Math.min(299, v.to) - Math.max(0, v.from);
    expect(visibleData).toBeGreaterThanOrEqual(Math.floor(m.time.visibleBarCount() * 0.2) - 1e-9);
  });
});
