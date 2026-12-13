// Simple and exponential moving averages of the close. NaN marks "not enough bars yet".
// A gap in the data restarts nothing: the average is over the last N BARS, as every charting
// tool computes it; the overlay breaks its line across gaps so it does not draw through them.
export function movingAverage(closes, period, kind) {
    const n = closes.length;
    const out = new Float64Array(n).fill(NaN);
    const p = Math.max(1, Math.floor(period));
    if (n < p)
        return out;
    let sum = 0;
    for (let i = 0; i < p; i++)
        sum += closes[i];
    out[p - 1] = sum / p;
    if (kind === 'sma') {
        for (let i = p; i < n; i++) {
            sum += closes[i] - closes[i - p];
            out[i] = sum / p;
        }
    }
    else {
        const k = 2 / (p + 1);
        for (let i = p; i < n; i++)
            out[i] = closes[i] * k + out[i - 1] * (1 - k);
    }
    return out;
}
//# sourceMappingURL=movingAverage.js.map