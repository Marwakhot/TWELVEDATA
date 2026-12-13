export function findPivots(bars, window = 3) {
    const highs = [];
    const lows = [];
    for (let i = window; i < bars.length - window; i++) {
        const c = bars[i];
        if (c.h <= c.l)
            continue;
        let isHigh = true;
        let isLow = true;
        for (let j = i - window; j <= i + window && (isHigh || isLow); j++) {
            if (j === i)
                continue;
            const o = bars[j];
            // strictly above the left side, at least equal to the right side: a flat top counts once
            if (j < i ? o.h >= c.h : o.h > c.h)
                isHigh = false;
            if (j < i ? o.l <= c.l : o.l < c.l)
                isLow = false;
        }
        if (isHigh)
            highs.push({ i, t: c.t, price: c.h });
        if (isLow)
            lows.push({ i, t: c.t, price: c.l });
    }
    return { highs, lows };
}
/** Average true range over the last `period` bars (Wilder's smoothing). */
export function atr(bars, period = 14) {
    if (bars.length <= period)
        return null;
    let sum = 0;
    for (let i = 1; i <= period; i++)
        sum += trueRange(bars[i], bars[i - 1]);
    let value = sum / period;
    for (let i = period + 1; i < bars.length; i++)
        value = (value * (period - 1) + trueRange(bars[i], bars[i - 1])) / period;
    return value;
}
function trueRange(b, prev) {
    return Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
}
export function detectLevels(bars, opts = {}) {
    const n = bars.length;
    const empty = (tolerance = 0) => ({ support: [], resistance: [], tolerance });
    if (n < 10)
        return empty();
    const window = opts.window ?? (n >= 200 ? 5 : 3);
    const maxPerSide = opts.maxPerSide ?? 3;
    const price = opts.price ?? bars[n - 1].c;
    const vol = atr(bars) ?? price * 0.003;
    const tol = Math.max(0.3 * vol, price * 0.0005);
    const { highs, lows } = findPivots(bars, window);
    const pivots = [...highs, ...lows].sort((a, b) => a.price - b.price);
    if (!pivots.length)
        return empty(tol);
    // Greedy clustering by price: walk up the sorted pivots, start a new cluster when the next
    // pivot is further than `tol` from the running mean.
    const clusters = [];
    let cur = [];
    let mean = 0;
    for (const p of pivots) {
        if (cur.length && Math.abs(p.price - mean) <= tol) {
            cur.push(p);
            mean += (p.price - mean) / cur.length;
        }
        else {
            if (cur.length)
                clusters.push(cur);
            cur = [p];
            mean = p.price;
        }
    }
    if (cur.length)
        clusters.push(cur);
    const maxTouches = Math.max(...clusters.map((c) => c.length));
    const scored = clusters.map((cl) => {
        const avg = cl.reduce((s, p) => s + p.price, 0) / cl.length;
        const lastIdx = Math.max(...cl.map((p) => p.i));
        const strength = 0.6 * (cl.length / maxTouches) + 0.4 * (lastIdx / (n - 1));
        return { price: avg, touches: cl.length, strength: Math.round(strength * 100) / 100, lastTouchedAt: Math.max(...cl.map((p) => p.t)) };
    });
    const pick = (side, kind) => side
        .sort((a, b) => b.strength - a.strength)
        .slice(0, maxPerSide)
        .sort((a, b) => (kind === 'support' ? b.price - a.price : a.price - b.price))
        .map((s) => ({ ...s, kind }));
    return {
        support: pick(scored.filter((s) => s.price < price - tol * 0.5), 'support'),
        resistance: pick(scored.filter((s) => s.price > price + tol * 0.5), 'resistance'),
        tolerance: tol,
    };
}
//# sourceMappingURL=levels.js.map