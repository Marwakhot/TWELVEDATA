import type { AssetClass, Candle, Timeframe } from '../types.js';

export interface RestQuote {
  symbol: string;
  name?: string;
  exchange?: string;
  currency?: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  prevClose?: number;
  changePct?: number;
  isMarketOpen?: boolean;
  /** ms */
  ts: number;
}

export interface ExchangeState {
  name: string;
  isOpen: boolean;
  /** ms until open/close, when the provider gives it */
  timeToOpenMs: number | null;
  timeToCloseMs: number | null;
}

export interface SymbolHit {
  symbol: string;
  name: string;
  class: AssetClass;
  exchange?: string;
  currency?: string;
  country?: string;
}

export interface TimeSeriesOpts {
  /** Exclusive upper bound (ms). Only candles with t < endMs are returned. */
  endMs?: number;
  /** Inclusive lower bound (ms). */
  startMs?: number;
  outputsize: number;
}

export interface RestClient {
  readonly source: string;
  /** Candles ascending by t. The candle of the current bucket (if any) has closed:false. */
  timeSeries(symbol: string, tf: Timeframe, opts: TimeSeriesOpts): Promise<Candle[]>;
  quote(symbol: string): Promise<RestQuote>;
  symbolSearch(query: string): Promise<SymbolHit[]>;
  /** Units of `to` per 1 unit of `from`. */
  exchangeRate(from: string, to: string): Promise<number>;
  assetList(kind: AssetClass): Promise<SymbolHit[]>;
  /** Live open/closed state per exchange from the provider (optional). */
  marketState?(): Promise<ExchangeState[]>;
  /** True if a call can be made now while keeping `reserve` tokens for interactive requests. */
  canSpend(reserve?: number): boolean;
  state(): Record<string, unknown>;
  close(): void;
}
