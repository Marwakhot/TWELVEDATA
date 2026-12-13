// A simulated market feed for the Dev tab, so the feed tests run offline with no API key.
// It behaves like a real one from the chart's point of view: you ask for history at some
// timeframe, then subscribe and receive the current bar of that timeframe once per tick.
// Aggregating ticks into bars is the HOST's job, not the chart's: the chart just draws bars.
import type { Bar } from 'chart-core';

const MIN = 60_000;

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type SimBar = { t: number; o: number; h: number; l: number; c: number; v: number };
type Sub = { intervalMs: number; cb: (bar: Bar, seq: number) => void };

export class SimFeed {
  readonly symbol: string;
  /** Simulated seconds per real second. */
  speed = 1;
  /** false = the market moves on, but nothing reaches the client. */
  connected = true;
  private readonly vol: number;
  private readonly rand: () => number;
  private readonly subs = new Set<Sub>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private readonly m1: SimBar[] = [];
  private price: number;
  private clock: number;

  /** vol = typical one-minute move. */
  constructor({ symbol, start, vol, seed, historyMinutes = 6 * 24 * 60 }: { symbol: string; start: number; vol: number; seed: number; historyMinutes?: number }) {
    this.symbol = symbol;
    this.vol = vol;
    this.rand = rng(seed);
    // One-minute bars are the base; every other timeframe is built from them.
    const nowMin = Math.floor(Date.now() / MIN) * MIN;
    let c = start;
    for (let i = historyMinutes; i > 0; i--) {
      const o = c;
      c = Math.max(vol, o + (this.rand() - 0.5) * vol * 2);
      const h = Math.max(o, c) + this.rand() * vol * 0.8;
      const l = Math.min(o, c) - this.rand() * vol * 0.8;
      this.m1.push({ t: nowMin - i * MIN, o, h, l, c, v: Math.round(this.rand() * 500) });
    }
    this.price = c;
    this.clock = nowMin;
    this.m1.push({ t: nowMin, o: c, h: c, l: c, c, v: 0 });
  }

  /** All bars at this timeframe, including the still-forming last one. */
  history(intervalMs: number): Bar[] {
    if (intervalMs === MIN) return this.m1.map((b) => ({ ...b }));
    const out: SimBar[] = [];
    for (const b of this.m1) {
      const t = Math.floor(b.t / intervalMs) * intervalMs;
      const cur = out[out.length - 1];
      if (cur && cur.t === t) {
        cur.h = Math.max(cur.h, b.h);
        cur.l = Math.min(cur.l, b.l);
        cur.c = b.c;
        cur.v += b.v;
      } else {
        out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
      }
    }
    return out;
  }

  /** Bars at this timeframe with t >= from: what a REST backfill endpoint would return. */
  historySince(intervalMs: number, from: number): Bar[] {
    return this.history(intervalMs).filter((b) => b.t >= from);
  }

  /** Move the market forward by `ms` WITHOUT delivering anything: the client misses those intervals. */
  skip(ms: number) {
    const step = 10_000;
    for (let done = 0; done < ms; done += step) this.advance(step);
  }

  /** The current (forming) bar at this timeframe. */
  currentBar(intervalMs: number): Bar | null {
    const start = Math.floor(this.clock / intervalMs) * intervalMs;
    let bar: SimBar | null = null;
    for (let i = this.m1.length - 1; i >= 0 && this.m1[i].t >= start; i--) {
      const b = this.m1[i];
      if (!bar) bar = { t: start, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
      else {
        bar.o = b.o;
        bar.h = Math.max(bar.h, b.h);
        bar.l = Math.min(bar.l, b.l);
        bar.v += b.v;
      }
    }
    return bar;
  }

  /** Receive the current bar of `intervalMs` on every tick (about 1 per second). */
  subscribe(intervalMs: number, cb: (bar: Bar, seq: number) => void): () => void {
    const sub = { intervalMs, cb };
    this.subs.add(sub);
    if (!this.timer) this.timer = setInterval(() => this.tick(), 1000);
    return () => {
      this.subs.delete(sub);
      if (this.subs.size === 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
  }

  private tick() {
    this.advance(this.speed * 1000);
    if (!this.connected) return;
    for (const s of this.subs) {
      const bar = this.currentBar(s.intervalMs);
      if (bar) s.cb(bar, ++this.seq);
    }
  }

  private advance(ms: number) {
    this.clock += ms;
    const stepVol = this.vol * Math.sqrt(ms / 60_000);
    this.price = Math.max(this.vol, this.price + (this.rand() - 0.5) * stepVol * 2);
    const p = this.price;
    const minute = Math.floor(this.clock / MIN) * MIN;
    const last = this.m1[this.m1.length - 1];
    if (last.t === minute) {
      last.h = Math.max(last.h, p);
      last.l = Math.min(last.l, p);
      last.c = p;
      last.v += 1;
    } else {
      // new minute(s): open at the previous close, so candles join up
      this.m1.push({ t: minute, o: last.c, h: Math.max(last.c, p), l: Math.min(last.c, p), c: p, v: 1 });
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.subs.clear();
  }
}
