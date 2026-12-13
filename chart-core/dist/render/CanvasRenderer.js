import { formatPrice } from '../core/scale/priceTicks.js';
import { formatDateTime, timeTicks } from '../core/scale/timeTicks.js';
import { darkTheme } from './theme.js';
/**
 * Draws a Scene onto a 2D canvas. Holds no chart data of its own: everything comes in through
 * `render(scene)`, so the same core state could be painted by a different backend (Flutter
 * CustomPainter, SVG, WebGL) by reimplementing only this file.
 *
 * Pixel rules: the canvas backing store is css size x devicePixelRatio. All geometry is
 * converted to device pixels and rounded, so 1px lines and candle edges stay sharp on any screen.
 * Only bars in frame.visible are touched, so cost depends on what is on screen, not on history size.
 */
export class CanvasRenderer {
    constructor(canvas, theme = darkTheme) {
        this.canvas = canvas;
        this.theme = theme;
        this.dpr = 1;
        this.cssW = 0;
        this.cssH = 0;
        /** Width of a label in css px, in the axis font. Passed to computeFrame as `measureText`. */
        this.measureText = (text) => {
            this.ctx.font = this.font(1);
            return this.ctx.measureText(text).width;
        };
        // ---- overlays -----------------------------------------------------------
        this.failedOverlays = new WeakSet();
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new Error('2D canvas context is not available');
        this.ctx = ctx;
    }
    /** Match the backing store to the element's css size. Only reallocates when something changed. */
    setSize(cssWidth, cssHeight, dpr) {
        const w = Math.max(0, Math.floor(cssWidth));
        const h = Math.max(0, Math.floor(cssHeight));
        const d = dpr > 0 ? dpr : 1;
        if (w === this.cssW && h === this.cssH && d === this.dpr)
            return;
        this.cssW = w;
        this.cssH = h;
        this.dpr = d;
        this.canvas.width = Math.round(w * d);
        this.canvas.height = Math.round(h * d);
    }
    render(scene) {
        const { ctx, theme } = this;
        const { layout } = scene.frame;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        // clear first: with a transparent background, fillRect alone would leave the last frame behind
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.fillStyle = theme.background;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        if (layout.plot.w <= 0 || layout.plot.h <= 0)
            return;
        const vt = scene.time.visibleTimes();
        const ticks = timeTicks(vt.from, vt.to, scene.time.pxPerMs(), {
            tzOffsetMs: scene.tzOffsetMs,
            intervalMs: scene.time.intervalMs,
            minLabelPx: 90,
        });
        this.drawGrid(scene, ticks.map((t) => t.t));
        // Series are clipped to the plot, so a bar half off-screen never paints over the axes.
        const p = layout.plot;
        ctx.save();
        ctx.beginPath();
        ctx.rect(this.d(p.x), this.d(p.y), this.d(p.w), this.d(p.h));
        ctx.clip();
        this.drawOverlays(scene, 'below');
        if (scene.style === 'candles')
            this.drawCandles(scene);
        else
            this.drawLine(scene, scene.style === 'area');
        this.drawOverlays(scene, 'above');
        this.drawOverlays(scene, 'labels');
        this.drawLastPriceLine(scene);
        if (scene.crosshair)
            this.drawCrosshairLines(scene, scene.crosshair);
        ctx.restore();
        if (scene.legend !== false)
            this.drawLegend(scene);
        this.drawPriceAxis(scene);
        this.drawTimeAxis(scene, ticks);
        if (scene.crosshair)
            this.drawCrosshairLabels(scene, scene.crosshair);
    }
    drawOverlays(scene, layer) {
        const list = scene.overlays;
        if (!list || list.length === 0)
            return;
        const { ctx, dpr } = this;
        const { time, price, frame } = scene;
        const plot = frame.layout.plot;
        const view = {
            ctx,
            dpr,
            plot,
            main: frame.layout.main,
            reserve: frame.layout.reserve,
            theme: this.theme,
            tzOffsetMs: scene.tzOffsetMs,
            intervalMs: time.intervalMs,
            barSpacing: time.barSpacing,
            priceDecimals: frame.priceDecimals,
            bars: scene.store,
            visible: frame.visible,
            visibleTimes: time.visibleTimes(),
            timeToX: (t) => plot.x + time.timeToX(t),
            priceToY: (p) => plot.y + price.priceToY(p),
            yToPrice: (y) => price.yToPrice(y - plot.y),
        };
        for (const o of list) {
            if (layer === 'labels' ? !o.drawLabels : (o.layer ?? 'above') !== layer)
                continue;
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // overlays draw in css px
            try {
                if (layer === 'labels')
                    o.drawLabels(view);
                else
                    o.draw(view);
            }
            catch (err) {
                // A broken plug-in must not take the chart down with it. Report it once.
                if (!this.failedOverlays.has(o)) {
                    this.failedOverlays.add(o);
                    console.error(`chart-core: overlay "${o.id}" failed to draw`, err);
                }
            }
            ctx.restore();
        }
    }
    // ---- crosshair & legend -------------------------------------------------
    drawCrosshairLines(scene, ch) {
        const { ctx, dpr, theme } = this;
        const p = scene.frame.layout.plot;
        ctx.strokeStyle = theme.crosshair;
        ctx.lineWidth = this.hair();
        ctx.setLineDash([Math.round(4 * dpr), Math.round(4 * dpr)]);
        ctx.beginPath();
        const x = this.crisp(ch.x);
        const y = this.crisp(ch.y);
        ctx.moveTo(x, this.d(p.y));
        ctx.lineTo(x, this.d(p.y + p.h));
        ctx.moveTo(this.d(p.x), y);
        ctx.lineTo(this.d(p.x + p.w), y);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    drawCrosshairLabels(scene, ch) {
        const { ctx, dpr, theme } = this;
        const { priceAxis: pa, timeAxis: ta } = scene.frame.layout;
        const fs = theme.fontSize;
        const tagH = fs + 8;
        ctx.font = this.font(dpr);
        ctx.textBaseline = 'middle';
        // price label on the price axis (none below the price area, where there is no price)
        if (Number.isFinite(ch.price)) {
            const yMid = Math.min(scene.frame.layout.main.h - tagH / 2, Math.max(tagH / 2, ch.y));
            ctx.fillStyle = theme.crosshairLabelBg;
            ctx.fillRect(this.d(pa.x), Math.round((yMid - tagH / 2) * dpr), this.d(pa.w), Math.round(tagH * dpr));
            ctx.fillStyle = theme.crosshairLabelText;
            ctx.textAlign = 'left';
            ctx.fillText(formatPrice(ch.price, scene.frame.priceDecimals), this.d(pa.x + 8), Math.round(yMid * dpr));
        }
        // time label on the time axis, clamped so it never hangs off the edge
        const label = this.crosshairTimeLabel(scene, ch);
        const w = ctx.measureText(label).width / dpr + 16;
        const xMid = Math.min(ta.x + ta.w - w / 2, Math.max(ta.x + w / 2, ch.x));
        ctx.fillStyle = theme.crosshairLabelBg;
        ctx.fillRect(Math.round((xMid - w / 2) * dpr), this.d(ta.y), Math.round(w * dpr), this.d(ta.h));
        ctx.fillStyle = theme.crosshairLabelText;
        ctx.textAlign = 'center';
        ctx.fillText(label, Math.round(xMid * dpr), Math.round((ta.y + ta.h / 2) * dpr));
    }
    crosshairTimeLabel(scene, ch) {
        return formatDateTime(ch.time, scene.tzOffsetMs, scene.time.intervalMs < 86400000);
    }
    /** "O 1.0810 H 1.0815 L 1.0805 C 1.0812 +0.02%": the hovered bar, or the latest one. */
    drawLegend(scene) {
        const bar = scene.crosshair ? scene.crosshair.bar : scene.store.last();
        if (!bar)
            return;
        const { ctx, dpr, theme } = this;
        const dec = scene.frame.priceDecimals;
        const p = scene.frame.layout.plot;
        const prevIdx = scene.store.indexOf(bar.t) - 1;
        const prev = prevIdx >= 0 ? scene.store.at(prevIdx) : undefined;
        const base = prev ? prev.c : bar.o;
        const change = base !== 0 ? ((bar.c - base) / base) * 100 : 0;
        const valueColor = bar.c >= bar.o ? theme.up : theme.down;
        const parts = [
            ['O ', theme.text], [formatPrice(bar.o, dec) + '  ', valueColor],
            ['H ', theme.text], [formatPrice(bar.h, dec) + '  ', valueColor],
            ['L ', theme.text], [formatPrice(bar.l, dec) + '  ', valueColor],
            ['C ', theme.text], [formatPrice(bar.c, dec) + '  ', valueColor],
            [`${change >= 0 ? '+' : ''}${change.toFixed(2)}%`, change >= 0 ? theme.up : theme.down],
        ];
        ctx.font = this.font(dpr);
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        let x = this.d(p.x + 8);
        const y = this.d(p.y + 8);
        for (const [text, color] of parts) {
            ctx.fillStyle = color;
            ctx.fillText(text, x, y);
            x += ctx.measureText(text).width;
        }
    }
    /** Nothing is retained between frames, so there is nothing to free beyond the canvas pixels. */
    destroy() {
        this.canvas.width = 0;
        this.canvas.height = 0;
    }
    // ---- layers -------------------------------------------------------------
    drawGrid(scene, tickTimes) {
        const { ctx, theme } = this;
        const p = scene.frame.layout.plot;
        ctx.strokeStyle = theme.grid;
        ctx.lineWidth = this.hair();
        ctx.beginPath();
        for (const v of scene.frame.priceTicks.values) {
            const y = this.crisp(p.y + scene.price.priceToY(v));
            ctx.moveTo(this.d(p.x), y);
            ctx.lineTo(this.d(p.x + p.w), y);
        }
        for (const t of tickTimes) {
            const x = this.crisp(p.x + scene.time.timeToX(t));
            ctx.moveTo(x, this.d(p.y));
            ctx.lineTo(x, this.d(p.y + p.h));
        }
        ctx.stroke();
    }
    drawCandles(scene) {
        const { ctx, theme, dpr } = this;
        const { store, time, price } = scene;
        const { start, end } = scene.frame.visible;
        const p = scene.frame.layout.plot;
        const wickW = Math.max(1, Math.floor(dpr));
        let bodyW = Math.max(wickW, Math.floor(time.barSpacing * dpr * 0.72));
        // Same parity as the wick, so the wick sits exactly in the middle of the body.
        if ((bodyW - wickW) % 2 !== 0)
            bodyW -= 1;
        const half = Math.floor(bodyW / 2);
        const wickHalf = Math.floor(wickW / 2);
        const y = (v) => Math.round((p.y + price.priceToY(v)) * dpr);
        // Two passes (up, then down) so each colour is a single fill call instead of one per bar.
        for (const up of [true, false]) {
            ctx.beginPath();
            for (let i = start; i < end; i++) {
                const b = store.at(i);
                if (b.c >= b.o !== up)
                    continue;
                const xc = Math.round((p.x + time.timeToX(b.t)) * dpr);
                const yo = y(b.o);
                const yc = y(b.c);
                const yh = y(b.h);
                const yl = y(b.l);
                ctx.rect(xc - wickHalf, yh, wickW, Math.max(1, yl - yh));
                if (bodyW > wickW) {
                    const top = Math.min(yo, yc);
                    ctx.rect(xc - half, top, bodyW, Math.max(1, Math.abs(yo - yc)));
                }
            }
            ctx.fillStyle = up ? theme.up : theme.down;
            ctx.fill();
        }
    }
    /**
     * Close-price line (and optional filled area). The line breaks where bars are missing:
     * a straight line across a gap would invent prices that never traded.
     */
    drawLine(scene, area) {
        const { ctx, theme, dpr } = this;
        const { store, time, price } = scene;
        const { start, end } = scene.frame.visible;
        const p = scene.frame.layout.plot;
        const interval = time.intervalMs;
        const segments = [];
        let seg = [];
        let prevT = -Infinity;
        for (let i = start; i < end; i++) {
            const b = store.at(i);
            if (b.t - prevT > interval && seg.length) {
                segments.push(seg);
                seg = [];
            }
            seg.push([(p.x + time.timeToX(b.t)) * dpr, (p.y + price.priceToY(b.c)) * dpr]);
            prevT = b.t;
        }
        if (seg.length)
            segments.push(seg);
        if (area) {
            const bottom = this.d(p.y + p.h);
            const grad = ctx.createLinearGradient(0, this.d(p.y), 0, bottom);
            grad.addColorStop(0, theme.areaTop);
            grad.addColorStop(1, theme.areaBottom);
            ctx.fillStyle = grad;
            for (const s of segments) {
                if (s.length < 2)
                    continue;
                ctx.beginPath();
                ctx.moveTo(s[0][0], bottom);
                for (const [x, yy] of s)
                    ctx.lineTo(x, yy);
                ctx.lineTo(s[s.length - 1][0], bottom);
                ctx.closePath();
                ctx.fill();
            }
        }
        ctx.strokeStyle = theme.line;
        ctx.lineWidth = Math.max(1, 1.75 * dpr);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const s of segments) {
            ctx.moveTo(s[0][0], s[0][1]);
            // A lone bar between two gaps still gets a visible dot-length stroke.
            if (s.length === 1)
                ctx.lineTo(s[0][0] + 0.01, s[0][1]);
            for (let k = 1; k < s.length; k++)
                ctx.lineTo(s[k][0], s[k][1]);
        }
        ctx.stroke();
    }
    drawLastPriceLine(scene) {
        const last = scene.store.last();
        if (!last)
            return;
        const { ctx, dpr } = this;
        const p = scene.frame.layout.plot;
        const y = this.crisp(p.y + scene.price.priceToY(last.c));
        ctx.strokeStyle = this.lastColor(scene);
        ctx.lineWidth = this.hair();
        ctx.setLineDash([Math.round(3 * dpr), Math.round(3 * dpr)]);
        ctx.beginPath();
        ctx.moveTo(this.d(p.x), y);
        ctx.lineTo(this.d(p.x + p.w), y);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    drawPriceAxis(scene) {
        const { ctx, theme, dpr } = this;
        const a = scene.frame.layout.priceAxis;
        const pad = 8;
        ctx.clearRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h) + this.d(scene.frame.layout.timeAxis.h));
        ctx.fillStyle = theme.background;
        ctx.fillRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h) + this.d(scene.frame.layout.timeAxis.h));
        const mainH = scene.frame.layout.main.h;
        ctx.strokeStyle = theme.axisLine;
        ctx.lineWidth = this.hair();
        ctx.beginPath();
        const xLine = this.crisp(a.x);
        ctx.moveTo(xLine, this.d(a.y));
        ctx.lineTo(xLine, this.d(a.y + a.h));
        ctx.stroke();
        const fs = theme.fontSize;
        ctx.font = this.font(dpr);
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.text;
        // The last-price tag is clamped inside the axis; tick labels it would cover are skipped,
        // so the two never print on top of each other.
        const last = scene.store.last();
        const tagH = fs + 8;
        const yMid = last ? Math.min(mainH - tagH / 2, Math.max(tagH / 2, a.y + scene.price.priceToY(last.c))) : -Infinity;
        const { values, decimals } = scene.frame.priceTicks;
        for (const v of values) {
            const y = a.y + scene.price.priceToY(v);
            if (y < fs / 2 || y > mainH - fs / 2)
                continue; // half a label off the price area looks broken
            if (Math.abs(y - yMid) < tagH)
                continue;
            if (scene.crosshair && Math.abs(y - scene.crosshair.y) < tagH)
                continue; // under the crosshair label
            ctx.fillText(formatPrice(v, decimals), this.d(a.x + pad), Math.round(y * dpr));
        }
        if (!last)
            return;
        ctx.fillStyle = this.lastColor(scene);
        ctx.fillRect(this.d(a.x), Math.round((yMid - tagH / 2) * dpr), this.d(a.w), Math.round(tagH * dpr));
        ctx.fillStyle = theme.tagText;
        ctx.fillText(formatPrice(last.c, scene.frame.priceDecimals), this.d(a.x + pad), Math.round(yMid * dpr));
    }
    drawTimeAxis(scene, ticks) {
        const { ctx, theme, dpr } = this;
        const a = scene.frame.layout.timeAxis;
        ctx.clearRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h));
        ctx.fillStyle = theme.background;
        ctx.fillRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h));
        ctx.strokeStyle = theme.axisLine;
        ctx.lineWidth = this.hair();
        ctx.beginPath();
        const yLine = this.crisp(a.y);
        ctx.moveTo(this.d(a.x), yLine);
        ctx.lineTo(this.d(a.x + a.w + scene.frame.layout.priceAxis.w), yLine);
        ctx.stroke();
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        const yText = Math.round((a.y + a.h / 2) * dpr);
        let chLeft = Infinity;
        let chRight = -Infinity;
        if (scene.crosshair) {
            ctx.font = this.font(dpr);
            const cw = ctx.measureText(this.crosshairTimeLabel(scene, scene.crosshair)).width / dpr + 16;
            chLeft = scene.crosshair.x - cw / 2;
            chRight = scene.crosshair.x + cw / 2;
        }
        for (const tick of ticks) {
            const x = a.x + scene.time.timeToX(tick.t);
            const strong = tick.kind !== 'time';
            ctx.font = this.font(dpr, strong);
            const w = ctx.measureText(tick.label).width / dpr;
            if (x - w / 2 < a.x || x + w / 2 > a.x + a.w)
                continue; // do not draw labels that would be cut
            if (x + w / 2 > chLeft && x - w / 2 < chRight)
                continue; // under the crosshair label
            ctx.fillStyle = strong ? theme.textStrong : theme.text;
            ctx.fillText(tick.label, Math.round(x * dpr), yText);
        }
    }
    // ---- helpers ------------------------------------------------------------
    lastColor(scene) {
        const last = scene.store.last();
        if (scene.style !== 'candles')
            return this.theme.line;
        return last.c >= last.o ? this.theme.up : this.theme.down;
    }
    font(scale, bold = false) {
        return `${bold ? '600 ' : ''}${Math.round(this.theme.fontSize * scale)}px ${this.theme.fontFamily}`;
    }
    /** css px -> device px (rounded) */
    d(v) {
        return Math.round(v * this.dpr);
    }
    /** Device-px coordinate for a sharp 1-hairline stroke at css position v. */
    crisp(v) {
        const lw = this.hair();
        const base = Math.round(v * this.dpr);
        return lw % 2 === 1 ? base + 0.5 : base;
    }
    hair() {
        return Math.max(1, Math.floor(this.dpr));
    }
}
//# sourceMappingURL=CanvasRenderer.js.map