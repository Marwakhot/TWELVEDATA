// TEST FIXTURE ONLY: a live adapter that emits fixture prices every 20 ms for subscribed symbols. Never used by the app.
import { Listeners, type FeedAdapter, type FeedStatus } from '../../src/feed/FeedAdapter.js';
import type { Tick } from '../../src/types.js';
import { synthPrice } from './synthetic.js';

export class FixtureFeed implements FeedAdapter {
  readonly name = 'fixture';
  private ticks = new Listeners<Tick>();
  private statuses = new Listeners<FeedStatus>();
  private active = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  onTick(cb: (t: Tick) => void) {
    this.ticks.add(cb);
  }
  onStatus(cb: (s: FeedStatus) => void) {
    this.statuses.add(cb);
  }

  async connect() {
    this.statuses.emit({ connected: true });
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const s of this.active) this.ticks.emit({ symbol: s, price: synthPrice(s, now), ts: now, receivedAt: now, source: 'live' });
    }, 20);
    this.timer.unref?.();
  }

  subscribe(symbols: string[]) {
    for (const s of symbols) this.active.add(s);
  }

  unsubscribe(symbols: string[]) {
    for (const s of symbols) this.active.delete(s);
  }

  /** Test hook: pretend the upstream connection dropped or came back. */
  setConnected(connected: boolean) {
    this.statuses.emit({ connected });
  }

  /** Test hook: pretend the provider rejected a subscription. */
  reject(symbol: string) {
    this.active.delete(symbol); // a rejected symbol gets no ticks
    this.statuses.emit({ connected: true, rejected: [symbol], detail: 'plan limit' });
  }

  async close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
