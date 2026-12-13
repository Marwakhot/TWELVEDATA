import { describe, expect, it } from 'vitest';
import { ChartModel } from '../src/core/ChartModel';
import { CandleStore } from '../src/core/data/CandleStore';
import { LiveSync, findGaps, isOlderSnapshot } from '../src/core/live/LiveSync';
import type { Bar } from '../src/core/types';

const M = 60_000;
const b = (i: number, c: number, h = c + 1, l = c - 1, v: number | null = null): Bar => ({ t: i * M, o: c, h, l, c, v });

function setup(n = 10) {
  const store = new CandleStore();
  store.setHistory(Array.from({ length: n }, (_, i) => b(i, 100)));
  return { store, live: new LiveSync(store) };
}

describe('isOlderSnapshot', () => {
  const cur = b(5, 100, 103, 97, 50);
  it('a lower high, higher low or smaller volume means older', () => {
    expect(isOlderSnapshot(b(5, 100, 102, 97, 50), cur)).toBe(true);
    expect(isOlderSnapshot(b(5, 100, 103, 98, 50), cur)).toBe(true);
    expect(isOlderSnapshot(b(5, 100, 103, 97, 40), cur)).toBe(true);
  });
  it('same range with a new close is NOT provably older (newest arrival wins)', () => {
    expect(isOlderSnapshot(b(5, 101, 103, 97, 50), cur)).toBe(false);
    expect(isOlderSnapshot(b(5, 101, 104, 97, 60), cur)).toBe(false);
  });
  it('unknown volume is not used as evidence', () => {
    expect(isOlderSnapshot(b(5, 100, 103, 97, null), cur)).toBe(false);
  });
});

describe('LiveSync: one bar at a time', () => {
  it('appends, updates, ignores duplicates', () => {
    const { live } = setup();
    expect(live.apply(b(10, 100), M).result).toBe('appended');
    expect(live.apply(b(10, 101, 102, 99), M).result).toBe('updated'); // high up, low unchanged
    expect(live.apply(b(10, 101, 102, 99), M).result).toBe('duplicate');
  });

  it('drops an out-of-order (older) snapshot of the live bar', () => {
    const { live, store } = setup();
    live.apply(b(10, 100, 101, 99), M);
    live.apply(b(10, 102, 103, 99), M); // newer: high went up
    expect(live.apply(b(10, 100.5, 101.5, 99), M).result).toBe('stale'); // older one arrives late
    expect(store.last()!.c).toBe(102);
  });

  it('with sequence numbers: per bar, an old seq is stale even if values look newer', () => {
    const { live, store } = setup();
    expect(live.apply(b(10, 100), M, 5).result).toBe('appended');
    expect(live.apply(b(10, 101, 105), M, 4).result).toBe('stale');
    expect(live.apply(b(10, 99, 105, 90), M, 6).result).toBe('updated');
    expect(store.last()!.c).toBe(99);
    // a different bar has its own sequence
    expect(live.apply(b(11, 100), M, 1).result).toBe('appended');
  });

  it('fills a hole with a late bar (inserted)', () => {
    const store = new CandleStore();
    store.setHistory([b(0, 1), b(2, 1)]);
    const live = new LiveSync(store);
    expect(live.apply(b(1, 1), M).result).toBe('inserted');
    expect(store.toArray().map((x) => x.t)).toEqual([0, M, 2 * M]);
  });

  it('rejects garbage without touching the data', () => {
    const { live, store } = setup();
    const v = store.version;
    for (const bad of [{ ...b(10, 1), c: NaN }, { t: 11 * M, o: 1, h: 0, l: 2, c: 1 }, null, { t: 'x' }] as unknown as Bar[]) {
      expect(live.apply(bad, M).result).toBe('rejected');
    }
    expect(store.version).toBe(v);
    expect(live.stats.rejected).toBe(4);
  });

  it('reports missing intervals when a bar arrives after a jump', () => {
    const { live } = setup();
    const out = live.apply(b(15, 100), M); // last was 9: 10..14 missing
    expect(out.result).toBe('appended');
    expect(out.gap).toEqual({ from: 10 * M, to: 14 * M, bars: 5 });
    expect(live.stats.gaps).toBe(1);
  });

  it('counts every outcome', () => {
    const { live } = setup();
    live.apply(b(10, 100), M);
    live.apply(b(10, 100), M);
    live.apply(b(10, 101, 102, 99), M);
    expect(live.stats).toMatchObject({ appended: 1, duplicate: 1, updated: 1 });
  });
});

