// Server-Sent Events for agents: GET /api/stream?symbols=BTC/USD&tf=1m&include=candles,summary,events,drawings,alerts
// Snapshot first, keep-alive comments every 15 s, Last-Event-ID resume for events (not candles),
// candles throttled to closed candles + 1 live update per second.
import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';
import type { Bus } from '../bus.js';
import type { FeedManager } from '../feed/FeedManager.js';
import type { CandleEngine } from '../market/CandleEngine.js';
import type { HistoryService } from '../market/HistoryService.js';
import type { InsightService } from '../market/InsightService.js';
import type { DrawingStore } from '../state/DrawingStore.js';
import type { Timeframe } from '../types.js';

export type SseInclude = 'candles' | 'summary' | 'events' | 'drawings' | 'alerts';
export const SSE_INCLUDES: SseInclude[] = ['candles', 'summary', 'events', 'drawings', 'alerts'];
const KEEPALIVE_MS = 15_000;
const LOG_SIZE = 1000;
const LIVE_CANDLE_MS = 1000;

interface SseClient {
  id: number;
  reply: FastifyReply;
  symbols: Set<string>;
  tf: Timeframe;
  include: Set<SseInclude>;
  lastLive: Map<string, number>;
  closed: boolean;
}

interface LoggedEvent {
  id: number;
  event: string;
  symbol: string | null;
  tf: Timeframe | null;
  include: SseInclude | 'status';
  data: unknown;
}

export interface SseDeps {
  bus: Bus;
  engine: CandleEngine;
  history: HistoryService;
  insight: InsightService;
  feed: FeedManager;
  drawings: DrawingStore;
  log: FastifyBaseLogger;
}

export class SseHub {
  private clients = new Set<SseClient>();
  private nextId = 1;
  private seq = 0;
  private eventLog: LoggedEvent[] = [];
  private keepalive: NodeJS.Timeout | null = null;
  private unsubs: (() => void)[] = [];

  constructor(private readonly d: SseDeps) {}

  count() {
    return this.clients.size;
  }

  start() {
    const { bus } = this.d;
    this.unsubs.push(
      bus.on('candle:close', ({ symbol, tf, candle }) => {
        for (const c of this.clients) {
          if (c.tf === tf && c.symbols.has(symbol) && c.include.has('candles')) this.write(c, 'candle', { symbol, tf, candle });
        }
      }),
      bus.on('candle:update', ({ symbol, tf, candle }) => {
        const now = Date.now();
        for (const c of this.clients) {
          if (c.tf !== tf || !c.symbols.has(symbol) || !c.include.has('candles')) continue;
          if (now - (c.lastLive.get(symbol) ?? 0) < LIVE_CANDLE_MS) continue;
          c.lastLive.set(symbol, now);
          this.write(c, 'candle', { symbol, tf, candle });
        }
      }),
      bus.on('summary', ({ symbol, tf, summary }) => this.publish('summary', symbol, tf, 'summary', { symbol, tf, summary })),
      bus.on('event', ({ symbol, tf, event }) => this.publish('event', symbol, tf, 'events', { symbol, tf, event })),
      bus.on('levels', ({ symbol, tf, levels }) => this.publish('levels', symbol, tf, 'summary', { symbol, tf, levels })),
      bus.on('drawing:upsert', ({ symbol, drawing }) => this.publish('drawing', symbol, null, 'drawings', { action: 'upsert', symbol, drawing })),
      bus.on('drawing:delete', ({ symbol, id }) => this.publish('drawing', symbol, null, 'drawings', { action: 'delete', symbol, id })),
      bus.on('alert:triggered', ({ symbol, alert, message, price }) => this.publish('alert', symbol, null, 'alerts', { symbol, alert, message, price })),
      bus.on('status', (st) => this.publish('status', st.symbol ?? null, null, 'status', st)),
    );
    this.keepalive = setInterval(() => {
      for (const c of this.clients) this.raw(c, `: keep-alive ${Date.now()}\n\n`);
    }, KEEPALIVE_MS);
  }

