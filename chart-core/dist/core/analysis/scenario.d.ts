export interface ScenarioOptions {
    horizonBars: number;
    /** Simulated paths. Default 1000. */
    paths?: number;
    /** How many recent returns to resample from. Default 300. */
    lookback?: number;
    /** Multiplier on historical volatility. Default 1. */
    volMultiplier?: number;
    seed?: number;
}
/** Percentiles at one step ahead, as multipliers of the starting price. */
export interface ConeStep {
    step: number;
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
}
export interface Scenario {
    horizonBars: number;
    paths: number;
    /** steps[0] is "now" (all 1). steps[k] is k bars ahead. */
    steps: ConeStep[];
    /** Per path: highest and lowest multiplier reached on the way. Used for touch probabilities. */
    maxMult: Float64Array;
    minMult: Float64Array;
    /** Number of returns actually used. */
    sampleSize: number;
}
export declare const MIN_RETURNS = 30;
export declare function simulateScenario(closes: readonly number[], opts: ScenarioOptions): Scenario | null;
/**
 * Share of simulated paths that reach `level` at least once within the horizon, starting from
 * `price`. Works for levels above (needs a high that far up) and below (a low that far down).
 */
export declare function touchProbability(s: Scenario, price: number, level: number): number;
export declare function mulberry32(seed: number): () => number;
