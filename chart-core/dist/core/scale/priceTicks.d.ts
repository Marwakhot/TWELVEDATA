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
export declare function formatPrice(v: number, decimals: number): string;
