import type { Bar, PriceExtent, UpsertResult } from '../types.js';
import { copyBar, isValidBar, sameBar } from './validate.js';

export interface LoadReport {
  accepted: number;
  rejected: number;
  /** Bars dropped because a later bar in the same batch had the same `t` (last one wins). */
  duplicates: number;
}

export interface MergeReport {
  appended: number;
  updated: number;
  inserted: number;
  duplicate: number;
  rejected: number;
}

/**
 * The single source of truth for one series' bars.
 *
 * Invariants (always true after any public call):
 * - bars are sorted by `t`, strictly ascending (no two bars share a `t`)
 * - every stored bar passed `isValidBar`
 * - stored bars are private copies, never the caller's objects
 *
 * `version` goes up by one on every real change, and does not move on duplicates
 * or rejections, so a renderer can skip a redraw when nothing changed.
 *
 * Storage is a plain sorted array: appends (the live case, ~1/s) are O(1), lookups
 * are binary searches, and a rare out-of-order insert is one splice.
 */
export class CandleStore {
  private bars: Bar[] = [];
  private _version = 0;

  get version(): number {
    return this._version;
  }

  get length(): number {
    return this.bars.length;
  }

  at(i: number): Bar | undefined {
    return this.bars[i];
  }

  first(): Bar | undefined {
    return this.bars[0];
  }

  last(): Bar | undefined {
    return this.bars[this.bars.length - 1];
  }

  /** A copy of all bars, for export or debugging. Not used on the render path. */
  toArray(): Bar[] {
    return this.bars.slice();
  }

  clear(): void {
    if (this.bars.length === 0) return;
    this.bars = [];
    this._version++;
  }

  /**
   * Replace everything with a history snapshot. The input may be unsorted and contain
   * duplicates or bad rows; it is cleaned here once so every later step can trust the data.
   */
  setHistory(input: readonly Bar[]): LoadReport {
    let rejected = 0;
    const valid: Bar[] = [];
    for (const b of input) {
      if (isValidBar(b)) valid.push(copyBar(b));
      else rejected++;
    }
    // Stable sort, so for equal `t` the later input row stays later and wins below.
    valid.sort((a, b) => a.t - b.t);
    const out: Bar[] = [];
    let duplicates = 0;
    for (const b of valid) {
      const prev = out[out.length - 1];
      if (prev && prev.t === b.t) {
        out[out.length - 1] = b;
        duplicates++;
      } else {
        out.push(b);
      }
    }
    this.bars = out;
    this._version++;
    return { accepted: out.length, rejected, duplicates };
  }

  /** Write one bar. Same `t` replaces, new `t` is placed in time order. */
  upsert(input: Bar): UpsertResult {
    if (!isValidBar(input)) return 'rejected';
    const bar = copyBar(input);
    const n = this.bars.length;
    const last = this.bars[n - 1];

    // Fast path: the live stream almost always touches the last bar or appends one.
    if (!last || bar.t > last.t) {
      this.bars.push(bar);
      this._version++;
      return 'appended';
    }
    if (bar.t === last.t) {
      if (sameBar(last, bar)) return 'duplicate';
      this.bars[n - 1] = bar;
      this._version++;
      return 'updated';
    }

    // Older than the last bar: find its place.
    const i = this.lowerBound(bar.t);
    const existing = this.bars[i];
    if (existing && existing.t === bar.t) {
      if (sameBar(existing, bar)) return 'duplicate';
      this.bars[i] = bar;
      this._version++;
      return 'updated';
    }
    this.bars.splice(i, 0, bar);
    this._version++;
    return 'inserted';
  }

  /** Remove the `n` oldest bars (memory limit). Returns how many were removed. */
  trimFront(n: number): number {
    const k = Math.min(this.bars.length, Math.max(0, Math.floor(n)));
    if (k === 0) return 0;
    this.bars.splice(0, k);
    this._version++;
    return k;
  }

  /** Upsert many bars (e.g. a backfill after a reconnect) and report what happened to each. */
  merge(input: readonly Bar[]): MergeReport {
    const r: MergeReport = { appended: 0, updated: 0, inserted: 0, duplicate: 0, rejected: 0 };
    for (const b of input) r[this.upsert(b)]++;
    return r;
  }

  /** Index of the bar with exactly this `t`, or -1. */
  indexOf(t: number): number {
    const i = this.lowerBound(t);
    return this.bars[i]?.t === t ? i : -1;
  }

  /** First index whose `t` is >= the given time (length if none). */
  lowerBound(t: number): number {
    let lo = 0;
    let hi = this.bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.bars[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** First index whose `t` is > the given time (length if none). */
  upperBound(t: number): number {
    let lo = 0;
    let hi = this.bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.bars[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Half-open index range [start, end) of bars with from <= t <= to. */
  range(from: number, to: number): { start: number; end: number } {
    if (to < from) return { start: 0, end: 0 };
    return { start: this.lowerBound(from), end: this.upperBound(to) };
  }

  /** Lowest low and highest high over [start, end), or null when empty. */
  extent(start: number, end: number): PriceExtent | null {
    const s = Math.max(0, start);
    const e = Math.min(this.bars.length, end);
    if (e <= s) return null;
    let min = Infinity;
    let max = -Infinity;
    for (let i = s; i < e; i++) {
      const b = this.bars[i];
      if (b.l < min) min = b.l;
      if (b.h > max) max = b.h;
    }
    return { min, max };
  }
}
