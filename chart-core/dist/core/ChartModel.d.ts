import { CandleStore, type LoadReport, type MergeReport } from './data/CandleStore.js';
import { type Frame, type FrameOptions, type MeasureText } from './frame.js';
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
export declare const DEFAULT_MAX_BARS = 50000;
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
export declare class ChartModel {
    readonly store: CandleStore;
    readonly time: TimeScale;
    readonly price: PriceScale;
    /** Rules for the live stream: duplicates, stale updates, misaligned bars, gaps, reconnect resync. */
    readonly live: LiveSync;
    rightOffsetBars: number;
    maxBars: number;
    frameOptions: FrameOptions;
    private readonly defaultSpacing;
    private pointer;
    private axisWidth;
    private lastFrame;
    constructor(opts: ChartModelOptions);
    get intervalMs(): number;
    /**
     * Replace the data. Pass `intervalMs` when the timeframe changes together with the data.
     * First load and "was following live" both land on the live edge; otherwise the view keeps
     * showing the same moment.
     */
    setHistory(bars: readonly Bar[], intervalMs?: number): LoadReport;
    /**
     * One live bar, under the LiveSync rules. Options: `seq` (the server's sequence number) and
     * `authoritative` (the server's official bar: skips the stale check). A plain number is read as seq.
     */
    update(bar: Bar, opts?: ApplyOptions | number): ApplyOutcome;
    /** Reconnect started: hold live updates until endResync. */
    beginResync(): void;
    /** Reconnect finished: merge the server's backfill, then apply the held updates. */
    endResync(backfill: readonly Bar[]): ResyncReport;
    /** Authoritative bars (e.g. a gap backfill): written as-is, no stale check. */
    merge(bars: readonly Bar[]): MergeReport;
    clear(): void;
    /** True when the newest bar is on screen (the user is "watching live"). */
    isAtLiveEdge(): boolean;
    pan(dx: number): void;
    zoom(factor: number, anchorX?: number): void;
    scrollToLive(): void;
    /** Back to the default zoom, following live. */
    resetView(): void;
    fitContent(): void;
    viewState(): TimeScaleState;
    setViewState(s: TimeScaleState): void;
    /** Pointer position relative to the chart's top-left corner, in css px. */
    setPointer(x: number, y: number): void;
    clearPointer(): void;
    /** Where the crosshair is, given the last computed frame. Null when the pointer is off the plot. */
    crosshair(): CrosshairInfo | null;
    /** Lay out and autoscale for a canvas of this css size. Remembers the axis width between frames. */
    frame(width: number, height: number, measureText: MeasureText): Frame;
    private follow;
    /** Move the slot grid onto the newest bar's open time (weekly bars on Mondays, 09:30 sessions...). */
    private alignToData;
    /**
     * Keep memory bounded: drop the oldest bars beyond `maxBars`. Only while watching the live edge
     * (someone reading old history keeps it), and never a bar that is on screen.
     */
    private trim;
    private liveAnchorX;
    /**
     * At least 20% of the plot must show data (min 3 bars). With a fixed 3-bar minimum, a hard
     * fling left a nearly empty chart autoscaled to 3 bars, which looked broken.
     */
    private constrain;
}
