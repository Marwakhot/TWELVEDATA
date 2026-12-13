import { describe, expect, it } from 'vitest';
import { formatDateTime, timeTicks } from '../src/core/scale/timeTicks';

const M = 60_000;
const H = 60 * M;
const D = 24 * H;
const T0 = Date.UTC(2026, 11, 13, 9, 7); // 13 Dec 2026 09:07 UTC

describe('timeTicks', () => {
  it('lands on round wall-clock times, at least minLabelPx apart', () => {
    // 1-minute bars at 8px each => 8px per minute; 80px => at least 10 minutes per label
    const ticks = timeTicks(T0, T0 + 3 * H, 8 / M, { minLabelPx: 80, intervalMs: M });
    expect(ticks.length).toBeGreaterThan(5);
    for (const t of ticks) {
      expect(t.t % (10 * M)).toBe(0);
      expect(t.t).toBeGreaterThanOrEqual(T0);
      expect(t.t).toBeLessThanOrEqual(T0 + 3 * H);
    }
    expect(ticks[0].label).toBe('09:10');
    for (let i = 1; i < ticks.length; i++) expect((ticks[i].t - ticks[i - 1].t) * (8 / M)).toBeGreaterThanOrEqual(80);
  });

  it('labels midnight with the date, month starts with the month, Jan 1 with the year', () => {
    const day = timeTicks(Date.UTC(2026, 11, 12, 20), Date.UTC(2026, 11, 13, 4), 100 / (6 * H), { minLabelPx: 80 });
    const midnight = day.find((t) => t.t === Date.UTC(2026, 11, 13));
    expect(midnight).toMatchObject({ kind: 'day', label: '13 Dec' });

    const months = timeTicks(Date.UTC(2025, 9, 15), Date.UTC(2026, 3, 15), 100 / (30 * D), { minLabelPx: 80 });
    expect(months.map((t) => t.label)).toEqual(['Nov', 'Dec', '2026', 'Feb', 'Mar', 'Apr']);
    expect(months.find((t) => t.label === '2026')!.kind).toBe('year');
  });

  it('aligns to local time when given a timezone offset', () => {
    const tz = 4 * H; // UTC+4 (Dubai)
    const ticks = timeTicks(Date.UTC(2026, 11, 12, 18), Date.UTC(2026, 11, 13, 2), 100 / (6 * H), { minLabelPx: 80, tzOffsetMs: tz });
    const localMidnight = Date.UTC(2026, 11, 13) - tz; // 20:00 UTC
    expect(ticks.find((t) => t.t === localMidnight)).toMatchObject({ kind: 'day', label: '13 Dec' });
  });

  it('never ticks finer than one bar', () => {
    const ticks = timeTicks(T0, T0 + 2 * D, 1, { minLabelPx: 10, intervalMs: H });
    for (let i = 1; i < ticks.length; i++) expect(ticks[i].t - ticks[i - 1].t).toBeGreaterThanOrEqual(H);
  });

  it('handles very long ranges with multi-year steps and stays bounded', () => {
    const ticks = timeTicks(Date.UTC(1990, 0, 1), Date.UTC(2026, 0, 1), 1000 / (36 * 365 * D), { minLabelPx: 80 });
    expect(ticks.length).toBeGreaterThan(2);
    expect(ticks.length).toBeLessThan(20);
    expect(ticks.every((t) => t.kind === 'year')).toBe(true);
  });

  it('returns nothing for an empty range', () => {
    expect(timeTicks(5, 5, 1)).toEqual([]);
    expect(timeTicks(0, 10, 0)).toEqual([]);
  });

  it('formats a full timestamp', () => {
    expect(formatDateTime(T0)).toBe('13 Dec 2026 09:07');
    expect(formatDateTime(T0, 4 * H)).toBe('13 Dec 2026 13:07');
    expect(formatDateTime(T0, 0, false)).toBe('13 Dec 2026');
  });
});
