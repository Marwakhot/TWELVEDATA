// Browser WebSocket sessions: subscriptions, snapshot-then-live, 50 ms coalescing, scenarios, drawings, practice play.
import type { FastifyBaseLogger } from 'fastify';
import { ownerKey } from '../owner.js';
import WebSocket from 'ws';
import { z } from 'zod';
import { computeIndicator, parseIndicatorSpecs, toPoints, type IndicatorSpec } from '../analysis/indicators.js';
import type { Bus } from '../bus.js';
import { ApiError } from '../errors.js';
import type { FeedManager } from '../feed/FeedManager.js';
import type { CandleEngine } from '../market/CandleEngine.js';
import type { ChartService } from '../market/ChartService.js';
import type { HistoryService } from '../market/HistoryService.js';
import type { InsightService } from '../market/InsightService.js';
import type { ScenarioService } from '../market/ScenarioService.js';
import type { SymbolService } from '../market/SymbolService.js';
import { DrawingCreateSchema, DrawingPatchSchema, ScenarioSchema, SymbolSchema, TimeframeSchema, type ScenarioRequest } from '../schemas.js';
import type { DrawingStore } from '../state/DrawingStore.js';
import type { PracticeStore } from '../state/PracticeStore.js';
import type { Candle, Tick, Timeframe } from '../types.js';

export const COALESCE_MS = 50;
export const SNAPSHOT_CANDLES = 500;
const PING_MS = 30_000;
const MAX_BUFFERED = 4 * 1024 * 1024;

const ClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), symbol: SymbolSchema, tf: TimeframeSchema.default('1m'), indicators: z.string().max(300).optional() }),
  z.object({ type: z.literal('unsubscribe'), symbol: SymbolSchema, tf: TimeframeSchema.optional() }),
  z.object({ type: z.literal('scenario:watch'), params: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('scenario:unwatch') }),
  z.object({ type: z.literal('drawing:upsert'), drawing: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('drawing:delete'), id: z.string().min(1).max(80) }),
  z.object({ type: z.literal('practice:play'), sessionId: z.string().min(1).max(80), speed: z.number().positive().max(100).default(1) }),
  z.object({ type: z.literal('practice:pause'), sessionId: z.string().min(1).max(80) }),
  z.object({ type: z.literal('ping'), clientTs: z.number().optional() }),
]);

interface Sub {
  symbol: string;
  tf: Timeframe;
  specs: IndicatorSpec[];
  ready: boolean;
}

interface ScenarioWatch {
  params: ScenarioRequest;
  seed: number;
  lastRun: number;
  running: boolean;
}

interface Session {
  id: number;
  /** per-browser id (from ?clientId=), or "ip:<address>": owns drawings and receives only its own alerts */
  owner: string;
  ws: WebSocket;
  subs: Map<string, Sub>;
  /** subscriptions still waiting for the symbol check; they count toward the cap */
  verifying: Set<string>;
  pendingCandles: Map<string, Candle>;
  pendingTicks: Map<string, Tick>;
  alive: boolean;
  closed: boolean;
  scenario: ScenarioWatch | null;
  practice: Map<string, NodeJS.Timeout>;
}

export interface ClientHubDeps {
  bus: Bus;
  engine: CandleEngine;
  history: HistoryService;
  insight: InsightService;
  feed: FeedManager;
  symbols: SymbolService;
  drawings: DrawingStore;
  practice: PracticeStore;
  scenario: ScenarioService;
  chart: ChartService;
  log: FastifyBaseLogger;
}

const subKey = (symbol: string, tf: Timeframe) => `${symbol}|${tf}`;

/** Charts one browser connection may watch at once (the app needs a handful). */
export const MAX_SUBS_PER_SESSION = 30;

export class ClientHub {
  private sessions = new Set<Session>();
  private nextId = 1;
  private flushTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private unsubs: (() => void)[] = [];
  messagesSent = 0;

  constructor(private readonly d: ClientHubDeps) {}

  count() {
    return this.sessions.size;
  }

