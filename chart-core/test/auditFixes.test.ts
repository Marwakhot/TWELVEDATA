// Regression tests for the issues found in the audit (bar grid origin, misaligned bars,
// memory limit, authoritative updates, volume carry-over, resync buffer overflow).
import { describe, expect, it } from 'vitest';
import { ChartModel } from '../src/core/ChartModel.js';
import { LiveSync } from '../src/core/live/LiveSync.js';
import { CandleStore } from '../src/core/data/CandleStore.js';
import { TimeScale } from '../src/core/scale/TimeScale.js';
import type { Bar } from '../src/core/types.js';

const M = 60_000;
const H4 = 4 * 3_600_000;
const W = 604_800_000;
const measure = (s: string) => s.length * 7;
const bar = (t: number, c = 100, extra: Partial<Bar> = {}): Bar => ({ t, o: c, h: c + 1, l: c - 1, c, ...extra });

function hoverHits(m: ChartModel, bars: Bar[]): number {
  let hits = 0;
  for (const b of bars) {
    m.setPointer(m.time.timeToX(b.t), 100);
    if (m.crosshair()?.bar?.t === b.t) hits++;
  }
  return hits;
}

describe('A1: the slot grid starts where the real bars start', () => {
  it('weekly bars that open on Mondays can be hovered', () => {
    const monday = Date.UTC(2026, 10, 16); // a Monday; 1970-01-01 was a Thursday
    const bars = Array.from({ length: 30 }, (_, i) => bar(monday - (29 - i) * W, 100 + i));
    const m = new ChartModel({ intervalMs: W });
    m.setHistory(bars);
    m.frame(800, 400, measure);
    expect(m.time.originMs).toBe(((monday % W) + W) % W);
    expect(hoverHits(m, bars.slice(-20))).toBe(20);
  });

  it('stock 4h bars that open at 14:30 UTC can be hovered', () => {
    const base = Date.UTC(2026, 11, 10, 14, 30);
    const bars = Array.from({ length: 30 }, (_, i) => bar(base + i * H4));
    const m = new ChartModel({ intervalMs: H4 });
    m.setHistory(bars);
    m.frame(800, 400, measure);
    expect(hoverHits(m, bars.slice(-20))).toBe(20);
  });

  it('epoch-aligned data keeps origin 0 (no change for crypto/FX minute bars)', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory(Array.from({ length: 10 }, (_, i) => bar(Date.UTC(2026, 0, 1) + i * M)));
    expect(m.time.originMs).toBe(0);
  });

  it('aligning keeps the moment at the right edge in place', () => {
    const ts = new TimeScale(W);
    ts.setWidth(800);
    ts.scrollToTime(Date.UTC(2026, 10, 16));
    const before = ts.slotToTime(ts.rightSlot);
    ts.alignTo(Date.UTC(2026, 10, 16));
    expect(ts.slotToTime(ts.rightSlot)).toBeCloseTo(before, 0);
  });

  it('restoring a saved state without originMs keeps the current grid', () => {
    const ts = new TimeScale(W);
    ts.alignTo(Date.UTC(2026, 10, 16));
    const origin = ts.originMs;
    ts.restore({ intervalMs: W, width: 100, barSpacing: 8, rightSlot: 5 });
    expect(ts.originMs).toBe(origin);
  });
});

describe('A2: bars that are not on the bar grid are refused', () => {
  it('a late 1m bar after switching to 5m is "misaligned", not appended', () => {
    const t0 = Date.UTC(2026, 11, 13, 12, 0);
    const m = new ChartModel({ intervalMs: M });
    m.setHistory(Array.from({ length: 100 }, (_, i) => bar(t0 + i * M)));
    m.setHistory(Array.from({ length: 20 }, (_, i) => bar(t0 + i * 5 * M)), 5 * M);
    expect(m.update(bar(t0 + 99 * M)).result).toBe('misaligned');
    expect(m.store.length).toBe(20);
    expect(m.live.stats.misaligned).toBe(1);
  });

  it('a mid-interval time is "misaligned"; an on-grid one is appended', () => {
    const t0 = Date.UTC(2026, 11, 13, 12, 0);
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([bar(t0)]);
    expect(m.update(bar(t0 + M + 30_000)).result).toBe('misaligned');
    expect(m.update(bar(t0 + M)).result).toBe('appended');
  });

  it('the first live bar into an empty chart sets the grid', () => {
    const t = Date.UTC(2026, 10, 16); // Monday
    const m = new ChartModel({ intervalMs: W });
    expect(m.update(bar(t)).result).toBe('appended');
    expect(m.update(bar(t + W)).result).toBe('appended');
    expect(m.update(bar(t + W + 86_400_000)).result).toBe('misaligned');
  });
});

