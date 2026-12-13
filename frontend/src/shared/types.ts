// COPIED from backend/src/types.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Core data types. Plain TypeScript, no Node imports: the frontend can import this file.

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';
export type AssetClass = 'crypto' | 'stock' | 'forex' | 'commodity' | 'etf' | 'index';
/**
 * live: real ticks are arriving. closed: the market is shut. connecting: waiting for the first live tick.
 * disconnected: the live data connection is down. rejected: the provider refused to stream this symbol.
 * history: practice mode (past candles, not live).
 */
export type FeedMode = 'live' | 'closed' | 'connecting' | 'disconnected' | 'rejected' | 'history';

export interface Tick {
  symbol: string;
  price: number;
  /** Upstream timestamp, ms UTC */
  ts: number;
  dayVolume?: number;
  bid?: number;
  ask?: number;
  /** Server clock when it arrived, ms */
  receivedAt: number;
  source: 'live';
}

export interface Candle {
  /** Open time, ms UTC */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  /** Volume if known (null for live crypto) */
  v: number | null;
  /** Tick count = activity */
  n: number;
  closed: boolean;
}

export type DrawingKind = 'trendline' | 'level' | 'zone' | 'measure' | 'note' | 'arrow';

export interface DrawingPoint {
  /** ms UTC */
  t: number;
  p: number;
}

export interface DrawingAuthor {
  type: 'human' | 'agent';
  name: string;
}

export interface DrawingAlert {
  enabled: boolean;
  direction: 'cross' | 'above' | 'below';
  triggeredAt?: number;
}

export interface DrawingAnalysis {
  kind: DrawingKind;
  /** One plain-English sentence */
  summary: string;
  computedAt: number;
  distancePct?: number;
  touches?: number;
  status?: 'holding' | 'broken';
  position?: 'above' | 'below' | 'inside';
  projectedPrice?: number;
  slopePctPerHour?: number;
  timeInsideMs?: number;
  entries?: number;
  changeAbs?: number;
  changePct?: number;
  bars?: number;
  durationMs?: number;
}

export interface Drawing {
  id: string;
  symbol: string;
  kind: DrawingKind;
  points: DrawingPoint[];
  text?: string;
  color?: string;
  author: DrawingAuthor;
  createdAt: number;
  updatedAt: number;
  alert?: DrawingAlert;
  analysis?: DrawingAnalysis;
}
