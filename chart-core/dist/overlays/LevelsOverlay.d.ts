import { type Levels } from '../core/analysis/levels.js';
import type { BarSource, Overlay, OverlayView } from '../render/overlay.js';
export interface LevelsOverlayOptions {
    /** Bars (most recent) to look for levels in. Default 600. */
    lookbackBars?: number;
    /** Levels per side. Default 3. */
    maxPerSide?: number;
}
/**
 * Floors and ceilings drawn as zones: price turned around in this band several times.
 * Darker zones are stronger (more touches, more recent). Recomputed only when the data changes.
 *
 * Why automatic: in TradingView you draw these by hand, and every person draws them differently.
 * Detecting them gives a consistent, explainable starting point ("4 touches, last 2 h ago").
 */
export declare class LevelsOverlay implements Overlay {
    private readonly opts;
    readonly id: string;
    readonly layer: "below";
    private version;
    private source;
    private levels;
    constructor(opts?: LevelsOverlayOptions, id?: string);
    /** Latest detected levels (null before the first draw or with too little data). */
    current(): Levels | null;
    /** Recompute if the data changed. Public so other overlays can depend on the same result. */
    compute(bars: BarSource): Levels | null;
    draw(v: OverlayView): void;
    /** Labels go on the top layer so candles never cover them. */
    drawLabels(v: OverlayView): void;
}
