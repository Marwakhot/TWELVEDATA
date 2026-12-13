import type { Range } from '../types.js';

/**
 * Maps time to x pixels.
 *
 * Model: time is cut into fixed slots of `intervalMs` (one slot = one bar), starting at `originMs`.
 *   slot(t) = (t - originMs) / intervalMs          (a float; bar open times are whole numbers)
 *   x(slot) = width - (rightSlot - slot) * barSpacing
 * So the whole view is described by just two numbers: `barSpacing` (zoom: pixels per bar)
 * and `rightSlot` (scroll: which slot sits at the right edge). A bar's x is the centre of its slot.
 *
 * Why slots of real time and not "bar index" (what TradingView does):
 * a missing interval stays visible as an empty slot instead of silently squeezing the
 * bars on each side together. The chart shows the gap honestly, and an x position always
 * means the same time no matter which bars happen to be loaded.
 * Trade-off: markets that close (weekends, nights) show those closures as empty space.
 *
 * Why `originMs`: counting slots from 1 Jan 1970 (a Thursday) only fits bars that open on that
 * grid. Weekly bars open on Mondays and many stock bars open at 09:30 New York time, so their
 * open times fell between slots and hover/click never found them. The origin moves the grid to
 * where the real bars start (it is the bars' open time modulo the interval, in [0, intervalMs)).
 */
export interface TimeScaleState {
  intervalMs: number;
  /** Plot width in px. */
  width: number;
  /** Pixels per bar (the zoom level). */
  barSpacing: number;
  /** Slot at the right edge of the plot (the scroll position). */
  rightSlot: number;
  /** Where the slot grid starts, in ms (0 = the Unix epoch). Optional when restoring older saved states. */
  originMs?: number;
}

export interface TimeScaleOptions {
  barSpacing?: number;
  minBarSpacing?: number;
  maxBarSpacing?: number;
}

export const DEFAULT_BAR_SPACING = 8;
export const DEFAULT_MIN_BAR_SPACING = 0.5;
export const DEFAULT_MAX_BAR_SPACING = 60;

export class TimeScale {
  private s: TimeScaleState;
  readonly minBarSpacing: number;
  readonly maxBarSpacing: number;

  constructor(intervalMs: number, opts: TimeScaleOptions = {}) {
    assertInterval(intervalMs);
    this.minBarSpacing = opts.minBarSpacing ?? DEFAULT_MIN_BAR_SPACING;
    this.maxBarSpacing = opts.maxBarSpacing ?? DEFAULT_MAX_BAR_SPACING;
    this.s = {
      intervalMs,
      width: 0,
      barSpacing: this.clampSpacing(opts.barSpacing ?? DEFAULT_BAR_SPACING),
      rightSlot: 0,
      originMs: 0,
    };
  }

  get intervalMs(): number {
    return this.s.intervalMs;
  }
  get width(): number {
    return this.s.width;
  }
  get barSpacing(): number {
    return this.s.barSpacing;
  }
  get rightSlot(): number {
    return this.s.rightSlot;
  }
  get originMs(): number {
    return this.s.originMs ?? 0;
  }

  /** A copy of the full state: enough to save, restore or port the view. */
  state(): TimeScaleState {
    return { ...this.s };
  }

  restore(state: TimeScaleState): void {
    assertInterval(state.intervalMs);
    this.s = {
      intervalMs: state.intervalMs,
      width: Math.max(0, state.width),
      barSpacing: this.clampSpacing(state.barSpacing),
      rightSlot: state.rightSlot,
      originMs: state.originMs !== undefined && Number.isFinite(state.originMs) ? normOrigin(state.originMs, state.intervalMs) : normOrigin(this.originMs, state.intervalMs),
    };
  }

  /**
   * Move the slot grid so that bar open time `t` sits exactly on a slot. The moment at the right
   * edge stays where it is, so the view does not jump.
   */
  alignTo(t: number): void {
    if (!Number.isFinite(t)) return;
    const next = normOrigin(t, this.s.intervalMs);
    if (next === this.originMs) return;
    const rightTime = this.slotToTime(this.s.rightSlot);
    this.s.originMs = next;
    this.s.rightSlot = this.timeToSlot(rightTime);
  }

  /** True when bar open time `t` sits exactly on a slot of the current grid. */
  isAligned(t: number): boolean {
    return normOrigin(t, this.s.intervalMs) === this.originMs;
  }

  /** Resize keeps the right edge where it is, so the live edge stays in view. */
  setWidth(width: number): void {
    this.s.width = Math.max(0, width);
  }

