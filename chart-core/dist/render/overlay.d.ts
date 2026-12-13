import type { Bar, Range, Rect } from '../core/types.js';
import type { Theme } from './theme.js';
/** Read-only access to the chart's bars. Overlays can read data, never write it. */
export interface BarSource {
    readonly length: number;
    /** Goes up on every data change: use it to cache derived values. */
    readonly version: number;
    at(i: number): Bar | undefined;
    first(): Bar | undefined;
    last(): Bar | undefined;
    indexOf(t: number): number;
    range(from: number, to: number): {
        start: number;
        end: number;
    };
}
/**
 * Everything an overlay needs to draw one frame. Coordinates are css px of the whole canvas
 * (the context is already scaled by devicePixelRatio), and drawing is clipped to the plot.
 */
export interface OverlayView {
    ctx: CanvasRenderingContext2D;
    dpr: number;
    plot: Rect;
    /** The price area: plot minus the bottom reserve. */
    main: Rect;
    /** Space reserved at the bottom of the plot for host panes (zero height when unused). */
    reserve: Rect;
    theme: Theme;
    tzOffsetMs: number;
    intervalMs: number;
    barSpacing: number;
    priceDecimals: number;
    bars: BarSource;
    /** Index range [start, end) of the bars on screen. */
    visible: {
        start: number;
        end: number;
    };
    visibleTimes: Range;
    timeToX(t: number): number;
    priceToY(price: number): number;
    yToPrice(y: number): number;
}
/** Given to an overlay when it is added, so it can ask for a redraw after its settings change. */
export interface OverlayHost {
    /** Redraw on the next frame. */
    invalidate(): void;
    /** Re-read rightBarsNeeded() (e.g. a longer projection needs more empty space), then redraw. */
    relayout(): void;
}
/**
 * A plug-in layer drawn on the chart. Overlays are how features are added without touching the
 * engine: the engine handles data, scales and input; an overlay only reads bars and draws.
 */
export interface Overlay {
    readonly id: string;
    /** 'below' draws under the candles (zones, shading); 'above' over them (lines, labels). Default 'above'. */
    readonly layer?: 'below' | 'above';
    /** Empty bar slots this overlay needs to the right of the newest bar (for projections). */
    rightBarsNeeded?(intervalMs: number): number;
    draw(view: OverlayView): void;
    /** Optional text/labels, drawn after every overlay and the candles so nothing covers them. */
    drawLabels?(view: OverlayView): void;
    attached?(host: OverlayHost): void;
    detached?(): void;
}
