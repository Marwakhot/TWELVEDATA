// Ticks → candles for every timeframe, in bounded in-memory ring buffers.
import { createIndicator, type Incremental, type IndicatorSpec, type IndicatorValue } from '../analysis/indicators.js';
import { TF_MS, TIMEFRAMES, bucketStartAt, defaultOrigin, originOf } from '../analysis/time.js';
import type { Bus } from '../bus.js';
import type { Candle, Tick, Timeframe } from '../types.js';

export const LATE_TICK_MS = 2000;

interface Bank {
  inc: Incremental<IndicatorValue>;
  /** t of the last closed candle pushed, or null */
  lastT: number | null;
}

interface Series {
  tf: Timeframe;
  candles: Candle[];
  seeded: boolean;
  seededAt: number;
  /** Grid offset of this series' buckets (see bucketStartAt). Taken from the seeded history. */
  origin: number;
  banks: Map<string, Bank>;
}

interface SymbolState {
  series: Map<Timeframe, Series>;
  lastTick?: Tick;
}

export interface CandleEngineOptions {
  bus: Bus;
  /** Ring buffer size per timeframe (default 2000) */
  cap?: number;
  now?: () => number;
}

export class CandleEngine {
  private symbols = new Map<string, SymbolState>();
  private readonly cap: number;
  private readonly now: () => number;
  private rollTimer: NodeJS.Timeout | null = null;
  ticksProcessed = 0;
  lateApplied = 0;
  lateDropped = 0;

  constructor(private readonly opts: CandleEngineOptions) {
    this.cap = opts.cap ?? 2000;
    this.now = opts.now ?? Date.now;
  }

  start(intervalMs = 1000) {
    this.stop();
    this.rollTimer = setInterval(() => {
      try {
        this.roll(this.now());
      } catch {
        // never let the roll loop die
      }
    }, intervalMs);
    this.rollTimer.unref?.();
  }

  stop() {
    if (this.rollTimer) clearInterval(this.rollTimer);
    this.rollTimer = null;
  }

  private state(symbol: string): SymbolState {
    let s = this.symbols.get(symbol);
    if (!s) {
      s = { series: new Map() };
      for (const tf of TIMEFRAMES) s.series.set(tf, { tf, candles: [], seeded: false, seededAt: 0, origin: defaultOrigin(tf), banks: new Map() });
      this.symbols.set(symbol, s);
    }
    return s;
  }

  private series(symbol: string, tf: Timeframe): Series {
    return this.state(symbol).series.get(tf)!;
  }

  hasSymbol(symbol: string): boolean {
    return this.symbols.has(symbol);
  }

  listSymbols(): string[] {
    return [...this.symbols.keys()];
  }

  drop(symbol: string) {
    this.symbols.delete(symbol);
  }

  private trim(s: Series) {
    if (s.candles.length > this.cap) s.candles.splice(0, s.candles.length - this.cap);
  }

  private emitUpdate(symbol: string, tf: Timeframe, c: Candle) {
    this.opts.bus.emit('candle:update', { symbol, tf, candle: { ...c } });
  }

  private emitClose(symbol: string, tf: Timeframe, c: Candle) {
    this.opts.bus.emit('candle:close', { symbol, tf, candle: { ...c } });
  }

  // A quiet period simply has no candle: the engine never invents flat candles to fill it.
  /** Close the last candle once its time is over. */
  private advance(symbol: string, s: Series) {
    const last = s.candles[s.candles.length - 1];
    if (!last || last.closed) return;
    last.closed = true;
    this.emitClose(symbol, s.tf, last);
  }

