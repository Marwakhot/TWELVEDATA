import type { CandleStore, MergeReport } from '../data/CandleStore.js';
import type { Bar } from '../types.js';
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
export declare function isOlderSnapshot(incoming: Bar, current: Bar): boolean;
export declare class LiveSync {
    private readonly store;
    private readonly isAligned?;
    static readonly MAX_BUFFER = 10000;
    static readonly SEQ_MEMORY = 500;
    private readonly seqs;
    private buffer;
    private _resyncing;
    readonly stats: LiveStats;
    /**
     * @param isAligned tells whether a bar open time sits on the chart's bar grid. Without it every
     *   time is accepted. It is skipped while the store is empty (the first bar sets the grid).
     */
    constructor(store: CandleStore, isAligned?: ((t: number) => boolean) | undefined);
    get resyncing(): boolean;
    /**
     * Apply one live bar. `opts.seq` is optional: a per-message sequence number from the server.
     * When present, a message whose seq is not newer than the last one seen FOR THAT BAR is stale.
     * A number is accepted in place of `opts` for backward compatibility (it is the seq).
     */
    apply(bar: Bar, intervalMs: number, opts?: ApplyOptions | number): ApplyOutcome;
    /** Start of a reconnect: hold live updates until the backfill is in. */
    beginResync(): void;
    /**
     * End of a reconnect. `backfill` is authoritative (it comes from the server's history), so it
     * overwrites what we have. Then the live updates held during the resync are applied in arrival
     * order, under the normal rules, so an update that is older than the backfill is dropped as stale.
     */
    endResync(backfill: readonly Bar[], intervalMs: number): ResyncReport;
    /**
     * New history replaces everything. If it arrives during a resync on the same timeframe, the
     * held updates are newer than it and are kept; on a timeframe change they are dropped.
     */
    takeBuffer(sameInterval: boolean): Held[];
    /** Apply bars that were held, after a setHistory. */
    replay(pending: Held[], intervalMs: number): void;
    /** Authoritative writes (backfills) are counted too, so the stats add up. */
    countMerge(r: MergeReport): void;
    private applyNow;
    private rememberSeq;
    private count;
}
/** Missing intervals between bars with from <= t <= to. Only scans that range. */
export declare function findGaps(store: CandleStore, intervalMs: number, from: number, to: number, limit?: number): Gap[];
export {};
