// App-wide typed event bus. Producers (feed, engine, stores, insight) emit; consumers (ClientHub, SSE) listen.
import { EventEmitter } from 'node:events';
import type { MarketEvent } from './analysis/events.js';
import type { Levels } from './analysis/levels.js';
import type { ChartSummary } from './analysis/summary.js';
import type { Candle, Drawing, FeedMode, Tick, Timeframe } from './types.js';
import type { Alert } from './state/AlertStore.js';

export interface BusEvents {
  tick: Tick;
  'candle:update': { symbol: string; tf: Timeframe; candle: Candle };
  'candle:close': { symbol: string; tf: Timeframe; candle: Candle };
  summary: { symbol: string; tf: Timeframe; summary: ChartSummary };
  event: { symbol: string; tf: Timeframe; event: MarketEvent };
  levels: { symbol: string; tf: Timeframe; levels: Levels };
  'drawing:upsert': { symbol: string; drawing: Drawing };
  'drawing:delete': { symbol: string; id: string };
  /** owner: the browser that created the alert; undefined for drawing alerts and agent alerts. */
  'alert:triggered': { symbol: string; alert: Alert; message: string; price: number; owner?: string };
  status: { feed: FeedMode; connected: boolean; detail?: string; symbol?: string };
}

export class Bus {
  private ee = new EventEmitter();
  constructor() {
    this.ee.setMaxListeners(0);
  }
  on<K extends keyof BusEvents>(event: K, cb: (payload: BusEvents[K]) => void): () => void {
    const wrapped = (p: BusEvents[K]) => {
      try {
        cb(p);
      } catch (err) {
        // A failing consumer must never break producers.
        this.ee.emit('listenerError', err);
      }
    };
    this.ee.on(event, wrapped);
    return () => this.ee.off(event, wrapped);
  }
  emit<K extends keyof BusEvents>(event: K, payload: BusEvents[K]): void {
    this.ee.emit(event, payload);
  }
  onListenerError(cb: (err: unknown) => void) {
    this.ee.on('listenerError', cb);
  }
}
