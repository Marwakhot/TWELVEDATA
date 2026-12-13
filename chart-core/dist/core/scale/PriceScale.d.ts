import type { PriceExtent } from '../types.js';
import { type PriceTicks } from './priceTicks.js';
/** 'linear': equal price steps take equal space. 'log': equal percentage moves take equal space. */
export type PriceScaleMode = 'linear' | 'log';
/**
 * Maps price to y pixels inside the plot (y = 0 is the top of the plot).
 *
 *   usable = height * (1 - marginTop - marginBottom)
 *   y(p)   = height * marginTop + (max - p) / (max - min) * usable
 *
 * In log mode the same formula runs on log10(price), so a +10% move is the same height
 * anywhere on the chart. Log needs prices above zero: if the range reaches 0 or below, the
 * scale draws linearly until it doesn't (see `effectiveMode`).
 *
 * Margins keep the highest high and lowest low off the plot edges, so wicks and the
 * last-price tag are never clipped.
 */
export interface PriceScaleState {
    height: number;
    min: number;
    max: number;
    marginTop: number;
    marginBottom: number;
    mode: PriceScaleMode;
}
export interface PriceScaleOptions {
    mode?: PriceScaleMode;
    marginTop?: number;
    marginBottom?: number;
}
export declare class PriceScale {
    private s;
    constructor(opts?: PriceScaleOptions);
    get height(): number;
    get min(): number;
    get max(): number;
    get mode(): PriceScaleMode;
    setMode(mode: PriceScaleMode): void;
    /** The mode actually drawn: 'log' only when the whole range is above zero. */
    effectiveMode(): PriceScaleMode;
    state(): PriceScaleState;
    setMargins(top: number, bottom: number): void;
    setHeight(height: number): void;
    /**
     * Set the price range. Swaps reversed bounds, ignores non-finite input, and widens a
     * flat range (all bars at one price) so we never divide by zero.
     */
    setRange(min: number, max: number): void;
    /** Fit to an extent; a null extent (nothing visible) keeps the current range. */
    autoscale(extent: PriceExtent | null): void;
    private toUnit;
    private fromUnit;
    priceToY(p: number): number;
    yToPrice(y: number): number;
    /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
    ticks(minGapPx?: number): PriceTicks;
}
