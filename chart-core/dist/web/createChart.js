import { ChartModel } from '../core/ChartModel.js';
import { findGaps } from '../core/live/LiveSync.js';
import { CanvasRenderer } from '../render/CanvasRenderer.js';
import { darkTheme, lightTheme } from '../render/theme.js';
import { InputHandler } from './input.js';
import { watchPixelRatio, watchSize } from './watch.js';
export const INTERVALS = {
    '1m': 60000,
    '5m': 300000,
    '15m': 900000,
    '30m': 1800000,
    '1h': 3600000,
    '4h': 14400000,
    '1d': 86400000,
    '1w': 604800000,
};
/**
 * Create a chart inside `container`. The chart adds one <canvas> and nothing else to the page.
 *
 * Rendering is on demand: any change marks the chart dirty and asks for ONE animation frame,
 * so ten updates in the same frame cost one draw, and an idle chart costs nothing (no loop).
 *
 * The returned object is the only handle. The data lives in closures inside it: nothing is put
 * on window, on the container, or in DOM attributes.
 */
export function createChart(container, options) {
    if (!container || typeof container.appendChild !== 'function')
        throw new TypeError('createChart: container must be a DOM element');
    const canvas = document.createElement('canvas');
    canvas.style.cssText =
        'display:block;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none;' +
            'outline:none;-webkit-tap-highlight-color:transparent;';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', options.ariaLabel ?? 'Price chart. Arrow keys pan, plus and minus zoom, End goes to the latest bar.');
    container.appendChild(canvas);
    const renderer = new CanvasRenderer(canvas, resolveTheme(options.theme));
    const model = new ChartModel({
        intervalMs: options.intervalMs,
        barSpacing: options.barSpacing,
        minBarSpacing: options.minBarSpacing,
        maxBarSpacing: options.maxBarSpacing,
        rightOffsetBars: options.rightOffsetBars,
        maxBars: options.maxBars,
        frame: { pricePrecision: options.pricePrecision },
    });
    let style = options.style ?? 'candles';
    let tzOffsetMs = resolveTz(options.timeZone);
    let crosshairOn = options.crosshair ?? true;
    let legendOn = options.legend ?? true;
    let width = 0;
    let height = 0;
    let raf = 0;
    let destroyed = false;
    let frames = 0;
    let baseRightOffset = options.rightOffsetBars ?? 5;
    let overlays = [];
    let interactive = options.interactive ?? true;
    let lastLayout = null;
    if (options.priceMargins)
        model.price.setMargins(options.priceMargins.top, options.priceMargins.bottom);
    if (options.priceScaleMode)
        model.price.setMode(options.priceScaleMode);
    if (options.bottomReserve)
        model.frameOptions = { ...model.frameOptions, bottomReserve: options.bottomReserve };
    const listeners = {
        crosshair: new Set(),
        viewchange: new Set(),
        liveedge: new Set(),
        gap: new Set(),
        click: new Set(),
    };
    let lastCrossKey = '';
    let lastViewKey = '';
    let lastLive = null;
    const autoSize = options.autoSize ?? true;
    let stopSize = null;
    if (autoSize) {
        const r = container.getBoundingClientRect();
        width = r.width;
        height = r.height;
        stopSize = watchSize(container, (w, h) => {
            if (w === width && h === height)
                return;
            width = w;
            height = h;
            invalidate();
        });
    }
    else {
        setFixedSize(options.width ?? 600, options.height ?? 400);
    }
    // Redraw sharp at once when the window moves to another monitor or the page is zoomed.
    const stopPixelRatio = watchPixelRatio(invalidate);
    const input = new InputHandler(canvas, {
        pan: (dx) => {
            model.pan(dx);
            invalidate();
        },
        zoom: (factor, anchorX) => {
            model.zoom(factor, anchorX);
            invalidate();
        },
        pointer: (x, y) => {
            model.setPointer(x, y);
            if (crosshairOn)
                invalidate();
        },
        pointerLeave: () => {
            model.clearPointer();
            invalidate();
        },
        resetView: () => {
            model.resetView();
            invalidate();
        },
        scrollToLive: () => {
            model.scrollToLive();
            invalidate();
        },
        fitContent: () => {
            model.fitContent();
            invalidate();
        },
        click: (x, y) => {
            const main = lastLayout?.main;
            const inPrice = !!main && y >= main.y && y <= main.y + main.h;
            const time = model.time.barTimeAtX(x);
            const i = model.store.indexOf(time);
            const bar = i >= 0 ? model.store.at(i) : null;
            emit('click', { x, y, time, price: inPrice ? model.price.yToPrice(y) : NaN, bar: bar ? { ...bar } : null });
        },
        interactive: () => interactive,
    });
    invalidate();
    // ---- drawing ------------------------------------------------------------
    function invalidate() {
        if (!destroyed && !raf)
            raf = requestAnimationFrame(draw);
    }
    function draw() {
        raf = 0;
        if (destroyed)
            return;
        // Read the pixel ratio every frame too (cheap), so any frame uses the current value.
        renderer.setSize(width, height, window.devicePixelRatio || 1);
        const frame = model.frame(Math.floor(width), Math.floor(height), renderer.measureText);
        lastLayout = frame.layout;
        const ch = crosshairOn ? model.crosshair() : null;
        renderer.render({ store: model.store, time: model.time, price: model.price, frame, style, tzOffsetMs, crosshair: ch, legend: legendOn, overlays });
        frames++;
        emitChanges(ch);
    }
    function emitChanges(ch) {
        const crossKey = ch ? `${ch.time}|${ch.price}|${ch.bar ? ch.bar.c : ''}` : '';
        if (crossKey !== lastCrossKey) {
            lastCrossKey = crossKey;
            emit('crosshair', ch ? { time: ch.time, price: ch.price, bar: ch.bar ? { ...ch.bar } : null, x: ch.x, y: ch.y } : null);
        }
        const t = model.time;
        const viewKey = `${t.rightSlot}|${t.barSpacing}|${t.intervalMs}|${t.width}`;
        if (viewKey !== lastViewKey) {
            lastViewKey = viewKey;
            emit('viewchange', t.visibleTimes());
        }
        const live = model.isAtLiveEdge();
        if (live !== lastLive) {
            lastLive = live;
            emit('liveedge', live);
        }
    }
    function emit(event, arg) {
        for (const cb of listeners[event]) {
            try {
                cb(arg);
            }
            catch (err) {
                // A bug in the host's handler must not stop the chart from drawing.
                console.error(`chart-core: error in "${event}" listener`, err);
            }
        }
    }
    /** Empty space on the right = the user's setting, or more if an overlay projects into the future. */
    function updateRightOffset(intervalMs = model.intervalMs) {
        let need = 0;
        for (const o of overlays)
            need = Math.max(need, o.rightBarsNeeded?.(intervalMs) ?? 0);
        const next = Math.max(baseRightOffset, need > 0 ? need + 3 : 0);
        if (next === model.rightOffsetBars)
            return;
        const live = model.isAtLiveEdge();
        model.rightOffsetBars = next;
        if (live)
            model.scrollToLive();
    }
    const overlayHost = {
        invalidate: () => invalidate(),
        relayout: () => {
            if (destroyed)
                return;
            updateRightOffset();
            invalidate();
        },
    };
    function setFixedSize(w, h) {
        width = Math.max(0, w);
        height = Math.max(0, h);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
    }
    // ---- public API ---------------------------------------------------------
    const emptyMerge = { appended: 0, updated: 0, inserted: 0, duplicate: 0, rejected: 0 };
    const api = {
        setHistory(bars, opts) {
            if (destroyed)
                return { accepted: 0, rejected: 0, duplicates: 0 };
            updateRightOffset(opts?.intervalMs ?? model.intervalMs);
            const r = model.setHistory(bars, opts?.intervalMs);
            invalidate();
            return r;
        },
        update(bar, opts) {
            if (destroyed)
                return 'rejected';
            const out = model.update(bar, opts);
            const changed = out.result === 'appended' || out.result === 'updated' || out.result === 'inserted';
            if (changed)
                invalidate();
            if (out.gap)
                emit('gap', { ...out.gap });
            return out.result;
        },
        merge(bars) {
            if (destroyed)
                return { ...emptyMerge };
            const r = model.merge(bars);
            invalidate();
            return r;
        },
        beginResync() {
            if (!destroyed)
                model.beginResync();
        },
        endResync(backfill) {
            if (destroyed)
                return { merged: { ...emptyMerge }, replayed: 0, gaps: [] };
            const r = model.endResync(backfill);
            for (const g of r.gaps)
                emit('gap', { ...g });
            invalidate();
            return r;
        },
        getDataRange() {
            const first = model.store.first();
            const last = model.store.last();
            return destroyed || !first || !last ? null : { from: first.t, to: last.t };
        },
        getGaps(from, to) {
            const first = model.store.first();
            const last = model.store.last();
            if (destroyed || !first || !last)
                return [];
            return findGaps(model.store, model.intervalMs, from ?? first.t, to ?? last.t);
        },
        getStats: () => ({ ...model.live.stats, frames }),
        addOverlay(o) {
            if (destroyed)
                return () => { };
            const old = overlays.find((x) => x.id === o.id);
            if (old)
                old.detached?.();
            overlays = [...overlays.filter((x) => x.id !== o.id), o];
            o.attached?.(overlayHost);
            updateRightOffset();
            invalidate();
            return () => api.removeOverlay(o.id);
        },
        removeOverlay(id) {
            if (destroyed)
                return;
            const o = overlays.find((x) => x.id === id);
            if (!o)
                return;
            overlays = overlays.filter((x) => x !== o);
            o.detached?.();
            updateRightOffset();
            invalidate();
        },
        clear() {
            if (destroyed)
                return;
            model.clear();
            invalidate();
        },
        applyOptions(o) {
            if (destroyed)
                return;
            if (o.style)
                style = o.style;
            if (o.theme)
                renderer.theme = resolveTheme(o.theme);
            if (o.timeZone !== undefined)
                tzOffsetMs = resolveTz(o.timeZone);
            if (o.rightOffsetBars !== undefined) {
                baseRightOffset = o.rightOffsetBars;
                updateRightOffset();
            }
            if (o.crosshair !== undefined)
                crosshairOn = o.crosshair;
            if (o.legend !== undefined)
                legendOn = o.legend;
            if (o.interactive !== undefined)
                interactive = o.interactive;
            if (o.priceMargins)
                model.price.setMargins(o.priceMargins.top, o.priceMargins.bottom);
            if (o.priceScaleMode)
                model.price.setMode(o.priceScaleMode);
            if (o.bottomReserve !== undefined)
                model.frameOptions = { ...model.frameOptions, bottomReserve: o.bottomReserve };
            if ('pricePrecision' in o)
                model.frameOptions = { ...model.frameOptions, pricePrecision: o.pricePrecision };
            invalidate();
        },
        resize(w, h) {
            if (destroyed)
                return;
            if (autoSize) {
                width = Math.max(0, w);
                height = Math.max(0, h);
            }
            else {
                setFixedSize(w, h);
            }
            invalidate();
        },
        fitContent() {
            if (destroyed)
                return;
            model.fitContent();
            invalidate();
        },
        scrollToLive() {
            if (destroyed)
                return;
            model.scrollToLive();
            invalidate();
        },
        resetView() {
            if (destroyed)
                return;
            model.resetView();
            invalidate();
        },
        isAtLiveEdge: () => !destroyed && model.isAtLiveEdge(),
        getVisibleRange: () => (destroyed || model.store.length === 0 ? null : model.time.visibleTimes()),
        getViewState: () => model.viewState(),
        setViewState(s) {
            if (destroyed)
                return;
            model.setViewState(s);
            invalidate();
        },
        on(event, cb) {
            if (destroyed)
                return () => { };
            const set = listeners[event];
            set.add(cb);
            return () => set.delete(cb);
        },
        destroy() {
            if (destroyed)
                return;
            destroyed = true;
            if (raf)
                cancelAnimationFrame(raf);
            raf = 0;
            input.dispose();
            stopPixelRatio();
            stopSize?.();
            stopSize = null;
            renderer.destroy();
            canvas.remove();
            model.clear();
            for (const o of overlays)
                o.detached?.();
            overlays = [];
            listeners.gap.clear();
            listeners.click.clear();
            listeners.crosshair.clear();
            listeners.viewchange.clear();
            listeners.liveedge.clear();
        },
        isDestroyed: () => destroyed,
        timeToX: (t) => model.time.timeToX(t),
        xToTime: (x) => model.time.barTimeAtX(x),
        priceToY: (p) => model.price.priceToY(p),
        yToPrice: (y) => model.price.yToPrice(y),
        getLayout: () => lastLayout,
    };
    return api;
}
function resolveTheme(t) {
    if (!t || t === 'dark')
        return darkTheme;
    if (t === 'light')
        return lightTheme;
    return t;
}
function resolveTz(tz) {
    if (typeof tz === 'number')
        return tz;
    if (tz === 'utc')
        return 0;
    return -new Date().getTimezoneOffset() * 60000;
}
//# sourceMappingURL=createChart.js.map