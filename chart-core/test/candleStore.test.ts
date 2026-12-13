import { describe, expect, it } from 'vitest';
import { CandleStore } from '../src/core/data/CandleStore';
import { isValidBar } from '../src/core/data/validate';
import type { Bar } from '../src/core/types';

const M = 60_000;
const bar = (t: number, c = 100, extra: Partial<Bar> = {}): Bar => ({ t, o: c, h: c + 1, l: c - 1, c, ...extra });

describe('isValidBar', () => {
  it('accepts a normal bar and rejects broken ones', () => {
    expect(isValidBar(bar(0))).toBe(true);
    expect(isValidBar({ t: 0, o: 1, h: 1, l: 1, c: 1 })).toBe(true); // flat bar is fine
    expect(isValidBar({ ...bar(0), c: NaN })).toBe(false);
    expect(isValidBar({ ...bar(0), t: Infinity })).toBe(false);
    expect(isValidBar({ ...bar(0), t: -1 })).toBe(false);
    expect(isValidBar({ t: 0, o: 1, h: 0, l: 2, c: 1 })).toBe(false); // high < low
    expect(isValidBar({ t: 0, o: 5, h: 4, l: 1, c: 2 })).toBe(false); // open above high
    expect(isValidBar({ t: 0, o: 2, h: 4, l: 3, c: 3 })).toBe(false); // open below low
    expect(isValidBar({ ...bar(0), v: -1 })).toBe(false);
    expect(isValidBar(null)).toBe(false);
  });
});

describe('CandleStore.setHistory', () => {
  it('sorts, drops invalid rows, and keeps the last of duplicate times', () => {
    const s = new CandleStore();
    const r = s.setHistory([bar(2 * M, 3), bar(0, 1), { ...bar(M), c: NaN }, bar(M, 2), bar(M, 22)]);
    expect(r).toEqual({ accepted: 3, rejected: 1, duplicates: 1 });
    expect(s.toArray().map((b) => [b.t, b.c])).toEqual([[0, 1], [M, 22], [2 * M, 3]]);
  });

  it('keeps private copies, so mutating the input later changes nothing', () => {
    const input = [bar(0, 1)] as Array<{ -readonly [K in keyof Bar]: Bar[K] } & { secret?: string }>;
    input[0].secret = 'not kept';
    const s = new CandleStore();
    s.setHistory(input);
    input[0].c = 999;
    expect(s.at(0)!.c).toBe(1);
    expect('secret' in s.at(0)!).toBe(false);
  });

  it('bumps version', () => {
    const s = new CandleStore();
    const v = s.version;
    s.setHistory([bar(0)]);
    expect(s.version).toBe(v + 1);
  });
});

describe('CandleStore.upsert', () => {
  const seeded = () => {
    const s = new CandleStore();
    s.setHistory([bar(0, 1), bar(M, 2), bar(3 * M, 4)]); // note: 2*M is missing
    return s;
  };

  it('appends a newer bar', () => {
    const s = seeded();
    expect(s.upsert(bar(4 * M, 5))).toBe('appended');
    expect(s.last()!.t).toBe(4 * M);
  });

  it('updates the live (last) bar', () => {
    const s = seeded();
    expect(s.upsert(bar(3 * M, 4.5))).toBe('updated');
    expect(s.last()!.c).toBe(4.5);
    expect(s.length).toBe(3);
  });

  it('reports an identical bar as a duplicate and does not bump version', () => {
    const s = seeded();
    const v = s.version;
    expect(s.upsert(bar(3 * M, 4))).toBe('duplicate');
    expect(s.upsert(bar(0, 1))).toBe('duplicate'); // older duplicate too
    expect(s.version).toBe(v);
  });

  it('inserts an out-of-order bar into the gap, keeping order', () => {
    const s = seeded();
    expect(s.upsert(bar(2 * M, 3))).toBe('inserted');
    expect(s.toArray().map((b) => b.t)).toEqual([0, M, 2 * M, 3 * M]);
  });

  it('updates an older existing bar', () => {
    const s = seeded();
    expect(s.upsert(bar(M, 2.5))).toBe('updated');
    expect(s.at(1)!.c).toBe(2.5);
  });

  it('rejects invalid bars without changing anything', () => {
    const s = seeded();
    const v = s.version;
    expect(s.upsert({ t: 5 * M, o: 1, h: 0, l: 2, c: 1 })).toBe('rejected');
    expect(s.length).toBe(3);
    expect(s.version).toBe(v);
  });

  it('merge reports each outcome', () => {
    const s = seeded();
    const r = s.merge([bar(3 * M, 4), bar(3 * M, 4.2), bar(2 * M, 3), bar(4 * M, 5), { ...bar(9 * M), h: NaN }]);
    expect(r).toEqual({ appended: 1, updated: 1, inserted: 1, duplicate: 1, rejected: 1 });
  });
});

describe('CandleStore lookups', () => {
  const s = new CandleStore();
  s.setHistory([0, 1, 2, 4, 5].map((i) => bar(i * M, 10 + i)));

  it('binary searches', () => {
    expect(s.indexOf(4 * M)).toBe(3);
    expect(s.indexOf(3 * M)).toBe(-1);
    expect(s.lowerBound(3 * M)).toBe(3);
    expect(s.upperBound(4 * M)).toBe(4);
    expect(s.lowerBound(-1)).toBe(0);
    expect(s.upperBound(99 * M)).toBe(5);
  });

  it('range is inclusive of both ends', () => {
    expect(s.range(M, 4 * M)).toEqual({ start: 1, end: 4 });
    expect(s.range(4.5 * M, 4.9 * M)).toEqual({ start: 4, end: 4 }); // nothing inside
    expect(s.range(5 * M, M)).toEqual({ start: 0, end: 0 });
  });

  it('extent covers lows and highs of the range only', () => {
    expect(s.extent(1, 3)).toEqual({ min: 10, max: 13 });
    expect(s.extent(2, 2)).toBeNull();
    expect(s.extent(-5, 99)).toEqual({ min: 9, max: 16 });
  });
});
