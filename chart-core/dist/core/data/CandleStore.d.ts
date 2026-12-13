import type { Bar, PriceExtent, UpsertResult } from '../types.js';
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
export declare class CandleStore {
    private bars;
    private _version;
    get version(): number;
    get length(): number;
    at(i: number): Bar | undefined;
    first(): Bar | undefined;
    last(): Bar | undefined;
    /** A copy of all bars, for export or debugging. Not used on the render path. */
    toArray(): Bar[];
    clear(): void;
    /**
     * Replace everything with a history snapshot. The input may be unsorted and contain
     * duplicates or bad rows; it is cleaned here once so every later step can trust the data.
     */
    setHistory(input: readonly Bar[]): LoadReport;
    /** Write one bar. Same `t` replaces, new `t` is placed in time order. */
    upsert(input: Bar): UpsertResult;
    /** Remove the `n` oldest bars (memory limit). Returns how many were removed. */
    trimFront(n: number): number;
    /** Upsert many bars (e.g. a backfill after a reconnect) and report what happened to each. */
    merge(input: readonly Bar[]): MergeReport;
    /** Index of the bar with exactly this `t`, or -1. */
    indexOf(t: number): number;
    /** First index whose `t` is >= the given time (length if none). */
    lowerBound(t: number): number;
    /** First index whose `t` is > the given time (length if none). */
    upperBound(t: number): number;
    /** Half-open index range [start, end) of bars with from <= t <= to. */
    range(from: number, to: number): {
        start: number;
        end: number;
    };
    /** Lowest low and highest high over [start, end), or null when empty. */
    extent(start: number, end: number): PriceExtent | null;
}
