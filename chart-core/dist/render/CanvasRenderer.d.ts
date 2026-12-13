import type { CrosshairInfo } from '../core/ChartModel.js';
import type { CandleStore } from '../core/data/CandleStore.js';
import type { Frame } from '../core/frame.js';
import type { PriceScale } from '../core/scale/PriceScale.js';
import type { TimeScale } from '../core/scale/TimeScale.js';
import type { Overlay } from './overlay.js';
import { type Theme } from './theme.js';
export type SeriesStyle = 'candles' | 'line' | 'area';
export interface Scene {
    store: CandleStore;
    time: TimeScale;
    price: PriceScale;
    frame: Frame;
    style: SeriesStyle;
    /** Local-time offset from UTC in ms, for time labels. */
    tzOffsetMs: number;
    /** Where to draw the crosshair, or null for none. */
    crosshair?: CrosshairInfo | null;
    /** Show the OHLC legend in the top-left corner (hovered bar, else the latest bar). */
    legend?: boolean;
    /** Plug-in layers, drawn in order. */
    overlays?: readonly Overlay[];
}
/**
 * Draws a Scene onto a 2D canvas. Holds no chart data of its own: everything comes in through
 * `render(scene)`, so the same core state could be painted by a different backend (Flutter
 * CustomPainter, SVG, WebGL) by reimplementing only this file.
 *
 * Pixel rules: the canvas backing store is css size x devicePixelRatio. All geometry is
 * converted to device pixels and rounded, so 1px lines and candle edges stay sharp on any screen.
 * Only bars in frame.visible are touched, so cost depends on what is on screen, not on history size.
 */
export declare class CanvasRenderer {
    private readonly canvas;
    theme: Theme;
    private readonly ctx;
    private dpr;
    private cssW;
    private cssH;
    constructor(canvas: HTMLCanvasElement, theme?: Theme);
    /** Match the backing store to the element's css size. Only reallocates when something changed. */
    setSize(cssWidth: number, cssHeight: number, dpr: number): void;
    /** Width of a label in css px, in the axis font. Passed to computeFrame as `measureText`. */
    readonly measureText: (text: string) => number;
    render(scene: Scene): void;
    private readonly failedOverlays;
    private drawOverlays;
    private drawCrosshairLines;
    private drawCrosshairLabels;
    private crosshairTimeLabel;
    /** "O 1.0810 H 1.0815 L 1.0805 C 1.0812 +0.02%": the hovered bar, or the latest one. */
    private drawLegend;
    /** Nothing is retained between frames, so there is nothing to free beyond the canvas pixels. */
    destroy(): void;
    private drawGrid;
    private drawCandles;
    /**
     * Close-price line (and optional filled area). The line breaks where bars are missing:
     * a straight line across a gap would invent prices that never traded.
     */
    private drawLine;
    private drawLastPriceLine;
    private drawPriceAxis;
    private drawTimeAxis;
    private lastColor;
    private font;
    /** css px -> device px (rounded) */
    private d;
    /** Device-px coordinate for a sharp 1-hairline stroke at css position v. */
    private crisp;
    private hair;
}
