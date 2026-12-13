import type { PriceExtent } from '../types.js';
import { type PriceTicks } from './priceTicks.js';
/**
 * Maps price to y pixels inside the plot (y = 0 is the top of the plot).
 *
 *   usable = height * (1 - marginTop - marginBottom)
 *   y(p)   = height * marginTop + (max - p) / (max - min) * usable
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
}
export interface PriceScaleOptions {
    marginTop?: number;
    marginBottom?: number;
}
export declare class PriceScale {
    private s;
    constructor(opts?: PriceScaleOptions);
    get height(): number;
    get min(): number;
    get max(): number;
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
    priceToY(p: number): number;
    yToPrice(y: number): number;
    /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
    ticks(minGapPx?: number): PriceTicks;
}
