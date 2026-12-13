import { type MaKind } from '../core/analysis/movingAverage.js';
import type { Overlay, OverlayView } from '../render/overlay.js';
export interface MovingAverageOptions {
    period: number;
    kind?: MaKind;
    color?: string;
    id?: string;
}
/**
 * A moving-average line. Included to show that ordinary indicators are just overlays on the same
 * engine. Values are recomputed only when the data changes; only the visible part is drawn.
 */
export declare class MovingAverageOverlay implements Overlay {
    private readonly opts;
    readonly layer: "above";
    readonly id: string;
    private version;
    private source;
    private values;
    constructor(opts: MovingAverageOptions);
    draw(v: OverlayView): void;
}