  /**
   * Timeframe switch: keeps the same moment at the right edge; zoom (px per bar) is unchanged.
   * The grid restarts at the epoch; the next history load aligns it to the new bars.
   */
  setInterval(intervalMs: number): void {
    assertInterval(intervalMs);
    const rightTime = this.slotToTime(this.s.rightSlot);
    this.s.intervalMs = intervalMs;
    this.s.originMs = normOrigin(this.originMs, intervalMs);
    this.s.rightSlot = this.timeToSlot(rightTime);
  }

  // ---- conversions --------------------------------------------------------

  timeToSlot(t: number): number {
    return (t - this.originMs) / this.s.intervalMs;
  }
  slotToTime(slot: number): number {
    return slot * this.s.intervalMs + this.originMs;
  }
  slotToX(slot: number): number {
    return this.s.width - (this.s.rightSlot - slot) * this.s.barSpacing;
  }
  xToSlot(x: number): number {
    return this.s.rightSlot - (this.s.width - x) / this.s.barSpacing;
  }
  timeToX(t: number): number {
    return this.slotToX(this.timeToSlot(t));
  }
  xToTime(x: number): number {
    return this.slotToTime(this.xToSlot(x));
  }
  /** Open time of the bar slot under x (what a crosshair should snap to). */
  barTimeAtX(x: number): number {
    return this.slotToTime(Math.round(this.xToSlot(x)));
  }

  // ---- what is visible ----------------------------------------------------

  /** Number of bar slots that fit in the plot (may be fractional). */
  visibleBarCount(): number {
    return this.s.width / this.s.barSpacing;
  }
  visibleSlots(): Range {
    return { from: this.s.rightSlot - this.visibleBarCount(), to: this.s.rightSlot };
  }
  visibleTimes(): Range {
    const v = this.visibleSlots();
    return { from: this.slotToTime(v.from), to: this.slotToTime(v.to) };
  }
  /** Pixels per millisecond: used by the time-tick generator. */
  pxPerMs(): number {
    return this.s.barSpacing / this.s.intervalMs;
  }

  // ---- moving the view ----------------------------------------------------

  /** Put bar time `t` at the right edge, leaving `rightOffsetBars` empty slots after it. */
  scrollToTime(t: number, rightOffsetBars = 0): void {
    this.s.rightSlot = this.timeToSlot(t) + rightOffsetBars;
  }

  /** Drag by dx pixels. Positive dx (drag right) reveals older bars. */
  pan(dx: number): void {
    this.s.rightSlot -= dx / this.s.barSpacing;
  }

  /**
   * Zoom by `factor` (>1 zooms in) keeping the slot under `anchorX` fixed on screen.
   * Default anchor is the right edge, so zooming keeps the latest bars in view.
   */
  zoom(factor: number, anchorX: number = this.s.width): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    const anchorSlot = this.xToSlot(anchorX);
    this.s.barSpacing = this.clampSpacing(this.s.barSpacing * factor);
    this.s.rightSlot = anchorSlot + (this.s.width - anchorX) / this.s.barSpacing;
  }

  /** Fit bars [firstT .. lastT] into the plot, with `rightOffsetBars` empty slots at the right. */
  fit(firstT: number, lastT: number, rightOffsetBars = 0): void {
    const bars = Math.max(1, (lastT - firstT) / this.s.intervalMs + 1 + rightOffsetBars);
    if (this.s.width > 0) this.s.barSpacing = this.clampSpacing(this.s.width / bars);
    this.s.rightSlot = this.timeToSlot(lastT) + rightOffsetBars + 0.5;
  }

  /**
   * Keep at least `minVisibleBars` of the data [firstT .. lastT] on screen, so the user can
   * never scroll into an empty chart and get lost. Call after pan/zoom.
   */
  constrain(firstT: number, lastT: number, minVisibleBars = 2): void {
    // No width yet (chart not laid out): there is no view to keep data in. Clamping now would
    // shift a view the caller set up on purpose (for example "show the latest bars" before first layout).
    if (!(this.s.width > 0)) return;
    const first = this.timeToSlot(firstT);
    const last = this.timeToSlot(lastT);
    const m = Math.min(minVisibleBars, last - first);
    const lo = first + m; // right edge may not go further left than this
    const hi = last - m + this.visibleBarCount(); // ...nor further right than this
    if (lo > hi) return;
    if (this.s.rightSlot < lo) this.s.rightSlot = lo;
    else if (this.s.rightSlot > hi) this.s.rightSlot = hi;
  }

  private clampSpacing(v: number): number {
    return Math.min(this.maxBarSpacing, Math.max(this.minBarSpacing, v));
  }
}

/** `t` modulo `intervalMs`, always in [0, intervalMs). */
function normOrigin(t: number, intervalMs: number): number {
  const r = t % intervalMs;
  return r < 0 ? r + intervalMs : r;
}

function assertInterval(ms: number): void {
  if (!(ms > 0) || !Number.isFinite(ms)) throw new RangeError(`intervalMs must be a positive number, got ${ms}`);
}