  start() {
    const { bus } = this.d;
    this.unsubs.push(
      bus.on('tick', (t) => {
        for (const s of this.sessions) if (this.watchesSymbol(s, t.symbol)) s.pendingTicks.set(t.symbol, t);
      }),
      bus.on('candle:update', ({ symbol, tf, candle }) => {
        const k = subKey(symbol, tf);
        for (const s of this.sessions) if (s.subs.get(k)?.ready) s.pendingCandles.set(k, candle);
      }),
      bus.on('candle:close', ({ symbol, tf, candle }) => {
        const k = subKey(symbol, tf);
        for (const s of this.sessions) {
          const sub = s.subs.get(k);
          if (!sub?.ready) continue;
          const pending = s.pendingCandles.get(k);
          if (pending && pending.t !== candle.t) this.sendCandle(s, sub, pending, 'candle');
          s.pendingCandles.delete(k);
          this.sendCandle(s, sub, candle, 'candle:close');
        }
        if (tf === '1m') this.onMinuteClose(symbol);
      }),
      bus.on('summary', ({ symbol, tf, summary }) => this.toKey(symbol, tf, { type: 'summary', symbol, tf, summary })),
      bus.on('event', ({ symbol, tf, event }) => this.toKey(symbol, tf, { type: 'event', symbol, tf, event })),
      bus.on('levels', ({ symbol, tf, levels }) => this.toKey(symbol, tf, { type: 'levels', symbol, tf, levels })),
      bus.on('drawing:upsert', ({ symbol, drawing }) => this.toSymbol(symbol, { type: 'drawing:upsert', symbol, drawing, sentAt: Date.now() })),
      bus.on('drawing:delete', ({ symbol, id }) => this.toSymbol(symbol, { type: 'drawing:delete', symbol, id, sentAt: Date.now() })),
      bus.on('alert:triggered', ({ symbol, alert, message, price, owner }) => {
        const msg = { type: 'alert:triggered', symbol, alert, message, price };
        if (owner) {
          for (const s of this.sessions) if (s.owner === owner) this.send(s, msg);
        } else if (alert.kind === 'drawing') {
          this.toSymbol(symbol, msg); // drawings are shared: tell everyone looking at that chart
        }
      }),
      bus.on('status', (st) => {
        for (const s of this.sessions) this.send(s, { type: 'status', ...st });
      }),
    );
    this.flushTimer = setInterval(() => this.flush(), COALESCE_MS);
    this.pingTimer = setInterval(() => this.pingAll(), PING_MS);
  }

