import { Inertia, VelocityTracker, pinchStep, wheelToAction } from '../core/gestures.js';
const LONG_PRESS_MS = 400;
const MOVE_SLOP_PX = 6;
const TAP_MS = 250;
const KEY_PAN_PX = 60;
const KEY_ZOOM = 1.25;
/**
 * Turns pointer, wheel and keyboard events into chart actions. One code path (Pointer Events)
 * covers mouse, touch and pen.
 *
 * Mouse:  move = crosshair, drag = pan (with momentum), wheel = zoom at cursor,
 *         horizontal wheel / shift+wheel = pan, double-click = reset view.
 * Touch:  drag = pan (with momentum), two fingers = pinch-zoom + pan,
 *         tap = show/hide crosshair, long-press then drag = move crosshair.
 * Keys (chart focused): arrows pan, + / - zoom, Home = fit all, End = go live, Esc = hide crosshair.
 *
 * Why tap/long-press for the touch crosshair: a finger can't "hover". If a one-finger drag moved
 * the crosshair, panning would be impossible; TradingView and most native apps make the same split.
 */
export class InputHandler {
    constructor(el, target) {
        this.el = el;
        this.target = target;
        this.pointers = new Map();
        this.mode = 'idle';
        this.last = { x: 0, y: 0 };
        this.start = { x: 0, y: 0, t: 0 };
        this.mouseDown = { x: 0, y: 0, t: 0 };
        this.longPress = null;
        this.touchCrosshair = false;
        this.velocity = new VelocityTracker();
        this.inertia = new Inertia();
        this.raf = 0;
        this.lastTs = 0;
        this.disposed = false;
        // ---- pointer ------------------------------------------------------------
        this.onDown = (e) => {
            this.stopInertia();
            const p = this.pos(e);
            this.pointers.set(e.pointerId, p);
            try {
                this.el.setPointerCapture(e.pointerId); // keep getting moves even if the finger leaves the chart
            }
            catch {
                /* synthetic events have no active pointer */
            }
            if (e.pointerType === 'mouse') {
                if (e.button !== 0)
                    return;
                this.mouseDown = { ...p, t: e.timeStamp };
                if (!this.target.interactive())
                    return;
                this.mode = 'mouse-drag';
                this.last = p;
                this.velocity.reset();
                this.velocity.add(e.timeStamp, p.x);
                this.el.focus({ preventScroll: true });
                return;
            }
            if (this.pointers.size === 1) {
                this.mode = 'touch-pending';
                this.last = p;
                this.start = { ...p, t: e.timeStamp };
                this.velocity.reset();
                this.velocity.add(e.timeStamp, p.x);
                this.clearLongPress();
                this.longPress = setTimeout(() => {
                    this.longPress = null;
                    if (this.mode !== 'touch-pending')
                        return;
                    this.mode = 'touch-crosshair';
                    this.touchCrosshair = true;
                    this.target.pointer(this.last.x, this.last.y);
                }, LONG_PRESS_MS);
            }
            else if (this.pointers.size === 2) {
                this.clearLongPress();
                this.mode = 'pinch';
            }
        };
        this.onMove = (e) => {
            const p = this.pos(e);
            // A pen hovering above the screen (not touching) behaves like a mouse: show the crosshair.
            if (e.pointerType === 'pen' && !this.pointers.has(e.pointerId)) {
                this.target.pointer(p.x, p.y);
                return;
            }
            if (e.pointerType === 'mouse') {
                if (this.mode === 'mouse-drag' && this.pointers.has(e.pointerId)) {
                    this.target.pan(p.x - this.last.x);
                    this.velocity.add(e.timeStamp, p.x);
                    this.last = p;
                }
                this.target.pointer(p.x, p.y);
                return;
            }
            const prev = this.pointers.get(e.pointerId);
            if (!prev)
                return;
            this.pointers.set(e.pointerId, p);
            switch (this.mode) {
                case 'touch-pending':
                    if (!this.target.interactive())
                        break;
                    if (Math.hypot(p.x - this.start.x, p.y - this.start.y) > MOVE_SLOP_PX) {
                        this.clearLongPress();
                        this.mode = 'touch-pan';
                        if (this.touchCrosshair) {
                            this.touchCrosshair = false;
                            this.target.pointerLeave();
                        }
                        this.target.pan(p.x - this.last.x);
                        this.velocity.add(e.timeStamp, p.x);
                    }
                    this.last = p;
                    break;
                case 'touch-pan':
                    this.target.pan(p.x - this.last.x);
                    this.velocity.add(e.timeStamp, p.x);
                    this.last = p;
                    break;
                case 'touch-crosshair':
                    this.target.pointer(p.x, p.y);
                    this.last = p;
                    break;
                case 'pinch': {
                    let other;
                    for (const [id, q] of this.pointers)
                        if (id !== e.pointerId)
                            other = q;
                    if (!other)
                        break;
                    const step = pinchStep(prev, other, p, other);
                    this.target.pan(step.dx);
                    this.target.zoom(step.factor, step.anchorX);
                    break;
                }
                default:
                    break;
            }
        };
        this.onUp = (e) => {
            const had = this.pointers.delete(e.pointerId);
            const cancelled = e.type === 'pointercancel';
            if (e.pointerType === 'mouse') {
                const p = this.pos(e);
                if (!cancelled && had && Math.hypot(p.x - this.mouseDown.x, p.y - this.mouseDown.y) <= 4)
                    this.target.click(p.x, p.y);
                if (this.mode === 'mouse-drag') {
                    this.mode = 'idle';
                    if (!cancelled)
                        this.fling(e.timeStamp);
                }
                return;
            }
            if (!had)
                return;
            switch (this.mode) {
                case 'touch-pending':
                    this.clearLongPress();
                    if (!cancelled && e.timeStamp - this.start.t < TAP_MS) {
                        // tap toggles the crosshair
                        if (this.touchCrosshair) {
                            this.touchCrosshair = false;
                            this.target.pointerLeave();
                        }
                        else {
                            this.touchCrosshair = true;
                            this.target.pointer(this.start.x, this.start.y);
                        }
                        this.target.click(this.start.x, this.start.y);
                    }
                    this.mode = 'idle';
                    break;
                case 'touch-pan':
                    this.mode = 'idle';
                    if (!cancelled)
                        this.fling(e.timeStamp);
                    break;
                case 'touch-crosshair':
                    this.mode = 'idle'; // the crosshair stays until the next tap, so the values can be read
                    break;
                case 'pinch':
                    if (this.pointers.size === 1) {
                        // one finger lifted: carry on panning with the other, without a jump
                        this.last = this.pointers.values().next().value;
                        this.velocity.reset();
                        this.mode = 'touch-pan';
                    }
                    else if (this.pointers.size === 0) {
                        this.mode = 'idle';
                    }
                    break;
                default:
                    break;
            }
        };
        this.onLeave = (e) => {
            if (e.pointerType === 'mouse' && this.mode !== 'mouse-drag')
                this.target.pointerLeave();
            else if (e.pointerType === 'pen' && !this.pointers.has(e.pointerId) && !this.touchCrosshair)
                this.target.pointerLeave();
        };
        // ---- wheel / keys -------------------------------------------------------
        this.onWheel = (e) => {
            if (!this.target.interactive())
                return;
            const action = wheelToAction(e.deltaX, e.deltaY, e.deltaMode, e.ctrlKey, e.shiftKey, this.el.clientHeight);
            if (!action)
                return;
            e.preventDefault(); // the page must not scroll while the user zooms the chart
            this.stopInertia();
            if (action.kind === 'zoom')
                this.target.zoom(action.factor, this.pos(e).x);
            else
                this.target.pan(action.dx);
        };
        this.onDblClick = () => {
            this.target.resetView();
        };
        this.onKey = (e) => {
            // While the host handles input (e.g. a drawing tool), keys must not move the view either.
            // Esc still hides the crosshair.
            if (!this.target.interactive() && e.key !== 'Escape')
                return;
            let handled = true;
            switch (e.key) {
                case 'ArrowLeft':
                    this.target.pan(KEY_PAN_PX);
                    break;
                case 'ArrowRight':
                    this.target.pan(-KEY_PAN_PX);
                    break;
                case '+':
                case '=':
                case 'ArrowUp':
                    this.target.zoom(KEY_ZOOM);
                    break;
                case '-':
                case '_':
                case 'ArrowDown':
                    this.target.zoom(1 / KEY_ZOOM);
                    break;
                case 'Home':
                    this.target.fitContent();
                    break;
                case 'End':
                    this.target.scrollToLive();
                    break;
                case 'Escape':
                    this.touchCrosshair = false;
                    this.target.pointerLeave();
                    break;
                default:
                    handled = false;
            }
            if (handled)
                e.preventDefault();
        };
        /** A long-press would otherwise open the browser's context menu on mobile. */
        this.onContextMenu = (e) => {
            if (this.mode === 'touch-crosshair' || this.mode === 'touch-pending' || this.touchCrosshair)
                e.preventDefault();
        };
        this.tick = (now) => {
            this.raf = 0;
            if (this.disposed)
                return;
            const dt = Math.min(50, Math.max(0, now - this.lastTs)); // a background-tab pause must not teleport
            this.lastTs = now;
            const dx = this.inertia.step(dt || 16);
            if (dx)
                this.target.pan(dx);
            if (this.inertia.active)
                this.raf = requestAnimationFrame(this.tick);
        };
        el.addEventListener('pointerdown', this.onDown);
        el.addEventListener('pointermove', this.onMove);
        el.addEventListener('pointerup', this.onUp);
        el.addEventListener('pointercancel', this.onUp);
        el.addEventListener('pointerleave', this.onLeave);
        el.addEventListener('wheel', this.onWheel, { passive: false });
        el.addEventListener('dblclick', this.onDblClick);
        el.addEventListener('keydown', this.onKey);
        el.addEventListener('contextmenu', this.onContextMenu);
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.el.removeEventListener('pointerdown', this.onDown);
        this.el.removeEventListener('pointermove', this.onMove);
        this.el.removeEventListener('pointerup', this.onUp);
        this.el.removeEventListener('pointercancel', this.onUp);
        this.el.removeEventListener('pointerleave', this.onLeave);
        this.el.removeEventListener('wheel', this.onWheel);
        this.el.removeEventListener('dblclick', this.onDblClick);
        this.el.removeEventListener('keydown', this.onKey);
        this.el.removeEventListener('contextmenu', this.onContextMenu);
        this.clearLongPress();
        this.stopInertia();
        for (const id of this.pointers.keys()) {
            try {
                this.el.releasePointerCapture(id);
            }
            catch {
                /* already released */
            }
        }
        this.pointers.clear();
    }
    // ---- momentum -----------------------------------------------------------
    fling(now) {
        this.inertia.start(this.velocity.velocity(now));
        if (!this.inertia.active || this.disposed)
            return;
        this.lastTs = performance.now();
        this.raf = requestAnimationFrame(this.tick);
    }
    stopInertia() {
        this.inertia.stop();
        if (this.raf)
            cancelAnimationFrame(this.raf);
        this.raf = 0;
    }
    clearLongPress() {
        if (this.longPress)
            clearTimeout(this.longPress);
        this.longPress = null;
    }
    /**
     * Pointer position in css px from the element's top-left. Real browser events carry it already
     * (offsetX/Y, relative to the element even under pointer capture), so no layout is read per move.
     * Synthetic events (tests, hosts that forward events) fall back to the bounding rect.
     */
    pos(e) {
        if (e.isTrusted && e.target === this.el && Number.isFinite(e.offsetX) && Number.isFinite(e.offsetY)) {
            return { x: e.offsetX, y: e.offsetY };
        }
        const r = this.el.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
}
//# sourceMappingURL=input.js.map