describe('A3: memory stays bounded', () => {
  it('drops the oldest bars beyond maxBars while following live', () => {
    const m = new ChartModel({ intervalMs: 1000, maxBars: 1000 });
    m.frame(800, 400, measure);
    for (let i = 0; i < 5000; i++) m.update(bar(i * 1000));
    expect(m.store.length).toBe(1000);
    expect(m.store.last()!.t).toBe(4999 * 1000);
    expect(m.live.stats.trimmed).toBe(4000);
  });

  it('keeps history the user is reading (not at the live edge)', () => {
    const m = new ChartModel({ intervalMs: 1000, maxBars: 100 });
    m.setHistory(Array.from({ length: 100 }, (_, i) => bar(i * 1000)));
    m.frame(800, 400, measure);
    m.pan(2000); // look back into history
    m.frame(800, 400, measure);
    expect(m.isAtLiveEdge()).toBe(false);
    for (let i = 100; i < 150; i++) m.update(bar(i * 1000));
    expect(m.store.length).toBe(150);
    expect(m.store.first()!.t).toBe(0);
  });

  it('defaults to 50,000 bars', () => {
    expect(new ChartModel({ intervalMs: M }).maxBars).toBe(50_000);
  });
});

describe('A4: the server\'s official bar always wins', () => {
  it('a correction that lowers the high is stale normally, applied when authoritative', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([{ t: 0, o: 10, h: 12, l: 9, c: 11 }]);
    m.update({ t: 0, o: 10, h: 15, l: 9, c: 14 }); // bad spike
    expect(m.update({ t: 0, o: 10, h: 12.5, l: 9, c: 12 }).result).toBe('stale');
    expect(m.update({ t: 0, o: 10, h: 12.5, l: 9, c: 12 }, { authoritative: true }).result).toBe('updated');
    expect(m.store.last()!.h).toBe(12.5);
  });

  it('authoritative bars still detect gaps and duplicates', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([bar(0)]);
    const out = m.update(bar(4 * M), { authoritative: true });
    expect(out.result).toBe('appended');
    expect(out.gap).toEqual({ from: M, to: 3 * M, bars: 3 });
    expect(m.update(bar(4 * M), { authoritative: true }).result).toBe('duplicate');
  });

  it('authoritative bars held during a resync stay authoritative', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([{ t: 0, o: 10, h: 15, l: 9, c: 14 }]);
    m.beginResync();
    m.update({ t: 0, o: 10, h: 12, l: 9, c: 11 }, { authoritative: true });
    m.endResync([]);
    expect(m.store.last()!.h).toBe(12);
  });

  it('a plain number is still read as seq (old call style)', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([bar(0)]);
    expect(m.update(bar(0, 101), 5).result).toBe('updated');
    expect(m.update(bar(0, 102), 4).result).toBe('stale');
  });
});

describe('A10: small live-data fixes', () => {
  it('an update without volume keeps the known volume', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory([{ t: 0, o: 10, h: 12, l: 9, c: 11, v: 500 }]);
    expect(m.update({ t: 0, o: 10, h: 12, l: 9, c: 11.5, v: null }).result).toBe('updated');
    expect(m.store.last()!.v).toBe(500);
    expect(m.update({ t: 0, o: 10, h: 12, l: 9, c: 11.6, v: 10 }).result).toBe('stale');
  });

  it('updates dropped from a full resync buffer are counted', () => {
    const store = new CandleStore();
    const live = new LiveSync(store);
    live.beginResync();
    for (let i = 0; i < LiveSync.MAX_BUFFER + 5; i++) live.apply(bar(i * M), M);
    expect(live.stats.dropped).toBe(5);
    expect(live.stats.buffered).toBe(LiveSync.MAX_BUFFER + 5);
  });
});
