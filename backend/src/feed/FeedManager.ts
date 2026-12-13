// Ref-counted upstream subscriptions, warm symbols, honest per-symbol feed status, fan-out of live ticks.
// There is no replay or simulated fallback: when live data is missing the status says so.
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { Bus } from '../bus.js';
import type { Config } from '../config.js';
import type { CandleEngine } from '../market/CandleEngine.js';
import type { SymbolService } from '../market/SymbolService.js';
import type { FeedMode, Tick } from '../types.js';
import type { FeedAdapter, FeedStatus } from './FeedAdapter.js';

export const RELEASE_DELAY_MS = 60_000;
/** An open market with no tick for this long is reported as "quiet" (still live, but say so). */
export const QUIET_AFTER_MS = 60_000;

export interface FeedManagerOptions {
  config: Config;
  live: FeedAdapter;
  engine: CandleEngine;
  symbols: SymbolService;
  bus: Bus;
  log: FastifyBaseLogger;
}

export class FeedManager {
  private refs = new Map<string, number>();
  private pinned = new Set<string>();
  private releaseTimers = new Map<string, NodeJS.Timeout>();
  private subscribed = new Set<string>();
  /** symbol → reason the provider gave for refusing it */
  private rejected = new Map<string, string>();
  /** symbols that received a live tick since the connection (re)opened */
  private ticking = new Set<string>();
  private lastTickAt = new Map<string, number>();
  /** symbols that were ticking, are in an open market, and have had no tick for QUIET_AFTER_MS */
  private quiet = new Set<string>();
  private quietTimer: NodeJS.Timeout | null = null;
  private tickListeners: ((t: Tick) => void)[] = [];
  private recordBuf: string[] = [];
  private recordTimer: NodeJS.Timeout | null = null;
  private recordDirReady = false;
  liveConnected = false;
  everConnected = false;
  liveDetail: string | undefined;
  ticksIn = 0;

  constructor(private readonly o: FeedManagerOptions) {}

  onTick(cb: (t: Tick) => void) {
    this.tickListeners.push(cb);
  }

  async start(): Promise<void> {
    const { live, log, config } = this.o;
    live.onTick((t) => this.handleTick(t));
    live.onStatus((s) => this.handleStatus(s));
    await live.connect();
    for (const s of config.WARM_SYMBOLS) {
      this.pinned.add(s);
      this.acquire(s);
    }
    this.quietTimer = setInterval(() => this.checkQuiet(), 10_000);
    this.quietTimer.unref?.();
    if (config.RECORD_TICKS) {
      this.recordTimer = setInterval(() => void this.flushRecorder(), 2000);
      this.recordTimer.unref?.();
    }
    log.info({ feed: config.FEED, warm: config.WARM_SYMBOLS }, 'feed manager started');
  }

  async stop(): Promise<void> {
    if (this.recordTimer) clearInterval(this.recordTimer);
    if (this.quietTimer) clearInterval(this.quietTimer);
    this.quietTimer = null;
    for (const t of this.releaseTimers.values()) clearTimeout(t);
    this.releaseTimers.clear();
    await this.o.live.close();
    await this.flushRecorder();
  }

  // ------------------------------------------------------------------ ref counting

  acquire(symbol: string) {
    this.refs.set(symbol, (this.refs.get(symbol) ?? 0) + 1);
    const t = this.releaseTimers.get(symbol);
    if (t) {
      clearTimeout(t);
      this.releaseTimers.delete(symbol);
    }
    if (!this.subscribed.has(symbol)) this.subscribeUpstream(symbol);
  }

  release(symbol: string) {
    const n = (this.refs.get(symbol) ?? 0) - 1;
    if (n > 0) {
      this.refs.set(symbol, n);
      return;
    }
    this.refs.delete(symbol);
    if (this.pinned.has(symbol) || this.releaseTimers.has(symbol)) return;
    // Wait before unsubscribing so quick symbol switching doesn't churn upstream.
    const timer = setTimeout(() => {
      this.releaseTimers.delete(symbol);
      if ((this.refs.get(symbol) ?? 0) === 0 && !this.pinned.has(symbol)) this.unsubscribeUpstream(symbol);
    }, RELEASE_DELAY_MS);
    timer.unref?.();
    this.releaseTimers.set(symbol, timer);
  }

  isSubscribed(symbol: string): boolean {
    return this.subscribed.has(symbol);
  }

  private subscribeUpstream(symbol: string) {
    this.subscribed.add(symbol);
    this.o.live.subscribe([symbol]);
    this.o.log.info({ symbol }, 'symbol subscribed');
  }

  private unsubscribeUpstream(symbol: string) {
    this.subscribed.delete(symbol);
    this.rejected.delete(symbol);
    this.ticking.delete(symbol);
    this.quiet.delete(symbol);
    this.o.live.unsubscribe([symbol]);
    this.o.engine.drop(symbol);
    this.o.log.info({ symbol }, 'symbol unsubscribed');
  }

  // ------------------------------------------------------------------ status

  /** What every API response reports in `feed` for this symbol. */
  feedFor(symbol: string): FeedMode {
    if (this.rejected.has(symbol)) return 'rejected';
    if (!this.liveConnected) return this.everConnected ? 'disconnected' : 'connecting';
    if (!this.o.symbols.isOpen(symbol)) return 'closed';
    if (!this.ticking.has(symbol)) return 'connecting';
    return 'live';
  }