  onTick(tick: Tick) {
    if (!Number.isFinite(tick.price) || tick.price <= 0 || !Number.isFinite(tick.ts)) return;
    this.ticksProcessed++;
    const st = this.state(tick.symbol);
    // Equities report cumulative day volume; turn it into per-candle volume deltas.
    let volDelta: number | null = null;
    if (tick.dayVolume !== undefined && Number.isFinite(tick.dayVolume)) {
      const prevDv = st.lastTick?.dayVolume;
      volDelta = prevDv !== undefined && tick.dayVolume >= prevDv ? tick.dayVolume - prevDv : 0;
    }
    st.lastTick = tick;
    for (const tf of TIMEFRAMES) {
      const s = st.series.get(tf)!;
      const b = bucketStartAt(tick.ts, tf, s.origin);
      const last = s.candles[s.candles.length - 1];
      if (!last || b > last.t) {
        if (last) this.advance(tick.symbol, s);
        // New bucket: o = h = l = c = tick price.
        const c: Candle = { t: b, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v: volDelta, n: 1, closed: false };
        s.candles.push(c);
        this.trim(s);
        this.emitUpdate(tick.symbol, tf, c);
      } else if (b === last.t) {
        if (last.closed) {
          // tick for a candle that is already closed (e.g. seeded after its end): late-tick rules apply
          if (tick.receivedAt - (last.t + TF_MS[tf]) <= LATE_TICK_MS) {
            this.applyTick(last, tick.price, volDelta);
            s.banks.forEach((bank) => (bank.lastT = null));
            this.lateApplied++;
            this.emitClose(tick.symbol, tf, last);
          } else this.lateDropped++;
          continue;
        }
        this.applyTick(last, tick.price, volDelta);
        this.emitUpdate(tick.symbol, tf, last);
      } else {
        // late / out-of-order tick: accept only for the previous bucket, within 2 s of its end
        const prev = s.candles[s.candles.length - 2];
        if (prev && prev.t === b && tick.receivedAt - last.t <= LATE_TICK_MS) {
          this.applyTick(prev, tick.price, volDelta);
          s.banks.forEach((bank) => (bank.lastT = null)); // force indicator rebuild
          this.lateApplied++;
          this.emitClose(tick.symbol, tf, prev);
        } else {
          this.lateDropped++;
        }
      }
    }
  }

  private applyTick(c: Candle, price: number, volDelta: number | null = null) {
    if (price > c.h) c.h = price;
    if (price < c.l) c.l = price;
    c.c = price;
    c.n++;
    if (volDelta !== null) c.v = (c.v ?? 0) + volDelta;
  }

  /** Clock-driven close: mark finished candles closed. It never invents new candles (no ticks = no candle). */
  roll(now: number) {
    for (const [symbol, st] of this.symbols) {
      for (const s of st.series.values()) {
        const last = s.candles[s.candles.length - 1];
        if (!last || last.closed) continue;
        const cur = bucketStartAt(now, s.tf, s.origin);
        if (cur <= last.t) continue;
        if (now - cur < LATE_TICK_MS) continue; // grace period for late ticks of the previous bucket
        this.advance(symbol, s);
      }
    }
  }

  /**
   * Seed a timeframe from history. History older than the first in-memory candle is prepended; a history candle in
   * the same bucket as the first in-memory candle is merged (true open/high/low from history, live close).
   * replace=true discards in-memory candles first (used to refresh stale seeds of unsubscribed symbols).
   */
  seed(symbol: string, tf: Timeframe, history: readonly Candle[], replace = false) {
    const s = this.series(symbol, tf);
    if (replace) s.candles = [];
    const now = this.now();
    const tfMs = TF_MS[tf];
    const hist = [...history].filter((c) => Number.isFinite(c.c) && c.c > 0).sort((a, b) => a.t - b.t);
    // Live candles must sit on the same grid as the history (stock 1h/4h bars open at the session
    // open, e.g. 14:30 UTC). Take the grid from the newest history bar; live candles built on the
    // old grid before seeding are dropped (the next ticks rebuild the current one).
    const newest = hist[hist.length - 1];
    if (newest) {
      const origin = originOf(newest.t, tf);
      if (origin !== s.origin) {
        s.origin = origin;
        s.candles = s.candles.filter((c) => originOf(c.t, tf) === origin);
      }
    }
    const live = s.candles;
    const firstLiveT = live.length ? live[0].t : Infinity;
    const older: Candle[] = [];
    for (const c of hist) {
      if (c.t < firstLiveT) older.push({ ...c, closed: live.length ? true : c.t + tfMs <= now });
      else if (c.t === firstLiveT && live.length) {
        const l = live[0];
        l.o = c.o;
        l.h = Math.max(l.h, c.h);
        l.l = Math.min(l.l, c.l);
        if (l.v === null && c.v !== null) l.v = c.v;
      }
    }
    // dedupe
    const merged = older.filter((c, i) => i === 0 || c.t !== older[i - 1].t).concat(live);
    // only the very last candle may be open
    for (let i = 0; i < merged.length - 1; i++) merged[i].closed = true;
    s.candles = merged;
    this.trim(s);
    s.seeded = true;
    s.seededAt = now;
    s.banks.forEach((bank) => (bank.lastT = null));
  }

