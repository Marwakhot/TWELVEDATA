import { CandleStore, type LoadReport, type MergeReport } from './data/CandleStore.js';
import { computeFrame, type Frame, type FrameOptions, type MeasureText } from './frame.js';
import { PriceScale } from './scale/PriceScale.js';
import { TimeScale, type TimeScaleState } from './scale/TimeScale.js';
import { LiveSync, type ApplyOptions, type ApplyOutcome, type ResyncReport } from './live/LiveSync.js';
import type { Bar } from './types.js';

export interface ChartModelOptions {
  intervalMs: number;
  barSpacing?: number;
  minBarSpacing?: number;
  maxBarSpacing?: number;
  /** Empty bar slots kept to the right of the last bar when following live. */
  rightOffsetBars?: number;
  /**
   * Most bars kept in memory. When live bars push the count past it, the oldest are removed, but
   * only while the user is watching the live edge, so history being read is never pulled away.
   * Default 50,000. Pass Infinity to keep everything.
   */
  maxBars?: number;
  frame?: FrameOptions;
}

export const DEFAULT_MAX_BARS = 50_000;

export interface CrosshairInfo {
  /** Snapped x (centre of the bar slot) and raw y, in plot px. */
  x: number;
  y: number;
  /** Open time of the bar slot under the pointer. */
  time: number;
  /** Price at the pointer's y (NaN when the pointer is in the bottom reserve). */
  price: number;
  /** The bar in that slot, or undefined over a gap / beyond the data. */
  bar: Bar | undefined;
}

/**
 * All chart state in one platform-free object: the data, the view (time + price scales),
 * the pointer, and the rules that tie them together. The web layer only forwards input to it
 * and paints what it describes; a Flutter port would wrap this same class.
 *
 * Rules that live here:
 * - live following: if the newest bar is on screen when a new bar arrives, the view moves
 *   with it; if the user has scrolled back into history, the view stays put
 * - timeframe switch keeps the same moment at the right edge (or stays live if it was live)
 * - the view can never be scrolled or zoomed away from the data entirely
 */
export class ChartModel {
  readonly store = new CandleStore();
  readonly time: TimeScale;
  readonly price = new PriceScale();
  /** Rules for the live stream: duplicates, stale updates, misaligned bars, gaps, reconnect resync. */
  readonly live = new LiveSync(this.store, (t) => this.time.isAligned(t));
  rightOffsetBars: number;
  maxBars: number;
  frameOptions: FrameOptions;

  private readonly defaultSpacing: number;
  private pointer: { x: number; y: number } | null = null;
  private axisWidth: number | undefined;
  private lastFrame: Frame | null = null;

  constructor(opts: ChartModelOptions) {
    this.time = new TimeScale(opts.intervalMs, {
      barSpacing: opts.barSpacing,
      minBarSpacing: opts.minBarSpacing,
      maxBarSpacing: opts.maxBarSpacing,
    });
    this.defaultSpacing = this.time.barSpacing;
    this.rightOffsetBars = opts.rightOffsetBars ?? 5;
    this.maxBars = opts.maxBars !== undefined && opts.maxBars > 0 ? opts.maxBars : DEFAULT_MAX_BARS;
    this.frameOptions = opts.frame ?? {};
  }

  get intervalMs(): number {
    return this.time.intervalMs;
  }

  // ---- data ---------------------------------------------------------------

  /**
   * Replace the data. Pass `intervalMs` when the timeframe changes together with the data.
   * First load and "was following live" both land on the live edge; otherwise the view keeps
   * showing the same moment.
   */
  setHistory(bars: readonly Bar[], intervalMs?: number): LoadReport {
    const hadData = this.store.length > 0;
    const wasLive = this.isAtLiveEdge();
    const sameInterval = intervalMs === undefined || intervalMs === this.time.intervalMs;
    if (!sameInterval) this.time.setInterval(intervalMs!);
    // Live updates held during a reconnect are newer than this snapshot: keep them (same timeframe only).
    const pending = this.live.takeBuffer(sameInterval);
    const report = this.store.setHistory(bars);
    // Put the slot grid where these bars start (the newest bar decides, as live bars follow it).
    this.alignToData();
    this.live.replay(pending, this.time.intervalMs);
    if (!hadData || wasLive) this.scrollToLive();
    else this.constrain();
    this.trim();
    return report;
  }

  /**
   * One live bar, under the LiveSync rules. Options: `seq` (the server's sequence number) and
   * `authoritative` (the server's official bar: skips the stale check). A plain number is read as seq.
   */
  update(bar: Bar, opts?: ApplyOptions | number): ApplyOutcome {
    const wasEmpty = this.store.length === 0;
    const wasLive = this.isAtLiveEdge();
    const prevLast = this.store.last()?.t;
    const out = this.live.apply(bar, this.time.intervalMs, opts);
    if (wasEmpty && out.result === 'appended') this.alignToData();
    if (out.result === 'appended') {
      this.follow(prevLast, wasLive);
      this.trim();
    }
    return out;
  }

  /** Reconnect started: hold live updates until endResync. */
  beginResync(): void {
    this.live.beginResync();
  }

  /** Reconnect finished: merge the server's backfill, then apply the held updates. */
  endResync(backfill: readonly Bar[]): ResyncReport {
    const wasLive = this.isAtLiveEdge();
    const prevLast = this.store.last()?.t;
    const wasEmpty = this.store.length === 0;
    const report = this.live.endResync(backfill, this.time.intervalMs);
    if (wasEmpty) this.alignToData();
    if (this.store.last()?.t !== prevLast) this.follow(prevLast, wasLive);
    else this.constrain();
    this.trim();
    return report;
  }

