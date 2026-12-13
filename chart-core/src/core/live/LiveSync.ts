import type { CandleStore, MergeReport } from '../data/CandleStore.js';
import { copyBar, isValidBar, sameBar } from '../data/validate.js';
import type { Bar } from '../types.js';

// The rules for a live stream that misbehaves. Everything a WebSocket feed can do wrong
// (repeat itself, deliver out of order, skip intervals, drop and come back) is decided here,
// in one place, with a named result for every case.

/**
 * - appended / updated / inserted: the bar was written (see CandleStore)
 * - duplicate: identical to what we have; ignored
 * - stale: an OLDER version of a bar we already have a newer version of; ignored
 * - rejected: invalid data; ignored
 * - misaligned: its open time is not on the chart's bar grid (e.g. a 1m bar that arrives after a
 *   switch to 5m, or a time like 12:00:30 on a 1m chart); ignored
 * - buffered: held back because a resync (reconnect backfill) is in progress
 */
export type LiveResult = 'appended' | 'updated' | 'inserted' | 'duplicate' | 'stale' | 'rejected' | 'misaligned' | 'buffered';

/** Options for one live bar. */
export interface ApplyOptions {
  /** Per-message sequence number from the server, if it sends one. */
  seq?: number;
  /**
   * The bar is the server's official version (for example its candle message, or the final
   * "candle closed" message). It skips the stale check, so a correction that lowers a high is
   * accepted. Duplicate, validity, alignment and gap rules still apply.
   */
  authoritative?: boolean;
}

interface Held {
  bar: Bar;
  seq?: number;
  authoritative?: boolean;
}

/** A run of missing bars: open times `from` .. `to` inclusive. */
export interface Gap {
  from: number;
  to: number;
  bars: number;
}

export interface LiveStats {
  appended: number;
  updated: number;
  inserted: number;
  duplicate: number;
  stale: number;
  rejected: number;
  misaligned: number;
  buffered: number;
  /** Held updates thrown away because the resync buffer was full. */
  dropped: number;
  /** Oldest bars removed to stay under the chart's maxBars limit. */
  trimmed: number;
  gaps: number;
  resyncs: number;
}

export interface ApplyOutcome {
  result: LiveResult;
  /** Set when this bar arrived after one or more missing intervals. */
  gap: Gap | null;
}

export interface ResyncReport {
  merged: MergeReport;
  /** Live updates that arrived during the resync and were applied afterwards. */
  replayed: number;
  gaps: Gap[];
}

/**
 * Is `incoming` an older snapshot of the same bar than `current`?
 *
 * While a bar is forming, its high can only rise, its low can only fall, and its volume can
 * only grow. So an update with a LOWER high, a HIGHER low or LESS volume must have been sent
 * before the one we already have: it arrived late. This catches swapped updates even when the
 * feed has no sequence numbers.
 *
 * If high, low and volume are all equal and only the close differs, the order cannot be told
 * from the data, so the newer arrival wins.
 * (Exchange corrections that lower a high are real but rare: they come through setHistory/merge,
 * which are authoritative and skip this check.)
 */
export function isOlderSnapshot(incoming: Bar, current: Bar): boolean {
  if (incoming.h < current.h || incoming.l > current.l) return true;
  if (incoming.v != null && current.v != null && incoming.v < current.v) return true;
  return false;
}

export class LiveSync {
  static readonly MAX_BUFFER = 10_000;
  static readonly SEQ_MEMORY = 500;

  private readonly seqs = new Map<number, number>();
  private buffer: Held[] = [];
  private _resyncing = false;
  readonly stats: LiveStats = emptyStats();

  /**
   * @param isAligned tells whether a bar open time sits on the chart's bar grid. Without it every
   *   time is accepted. It is skipped while the store is empty (the first bar sets the grid).
   */
  constructor(
    private readonly store: CandleStore,
    private readonly isAligned?: (t: number) => boolean,
  ) {}

  get resyncing(): boolean {
    return this._resyncing;
  }

  /**
   * Apply one live bar. `opts.seq` is optional: a per-message sequence number from the server.
   * When present, a message whose seq is not newer than the last one seen FOR THAT BAR is stale.
   * A number is accepted in place of `opts` for backward compatibility (it is the seq).
   */
  apply(bar: Bar, intervalMs: number, opts?: ApplyOptions | number): ApplyOutcome {
    const o: ApplyOptions = typeof opts === 'number' ? { seq: opts } : (opts ?? {});
    if (this._resyncing) {
      if (!isValidBar(bar)) return this.count({ result: 'rejected', gap: null });
      if (this.buffer.length >= LiveSync.MAX_BUFFER) {
        this.buffer.shift();
        this.stats.dropped++;
      }
      this.buffer.push({ bar: copyBar(bar), seq: o.seq, authoritative: o.authoritative });
      return this.count({ result: 'buffered', gap: null });
    }
    return this.count(this.applyNow(bar, intervalMs, o.seq, o.authoritative));
  }

  /** Start of a reconnect: hold live updates until the backfill is in. */
  beginResync(): void {
    this._resyncing = true;
  }

