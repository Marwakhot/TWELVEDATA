// Twelve Data REST client: token-bucket rate limiter + LRU cache + in-flight de-duplication in front of every call.
import type { FastifyBaseLogger } from 'fastify';
import { assetClassOf } from '../analysis/assets.js';
import { TF_MS, TF_TO_INTERVAL } from '../analysis/time.js';
import { UpstreamError } from '../errors.js';
import type { AssetClass, Candle, Timeframe } from '../types.js';
import { LruCache } from '../util/lru.js';
import { TokenBucket } from '../util/tokenBucket.js';
import type { ExchangeState, RestClient, RestQuote, SymbolHit, TimeSeriesOpts } from './RestClient.js';

const HOUR = 3_600_000;

export function formatTdDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** Parse "2024-01-01 12:34:00" or "2024-01-01" as UTC ms. */
export function parseTdDate(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
}

const num = (x: unknown): number | undefined => {
  const n = typeof x === 'number' ? x : typeof x === 'string' ? Number(x) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

interface TdError {
  status?: string;
  code?: number;
  message?: string;
}

const ASSET_LIST_PATH: Record<AssetClass, string> = {
  crypto: '/cryptocurrencies',
  stock: '/stocks',
  forex: '/forex_pairs',
  etf: '/etf',
  index: '/indices',
  commodity: '/commodities',
};

export interface TwelveDataRestOptions {
  baseUrl: string;
  apiKey: string;
  perMinute: number;
  log: FastifyBaseLogger;
  fetchImpl?: typeof fetch;
}

export class TwelveDataRest implements RestClient {
  readonly source = 'twelvedata' as const;
  private bucket: TokenBucket;
  private cache = new LruCache<unknown>(800);
  private inflight = new Map<string, Promise<unknown>>();
  private fetchImpl: typeof fetch;
  private calls = 0;
  private errors = 0;
  private lastError: string | null = null;
  /** Provider bars dropped because they were self-contradictory (e.g. high below close). */
  private badBars = 0;

  constructor(private readonly opts: TwelveDataRestOptions) {
    this.bucket = new TokenBucket(opts.perMinute);
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  canSpend(reserve = 0): boolean {
    return this.bucket.canSpend(reserve);
  }

  state() {
    return {
      source: this.source,
      limiter: this.bucket.state(),
      cache: this.cache.stats(),
      calls: this.calls,
      errors: this.errors,
      badBarsDropped: this.badBars,
      lastError: this.lastError,
    };
  }

  close() {
    this.bucket.close();
  }

  /** Cached, rate-limited GET. Errors are passed on, never hidden behind expired cache. */
  private async request<T>(path: string, params: Record<string, string | number | undefined>, ttlMs: number): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const key = `${path}?${qs.toString()}`;
    const hit = this.cache.get(key) as T | undefined;
    if (hit !== undefined) return hit;
    const pending = this.inflight.get(key) as Promise<T> | undefined;
    if (pending) return pending;

    const p = (async () => {
      try {
        await this.bucket.acquire();
        this.calls++;
        const res = await this.fetchImpl(`${this.opts.baseUrl}${path}?${qs.toString()}`, {
          headers: { Authorization: `apikey ${this.opts.apiKey}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        });
        let body: unknown;
        try {
          body = await res.json();
        } catch {
          throw new UpstreamError(`Upstream returned non-JSON (HTTP ${res.status})`, 'unavailable');
        }
        const err = body as TdError;
        const code = res.status === 429 || err?.code === 429 ? 429 : err?.status === 'error' ? err.code ?? res.status : res.ok ? 200 : res.status;
        if (code === 429) {
          this.bucket.penalize(60_000);
          throw new UpstreamError('Upstream rate limit reached', 'rate_limited');
        }
        if (code !== 200) {
          const msg = String(err?.message ?? `HTTP ${res.status}`);
          // "No data is available..." and "Data not found" both mean an empty range, not a bad symbol.
          if (/no data|data not found/i.test(msg)) throw new UpstreamError(msg, 'no_data');
          if (/symbol|not found|invalid/i.test(msg) && code >= 400 && code < 500) throw new UpstreamError(msg, 'bad_symbol');
          if (code === 401 || code === 403) throw new UpstreamError(msg, 'no_api_key');
          throw new UpstreamError(msg, 'unavailable');
        }
        this.cache.set(key, body, ttlMs);
        return body as T;
      } catch (e) {
        const ue = e instanceof UpstreamError ? e : new UpstreamError(e instanceof Error ? e.message : String(e), 'unavailable');
        if (ue.kind !== 'no_data') {
          this.errors++;
          this.lastError = `${ue.kind}: ${ue.message}`;
          this.opts.log.warn({ path, kind: ue.kind, msg: ue.message }, 'twelvedata rest error');
        }
        // Never serve expired cache on failure: callers get the error and show it (e.g. a partial history page).
        throw ue;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  async timeSeries(symbol: string, tf: Timeframe, opts: TimeSeriesOpts): Promise<Candle[]> {
    const now = Date.now();
    const tfMs = TF_MS[tf];
    const outputsize = Math.max(1, Math.min(5000, Math.floor(opts.outputsize)));
    // Pages that end in the past never change: cache 24h. Pages touching "now": 30s.
    const touchesNow = opts.endMs === undefined || opts.endMs > now - 2 * tfMs;
    const ttl = touchesNow ? 30_000 : 24 * HOUR;
    let body: { values?: Record<string, string>[] };
    try {
      body = await this.request(
        '/time_series',
        {
          symbol,
          interval: TF_TO_INTERVAL[tf],
          outputsize,
          timezone: 'UTC',
          order: 'asc',
          end_date: opts.endMs !== undefined ? formatTdDate(opts.endMs - 1000) : undefined,
          start_date: opts.startMs !== undefined ? formatTdDate(opts.startMs) : undefined,
        },
        ttl,
      );
    } catch (e) {
      if (e instanceof UpstreamError && e.kind === 'no_data') return [];
      throw e;
    }
    const out: Candle[] = [];
    let badDropped = 0;
    for (const v of body.values ?? []) {
      const t = parseTdDate(v.datetime);
      const o = num(v.open), h = num(v.high), l = num(v.low), c = num(v.close);
      if (!Number.isFinite(t) || o === undefined || h === undefined || l === undefined || c === undefined) continue;
      if (c <= 0) continue;
      if (opts.endMs !== undefined && t >= opts.endMs) continue;
      if (opts.startMs !== undefined && t < opts.startMs) continue;
      // Reject, never repair: a bar whose high is below its open/close (or low above them) is
      // corrupt. Stretching it would draw a candle that never happened. It is counted instead.
      if (h < Math.max(o, c) || l > Math.min(o, c) || h < l) {
        badDropped++;
        continue;
      }
      const vol = num(v.volume);
      out.push({ t, o, h, l, c, v: vol ?? null, n: 0, closed: t + tfMs <= now });
    }
    if (badDropped) {
      this.badBars += badDropped;
      this.opts.log.warn({ symbol, tf, dropped: badDropped }, 'dropped self-contradictory provider bars');
    }
    out.sort((a, b) => a.t - b.t);
    // dedupe by t
    return out.filter((c, i) => i === 0 || c.t !== out[i - 1].t);
  }

  async quote(symbol: string): Promise<RestQuote> {
    const q = await this.request<Record<string, unknown>>('/quote', { symbol }, 30_000);
    const price = num(q.close);
    if (price === undefined) throw new UpstreamError('Quote has no price', 'no_data');
    return {
      symbol,
      name: typeof q.name === 'string' ? q.name : undefined,
      exchange: typeof q.exchange === 'string' ? q.exchange : undefined,
      currency: typeof q.currency === 'string' ? q.currency : undefined,
      price,
      open: num(q.open),
      high: num(q.high),
      low: num(q.low),
      prevClose: num(q.previous_close),
      changePct: num(q.percent_change),
      isMarketOpen: typeof q.is_market_open === 'boolean' ? q.is_market_open : undefined,
      ts: (() => {
        const t = num(q.last_quote_at) ?? num(q.timestamp);
        if (t === undefined) throw new UpstreamError('Quote has no timestamp', 'no_data');
        return t * 1000;
      })(),
    };
  }

  async symbolSearch(query: string): Promise<SymbolHit[]> {
    const body = await this.request<{ data?: Record<string, string>[] }>('/symbol_search', { symbol: query, outputsize: 20 }, HOUR);
    return (body.data ?? []).map((d) => ({
      symbol: d.symbol,
      name: d.instrument_name ?? d.symbol,
      class: mapInstrumentType(d.instrument_type, d.symbol),
      exchange: d.exchange,
      currency: d.currency,
      country: d.country,
    }));
  }

  async exchangeRate(from: string, to: string): Promise<number> {
    if (from === to) return 1;
    const body = await this.request<{ rate?: number | string }>('/exchange_rate', { symbol: `${from}/${to}` }, 6 * HOUR);
    const rate = num(body.rate);
    if (rate === undefined || rate <= 0) throw new UpstreamError('No exchange rate', 'no_data');
    return rate;
  }

  async marketState(): Promise<ExchangeState[]> {
    const body = await this.request<unknown>('/market_state', {}, 60_000);
    const rows = Array.isArray(body) ? body : ((body as { data?: unknown[] })?.data ?? []);
    return (rows as Record<string, unknown>[])
      .filter((r) => typeof r.name === 'string' && typeof r.is_market_open === 'boolean')
      .map((r) => ({
        name: String(r.name),
        isOpen: r.is_market_open as boolean,
        timeToOpenMs: hmsToMs(r.time_to_open),
        timeToCloseMs: hmsToMs(r.time_to_close),
      }));
  }

  async assetList(kind: AssetClass): Promise<SymbolHit[]> {
    const body = await this.request<{ data?: Record<string, string>[] }>(ASSET_LIST_PATH[kind], {}, 24 * HOUR);
    return (body.data ?? []).slice(0, 5000).map((d) => ({
      symbol: d.symbol,
      name: d.name ?? d.currency_base ?? d.symbol,
      class: kind,
      exchange: d.exchange,
      currency: d.currency ?? d.currency_quote,
      country: d.country,
    }));
  }
}

/** "HH:MM:SS" (hours may exceed 24) → ms. */
function hmsToMs(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const m = /^(\d+):(\d{2}):(\d{2})$/.exec(s.trim());
  return m ? ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 : null;
}

function mapInstrumentType(type: string | undefined, symbol: string): AssetClass {
  const t = (type ?? '').toLowerCase();
  if (t.includes('digital') || t.includes('crypto')) return 'crypto';
  if (t.includes('physical currency') || t.includes('forex')) return 'forex';
  if (t.includes('etf')) return 'etf';
  if (t.includes('index')) return 'index';
  if (t.includes('commodit')) return 'commodity';
  if (t) return 'stock';
  return assetClassOf(symbol);
}