  stop() {
    if (this.keepalive) clearInterval(this.keepalive);
    this.keepalive = null;
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const c of [...this.clients]) {
      try {
        c.reply.raw.end();
      } catch {
        // ignore
      }
      this.cleanup(c);
    }
  }

  private matches(c: SseClient, symbol: string | null, tf: Timeframe | null, include: SseInclude | 'status'): boolean {
    if (include !== 'status' && !c.include.has(include)) return false;
    if (symbol !== null && !c.symbols.has(symbol)) return false;
    if (tf !== null && c.tf !== tf) return false;
    return true;
  }

  private publish(event: string, symbol: string | null, tf: Timeframe | null, include: SseInclude | 'status', data: unknown) {
    const entry: LoggedEvent = { id: ++this.seq, event, symbol, tf, include, data };
    this.eventLog.push(entry);
    if (this.eventLog.length > LOG_SIZE) this.eventLog.splice(0, this.eventLog.length - LOG_SIZE);
    for (const c of this.clients) if (this.matches(c, symbol, tf, include)) this.write(c, event, data, entry.id);
  }

  private raw(c: SseClient, chunk: string) {
    if (c.closed) return;
    try {
      c.reply.raw.write(chunk);
    } catch {
      this.cleanup(c);
    }
  }

  private write(c: SseClient, event: string, data: unknown, id?: number) {
    const payload = JSON.stringify({ ...(data as object), asOf: Date.now() });
    this.raw(c, `${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${payload}\n\n`);
  }

  private cleanup(c: SseClient) {
    if (c.closed) return;
    c.closed = true;
    this.clients.delete(c);
    for (const s of c.symbols) {
      this.d.feed.release(s);
      this.d.insight.unwatch(s, c.tf);
    }
  }

  async handle(req: FastifyRequest, reply: FastifyReply, opts: { symbols: string[]; tf: Timeframe; include: SseInclude[]; lastEventId?: number }) {
    const headers: Record<string, string> = {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    };
    // keep headers set by plugins (CORS, rate limit) since we write to the raw response
    for (const [k, v] of Object.entries(reply.getHeaders())) if (v !== undefined && !(k in headers)) headers[k] = String(v);
    reply.hijack();
    reply.raw.writeHead(200, headers);
    reply.raw.write(`retry: 3000\n\n`);

    const c: SseClient = {
      id: this.nextId++,
      reply,
      symbols: new Set(opts.symbols),
      tf: opts.tf,
      include: new Set(opts.include),
      lastLive: new Map(),
      closed: false,
    };
    req.raw.on('close', () => this.cleanup(c));
    for (const s of c.symbols) {
      this.d.feed.acquire(s);
      this.d.insight.watch(s, c.tf);
    }

    await Promise.all([...c.symbols].map((s) => this.d.history.ensureSeeded(s, c.tf)));
    if (c.closed) return;

    // Snapshot first (built and written synchronously, then the client starts receiving live events).
    for (const s of c.symbols) {
      const candles = this.d.engine.getCandles(s, c.tf).slice(-100);
      this.write(c, 'snapshot', {
        symbol: s,
        tf: c.tf,
        feed: this.d.feed.feedFor(s),
        candles: c.include.has('candles') ? candles : undefined,
        summary: c.include.has('summary') ? this.d.insight.summary(s, c.tf) : undefined,
        levels: this.d.insight.levels(s, c.tf),
        events: c.include.has('events') ? this.d.insight.events(s, c.tf, 20) : undefined,
        drawings: c.include.has('drawings') ? this.d.drawings.list(s) : undefined,
      });
    }
    if (opts.lastEventId !== undefined) {
      for (const e of this.eventLog) {
        if (e.id > opts.lastEventId && this.matches(c, e.symbol, e.tf, e.include)) this.write(c, e.event, e.data, e.id);
      }
    }
    this.clients.add(c);
  }
}
