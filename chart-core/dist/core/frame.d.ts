import type { CandleStore } from './data/CandleStore.js';
import type { PriceScale } from './scale/PriceScale.js';
import { type PriceTicks } from './scale/priceTicks.js';
import type { TimeScale } from './scale/TimeScale.js';
import type { Rect } from './types.js';
export interface ChartLayout {
    width: number;
    height: number;
    plot: Rect;
    /** The part of the plot the price series uses (plot minus the bottom reserve). */
    main: Rect;
    /** Space at the bottom of the plot left to the host (indicator panes). Zero height when unused. */
    reserve: Rect;
    priceAxis: Rect;
    timeAxis: Rect;
}
export declare function computeLayout(width: number, height: number, priceAxisWidth: number, timeAxisHeight: number, bottomReserve?: number): ChartLayout;
export interface FrameOptions {
    timeAxisHeight?: number;
    /** Horizontal padding inside the price axis, each side. */
    axisPadding?: number;
    minPriceAxisWidth?: number;
    /** Minimum pixel gap between price grid lines. */
    priceTickGap?: number;
    /** Decimals for the last-price label. Default: max(2, tick decimals). */
    pricePrecision?: number;
    /**
     * The price axis only shrinks when it would free more than this many px. Without this,
     * a live price going 99.99 -> 100.00 -> 99.99 would make the whole plot jump sideways.
     */
    shrinkHysteresis?: number;
    /** Px at the bottom of the plot reserved for host-drawn panes (e.g. RSI, MACD). Default 0. */
    bottomReserve?: number;
}
export interface Frame {
    layout: ChartLayout;
    /** Index range [start, end) of bars to draw: the visible ones plus one on each side. */
    visible: {
        start: number;
        end: number;
    };
    priceTicks: PriceTicks;
    /** Decimals used for the last-price label. */
    priceDecimals: number;
}
export type MeasureText = (text: string) => number;
/** Bars to draw for the current view: visible slots plus one slot of margin on each side. */
export declare function visibleIndexRange(store: CandleStore, time: TimeScale): {
    start: number;
    end: number;
};
/**
 * Lay out the chart and autoscale the price axis to the visible bars.
 * Mutates `time` (width) and `price` (height, range): they are the view state for this frame.
 * Pass the previous frame's axis width as `prevAxisWidth` to keep it stable.
 */
export declare function computeFrame(width: number, height: number, store: CandleStore, time: TimeScale, price: PriceScale, measureText: MeasureText, opts?: FrameOptions, prevAxisWidth?: number): Frame;
