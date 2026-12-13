/** What the input layer can ask the chart to do. Coordinates are css px from the element's top-left. */
export interface InputTarget {
    pan(dx: number): void;
    /** anchorX undefined = let the chart choose (keeps the live bar in place). */
    zoom(factor: number, anchorX?: number): void;
    pointer(x: number, y: number): void;
    pointerLeave(): void;
    resetView(): void;
    scrollToLive(): void;
    fitContent(): void;
    /** A click or tap that did not move (css px). */
    click(x: number, y: number): void;
    /** False while the host handles input itself (e.g. a drawing tool): no pan, zoom or momentum. */
    interactive(): boolean;
}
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
export declare class InputHandler {
    private readonly el;
    private readonly target;
    private readonly pointers;
    private mode;
    private last;
    private start;
    private mouseDown;
    private longPress;
    private touchCrosshair;
    private readonly velocity;
    private readonly inertia;
    private raf;
    private lastTs;
    private disposed;
    constructor(el: HTMLElement, target: InputTarget);
    dispose(): void;
    private readonly onDown;
    private readonly onMove;
    private readonly onUp;
    private readonly onLeave;
    private readonly onWheel;
    private readonly onDblClick;
    private readonly onKey;
    /** A long-press would otherwise open the browser's context menu on mobile. */
    private readonly onContextMenu;
    private fling;
    private readonly tick;
    private stopInertia;
    private clearLongPress;
    /**
     * Pointer position in css px from the element's top-left. Real browser events carry it already
     * (offsetX/Y, relative to the element even under pointer capture), so no layout is read per move.
     * Synthetic events (tests, hosts that forward events) fall back to the bounding rect.
     */
    private pos;
}
