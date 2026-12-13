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
export declare const DEFAULT_BAR_SPACING = 8;
export declare const DEFAULT_MIN_BAR_SPACING = 0.5;
export declare const DEFAULT_MAX_BAR_SPACING = 60;
export declare class TimeScale {
    private s;
    readonly minBarSpacing: number;
    readonly maxBarSpacing: number;
    constructor(intervalMs: number, opts?: TimeScaleOptions);
    get intervalMs(): number;
    get width(): number;
    get barSpacing(): number;
    get rightSlot(): number;
    get originMs(): number;
    /** A copy of the full state: enough to save, restore or port the view. */
    state(): TimeScaleState;
    restore(state: TimeScaleState): void;
    /**
     * Move the slot grid so that bar open time `t` sits exactly on a slot. The moment at the right
     * edge stays where it is, so the view does not jump.
     */
    alignTo(t: number): void;
    /** True when bar open time `t` sits exactly on a slot of the current grid. */
    isAligned(t: number): boolean;
    /** Resize keeps the right edge where it is, so the live edge stays in view. */
    setWidth(width: number): void;
    /**
     * Timeframe switch: keeps the same moment at the right edge; zoom (px per bar) is unchanged.
     * The grid restarts at the epoch; the next history load aligns it to the new bars.
     */
    setInterval(intervalMs: number): void;
    timeToSlot(t: number): number;
    slotToTime(slot: number): number;
    slotToX(slot: number): number;
    xToSlot(x: number): number;
    timeToX(t: number): number;
    xToTime(x: number): number;
    /** Open time of the bar slot under x (what a crosshair should snap to). */
    barTimeAtX(x: number): number;
    /** Number of bar slots that fit in the plot (may be fractional). */
    visibleBarCount(): number;
    visibleSlots(): Range;
    visibleTimes(): Range;
    /** Pixels per millisecond: used by the time-tick generator. */
    pxPerMs(): number;
    /** Put bar time `t` at the right edge, leaving `rightOffsetBars` empty slots after it. */
    scrollToTime(t: number, rightOffsetBars?: number): void;
    /** Drag by dx pixels. Positive dx (drag right) reveals older bars. */
    pan(dx: number): void;
    /**
     * Zoom by `factor` (>1 zooms in) keeping the slot under `anchorX` fixed on screen.
     * Default anchor is the right edge, so zooming keeps the latest bars in view.
     */
    zoom(factor: number, anchorX?: number): void;
    /** Fit bars [firstT .. lastT] into the plot, with `rightOffsetBars` empty slots at the right. */
    fit(firstT: number, lastT: number, rightOffsetBars?: number): void;
    /**
     * Keep at least `minVisibleBars` of the data [firstT .. lastT] on screen, so the user can
     * never scroll into an empty chart and get lost. Call after pan/zoom.
     */
    constrain(firstT: number, lastT: number, minVisibleBars?: number): void;
    private clampSpacing;
}
