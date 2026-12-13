// Asset catalogue, search, categories and market open/closed status.
import type { FastifyBaseLogger } from 'fastify';
import { CATALOGUE, assetClassOf, catalogueEntry } from '../analysis/assets.js';
import { DAY, MINUTE } from '../analysis/time.js';
import type { AssetClass } from '../types.js';
import { ApiError, UpstreamError } from '../errors.js';
import type { ExchangeState, RestClient, SymbolHit } from './RestClient.js';

const VERIFY_TTL_MS = 6 * 60 * 60 * 1000;
const VERIFY_CACHE_MAX = 5000;

export interface MarketStatus {
  symbol: string;
  assetClass: AssetClass;
  open: boolean;
  /** ms UTC, null when always open */
  nextOpen: number | null;
  nextClose: number | null;
  hours: string;
  headline: string;
  /** provider: live state from the data provider. schedule: the published trading hours (provider state unavailable; holidays not checked). */
  source: 'provider' | 'schedule' | 'always';
}

/** Exchange whose live state stands for each asset class (names as the provider reports them). */
const CLASS_EXCHANGE: Partial<Record<AssetClass, string[]>> = {
  stock: ['NASDAQ', 'NYSE'],
  etf: ['NYSE', 'NASDAQ'],
  index: ['NYSE', 'NASDAQ'],
  forex: ['Forex', 'FOREX', 'FX'],
  commodity: ['Forex', 'FOREX', 'Commodity', 'COMEX'],
};
const STATE_REFRESH_MS = 60_000;

const CLASS_LABEL: Record<AssetClass, string> = {
  crypto: 'Crypto',
  stock: 'Stocks',
  forex: 'Forex',
  commodity: 'Commodities',
  etf: 'ETFs',
  index: 'Indices',
};

const CLASS_ORDER: AssetClass[] = ['crypto', 'stock', 'forex', 'commodity', 'etf', 'index'];

function nthSunday(year: number, month: number, n: number): number {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - firstDow) % 7) + (n - 1) * 7;
}

/** New York offset from UTC in ms (−4h in DST, −5h otherwise). */
export function nyOffsetMs(utc: number): number {
  const y = new Date(utc).getUTCFullYear();
  const start = Date.UTC(y, 2, nthSunday(y, 2, 2), 7); // 2:00 EST = 07:00 UTC
  const end = Date.UTC(y, 10, nthSunday(y, 10, 1), 6); // 2:00 EDT = 06:00 UTC
  return utc >= start && utc < end ? -4 * 3_600_000 : -5 * 3_600_000;
}

/**
 * Rule-based market hours.
 * DECISION: no holiday calendar (avoids spending REST credits); US equities Mon–Fri 09:30–16:00 New York time,
 * forex & commodities Sunday 17:00 → Friday 17:00 New York time, crypto always open.
 */
export function isOpenAt(cls: AssetClass, t: number): boolean {
  if (cls === 'crypto') return true;
  const local = t + nyOffsetMs(t);
  const dow = new Date(local).getUTCDay();
  const mins = Math.floor((((local % DAY) + DAY) % DAY) / MINUTE);
  if (cls === 'forex' || cls === 'commodity') {
    if (dow === 6) return false;
    if (dow === 5 && mins >= 17 * 60) return false;
    if (dow === 0 && mins < 17 * 60) return false;
    return true;
  }
  return dow >= 1 && dow <= 5 && mins >= 9 * 60 + 30 && mins < 16 * 60;
}

function nextChange(cls: AssetClass, t: number, wantOpen: boolean): number | null {
  if (cls === 'crypto') return null;
  const step = 15 * MINUTE;
  let x = Math.ceil(t / step) * step;
  for (let i = 0; i < 4 * 24 * 10; i++, x += step) {
    if (isOpenAt(cls, x) === wantOpen) return x;
  }
  return null;
}

export class SymbolService {
  private exchanges = new Map<string, ExchangeState & { at: number }>();
  /** symbol → whether the provider knows it, and when we checked */
  private verified = new Map<string, { ok: boolean; at: number }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly rest: RestClient,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Poll the provider's live market state (one call a minute). */
  start() {
    void this.refreshState();
    this.timer = setInterval(() => void this.refreshState(), STATE_REFRESH_MS);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async refreshState() {
    if (!this.rest.marketState || !this.rest.canSpend(2)) return;
    try {
      const rows = await this.rest.marketState();
      const at = Date.now();
      for (const r of rows) this.exchanges.set(r.name, { ...r, at });
    } catch (e) {
      this.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'market_state unavailable; using published trading hours');
    }
  }

  /** Live provider state for a class, if fresh (≤ 3 min old). */
  private providerState(cls: AssetClass, now: number) {
    for (const name of CLASS_EXCHANGE[cls] ?? []) {
      const e = this.exchanges.get(name);
      if (e && now - e.at <= 3 * STATE_REFRESH_MS) return e;
    }
    return undefined;
  }

  classOf(symbol: string): AssetClass {
    return assetClassOf(symbol);
  }

  isOpen(symbol: string, now = Date.now()): boolean {
    return this.classOpen(assetClassOf(symbol), now);
  }

  private classOpen(cls: AssetClass, now: number): boolean {
    if (cls === 'crypto') return true;
    return this.providerState(cls, now)?.isOpen ?? isOpenAt(cls, now);
  }

