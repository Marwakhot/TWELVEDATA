export interface PriceTicks {
    step: number;
    /** Decimals needed to print `step` exactly (2.5 -> 1, 0.05 -> 2, 100 -> 0). */
    decimals: number;
    values: number[];
}
export declare function niceStep(rough: number): number;
/** Smallest number of decimals that prints `step` without rounding it. */
export declare function decimalsFor(step: number): number;
/** Ticks covering [low, high] across `heightPx` pixels, at least `minGapPx` apart. */
export declare function priceTicks(low: number, high: number, heightPx: number, minGapPx?: number): PriceTicks;
/**
 * Ticks for a log axis. Candidates are 1, 2 and 5 times each power of ten in range; when the
 * range is under one decade, a finer linear "nice" step is added so a short range still has labels.
 * Then, from the top down, a candidate is kept only if it is at least `minGapPx` from the last
 * kept one (on a log axis equal price steps are not equal pixel steps, so we measure in pixels).
 */
export declare function logPriceTicks(low: number, high: number, priceToY: (p: number) => number, minGapPx?: number): PriceTicks;
export declare function formatPrice(v: number, decimals: number): string;