  /** Authoritative bars (e.g. a gap backfill): written as-is, no stale check. */
  merge(bars: readonly Bar[]): MergeReport {
    const wasLive = this.isAtLiveEdge();
    const prevLast = this.store.last()?.t;
    const wasEmpty = this.store.length === 0;
    const report = this.store.merge(bars);
    this.live.countMerge(report);
    if (wasEmpty) this.alignToData();
    if (report.appended > 0) this.follow(prevLast, wasLive);
    else this.constrain();
    return report;
  }

  clear(): void {
    this.store.clear();
    this.live.takeBuffer(false);
    this.pointer = null;
  }

  // ---- view ---------------------------------------------------------------

  /** True when the newest bar is on screen (the user is "watching live"). */
  isAtLiveEdge(): boolean {
    const last = this.store.last();
    if (!last) return true;
    const slot = this.time.timeToSlot(last.t);
    const v = this.time.visibleSlots();
    return slot <= v.to + 0.5 && slot >= v.from - 0.5;
  }

  pan(dx: number): void {
    this.time.pan(dx);
    this.constrain();
  }

  zoom(factor: number, anchorX?: number): void {
    // While watching live, zoom around the newest bar so it never slides off screen.
    const anchor = anchorX ?? this.liveAnchorX();
    this.time.zoom(factor, anchor);
    this.constrain();
  }

  scrollToLive(): void {
    const last = this.store.last();
    if (last) this.time.scrollToTime(last.t, this.rightOffsetBars);
  }

  /** Back to the default zoom, following live. */
  resetView(): void {
    this.time.restore({ ...this.time.state(), barSpacing: this.defaultSpacing });
    this.scrollToLive();
  }

  fitContent(): void {
    const first = this.store.first();
    const last = this.store.last();
    if (first && last) this.time.fit(first.t, last.t, this.rightOffsetBars);
  }

  viewState(): TimeScaleState {
    return this.time.state();
  }

  setViewState(s: TimeScaleState): void {
    this.time.restore({ ...s, width: this.time.width });
    this.constrain();
  }

  // ---- pointer / crosshair -----------------------------------------------

  /** Pointer position relative to the chart's top-left corner, in css px. */
  setPointer(x: number, y: number): void {
    this.pointer = { x, y };
  }

  clearPointer(): void {
    this.pointer = null;
  }

  /** Where the crosshair is, given the last computed frame. Null when the pointer is off the plot. */
  crosshair(): CrosshairInfo | null {
    const p = this.pointer;
    const f = this.lastFrame;
    if (!p || !f) return null;
    const plot = f.layout.plot;
    if (p.x < plot.x || p.x > plot.x + plot.w || p.y < plot.y || p.y > plot.y + plot.h) return null;
    const time = this.time.barTimeAtX(p.x - plot.x);
    const i = this.store.indexOf(time);
    return {
      x: plot.x + this.time.timeToX(time),
      y: p.y,
      time,
      // Below the price area (host panes) there is no price: NaN, and no price label is drawn.
      price: p.y - plot.y <= this.price.height ? this.price.yToPrice(p.y - plot.y) : NaN,
      bar: i >= 0 ? this.store.at(i) : undefined,
    };
  }

  // ---- frame --------------------------------------------------------------

  /** Lay out and autoscale for a canvas of this css size. Remembers the axis width between frames. */
  frame(width: number, height: number, measureText: MeasureText): Frame {
    const f = computeFrame(width, height, this.store, this.time, this.price, measureText, this.frameOptions, this.axisWidth);
    this.axisWidth = f.layout.priceAxis.w;
    this.lastFrame = f;
    return f;
  }

  // ---- internals ----------------------------------------------------------

  private follow(prevLastT: number | undefined, wasLive: boolean): void {
    const last = this.store.last()!;
    if (prevLastT === undefined) {
      this.scrollToLive();
      return;
    }
    if (!wasLive) return; // user is reading history: never yank the view
    const shiftBars = this.time.timeToSlot(last.t) - this.time.timeToSlot(prevLastT);
    this.time.pan(-shiftBars * this.time.barSpacing);
  }

  /** Move the slot grid onto the newest bar's open time (weekly bars on Mondays, 09:30 sessions...). */
  private alignToData(): void {
    const last = this.store.last();
    if (last) this.time.alignTo(last.t);
  }

  /**
   * Keep memory bounded: drop the oldest bars beyond `maxBars`. Only while watching the live edge
   * (someone reading old history keeps it), and never a bar that is on screen.
   */
  private trim(): void {
    const excess = this.store.length - this.maxBars;
    if (excess <= 0 || !this.isAtLiveEdge()) return;
    const firstVisible =
      this.time.width > 0 ? this.store.lowerBound(this.time.slotToTime(Math.floor(this.time.visibleSlots().from) - 1)) : excess;
    const n = this.store.trimFront(Math.min(excess, firstVisible));
    this.live.stats.trimmed += n;
  }

  private liveAnchorX(): number {
    const last = this.store.last();
    if (last && this.isAtLiveEdge()) return this.time.timeToX(last.t);
    return this.time.width / 2;
  }

  /**
   * At least 20% of the plot must show data (min 3 bars). With a fixed 3-bar minimum, a hard
   * fling left a nearly empty chart autoscaled to 3 bars, which looked broken.
   */
  private constrain(): void {
    const first = this.store.first();
    const last = this.store.last();
    if (!first || !last) return;
    const minBars = Math.max(3, Math.floor(this.time.visibleBarCount() * 0.2));
    this.time.constrain(first.t, last.t, minBars);
  }
}
