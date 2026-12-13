// Plain data shapes shared by every layer. No DOM, no classes: these map 1:1 to Dart records/classes.

/** One OHLC bar. `t` is the bar's open time in ms since the Unix epoch (UTC). */
export interface Bar {
  readonly t: number;
  readonly o: number;
  readonly h: number;
  readonly l: number;
  readonly c: number;
  /** Volume if known. null/undefined means unknown, not zero. */
  readonly v?: number | null;
}

/** A closed numeric interval [from, to]. */
export interface Range {
  from: number;
  to: number;
}

export interface PriceExtent {
  min: number;
  max: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What a single write to the store did. Returned to the caller so the live-update
 * layer (and tests) can see exactly how each event was treated.
 * - appended: a new bar after the last one
 * - updated:  an existing bar (same `t`) changed
 * - inserted: a new bar that belongs before the last one (out-of-order / backfill)
 * - duplicate: identical to what we already had; nothing changed
 * - rejected: invalid bar (NaN, high < low, ...); nothing changed
 */
export type UpsertResult = 'appended' | 'updated' | 'inserted' | 'duplicate' | 'rejected';
