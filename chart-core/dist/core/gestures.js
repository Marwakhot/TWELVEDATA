// Gesture math, separated from event plumbing. The web input layer feeds raw numbers in and
// applies the results to the chart; a Flutter port can reuse these with its own gesture detectors.
/**
 * Turn a wheel event into a chart action.
 * - mostly-horizontal scroll (trackpad swipe, shift+wheel) pans
 * - vertical wheel zooms; ctrl+wheel is what browsers send for a trackpad pinch, whose deltas
 *   are much smaller, so it gets a stronger factor
 * deltaMode: 0 = pixels, 1 = lines, 2 = pages.
 */
export function wheelToAction(deltaX, deltaY, deltaMode, ctrlKey, shiftKey, pageHeight = 800) {
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? pageHeight : 1;
    let x = deltaX * unit;
    let y = deltaY * unit;
    if (shiftKey && x === 0) {
        x = y;
        y = 0;
    }
    if (Math.abs(x) > Math.abs(y))
        return { kind: 'pan', dx: -x };
    if (y === 0)
        return null;
    const k = ctrlKey ? 0.01 : 0.002;
    // Cap one event's effect so a fast flick of a free-spinning wheel can't jump 100x.
    const factor = Math.exp(Math.max(-1, Math.min(1, -y * k)));
    return { kind: 'zoom', factor };
}
/**
 * One step of a two-finger pinch: from fingers (a0, b0) to (a1, b1).
 * Zoom uses the HORIZONTAL finger distance, because only the time axis zooms: a vertical
 * pinch should not zoom time. A floor of 40px stops tiny distances from exploding the factor.
 * The midpoint moving sideways pans, so pinch-and-drag feels like holding the chart.
 */
export function pinchStep(a0, b0, a1, b1) {
    const d0 = Math.max(40, Math.abs(a0.x - b0.x));
    const d1 = Math.max(40, Math.abs(a1.x - b1.x));
    const mid0 = (a0.x + b0.x) / 2;
    const mid1 = (a1.x + b1.x) / 2;
    return { factor: d1 / d0, anchorX: mid1, dx: mid1 - mid0 };
}
/** Horizontal speed of a drag, from the samples of the last 100 ms (px per ms). */
export class VelocityTracker {
    constructor() {
        this.samples = [];
    }
    reset() {
        this.samples = [];
    }
    add(t, x) {
        this.samples.push({ t, x });
        if (this.samples.length > 20)
            this.samples.shift();
    }
    velocity(now) {
        const recent = this.samples.filter((s) => now - s.t <= 100);
        if (recent.length < 2)
            return 0;
        const a = recent[0];
        const b = recent[recent.length - 1];
        const dt = b.t - a.t;
        return dt > 0 ? (b.x - a.x) / dt : 0;
    }
}
/** Momentum after a fling: exponential decay, like native scrolling. */
export class Inertia {
    constructor() {
        this.v = 0;
    }
    get active() {
        return this.v !== 0;
    }
    start(velocity) {
        const v = Math.max(-Inertia.MAX_SPEED, Math.min(Inertia.MAX_SPEED, velocity));
        this.v = Math.abs(v) < Inertia.MIN_START ? 0 : v;
    }
    stop() {
        this.v = 0;
    }
    /** Distance to move this frame. */
    step(dtMs) {
        if (this.v === 0 || !(dtMs > 0))
            return 0;
        const dx = this.v * dtMs;
        this.v *= Math.exp(-dtMs / Inertia.TIME_CONSTANT);
        if (Math.abs(this.v) < Inertia.STOP)
            this.v = 0;
        return dx;
    }
}
Inertia.MAX_SPEED = 4; // px/ms
Inertia.MIN_START = 0.15; // slower releases do not fling at all
Inertia.STOP = 0.02;
Inertia.TIME_CONSTANT = 325; // ms
//# sourceMappingURL=gestures.js.map