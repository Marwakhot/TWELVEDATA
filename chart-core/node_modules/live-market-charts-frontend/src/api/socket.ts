// One WebSocket for the whole app: reconnect with backoff, ref-counted subscriptions, resubscribe, ping/latency.
import { CLIENT_ID, WS_URL } from '../config';
import { recordPong } from '../lib/perf';
import type { Timeframe } from '../shared/types';
import type { MsgOf, ScenarioParams, ServerMsg, ServerMsgType } from './types';

type Handler<T extends ServerMsgType> = (msg: MsgOf<T>) => void;
type AnyHandler = (msg: ServerMsg) => void;

interface SubEntry {
  symbol: string;
  tf: Timeframe;
  refs: number;
  indicators?: string;
}

const MIN_BACKOFF = 500;
const MAX_BACKOFF = 8000;
const PING_MS = 10_000;

export const subKey = (symbol: string, tf: Timeframe) => `${symbol}|${tf}`;

class MarketSocket {
  private ws: WebSocket | null = null;
  private handlers = new Map<ServerMsgType, Set<AnyHandler>>();
  private statusCbs = new Set<(connected: boolean) => void>();
  private subs = new Map<string, SubEntry>();
  private scenario: ScenarioParams | null = null;
  private queue: string[] = [];
  private backoff = MIN_BACKOFF;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private everConnected = false;
  connected = false;

  start() {
    if (this.started) return;
    this.started = true;
    this.open();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.retryNow);
      document.addEventListener('visibilitychange', this.onVisible);
    }
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible' && !this.connected) this.retryNow();
  };

  private retryNow = () => {
    if (this.connected || !this.started) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.backoff = MIN_BACKOFF;
    this.open();
  };

  private open() {
    if (this.ws) {
      this.ws.onopen = this.ws.onclose = this.ws.onerror = this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${WS_URL}${WS_URL.includes('?') ? '&' : '?'}clientId=${encodeURIComponent(CLIENT_ID)}`);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.everConnected = true;
      this.backoff = MIN_BACKOFF;
      for (const s of this.subs.values()) this.rawSend(this.subscribeMsg(s));
      if (this.scenario) this.rawSend(JSON.stringify({ type: 'scenario:watch', params: this.scenario }));
      const q = this.queue;
      this.queue = [];
      for (const m of q) this.rawSend(m);
      this.ping();
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.ping(), PING_MS);
      this.emitStatus();
    };
    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as ServerMsg;
      } catch {
        return;
      }
      if (msg.type === 'pong' && typeof msg.clientTs === 'number') recordPong(msg.clientTs, msg.serverTs);
      const hs = this.handlers.get(msg.type);
      if (hs) {
        for (const h of hs) {
          try {
            h(msg);
          } catch (e) {
            console.error('socket handler failed', msg.type, e);
          }
        }
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      const was = this.connected;
      this.connected = false;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (was) this.emitStatus();
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows and handles the reconnect
    };
  }

  private scheduleReconnect() {
    if (!this.started || this.reconnectTimer) return;
    const jitter = Math.random() * 200;
    const wait = this.backoff + jitter;
    this.backoff = Math.min(MAX_BACKOFF, this.backoff * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, wait);
  }

  private emitStatus() {
    for (const cb of this.statusCbs) cb(this.connected);
  }

  /** True once the first connection succeeded (used to avoid a "Reconnecting" banner during the first load). */
  get hasConnected() {
    return this.everConnected;
  }

  private ping() {
    this.rawSend(JSON.stringify({ type: 'ping', clientTs: Date.now() }));
  }

  private rawSend(s: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(s);
      return true;
    } catch {
      return false;
    }
  }

  /** Send a message now, or queue it (max 50) until the socket is open. */
  send(msg: Record<string, unknown>) {
    const s = JSON.stringify(msg);
    if (!this.rawSend(s)) {
      this.queue.push(s);
      if (this.queue.length > 50) this.queue.shift();
    }
  }

  on<T extends ServerMsgType>(type: T, handler: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const h = handler as unknown as AnyHandler;
    set.add(h);
    return () => {
      set!.delete(h);
    };
  }

  onStatus(cb: (connected: boolean) => void): () => void {
    this.statusCbs.add(cb);
    return () => {
      this.statusCbs.delete(cb);
    };
  }

  private subscribeMsg(s: SubEntry): string {
    return JSON.stringify({ type: 'subscribe', symbol: s.symbol, tf: s.tf, ...(s.indicators ? { indicators: s.indicators } : {}) });
  }

  /**
   * Ref-counted subscription. Returns a release function.
   * `indicators` (when given) replaces the key's indicator list, so agent-facing chart-state matches the chart.
   */
  subscribe(symbol: string, tf: Timeframe, indicators?: string): () => void {
    const k = subKey(symbol, tf);
    let e = this.subs.get(k);
    if (e) {
      e.refs++;
      if (indicators !== undefined && indicators !== e.indicators) {
        e.indicators = indicators;
        this.rawSend(this.subscribeMsg(e));
      }
    } else {
      e = { symbol, tf, refs: 1, indicators };
      this.subs.set(k, e);
      this.rawSend(this.subscribeMsg(e));
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.subs.get(k);
      if (!cur) return;
      cur.refs--;
      if (cur.refs <= 0) {
        this.subs.delete(k);
        this.rawSend(JSON.stringify({ type: 'unsubscribe', symbol, tf }));
      }
    };
  }

  /** Update the indicator list of an existing subscription (re-sends subscribe → fresh snapshot). */
  setIndicators(symbol: string, tf: Timeframe, indicators: string) {
    const e = this.subs.get(subKey(symbol, tf));
    if (!e || e.indicators === indicators) return;
    e.indicators = indicators;
    this.rawSend(this.subscribeMsg(e));
  }

  watchScenario(params: ScenarioParams) {
    this.scenario = params;
    this.rawSend(JSON.stringify({ type: 'scenario:watch', params }));
  }

  unwatchScenario() {
    if (!this.scenario) return;
    this.scenario = null;
    this.rawSend(JSON.stringify({ type: 'scenario:unwatch' }));
  }
}

export const socket = new MarketSocket();