  globalFeed(): FeedMode {
    if (!this.liveConnected) return this.everConnected ? 'disconnected' : 'connecting';
    return 'live';
  }

  /** Plain-English reason when a symbol has no live data, for the UI and agents. */
  detailFor(symbol: string): string | undefined {
    const reason = this.rejected.get(symbol);
    if (reason !== undefined) return `Twelve Data rejected the live subscription for ${symbol}${reason ? ` (${reason})` : ''}. No live prices are available for it on this plan.`;
    if (this.quiet.has(symbol)) {
      const age = this.lastTickAge(symbol);
      const mins = age === null ? null : Math.max(1, Math.round(age / 60_000));
      return `No new price for ${symbol} in ${mins === null ? 'a while' : `${mins} minute${mins === 1 ? '' : 's'}`}. The feed is connected; the market may just be quiet.`;
    }
    return undefined;
  }

  /** Flag symbols that stopped ticking in an open market (and emit a status so clients can say so). */
  checkQuiet(now = Date.now()) {
    if (!this.liveConnected) return;
    for (const s of this.ticking) {
      const at = this.lastTickAt.get(s);
      const isQuiet = at !== undefined && now - at > QUIET_AFTER_MS && this.o.symbols.isOpen(s, now);
      if (isQuiet && !this.quiet.has(s)) {
        this.quiet.add(s);
        this.emitSymbol(s);
      } else if (!isQuiet && this.quiet.delete(s)) {
        this.emitSymbol(s);
      }
    }
  }

  private emitSymbol(symbol: string) {
    this.o.bus.emit('status', { feed: this.feedFor(symbol), connected: this.liveConnected, symbol, detail: this.detailFor(symbol) });
  }

  private handleStatus(s: FeedStatus) {
    if (s.accepted?.length || s.rejected?.length) {
      for (const sym of s.accepted ?? []) {
        if (this.rejected.delete(sym)) this.emitSymbol(sym);
      }
      for (const sym of s.rejected ?? []) {
        if (!this.subscribed.has(sym)) continue;
        this.rejected.set(sym, s.detail ?? '');
        this.o.log.warn({ symbol: sym }, 'live subscription rejected by provider');
        this.emitSymbol(sym);
      }
      return;
    }
    this.liveConnected = s.connected;
    this.liveDetail = s.detail;
    if (s.connected) this.everConnected = true;
    // After a reconnect, each symbol is "connecting" again until its first live tick.
    this.ticking.clear();
    this.quiet.clear();
    this.o.bus.emit('status', { feed: this.globalFeed(), connected: s.connected, detail: s.detail });
  }

  private handleTick(t: Tick) {
    if (!Number.isFinite(t.price) || t.price <= 0) return;
    if (!this.subscribed.has(t.symbol)) return;
    if (this.o.config.RECORD_TICKS) this.recordBuf.push(JSON.stringify(t));
    this.ticksIn++;
    this.lastTickAt.set(t.symbol, t.receivedAt);
    if (this.quiet.delete(t.symbol)) this.emitSymbol(t.symbol);
    if (!this.ticking.has(t.symbol) || this.rejected.has(t.symbol)) {
      this.ticking.add(t.symbol);
      if (this.rejected.delete(t.symbol)) this.o.log.info({ symbol: t.symbol }, 'live ticks arrived for a rejected symbol');
      this.emitSymbol(t.symbol);
    }
    for (const cb of this.tickListeners) {
      try {
        cb(t);
      } catch (e) {
        this.o.log.error({ err: e instanceof Error ? e.message : String(e), symbol: t.symbol }, 'tick listener failed');
      }
    }
  }

  private async flushRecorder() {
    if (!this.recordBuf.length) return;
    const lines = this.recordBuf.splice(0);
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const dir = this.o.config.DATA_DIR;
    try {
      if (!this.recordDirReady) {
        await mkdir(dir, { recursive: true });
        this.recordDirReady = true;
      }
      await appendFile(path.join(dir, `ticks-${day}.jsonl`), lines.join('\n') + '\n', 'utf8');
    } catch (e) {
      this.o.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'tick recorder write failed');
    }
  }

  // ------------------------------------------------------------------ diagnostics

  health() {
    const now = Date.now();
    return {
      mode: this.o.config.FEED,
      globalFeed: this.globalFeed(),
      liveConnected: this.liveConnected,
      detail: this.liveDetail ?? null,
      ticksIn: this.ticksIn,
      symbols: [...this.subscribed].map((s) => ({
        symbol: s,
        refs: this.refs.get(s) ?? 0,
        warm: this.pinned.has(s),
        feed: this.feedFor(s),
        detail: this.detailFor(s) ?? null,
        quiet: this.quiet.has(s),
        lastTickAgeMs: this.lastTickAt.has(s) ? now - this.lastTickAt.get(s)! : null,
      })),
      rejected: [...this.rejected.keys()],
      live: this.o.live.diagnostics?.() ?? null,
    };
  }

  lastTickAge(symbol: string): number | null {
    const t = this.lastTickAt.get(symbol);
    return t ? Date.now() - t : null;
  }
}
