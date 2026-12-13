// FeedAdapter: the one seam between "where ticks come from" and the rest of the backend.
//
// HOW TO ADD A NEW ADAPTER (e.g. the organisers release a special event feed):
//   1. Create src/feed/MyEventFeed.ts implementing FeedAdapter below. Convert each upstream message to a Tick
//      (price > 0, ts in ms UTC, receivedAt = Date.now(), source: 'live') and pass it to the onTick callbacks.
//      Report connection changes through onStatus. Reconnect on your own if the upstream drops.
//   2. Register it in createLiveAdapter() in src/feed/index.ts under a new FEED value (e.g. FEED=event).
//   3. Add the value to the FEED enum in src/config.ts.
//   Nothing else changes: FeedManager, CandleEngine, the API, the WS and MCP all work on Ticks.
import type { Tick } from '../types.js';

export interface FeedStatus {
  connected: boolean;
  detail?: string;
  /** Symbols the provider refused to stream (e.g. not in the plan). */
  rejected?: string[];
  /** Symbols the provider confirmed it will stream. */
  accepted?: string[];
}

export interface FeedAdapter {
  readonly name: string;
  connect(): Promise<void>;
  subscribe(symbols: string[]): void;
  unsubscribe(symbols: string[]): void;
  onTick(cb: (t: Tick) => void): void;
  onStatus(cb: (s: FeedStatus) => void): void;
  close(): Promise<void>;
  /** Optional diagnostics for /api/health */
  diagnostics?(): Record<string, unknown>;
}

/** Small helper so adapters share listener plumbing. */
export class Listeners<T> {
  private cbs: ((x: T) => void)[] = [];
  add(cb: (x: T) => void) {
    this.cbs.push(cb);
  }
  emit(x: T) {
    for (const cb of this.cbs) cb(x);
  }
}