  /**
   * End of a reconnect. `backfill` is authoritative (it comes from the server's history), so it
   * overwrites what we have. Then the live updates held during the resync are applied in arrival
   * order, under the normal rules, so an update that is older than the backfill is dropped as stale.
   */
  endResync(backfill: readonly Bar[], intervalMs: number): ResyncReport {
    this._resyncing = false;
    this.stats.resyncs++;
    for (const b of backfill) this.seqs.delete(b.t);
    const before = this.store.last()?.t;
    const merged = this.store.merge(backfill);
    this.countMerge(merged);
    const gaps: Gap[] = [];
    const after = this.store.last()?.t;
    if (before !== undefined && after !== undefined && after > before) {
      gaps.push(...findGaps(this.store, intervalMs, before, after));
    }
    const pending = this.buffer;
    this.buffer = [];
    for (const p of pending) {
      const out = this.count(this.applyNow(p.bar, intervalMs, p.seq, p.authoritative));
      if (out.gap) gaps.push(out.gap);
    }
    return { merged, replayed: pending.length, gaps };
  }

  /**
   * New history replaces everything. If it arrives during a resync on the same timeframe, the
   * held updates are newer than it and are kept; on a timeframe change they are dropped.
   */
  takeBuffer(sameInterval: boolean): Held[] {
    const pending = sameInterval ? this.buffer : [];
    this.buffer = [];
    this._resyncing = false;
    this.seqs.clear();
    return pending;
  }

  /** Apply bars that were held, after a setHistory. */
  replay(pending: Held[], intervalMs: number): void {
    for (const p of pending) this.count(this.applyNow(p.bar, intervalMs, p.seq, p.authoritative));
  }

  /** Authoritative writes (backfills) are counted too, so the stats add up. */
  countMerge(r: MergeReport): void {
    this.stats.appended += r.appended;
    this.stats.updated += r.updated;
    this.stats.inserted += r.inserted;
    this.stats.duplicate += r.duplicate;
    this.stats.rejected += r.rejected;
  }

  // ---- internals ----------------------------------------------------------

  private applyNow(bar: Bar, intervalMs: number, seq?: number, authoritative = false): ApplyOutcome {
    if (!isValidBar(bar)) return { result: 'rejected', gap: null };
    if (this.isAligned && this.store.length > 0 && !this.isAligned(bar.t)) return { result: 'misaligned', gap: null };

    const i = this.store.indexOf(bar.t);
    if (i >= 0) {
      const current = this.store.at(i)!;
      // An update that says nothing about volume must not erase a volume we already know.
      if (bar.v == null && current.v != null) bar = { ...bar, v: current.v };
      if (sameBar(current, bar)) return { result: 'duplicate', gap: null };
      if (!authoritative) {
        if (seq !== undefined) {
          const seen = this.seqs.get(bar.t);
          if (seen !== undefined && seq <= seen) return { result: 'stale', gap: null };
        } else if (isOlderSnapshot(bar, current)) {
          return { result: 'stale', gap: null };
        }
      }
    }

    const prevLast = this.store.last();
    const result = this.store.upsert(bar);
    if (seq !== undefined && result !== 'rejected' && result !== 'duplicate') this.rememberSeq(bar.t, seq);

    let gap: Gap | null = null;
    if (result === 'appended' && prevLast) {
      const missing = Math.round((bar.t - prevLast.t) / intervalMs) - 1;
      if (missing >= 1) gap = { from: prevLast.t + intervalMs, to: bar.t - intervalMs, bars: missing };
    }
    return { result, gap };
  }

  private rememberSeq(t: number, seq: number): void {
    this.seqs.set(t, seq);
    if (this.seqs.size > LiveSync.SEQ_MEMORY) {
      // Only recent bars receive live updates; forget the oldest entry.
      const oldest = this.seqs.keys().next().value as number;
      this.seqs.delete(oldest);
    }
  }

  private count(out: ApplyOutcome): ApplyOutcome {
    this.stats[out.result]++;
    if (out.gap) this.stats.gaps++;
    return out;
  }
}

/** Missing intervals between bars with from <= t <= to. Only scans that range. */
export function findGaps(store: CandleStore, intervalMs: number, from: number, to: number, limit = 1000): Gap[] {
  const out: Gap[] = [];
  const { start, end } = store.range(from, to);
  for (let i = Math.max(1, start); i < end && out.length < limit; i++) {
    const a = store.at(i - 1)!;
    const b = store.at(i)!;
    const missing = Math.round((b.t - a.t) / intervalMs) - 1;
    if (missing < 1) continue;
    const gap = { from: a.t + intervalMs, to: b.t - intervalMs, bars: missing };
    if (gap.to >= from && gap.from <= to) out.push(gap); // only gaps that overlap [from, to]
  }
  return out;
}

function emptyStats(): LiveStats {
  return { appended: 0, updated: 0, inserted: 0, duplicate: 0, stale: 0, rejected: 0, misaligned: 0, buffered: 0, dropped: 0, trimmed: 0, gaps: 0, resyncs: 0 };
}
