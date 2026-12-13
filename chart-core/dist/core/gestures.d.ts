export interface Point {
    x: number;
    y: number;
}
export type WheelAction = {
    kind: 'zoom';
    factor: number;
} | {
    kind: 'pan';
    dx: number;
};
/**
 * Turn a wheel event into a chart action.
 * - mostly-horizontal scroll (trackpad swipe, shift+wheel) pans
 * - vertical wheel zooms; ctrl+wheel is what browsers send for a trackpad pinch, whose deltas
 *   are much smaller, so it gets a stronger factor
 * deltaMode: 0 = pixels, 1 = lines, 2 = pages.
 */
export declare function wheelToAction(deltaX: number, deltaY: number, deltaMode: number, ctrlKey: boolean, shiftKey: boolean, pageHeight?: number): WheelAction | null;
/**
 * One step of a two-finger pinch: from fingers (a0, b0) to (a1, b1).
 * Zoom uses the HORIZONTAL finger distance, because only the time axis zooms: a vertical
 * pinch should not zoom time. A floor of 40px stops tiny distances from exploding the factor.
 * The midpoint moving sideways pans, so pinch-and-drag feels like holding the chart.
 */
export declare function pinchStep(a0: Point, b0: Point, a1: Point, b1: Point): {
    factor: number;
    anchorX: number;
    dx: number;
};
/** Horizontal speed of a drag, from the samples of the last 100 ms (px per ms). */
export declare class VelocityTracker {
    private samples;
    reset(): void;
    add(t: number, x: number): void;
    velocity(now: number): number;
}
/** Momentum after a fling: exponential decay, like native scrolling. */
export declare class Inertia {
    private v;
    static readonly MAX_SPEED = 4;
    static readonly MIN_START = 0.15;
    static readonly STOP = 0.02;
    static readonly TIME_CONSTANT = 325;
    get active(): boolean;
    start(velocity: number): void;
    stop(): void;
    /** Distance to move this frame. */
    step(dtMs: number): number;
}
