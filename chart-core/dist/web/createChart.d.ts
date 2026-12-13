import type { LoadReport, MergeReport } from '../core/data/CandleStore.js';
import type { TimeScaleState } from '../core/scale/TimeScale.js';
import { type ApplyOptions, type Gap, type LiveResult, type LiveStats, type ResyncReport } from '../core/live/LiveSync.js';
import type { Bar, Range } from '../core/types.js';
import type { ChartLayout } from '../core/frame.js';
import type { Overlay } from '../render/overlay.js';
import { type SeriesStyle } from '../render/CanvasRenderer.js';
import { type Theme } from '../render/theme.js';
export interface ChartOptions {
    /** Bar length in ms (see INTERVALS). */
    intervalMs: number;
    style?: SeriesStyle;
    theme?: 'dark' | 'light' | Theme;
    /** Decimals for prices. Default: picked from the price-axis step (at least 2). */
    pricePrecision?: number;
    /** Offset from UTC in ms for time labels, or 'local' (default) / 'utc'. */
    timeZone?: 'local' | 'utc' | number;
    barSpacing?: number;
    minBarSpacing?: number;
    maxBarSpacing?: number;
    /** Empty bar slots to the right of the newest bar. Default 5. */
    rightOffsetBars?: number;
    /**
     * Most bars kept in memory (default 50,000; Infinity = no limit). The oldest are dropped as live
     * bars arrive, only while the user watches the live edge. Counted in getStats().trimmed.
     */
    maxBars?: number;
    /** Crosshair + hover legend. Default true. */
    crosshair?: boolean;
    /** OHLC legend in the top-left corner. Default true. */
    legend?: boolean;
    /**
     * Follow the container's size automatically (ResizeObserver). Default true.
     * Set false to size the chart yourself with resize(w, h), e.g. inside a host that reports sizes.
     */
    autoSize?: boolean;
    width?: number;
    height?: number;
    /** Accessible name for the chart. */
    ariaLabel?: string;
    /** Pan/zoom by mouse, touch and wheel. Turn off while the host handles input (drawing tools). Default true. */
    interactive?: boolean;
    /** Px at the bottom of the plot left for host-drawn panes (overlays get it as view.reserve). Default 0. */
    bottomReserve?: number;
    /** Empty space above the highest and below the lowest visible price, as fractions of the height. */
    priceMargins?: {
        top: number;
        bottom: number;
    };
    /** 'linear' (default) or 'log': on a log axis equal percentage moves take equal height. Needs prices above 0. */
    priceScaleMode?: 'linear' | 'log';
}
export type UpdatableOptions = Pick<ChartOptions, 'style' | 'theme' | 'pricePrecision' | 'timeZone' | 'rightOffsetBars' | 'crosshair' | 'legend' | 'interactive' | 'bottomReserve' | 'priceMargins' | 'priceScaleMode'>;
export interface ClickEvent {
    x: number;
    y: number;
    /** Open time of the bar slot clicked. */
    time: number;
    /** Price at the click (NaN outside the price area). */
    price: number;
    /** A copy of the bar in that slot, or null. */
    bar: Bar | null;
}
export interface CrosshairEvent {
    /** Open time of the bar slot under the pointer. */
    time: number;
    /** Price at the pointer. */
    price: number;
    /** A copy of the bar in that slot, or null over a gap. */
    bar: Bar | null;
    /** Pointer position in css px from the chart's top-left. */
    x: number;
    y: number;
}
export interface ChartEvents {
    /** Crosshair moved to another bar or price, or left the chart (null). */
    crosshair: (e: CrosshairEvent | null) => void;
    /** The visible time range changed (pan, zoom, resize, new bars while following). */
    viewchange: (range: Range) => void;
    /** The newest bar came into view or left it. Use it to show a "go to live" button. */
    liveedge: (atLiveEdge: boolean) => void;
    /** A live bar arrived after missing intervals. Backfill them with merge(), or leave the gap. */
    gap: (gap: Gap) => void;
    /** A click or tap that did not drag. */
    click: (e: ClickEvent) => void;
}
export interface ChartStats extends LiveStats {
    /** Frames actually drawn. Compare with the update count: many updates share one frame. */
    frames: number;
}
export interface ChartApi {
    /** Replace all bars. Pass intervalMs to switch timeframe in the same call. */
    setHistory(bars: readonly Bar[], opts?: {
        intervalMs?: number;
    }): LoadReport;
    /**
     * One live bar. Same time replaces (unless it is an older snapshot: 'stale'), a new time adds.
     * Pass the server's `seq` if it has one: per bar, a seq that is not newer is ignored as stale.
     * Pass `authoritative: true` for the server's official bar (e.g. a "candle closed" message):
     * it skips the stale check, so a correction is always applied.
     * A bar whose time is not on the chart's bar grid is ignored as 'misaligned'.
     */
    update(bar: Bar, opts?: ApplyOptions): LiveResult;
    /** Authoritative bars (e.g. a backfill for a gap): written as-is. */
    merge(bars: readonly Bar[]): MergeReport;
    /** Call when the connection comes back: live updates are held until endResync. */
    beginResync(): void;
    /** Give the server's bars since the disconnect; held updates are then applied in order. */
    endResync(backfill: readonly Bar[]): ResyncReport;
    /** Open times of the oldest and newest loaded bars, or null when empty. */
    getDataRange(): Range | null;
    /** Missing intervals in the loaded data (default: the whole range). */
    getGaps(from?: number, to?: number): Gap[];
    /** Counts of how every live update was treated, plus frames drawn. */
    getStats(): ChartStats;
    /** Add a plug-in layer (replaces one with the same id). Returns a remove function. */
    addOverlay(overlay: Overlay): () => void;
    removeOverlay(id: string): void;
    /** css px from the chart's left edge for a time (works beyond the data, into the future). */
    timeToX(t: number): number;
    /** Open time of the bar slot under x. */
    xToTime(x: number): number;
    /** css px from the chart's top for a price, in the price area. */
    priceToY(price: number): number;
    yToPrice(y: number): number;
    /** Where the plot, price area, reserve and axes are (from the last frame). */
    getLayout(): ChartLayout | null;
    clear(): void;
    applyOptions(opts: UpdatableOptions): void;
    /** Set the size yourself (css px). With autoSize on, the next container resize overrides it. */
    resize(width: number, height: number): void;
    fitContent(): void;
    scrollToLive(): void;
    resetView(): void;
    isAtLiveEdge(): boolean;
    getVisibleRange(): Range | null;
    getViewState(): TimeScaleState;
    setViewState(state: TimeScaleState): void;
    on<K extends keyof ChartEvents>(event: K, cb: ChartEvents[K]): () => void;
    /** Remove the canvas and every listener, observer, timer and animation frame. Safe to call twice. */
    destroy(): void;
    isDestroyed(): boolean;
}
export declare const INTERVALS: {
    readonly '1m': 60000;
    readonly '5m': 300000;
    readonly '15m': 900000;
    readonly '30m': 1800000;
    readonly '1h': 3600000;
    readonly '4h': 14400000;
    readonly '1d': 86400000;
    readonly '1w': 604800000;
};
/**
 * Create a chart inside `container`. The chart adds one <canvas> and nothing else to the page.
 *
 * Rendering is on demand: any change marks the chart dirty and asks for ONE animation frame,
 * so ten updates in the same frame cost one draw, and an idle chart costs nothing (no loop).
 *
 * The returned object is the only handle. The data lives in closures inside it: nothing is put
 * on window, on the container, or in DOM attributes.
 */
export declare function createChart(container: HTMLElement, options: ChartOptions): ChartApi;