  isSeeded(symbol: string, tf: Timeframe): boolean {
    return this.symbols.get(symbol)?.series.get(tf)?.seeded ?? false;
  }

  seededAt(symbol: string, tf: Timeframe): number {
    return this.symbols.get(symbol)?.series.get(tf)?.seededAt ?? 0;
  }

  /** All candles (oldest first), the last one may be open. Returns a copy of the array (candles are shared). */
  getCandles(symbol: string, tf: Timeframe): Candle[] {
    const s = this.symbols.get(symbol)?.series.get(tf);
    return s ? s.candles.slice() : [];
  }

  getClosed(symbol: string, tf: Timeframe): Candle[] {
    const c = this.getCandles(symbol, tf);
    if (c.length && !c[c.length - 1].closed) c.pop();
    return c;
  }

  /** Close of the newest 1m candle (open or closed): the latest known price, or null. */
  lastClose(symbol: string): number | null {
    const s = this.symbols.get(symbol)?.series.get('1m');
    const last = s?.candles[s.candles.length - 1];
    return last ? last.c : null;
  }

  getLive(symbol: string, tf: Timeframe): Candle | undefined {
    const s = this.symbols.get(symbol)?.series.get(tf);
    const last = s?.candles[s.candles.length - 1];
    return last && !last.closed ? last : undefined;
  }

  lastTick(symbol: string): Tick | undefined {
    return this.symbols.get(symbol)?.lastTick;
  }

  lastPrice(symbol: string): number | undefined {
    const st = this.symbols.get(symbol);
    if (!st) return undefined;
    if (st.lastTick) return st.lastTick.price;
    for (const tf of TIMEFRAMES) {
      const s = st.series.get(tf)!;
      if (s.candles.length) return s.candles[s.candles.length - 1].c;
    }
    return undefined;
  }

  /** Latest indicator values via the cached incremental states: committed closed candles + peek() at the live one. */
  latestIndicators(symbol: string, tf: Timeframe, specs: readonly IndicatorSpec[]): Record<string, IndicatorValue> {
    const out: Record<string, IndicatorValue> = {};
    if (!specs.length) return out;
    const s = this.symbols.get(symbol)?.series.get(tf);
    if (!s) {
      for (const sp of specs) out[sp.key] = null;
      return out;
    }
    const candles = s.candles;
    const last = candles[candles.length - 1];
    const closedEnd = last && !last.closed ? candles.length - 1 : candles.length;
    for (const spec of specs) {
      let bank = s.banks.get(spec.key);
      if (!bank) {
        bank = { inc: createIndicator(spec), lastT: null };
        s.banks.set(spec.key, bank);
      }
      this.syncBank(bank, spec, candles, closedEnd);
      out[spec.key] = last && !last.closed ? bank.inc.peek(last) : bank.inc.value();
    }
    // bound the number of cached banks per series
    if (s.banks.size > 24) {
      const keep = new Set(specs.map((x) => x.key));
      for (const k of s.banks.keys()) if (!keep.has(k) && s.banks.size > 24) s.banks.delete(k);
    }
    return out;
  }

  private syncBank(bank: Bank, spec: IndicatorSpec, candles: readonly Candle[], closedEnd: number) {
    if (closedEnd === 0) {
      bank.inc = createIndicator(spec);
      bank.lastT = null;
      return;
    }
    const lastClosedT = candles[closedEnd - 1].t;
    if (bank.lastT === lastClosedT) return;
    let from = -1;
    if (bank.lastT !== null) {
      // find where we left off (usually 1 candle back)
      for (let i = closedEnd - 1; i >= 0 && i >= closedEnd - 50; i--) {
        if (candles[i].t === bank.lastT) {
          from = i + 1;
          break;
        }
      }
    }
    if (from < 0) {
      bank.inc = createIndicator(spec);
      from = 0;
    }
    for (let i = from; i < closedEnd; i++) bank.inc.push(candles[i]);
    bank.lastT = lastClosedT;
  }

  stats() {
    return {
      symbols: this.symbols.size,
      ticksProcessed: this.ticksProcessed,
      lateApplied: this.lateApplied,
      lateDropped: this.lateDropped,
    };
  }
}
