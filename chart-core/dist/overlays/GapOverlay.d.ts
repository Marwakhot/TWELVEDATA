import type { Overlay, OverlayView } from '../render/overlay.js';
/**
 * Hatches every run of missing bars and labels it "no data". Most charting tools silently close
 * gaps (or draw a line straight across them), which hides feed outages and makes a 3-hour hole
 * look like normal trading. Here a gap is always visible, so nobody reads meaning into prices
 * that never existed. Only the visible bars are scanned.
 */
export declare class GapOverlay implements Overlay {
    readonly id: string;
    readonly layer: "below";
    constructor(id?: string);
    draw(v: OverlayView): void;
}