describe('LiveSync: reconnect', () => {
  it('holds live updates during a resync, merges the backfill, then replays them', () => {
    const { live, store } = setup(10); // bars 0..9
    live.beginResync();
    // while we fetch the backfill, the stream is already sending bar 13
    expect(live.apply(b(13, 105, 106, 104), M).result).toBe('buffered');
    expect(live.apply(b(13, 106, 107, 104), M).result).toBe('buffered');
    expect(store.last()!.t).toBe(9 * M); // nothing written yet

    // backfill: what the server had for 10..13 when we asked (its bar 13 is an older snapshot)
    const r = live.endResync([b(10, 101), b(11, 102), b(12, 103), b(13, 104, 105, 104)], M);
    expect(r.merged.appended).toBe(4);
    expect(r.replayed).toBe(2);
    expect(store.last()).toMatchObject({ t: 13 * M, c: 106 }); // the newest live value won
    expect(store.length).toBe(14);
    expect(live.resyncing).toBe(false);
  });

  it('a held update OLDER than the backfill is dropped as stale', () => {
    const { live, store } = setup(10);
    live.beginResync();
    live.apply(b(10, 100, 101, 99), M); // early tick of bar 10
    live.endResync([b(10, 103, 105, 98)], M); // backfill already has a fuller bar 10
    expect(store.last()!.c).toBe(103);
    expect(live.stats.stale).toBe(1);
  });

  it('reports gaps that the backfill could not fill', () => {
    const { live } = setup(10);
    live.beginResync();
    const r = live.endResync([b(12, 100)], M); // server has nothing for 10, 11
    expect(r.gaps).toEqual([{ from: 10 * M, to: 11 * M, bars: 2 }]);
  });

  it('setHistory during a resync keeps the newer held updates (same timeframe)', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory(Array.from({ length: 10 }, (_, i) => b(i, 100)));
    m.beginResync();
    m.update(b(12, 107, 108, 106));
    m.setHistory(Array.from({ length: 12 }, (_, i) => b(i, 100))); // full reload: 0..11
    expect(m.store.last()).toMatchObject({ t: 12 * M, c: 107 });
    expect(m.live.resyncing).toBe(false);
  });

  it('a timeframe switch during a resync drops held bars of the old timeframe', () => {
    const m = new ChartModel({ intervalMs: M });
    m.setHistory(Array.from({ length: 10 }, (_, i) => b(i, 100)));
    m.beginResync();
    m.update(b(12, 107));
    m.setHistory([b(0, 100, 101, 99)].map((x) => ({ ...x, t: 0 })), 5 * M);
    expect(m.store.length).toBe(1);
  });

  it('the view follows live through a resync', () => {
    const m = new ChartModel({ intervalMs: M, rightOffsetBars: 5 });
    m.setHistory(Array.from({ length: 50 }, (_, i) => b(i, 100)));
    m.frame(800, 400, (s) => s.length * 7);
    m.beginResync();
    m.update(b(53, 100));
    m.endResync([b(50, 100), b(51, 100), b(52, 100)]);
    expect(m.time.rightSlot).toBe(53 + 5);
  });
});

describe('findGaps', () => {
  it('lists runs of missing bars in a range', () => {
    const store = new CandleStore();
    store.setHistory([0, 1, 4, 5, 9].map((i) => b(i, 1)));
    expect(findGaps(store, M, 0, 9 * M)).toEqual([
      { from: 2 * M, to: 3 * M, bars: 2 },
      { from: 6 * M, to: 8 * M, bars: 3 },
    ]);
    expect(findGaps(store, M, 4 * M, 5 * M)).toEqual([]);
  });
});
