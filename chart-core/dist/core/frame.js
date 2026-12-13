import { formatPrice } from './scale/priceTicks.js';
export function computeLayout(width, height, priceAxisWidth, timeAxisHeight, bottomReserve = 0) {
    const w = Math.max(0, width);
    const h = Math.max(0, height);
    const axisW = Math.min(w, Math.max(0, priceAxisWidth));
    const axisH = Math.min(h, Math.max(0, timeAxisHeight));
    const plotW = w - axisW;
    const plotH = h - axisH;
    const reserve = Math.min(plotH * 0.8, Math.max(0, bottomReserve));
    return {
        width: w,
        height: h,
        plot: { x: 0, y: 0, w: plotW, h: plotH },
        main: { x: 0, y: 0, w: plotW, h: plotH - reserve },
        reserve: { x: 0, y: plotH - reserve, w: plotW, h: reserve },
        priceAxis: { x: plotW, y: 0, w: axisW, h: plotH },
        timeAxis: { x: 0, y: plotH, w: plotW, h: axisH },
    };
}
/** Bars to draw for the current view: visible slots plus one slot of margin on each side. */
export function visibleIndexRange(store, time) {
    const v = time.visibleSlots();
    return store.range(time.slotToTime(Math.floor(v.from) - 1), time.slotToTime(Math.ceil(v.to) + 1));
}
/**
 * Lay out the chart and autoscale the price axis to the visible bars.
 * Mutates `time` (width) and `price` (height, range): they are the view state for this frame.
 * Pass the previous frame's axis width as `prevAxisWidth` to keep it stable.
 */
export function computeFrame(width, height, store, time, price, measureText, opts = {}, prevAxisWidth) {
    const timeAxisHeight = opts.timeAxisHeight ?? 26;
    const pad = opts.axisPadding ?? 8;
    const minAxis = opts.minPriceAxisWidth ?? 48;
    const hysteresis = opts.shrinkHysteresis ?? 12;
    const plotH = Math.max(0, height - timeAxisHeight);
    const reserve = Math.min(plotH * 0.8, Math.max(0, opts.bottomReserve ?? 0));
    price.setHeight(plotH - reserve);
    let axisW = Math.max(minAxis, prevAxisWidth ?? minAxis);
    let visible = { start: 0, end: 0 };
    let ticks = { step: 1, decimals: 0, values: [] };
    let decimals = 2;
    // The axis width depends on the labels, the labels on the price range, and the price range
    // on which bars fit in the remaining width. Two passes settle it in practice; three is a cap.
    for (let pass = 0; pass < 3; pass++) {
        time.setWidth(Math.max(0, width - axisW));
        visible = visibleIndexRange(store, time);
        price.autoscale(store.extent(visible.start, visible.end));
        ticks = price.ticks(opts.priceTickGap ?? 30);
        decimals = opts.pricePrecision ?? Math.max(2, ticks.decimals);
        const labels = ticks.values.map((v) => formatPrice(v, ticks.decimals));
        const last = store.last();
        if (last)
            labels.push(formatPrice(last.c, decimals));
        let widest = 0;
        for (const s of labels)
            widest = Math.max(widest, measureText(s));
        const need = Math.max(minAxis, Math.ceil(widest + pad * 2));
        let next = axisW;
        if (need > axisW)
            next = need; // grow at once, or labels get cut off
        else if (need < axisW - hysteresis)
            next = need; // shrink only when it is worth it
        if (next === axisW)
            break;
        axisW = next;
    }
    return { layout: computeLayout(width, height, axisW, timeAxisHeight, reserve), visible, priceTicks: ticks, priceDecimals: decimals };
}
//# sourceMappingURL=frame.js.map