  marketStatus(symbol: string, now = Date.now()): MarketStatus {
    const cls = assetClassOf(symbol);
    const live = cls === 'crypto' ? undefined : this.providerState(cls, now);
    const source: MarketStatus['source'] = cls === 'crypto' ? 'always' : live ? 'provider' : 'schedule';
    const open = live ? live.isOpen : isOpenAt(cls, now);
    const hours =
      cls === 'crypto' ? '24/7' : cls === 'forex' || cls === 'commodity' ? 'Sun 17:00 – Fri 17:00 New York time' : 'Mon–Fri 09:30–16:00 New York time';
    const sinceFetch = live ? now - live.at : 0;
    const fromProvider = (ms: number | null) => (ms !== null && ms > sinceFetch ? live!.at + ms : null);
    const nextOpen = open ? null : live ? fromProvider(live.timeToOpenMs) : nextChange(cls, now, true);
    const nextClose = open ? (live ? fromProvider(live.timeToCloseMs) : nextChange(cls, now, false)) : null;
    const name = catalogueEntry(symbol)?.name ?? symbol;
    const headline =
      cls === 'crypto'
        ? `${name} trades around the clock.`
        : open
          ? `The ${CLASS_LABEL[cls].toLowerCase()} market is open${nextClose ? ` until ${new Date(nextClose).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}.`
          : `The ${CLASS_LABEL[cls].toLowerCase()} market is closed${nextOpen ? `; it opens ${new Date(nextOpen).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}. Showing the last known prices.`;
    const note = source === 'schedule' ? ' (Based on published trading hours; the live market state is unavailable and holidays are not checked.)' : '';
    return { symbol, assetClass: cls, open, nextOpen, nextClose, hours, headline: headline + note, source };
  }

  markets(now = Date.now()) {
    return CLASS_ORDER.map((cls) => {
      const open = this.classOpen(cls, now);
      const live = this.providerState(cls, now);
      return {
        class: cls,
        label: CLASS_LABEL[cls],
        open,
        nextOpen: open ? null : live ? (live.timeToOpenMs !== null ? live.at + live.timeToOpenMs : null) : nextChange(cls, now, true),
        source: cls === 'crypto' ? 'always' : live ? 'provider' : 'schedule',
        symbols: CATALOGUE.filter((a) => a.class === cls).map((a) => ({
          symbol: a.symbol,
          name: a.name,
          class: a.class,
          icon: a.icon,
          open,
        })),
      };
    });
  }

  /**
   * Throws unless `symbol` is a real, tradable symbol: in our catalogue, or returned exactly by
   * the provider's symbol search. Used before anything that holds a live subscription or spends
   * provider credits for a caller-chosen symbol (alerts, live subscriptions, practice), so made-up
   * symbols cannot pile up upstream subscriptions. Results are cached; it fails closed (503) when
   * the provider can't be asked right now.
   */
  async verify(symbol: string): Promise<void> {
    if (catalogueEntry(symbol)) return;
    const now = Date.now();
    const hit = this.verified.get(symbol);
    if (hit && now - hit.at < VERIFY_TTL_MS) {
      if (hit.ok) return;
      throw unknownSymbol(symbol);
    }
    let ok: boolean;
    try {
      // Search by the whole symbol; pairs ("BTC/EUR") and tickers ("AAPL") come back as rows.
      const rows = await this.rest.symbolSearch(symbol);
      ok = rows.some((r) => String(r.symbol).toUpperCase() === symbol);
    } catch (e) {
      if (e instanceof UpstreamError && (e.kind === 'no_data' || e.kind === 'bad_symbol')) ok = false;
      else throw new ApiError(503, 'cannot_verify_symbol', `Couldn't check the symbol "${symbol}" with the data provider right now.`, 'Try again in a few seconds.');
    }
    if (this.verified.size >= VERIFY_CACHE_MAX) this.verified.clear();
    this.verified.set(symbol, { ok, at: now });
    if (!ok) throw unknownSymbol(symbol);
  }

  localSearch(q: string): SymbolHit[] {
    const query = q.trim().toLowerCase();
    if (!query) return [];
    const scored: { hit: SymbolHit; score: number }[] = [];
    for (const a of CATALOGUE) {
      const sym = a.symbol.toLowerCase();
      const name = a.name.toLowerCase();
      let score = 0;
      if (sym === query || sym.replace('/', '') === query.replace(/[/-]/g, '')) score = 100;
      else if (a.aliases.includes(query)) score = 90;
      else if (name.startsWith(query) || sym.startsWith(query)) score = 70;
      else if (name.includes(query) || a.aliases.some((x) => x.includes(query))) score = 50;
      if (score) scored.push({ hit: { symbol: a.symbol, name: a.name, class: a.class }, score });
    }
    return scored.sort((x, y) => y.score - x.score).map((s) => s.hit);
  }

  async search(q: string, limit = 20): Promise<{ results: (SymbolHit & { open: boolean })[]; source: string[] }> {
    const local = this.localSearch(q);
    const sources = ['catalogue'];
    let remote: SymbolHit[] = [];
    if (q.trim().length >= 2 && local.length < limit) {
      try {
        remote = await this.rest.symbolSearch(q.trim());
        sources.push(this.rest.source);
      } catch (e) {
        this.log.debug({ err: e instanceof Error ? e.message : String(e) }, 'symbol_search failed; local results only');
      }
    }
    const seen = new Set<string>();
    const results: (SymbolHit & { open: boolean })[] = [];
    for (const h of [...local, ...remote]) {
      if (seen.has(h.symbol)) continue;
      seen.add(h.symbol);
      results.push({ ...h, open: this.classOpen(h.class, Date.now()) });
      if (results.length >= limit) break;
    }
    return { results, source: sources };
  }
}

function unknownSymbol(symbol: string): ApiError {
  return new ApiError(404, 'unknown_symbol', `"${symbol}" is not a symbol the data provider knows.`, 'Find the right symbol with /api/symbols/search?q=...');
}