  stop() {
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.flushTimer = null;
    this.pingTimer = null;
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const s of [...this.sessions]) {
      try {
        s.ws.close(1001, 'server shutting down');
      } catch {
        // ignore
      }
      this.cleanup(s);
    }
  }

  // ------------------------------------------------------------------ connection lifecycle

  handle(ws: WebSocket, clientId?: string, ip?: string) {
    const s: Session = {
      id: this.nextId++,
      owner: ownerKey(clientId, ip),
      ws,
      subs: new Map(),
      verifying: new Set(),
      pendingCandles: new Map(),
      pendingTicks: new Map(),
      alive: true,
      closed: false,
      scenario: null,
      practice: new Map(),
    };
    this.sessions.add(s);
    ws.on('pong', () => (s.alive = true));
    ws.on('message', (data) => {
      s.alive = true;
      void this.onMessage(s, data.toString()).catch((e) => this.sendError(s, e));
    });
    ws.on('close', () => this.cleanup(s));
    ws.on('error', () => this.cleanup(s));
    this.send(s, { type: 'status', feed: this.d.feed.globalFeed(), connected: this.d.feed.liveConnected });
  }

  private cleanup(s: Session) {
    if (s.closed) return;
    s.closed = true;
    this.sessions.delete(s);
    for (const sub of s.subs.values()) this.releaseSub(sub);
    s.subs.clear();
    if (s.scenario) {
      this.d.feed.release(s.scenario.params.symbol);
      s.scenario = null;
    }
    for (const t of s.practice.values()) clearInterval(t);
    s.practice.clear();
  }

  private pingAll() {
    for (const s of this.sessions) {
      if (!s.alive) {
        s.ws.terminate();
        this.cleanup(s);
        continue;
      }
      s.alive = false;
      try {
        s.ws.ping();
      } catch {
        // ignore
      }
    }
  }

  // ------------------------------------------------------------------ sending

  private send(s: Session, msg: unknown): boolean {
    if (s.closed || s.ws.readyState !== WebSocket.OPEN) return false;
    try {
      s.ws.send(JSON.stringify(msg));
      this.messagesSent++;
      return true;
    } catch {
      return false;
    }
  }

  private sendError(s: Session, e: unknown) {
    if (e instanceof ApiError) this.send(s, { type: 'error', code: e.code, message: e.message, hint: e.hint });
    else if (e instanceof z.ZodError) this.send(s, { type: 'error', code: 'bad_message', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    else {
      this.d.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'ws handler error');
      this.send(s, { type: 'error', code: 'internal', message: 'Something went wrong handling that message.' });
    }
  }

  private watchesSymbol(s: Session, symbol: string): boolean {
    for (const sub of s.subs.values()) if (sub.symbol === symbol && sub.ready) return true;
    return false;
  }

  private toKey(symbol: string, tf: Timeframe, msg: unknown) {
    const k = subKey(symbol, tf);
    for (const s of this.sessions) if (s.subs.get(k)?.ready) this.send(s, msg);
  }

  private toSymbol(symbol: string, msg: unknown) {
    for (const s of this.sessions) if (this.watchesSymbol(s, symbol)) this.send(s, msg);
  }

  private sendCandle(s: Session, sub: Sub, candle: Candle, type: 'candle' | 'candle:close') {
    const indicators = sub.specs.length ? this.d.chart.latest(sub.symbol, sub.tf, sub.specs) : undefined;
    this.send(s, { type, symbol: sub.symbol, tf: sub.tf, candle, indicators, sentAt: Date.now() });
  }

  /** Every 50 ms: latest candle per symbol/tf and latest tick per symbol (latest state wins). */
  private flush() {
    const now = Date.now();
    for (const s of this.sessions) {
      if (s.ws.bufferedAmount > MAX_BUFFERED) continue; // slow client: keep coalescing
      if (s.pendingCandles.size) {
        for (const [k, c] of s.pendingCandles) {
          const sub = s.subs.get(k);
          if (sub?.ready) this.sendCandle(s, sub, c, 'candle');
        }
        s.pendingCandles.clear();
      }
      if (s.pendingTicks.size) {
        for (const t of s.pendingTicks.values()) {
          this.send(s, { type: 'tick', symbol: t.symbol, price: t.price, ts: t.ts, receivedAt: t.receivedAt, sentAt: now, source: t.source });
        }
        s.pendingTicks.clear();
      }
    }
  }

  // ------------------------------------------------------------------ messages

  private async onMessage(s: Session, raw: string) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ApiError(400, 'bad_json', 'Messages must be JSON.');
    }
    const msg = ClientMessage.parse(json);
    switch (msg.type) {
      case 'ping':
        this.send(s, { type: 'pong', clientTs: msg.clientTs ?? null, serverTs: Date.now() });
        return;
      case 'subscribe':
        return this.subscribe(s, msg.symbol, msg.tf, msg.indicators);
      case 'unsubscribe':
        return this.unsubscribe(s, msg.symbol, msg.tf);
      case 'scenario:watch':
        return this.watchScenario(s, ScenarioSchema.parse(msg.params));
      case 'scenario:unwatch':
        if (s.scenario) {
          this.d.feed.release(s.scenario.params.symbol);
          s.scenario = null;
        }
        return;
      case 'drawing:upsert': {
        const body = msg.drawing;
        if (typeof body.id === 'string') {
          this.d.drawings.update(body.id, DrawingPatchSchema.parse(body), s.owner);
        } else {
          const input = DrawingCreateSchema.parse({ author: { type: 'human', name: 'you' }, ...body });
          this.d.drawings.create(input, s.owner);
        }
        return;
      }
      case 'drawing:delete':
        if (!this.d.drawings.delete(msg.id, s.owner)) throw new ApiError(404, 'not_found', `Drawing ${msg.id} not found`);
        return;
      case 'practice:play':
        return this.playPractice(s, msg.sessionId, msg.speed);
      case 'practice:pause': {
        const t = s.practice.get(msg.sessionId);
        if (t) clearInterval(t);
        s.practice.delete(msg.sessionId);
        return;
      }
    }
  }

  private releaseSub(sub: Sub) {
    this.d.feed.release(sub.symbol);
    this.d.insight.unwatch(sub.symbol, sub.tf);
  }

  private async subscribe(s: Session, symbol: string, tf: Timeframe, indicators?: string) {
    let specs: IndicatorSpec[];
    try {
      specs = parseIndicatorSpecs(indicators);
    } catch (e) {
      throw new ApiError(400, 'bad_indicators', e instanceof Error ? e.message : String(e));
    }
    const k = subKey(symbol, tf);
    const existing = s.subs.get(k);
    if (!existing) {
      if (s.verifying.has(k)) return; // the same subscribe is already on its way
      // Count subscriptions still being checked too: a burst sent at once must not slip past the cap.
      if (s.subs.size + s.verifying.size >= MAX_SUBS_PER_SESSION) {
        throw new ApiError(429, 'too_many_subscriptions', `At most ${MAX_SUBS_PER_SESSION} chart subscriptions per connection.`, 'Unsubscribe from charts you no longer show.');
      }
      // Only real symbols get an upstream subscription (made-up ones would pile up at the provider).
      s.verifying.add(k);
      try {
        await this.d.symbols.verify(symbol);
      } finally {
        s.verifying.delete(k);
      }
      if (s.closed || s.subs.has(k)) return;
    }
    const sub: Sub = { symbol, tf, specs, ready: false };
    if (existing) {
      // re-subscribe (e.g. new indicators): keep the refs, resend the snapshot
      s.subs.set(k, sub);
    } else {
      s.subs.set(k, sub);
      this.d.feed.acquire(symbol);
      this.d.insight.watch(symbol, tf);
    }
    await this.d.history.ensureSeeded(symbol, tf);
    if (s.closed || s.subs.get(k) !== sub) return;
    // Built synchronously: nothing can interleave between the snapshot and marking the sub ready,
    // so there are no gaps and no duplicates.
    const snapshot = this.buildSnapshot(symbol, tf, specs);
    s.pendingCandles.delete(k);
    this.send(s, snapshot);
    sub.ready = true;
  }

  buildSnapshot(symbol: string, tf: Timeframe, specs: IndicatorSpec[]) {
    const all = this.d.engine.getCandles(symbol, tf);
    const start = Math.max(0, all.length - SNAPSHOT_CANDLES);
    const candles = all.slice(start);
    const indicators: Record<string, { kind: string; params: number[]; points: ReturnType<typeof toPoints> }> = {};
    for (const spec of specs) {
      const values = computeIndicator(all, spec).slice(start);
      indicators[spec.key] = { kind: spec.kind, params: spec.params, points: toPoints(spec, candles, values) };
    }
    const status = this.d.symbols.marketStatus(symbol);
    return {
      type: 'snapshot',
      symbol,
      tf,
      feed: this.d.feed.feedFor(symbol),
      feedDetail: this.d.feed.detailFor(symbol) ?? null,
      marketStatus: { open: status.open, nextOpen: status.nextOpen, nextClose: status.nextClose, headline: status.headline },
      candles,
      indicators,
      summary: this.d.insight.summary(symbol, tf),
      levels: this.d.insight.levels(symbol, tf),
      events: this.d.insight.events(symbol, tf),
      drawings: this.d.drawings.list(symbol),
      sentAt: Date.now(),
    };
  }

  private unsubscribe(s: Session, symbol: string, tf?: Timeframe) {
    for (const [k, sub] of [...s.subs]) {
      if (sub.symbol !== symbol || (tf && sub.tf !== tf)) continue;
      s.subs.delete(k);
      s.pendingCandles.delete(k);
      this.releaseSub(sub);
    }
    if (!this.watchesSymbol(s, symbol)) s.pendingTicks.delete(symbol);
  }

  // ------------------------------------------------------------------ scenario (live mode)

  private async watchScenario(s: Session, params: ScenarioRequest) {
    await this.d.symbols.verify(params.symbol);
    if (s.closed) return;
    if (s.scenario) this.d.feed.release(s.scenario.params.symbol);
    const seed = params.seed ?? Math.floor(Math.random() * 2 ** 31);
    s.scenario = { params: { ...params, seed }, seed, lastRun: 0, running: false };
    this.d.feed.acquire(params.symbol);
    await this.runScenario(s);
  }

  private onMinuteClose(symbol: string) {
    const now = Date.now();
    for (const s of this.sessions) {
      const w = s.scenario;
      if (!w || w.params.symbol !== symbol || w.running || now - w.lastRun < 5000) continue;
      void this.runScenario(s).catch((e) => this.sendError(s, e));
    }
  }

  private async runScenario(s: Session) {
    const w = s.scenario;
    if (!w || w.running) return;
    w.running = true;
    try {
      // Same seed every run: changes come from the market, not from random noise.
      const result = await this.d.scenario.run({ ...w.params, seed: w.seed });
      w.lastRun = Date.now();
      if (s.scenario === w) this.send(s, { type: 'scenario', ...result, feed: this.d.feed.feedFor(w.params.symbol) });
    } finally {
      w.running = false;
    }
  }

  // ------------------------------------------------------------------ practice play

  private playPractice(s: Session, sessionId: string, speed: number) {
    this.d.practice.get(sessionId); // throws if unknown
    const existing = s.practice.get(sessionId);
    if (existing) clearInterval(existing);
    const interval = Math.max(10, Math.round(1000 / speed));
    const timer = setInterval(() => {
      try {
        const step = this.d.practice.step(sessionId, 1);
        for (const c of step.candles) {
          this.send(s, { type: 'practice:candle', sessionId, candle: c, cursor: step.cursor, remaining: step.remaining, done: step.done });
        }
        if (step.done) {
          clearInterval(timer);
          s.practice.delete(sessionId);
        }
      } catch (e) {
        clearInterval(timer);
        s.practice.delete(sessionId);
        this.sendError(s, e);
      }
    }, interval);
    s.practice.set(sessionId, timer);
  }
}
