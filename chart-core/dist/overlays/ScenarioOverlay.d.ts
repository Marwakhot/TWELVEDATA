import { type Scenario } from '../core/analysis/scenario.js';
import type { Overlay, OverlayHost, OverlayView } from '../render/overlay.js';
import type { LevelsOverlay } from './LevelsOverlay.js';
export interface ScenarioOverlayOptions {
    /** How many bars ahead to project. Default 30. */
    horizonBars?: number;
    paths?: number;
    lookback?: number;
    volMultiplier?: number;
    /** Pass the levels overlay to show the chance of touching each floor/ceiling. */
    levels?: LevelsOverlay;
}
/**
 * A cone of plausible prices for the next N bars, drawn into the empty space right of the
 * newest candle: 90% of simulated paths end inside the light band, 50% inside the dark one.
 *
 * Combined with floors/ceilings it answers the question people actually have when they look at a
 * level: "how likely is price to get there soon?" It labels each level with the share of simulated
 * paths that touch it within the horizon. Neither TradingView nor the other tools reviewed
 * do this on the chart.
 *
 * Re-simulates only when a new bar opens (or settings change); live ticks just re-anchor the cone
 * to the latest close, which is free because the simulation is stored as multipliers.
 */
export declare class ScenarioOverlay implements Overlay {
    private readonly opts;
    readonly id: string;
    readonly layer: "above";
    private sim;
    private key;
    private host;
    constructor(opts?: ScenarioOverlayOptions, id?: string);
    get horizonBars(): number;
    setHorizon(bars: number): void;
    setVolatility(multiplier: number): void;
    /** The current simulation, for hosts that want the numbers (e.g. to show them in their own UI). */
    current(): Scenario | null;
    attached(host: OverlayHost): void;
    detached(): void;
    rightBarsNeeded(): number;
    draw(v: OverlayView): void;
    private ensureSimulation;
}
