// COPIED from backend/src/analysis/time.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Timeframe helpers. Pure, shareable with the frontend.
import type { Timeframe } from '../types.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

export const TIMEFRAMES: readonly Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

export const TF_MS: Record<Timeframe, number> = {
  '1m': MINUTE,
  '5m': 5 * MINUTE,
  '15m': 15 * MINUTE,
  '30m': 30 * MINUTE,
  '1h': HOUR,
  '4h': 4 * HOUR,
  '1d': DAY,
  '1w': WEEK,
};

/** The single place where our timeframes map to Twelve Data intervals. */
export const TF_TO_INTERVAL: Record<Timeframe, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1d': '1day',
  '1w': '1week',
};

/** 1970-01-01 was a Thursday; the first Monday 00:00 UTC is 4 days later. */
const FIRST_MONDAY = 4 * DAY;

export function isTimeframe(x: unknown): x is Timeframe {
  return typeof x === 'string' && (TIMEFRAMES as readonly string[]).includes(x);
}

/**
 * Where a timeframe's buckets start by default, as an offset from the epoch in [0, tf).
 * 1w = Monday 00:00 UTC; every other timeframe starts on the epoch grid (00:00, 01:00, ...).
 */
export function defaultOrigin(tf: Timeframe): number {
  return tf === '1w' ? FIRST_MONDAY % WEEK : 0;
}

/** `t` modulo the timeframe, in [0, tf): the grid offset a bar open time sits on. */
export function originOf(t: number, tf: Timeframe): number {
  const ms = TF_MS[tf];
  const r = t % ms;
  return r < 0 ? r + ms : r;
}

/**
 * Start of the bucket containing ts on a grid that starts at `originMs`. Stock history from the
 * provider opens 1h/4h bars at the session open (e.g. 14:30 UTC), so the live engine uses the
 * history's origin, not the epoch grid, to keep live and history bars on one grid.
 */
export function bucketStartAt(ts: number, tf: Timeframe, originMs: number): number {
  const ms = TF_MS[tf];
  return Math.floor((ts - originMs) / ms) * ms + originMs;
}

/** Start of the bucket containing ts. 1d = UTC day, 1w = ISO week (Monday 00:00 UTC). */
export function bucketStart(ts: number, tf: Timeframe): number {
  return bucketStartAt(ts, tf, defaultOrigin(tf));
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** "10 minutes", "3 hours", "2 days", "3 weeks" */
export function humanDuration(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 90 * 1000) return plural(Math.max(1, Math.round(abs / 1000 / 60)) || 1, 'minute');
  if (abs < 90 * MINUTE) return plural(Math.round(abs / MINUTE), 'minute');
  if (abs < 36 * HOUR) return plural(Math.round(abs / HOUR), 'hour');
  if (abs < 14 * DAY) return plural(Math.round(abs / DAY), 'day');
  if (abs < 60 * DAY) return plural(Math.round(abs / WEEK), 'week');
  return plural(Math.round(abs / (30 * DAY)), 'month');
}

/** Index of the last candle with t <= ts (binary search over ascending t), or -1. */
export function indexAtOrBefore(items: readonly { t: number }[], ts: number): number {
  let lo = 0;
  let hi = items.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t <= ts) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
