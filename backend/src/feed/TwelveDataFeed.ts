// Live Twelve Data WebSocket adapter: one shared upstream socket, heartbeat, watchdog, reconnect, resubscribe.
import type { FastifyBaseLogger } from 'fastify';
import WebSocket from 'ws';
import type { Tick } from '../types.js';
import { Listeners, type FeedAdapter, type FeedStatus } from './FeedAdapter.js';

export interface TwelveDataFeedOptions {
  url: string;
  apiKey: string;
  log: FastifyBaseLogger;
  heartbeatMs?: number;
  deadAfterMs?: number;
}

export class TwelveDataFeed implements FeedAdapter {
  readonly name = 'twelvedata';
  private ws: WebSocket | null = null;
  private active = new Set<string>();
  private ticks = new Listeners<Tick>();
  private statuses = new Listeners<FeedStatus>();
  private heartbeat: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private attempt = 0;
  private lastMessageAt = 0;
  private closed = false;
  private connected = false;
  private reconnects = 0;
  private failures = new Map<string, string>();
  private lastError: string | null = null;

  constructor(private readonly opts: TwelveDataFeedOptions) {}

  onTick(cb: (t: Tick) => void) {
    this.ticks.add(cb);
  }
  onStatus(cb: (s: FeedStatus) => void) {
    this.statuses.add(cb);
  }

  diagnostics() {
    return {
      connected: this.connected,
      reconnects: this.reconnects,
      lastMessageAgeMs: this.lastMessageAt ? Date.now() - this.lastMessageAt : null,
      subscribed: [...this.active],
      subscribeFailures: Object.fromEntries(this.failures),
      lastError: this.lastError,
    };
  }

  /** Resolves when the first connection opens, or after 5 s (reconnects continue in the background). */
  connect(): Promise<void> {
    this.closed = false;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      const t = setTimeout(finish, 5000);
      t.unref?.();
      this.open(() => {
        clearTimeout(t);
        finish();
      });
    });
  }

  private open(onFirstOpen?: () => void) {
    if (this.closed) return;
    const url = `${this.opts.url}?apikey=${encodeURIComponent(this.opts.apiKey)}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, { handshakeTimeout: 10_000 });
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.on('open', () => {
      this.connected = true;
      this.lastMessageAt = Date.now();
      this.opts.log.info({ reconnects: this.reconnects }, 'twelvedata ws connected');
      this.statuses.emit({ connected: true });
      this.sendSubscribe([...this.active]);
      this.startTimers();
      onFirstOpen?.();
    });

    ws.on('message', (data) => {
      this.lastMessageAt = Date.now();
      this.attempt = 0;
      this.handleMessage(data.toString());
    });

    ws.on('error', (err) => {
      this.lastError = err.message;
      this.opts.log.warn({ err: err.message }, 'twelvedata ws error');
    });

    ws.on('close', (code) => {
      const wasConnected = this.connected;
      this.connected = false;
      this.stopTimers();
      if (this.ws === ws) this.ws = null;
      if (wasConnected) {
        this.opts.log.warn({ code }, 'twelvedata ws closed');
        this.statuses.emit({ connected: false, detail: `closed (${code})` });
      }
      this.scheduleReconnect();
    });
  }

  private handleMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const event = msg.event;
    if (event === 'price') {
      const price = Number(msg.price);
      const tsSec = Number(msg.timestamp);
      const symbol = typeof msg.symbol === 'string' ? msg.symbol.toUpperCase() : '';
      if (!symbol || !Number.isFinite(price) || price <= 0) return;
      const now = Date.now();
      const ts = Number.isFinite(tsSec) && tsSec > 0 ? (tsSec < 1e12 ? tsSec * 1000 : tsSec) : now;
      const tick: Tick = { symbol, price, ts, receivedAt: now, source: 'live' };
      const dv = Number(msg.day_volume);
      if (Number.isFinite(dv) && dv >= 0) tick.dayVolume = dv;
      const bid = Number(msg.bid);
      const ask = Number(msg.ask);
      if (Number.isFinite(bid) && bid > 0) tick.bid = bid;
      if (Number.isFinite(ask) && ask > 0) tick.ask = ask;
      try {
        this.ticks.emit(tick);
      } catch (e) {
        this.opts.log.error({ err: e instanceof Error ? e.message : String(e) }, 'tick handler failed');
      }
    } else if (event === 'subscribe-status') {
      const fails = Array.isArray(msg.fails) ? msg.fails : [];
      const success = Array.isArray(msg.success) ? msg.success : [];
      const symOf = (x: unknown) => (typeof x === 'object' && x && 'symbol' in x ? String((x as { symbol: unknown }).symbol) : String(x)).toUpperCase();
      const accepted = success.map(symOf);
      const rejected = fails.map(symOf);
      for (const sym of accepted) this.failures.delete(sym);
      fails.forEach((f, i) => this.failures.set(rejected[i], JSON.stringify(f)));
      if (accepted.length || rejected.length) this.statuses.emit({ connected: this.connected, accepted, rejected });
      if (fails.length) this.opts.log.warn({ fails }, 'twelvedata subscribe failures');
      else this.opts.log.info({ status: msg.status, count: success.length }, 'twelvedata subscribe-status');
    }
    // heartbeat replies and other events just refresh lastMessageAt
  }

  private send(obj: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(obj));
      } catch (e) {
        this.lastError = e instanceof Error ? e.message : String(e);
      }
    }
  }

  private sendSubscribe(symbols: string[]) {
    if (!symbols.length) return;
    this.send({ action: 'subscribe', params: { symbols: symbols.join(',') } });
  }

  subscribe(symbols: string[]) {
    const fresh = symbols.filter((s) => !this.active.has(s));
    for (const s of fresh) this.active.add(s);
    if (fresh.length) {
      this.opts.log.info({ symbols: fresh }, 'twelvedata subscribe');
      this.sendSubscribe(fresh);
    }
  }

  unsubscribe(symbols: string[]) {
    const gone = symbols.filter((s) => this.active.has(s));
    for (const s of gone) {
      this.active.delete(s);
      this.failures.delete(s);
    }
    if (gone.length) {
      this.opts.log.info({ symbols: gone }, 'twelvedata unsubscribe');
      this.send({ action: 'unsubscribe', params: { symbols: gone.join(',') } });
    }
  }

  private startTimers() {
    this.stopTimers();
    const hb = this.opts.heartbeatMs ?? 10_000;
    const dead = this.opts.deadAfterMs ?? 30_000;
    this.heartbeat = setInterval(() => this.send({ action: 'heartbeat' }), hb);
    this.watchdog = setInterval(() => {
      if (this.ws && Date.now() - this.lastMessageAt > dead) {
        this.opts.log.warn('twelvedata ws silent for too long; reconnecting');
        this.ws.terminate();
      }
    }, 5000);
  }

  private stopTimers() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.watchdog) clearInterval(this.watchdog);
    this.heartbeat = null;
    this.watchdog = null;
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer) return;
    const base = Math.min(15_000, 500 * 2 ** this.attempt);
    const delay = Math.round(base * (0.8 + Math.random() * 0.4));
    this.attempt = Math.min(this.attempt + 1, 10);
    this.reconnects++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stopTimers();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          ws.terminate();
          resolve();
        }, 1000);
        ws.once('close', () => {
          clearTimeout(t);
          resolve();
        });
        try {
          ws.close();
        } catch {
          clearTimeout(t);
          resolve();
        }
      });
    }
  }
}
