import type { Bar } from '../types.js';

/**
 * A bar is valid when every number is finite and the OHLC values are self-consistent.
 * We reject instead of "repairing": a bar with high < close is corrupt, and silently
 * stretching it would draw a candle that never happened.
 */
export function isValidBar(b: Bar | null | undefined): b is Bar {
  if (!b || typeof b !== 'object') return false;
  const { t, o, h, l, c } = b;
  if (!Number.isFinite(t) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) {
    return false;
  }
  if (t < 0) return false;
  if (h < l) return false;
  if (h < Math.max(o, c) || l > Math.min(o, c)) return false;
  if (b.v != null && (!Number.isFinite(b.v) || b.v < 0)) return false;
  return true;
}

/**
 * Copy only the fields the chart uses. The store never keeps the caller's objects,
 * so later mutation by the host app cannot change what is drawn, and extra fields
 * (ids, symbols, raw payloads) are not retained.
 */
export function copyBar(b: Bar): Bar {
  return { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? null };
}

export function sameBar(a: Bar, b: Bar): boolean {
  return a.t === b.t && a.o === b.o && a.h === b.h && a.l === b.l && a.c === b.c && (a.v ?? null) === (b.v ?? null);
}
