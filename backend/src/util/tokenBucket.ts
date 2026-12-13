import { UpstreamError } from '../errors.js';

const WINDOW_MS = 60_000;

/**
 * Rate limiter for upstream REST calls: at most `perMinute` calls in ANY rolling 60 s window.
 * (A classic token bucket allows a full burst plus refills inside one minute, i.e. up to 2× the plan limit,
 * which Twelve Data answers with 429. A sliding window can never exceed the plan's per-minute credits.)
 * acquire() waits (up to maxWaitMs) for a free slot.
 */
export class TokenBucket {
  private calls: number[] = [];
  private blockedUntil = 0;
  private queue: { resolve: () => void; reject: (e: Error) => void; deadline: number }[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly perMinute: number,
    private readonly maxWaitMs = 45_000,
    private readonly maxQueue = 50,
  ) {}

  private prune(now = Date.now()) {
    while (this.calls.length && now - this.calls[0] >= WINDOW_MS) this.calls.shift();
  }

  private available(now = Date.now()): number {
    this.prune(now);
    if (now < this.blockedUntil) return 0;
    return Math.max(0, Math.floor(this.perMinute) - this.calls.length);
  }

  /** Called when upstream answers 429: stop spending for a while. */
  penalize(ms = 60_000) {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + ms);
  }

  /** True if a call could be made now while leaving `reserve` slots for interactive requests. */
  canSpend(reserve = 0): boolean {
    return this.queue.length === 0 && this.available() >= 1 + reserve;
  }

  tryTake(): boolean {
    const now = Date.now();
    if (this.queue.length || this.available(now) < 1) return false;
    this.calls.push(now);
    return true;
  }

  acquire(): Promise<void> {
    if (this.tryTake()) return Promise.resolve();
    if (this.queue.length >= this.maxQueue) {
      return Promise.reject(new UpstreamError('REST rate limit queue is full', 'rate_limited'));
    }
    return new Promise<void>((resolve, reject) => {
      this.queue.push({ resolve, reject, deadline: Date.now() + this.maxWaitMs });
      this.schedule();
    });
  }

  private schedule() {
    if (this.timer) return;
    const now = Date.now();
    // wake when the oldest call leaves the window (or the 429 block ends), at least every 250 ms
    let wait = 250;
    if (now < this.blockedUntil) wait = Math.max(wait, Math.min(this.blockedUntil - now, 1000));
    else if (this.calls.length) wait = Math.max(50, Math.min(1000, this.calls[0] + WINDOW_MS - now));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.drain();
    }, wait);
    this.timer.unref?.();
  }

  private drain() {
    const now = Date.now();
    this.queue = this.queue.filter((w) => {
      if (w.deadline <= now) {
        w.reject(new UpstreamError('Timed out waiting for the REST rate limiter', 'rate_limited'));
        return false;
      }
      return true;
    });
    while (this.queue.length && this.available(now) >= 1) {
      this.calls.push(now);
      this.queue.shift()!.resolve();
    }
    if (this.queue.length) this.schedule();
  }

  state() {
    const now = Date.now();
    return {
      perMinute: this.perMinute,
      tokens: this.available(now),
      usedLastMinute: this.calls.length,
      queued: this.queue.length,
      blockedForMs: Math.max(0, this.blockedUntil - now),
    };
  }

  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const w of this.queue) w.reject(new UpstreamError('shutting down', 'unavailable'));
    this.queue = [];
  }
}
