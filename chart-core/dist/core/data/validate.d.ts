import type { Bar } from '../types.js';
/**
 * A bar is valid when every number is finite and the OHLC values are self-consistent.
 * We reject instead of "repairing": a bar with high < close is corrupt, and silently
 * stretching it would draw a candle that never happened.
 */
export declare function isValidBar(b: Bar | null | undefined): b is Bar;
/**
 * Copy only the fields the chart uses. The store never keeps the caller's objects,
 * so later mutation by the host app cannot change what is drawn, and extra fields
 * (ids, symbols, raw payloads) are not retained.
 */
export declare function copyBar(b: Bar): Bar;
export declare function sameBar(a: Bar, b: Bar): boolean;
