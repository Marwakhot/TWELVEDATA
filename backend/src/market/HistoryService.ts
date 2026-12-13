// History for zoom & scroll: pages backward in time, merging the live ring buffer (newest) with REST history (older).
// REST pages are cached in the REST client's LRU (closed pages 24h, the page touching "now" 30s).
import type { FastifyBaseLogger } from 'fastify';
import { fallbackTimeframes } from '../analysis/summary.js';
import { TF_MS } from '../analysis/time.js';
import { UpstreamError } from '../errors.js';
import type { Candle, Timeframe } from '../types.js';
import type { CandleEngine } from './CandleEngine.js';
import type { RestClient } from './RestClient.js';

export const SEED_BARS = 1000;
export const MAX_PAGE = 2000;
const STALE_SEED_MS = 60_000;
const MAX_ENGINE_SYMBOLS = 100;

export interface CandlePage {
  candles: Candle[];
  hasMore: boolean;
  /** Pass as `before` to get the next older page; null when there is nothing older. */
  nextBefore: number | null;
  /** True when upstream history could not be fetched and only in-memory candles are returned. */
  partial: boolean;
  source: 'memory' | 'memory+rest';
}

export interface Subscriptions {
  isSubscribed(symbol: string): boolean;
}

function mergeByT(older: readonly Candle[], newer: readonly Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of older) map.set(c.t, c);
  for (const c of newer) map.set(c.t, c); // in-memory wins
  return [...map.values()].sort((a, b) => a.t - b.t);
}

export class HistoryService {
  private seeding = new Map<string, Promise<boolean>>();
  prefetches = 0;

  constructor(
    private readonly rest: RestClient,
    private readonly engine: CandleEngine,
    private readonly subs: Subscriptions,
    private readonly log: FastifyBaseLogger,
  ) {}

  /**
   * Seed `tf`, plus the longer series the 24h change falls back on when `tf` doesn't reach back a day
   * (5m and 1h for 1m charts). The fallbacks are best-effort: if one can't load, the 24h change uses
   * the next one, or is left out, but the request itself still succeeds.
   */
  async ensureSeeded24h(symbol: string, tf: Timeframe): Promise<boolean> {
    const [main] = await Promise.all([
      this.ensureSeeded(symbol, tf),
      Promise.allSettled(fallbackTimeframes(tf).map((f) => this.ensureSeeded(symbol, f))),
    ]);
    return main;
  }

  /** Make sure the engine has history for symbol/tf so indicators and summaries are right from the first second. */
  ensureSeeded(symbol: string, tf: Timeframe): Promise<boolean> {
    const subscribed = this.subs.isSubscribed(symbol);
    if (this.engine.isSeeded(symbol, tf) && (subscribed || Date.now() - this.engine.seededAt(symbol, tf) < STALE_SEED_MS)) {
      return Promise.resolve(true);
    }
    const key = `${symbol}|${tf}`;
    const pending = this.seeding.get(key);
    if (pending) return pending;
    const p = (async () => {
      try {
        const candles = await this.rest.timeSeries(symbol, tf, { outputsize: SEED_BARS });
        this.engine.seed(symbol, tf, candles, !this.subs.isSubscribed(symbol));
        this.prune(symbol);
        return true;
      } catch (e) {
        this.log.warn({ symbol, tf, err: e instanceof Error ? e.message : String(e) }, 'seeding failed');
        return false;
      } finally {
        this.seeding.delete(key);
      }
    })();
    this.seeding.set(key, p);
    return p;
  }

  private prune(keep: string) {
    const syms = this.engine.listSymbols();
    if (syms.length <= MAX_ENGINE_SYMBOLS) return;
    for (const s of syms) {
      if (s === keep || this.subs.isSubscribed(s)) continue;
      this.engine.drop(s);
      if (this.engine.listSymbols().length <= MAX_ENGINE_SYMBOLS) break;
    }
  }

  async getCandles(symbol: string, tf: Timeframe, opts: { before?: number; limit?: number } = {}): Promise<CandlePage> {
    const limit = Math.max(1, Math.min(MAX_PAGE, Math.floor(opts.limit ?? 500)));
    const before = opts.before;
    await this.ensureSeeded(symbol, tf);
    const mem = this.engine.getCandles(symbol, tf);
    const end = before ?? Infinity;
    const memBefore = mem.filter((c) => c.t < end);

    if (memBefore.length >= limit) {
      const candles = memBefore.slice(-limit);
      const nextBefore = candles[0].t;
      this.maybePrefetch(symbol, tf, nextBefore, limit, mem);
      return { candles, hasMore: true, nextBefore, partial: false, source: 'memory' };
    }

    try {
      const page = await this.rest.timeSeries(symbol, tf, { endMs: before, outputsize: limit });
      const candles = mergeByT(page, memBefore).slice(-limit);
      // REST returning fewer candles than asked means we reached the start of available history.
      const hasMore = page.length >= limit;
      const nextBefore = candles.length && hasMore ? candles[0].t : null;
      if (hasMore && nextBefore !== null) this.maybePrefetch(symbol, tf, nextBefore, limit, mem);
      return { candles, hasMore, nextBefore, partial: false, source: 'memory+rest' };
    } catch (e) {
      const kind = e instanceof UpstreamError ? e.kind : 'unavailable';
      this.log.warn({ symbol, tf, before, kind }, 'history page fell back to memory');
      const candles = memBefore.slice(-limit);
      const retryable = kind === 'rate_limited' || kind === 'unavailable';
      return {
        candles,
        hasMore: retryable && candles.length > 0,
        nextBefore: retryable && candles.length ? candles[0].t : null,
        partial: true,
        source: 'memory',
      };
    }
  }

  /** Quietly fetch the next older page so scrolling feels instant (only when the rate limiter has spare tokens). */
  private maybePrefetch(symbol: string, tf: Timeframe, nextBefore: number, limit: number, mem: readonly Candle[]) {
    let inMem = 0;
    for (const c of mem) if (c.t < nextBefore) inMem++;
    if (inMem >= limit) return;
    if (!this.rest.canSpend(2)) return;
    this.prefetches++;
    this.rest.timeSeries(symbol, tf, { endMs: nextBefore, outputsize: limit }).catch(() => undefined);
  }

  /** Candles in [fromMs, toMs) — used by practice/story mode. */
  async getRange(symbol: string, tf: Timeframe, fromMs: number, toMs: number): Promise<Candle[]> {
    const bars = Math.ceil((toMs - fromMs) / TF_MS[tf]) + 1;
    const page = await this.rest.timeSeries(symbol, tf, { startMs: fromMs, endMs: toMs, outputsize: Math.min(5000, bars) });
    const mem = this.engine.getCandles(symbol, tf).filter((c) => c.t >= fromMs && c.t < toMs);
    return mergeByT(page, mem);
  }

  /** Candles covering a visible window [from, to] (inclusive), from memory when possible. */
  async getWindow(symbol: string, tf: Timeframe, from: number, to: number): Promise<Candle[]> {
    await this.ensureSeeded(symbol, tf);
    const mem = this.engine.getCandles(symbol, tf);
    if (mem.length && mem[0].t <= from) return mem.filter((c) => c.t >= from && c.t <= to);
    const bars = Math.min(MAX_PAGE, Math.ceil((to - from) / TF_MS[tf]) + 1);
    const page = await this.getCandles(symbol, tf, { before: to + 1, limit: bars });
    return page.candles.filter((c) => c.t >= from && c.t <= to);
  }
}
