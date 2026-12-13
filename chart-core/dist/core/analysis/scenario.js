// Scenario projection: "where could price plausibly be in N bars, and how likely is it to touch
// a given level on the way?" Monte Carlo with bootstrap resampling of this market's own recent
// bar-to-bar returns, ported in spirit from the app's Scenario Lab.
//
// Choices, and why:
// - Bootstrap, not a normal distribution: real returns have fat tails; resampling the market's
//   own returns keeps them without fitting anything.
// - Zero drift: the recent average return is removed. A cone that leans up after a rally would
//   read as a forecast. This is a range of uncertainty, not a prediction of direction.
// - Results are multipliers of the starting price, so the cone can be re-anchored to every live
//   tick for free; the simulation only re-runs when a new bar opens.
// - Seeded random numbers: the same data always gives the same cone (no flicker between frames).
export const MIN_RETURNS = 30;
export function simulateScenario(closes, opts) {
    const horizon = Math.max(1, Math.floor(opts.horizonBars));
    const paths = Math.max(100, Math.floor(opts.paths ?? 1000));
    const lookback = opts.lookback ?? 300;
    const volMult = opts.volMultiplier ?? 1;
    // log returns of the most recent `lookback` bars
    const startIdx = Math.max(1, closes.length - lookback);
    const rets = [];
    for (let i = startIdx; i < closes.length; i++) {
        const a = closes[i - 1];
        const b = closes[i];
        if (a > 0 && b > 0)
            rets.push(Math.log(b / a));
    }
    if (rets.length < MIN_RETURNS)
        return null;
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
    const centred = Float64Array.from(rets, (r) => (r - mean) * volMult);
    const rand = mulberry32(opts.seed ?? 0x5eed);
    const logs = new Float64Array(paths);
    const maxLog = new Float64Array(paths);
    const minLog = new Float64Array(paths);
    const sorted = new Float64Array(paths);
    const steps = [{ step: 0, p5: 1, p25: 1, p50: 1, p75: 1, p95: 1 }];
    for (let k = 1; k <= horizon; k++) {
        for (let p = 0; p < paths; p++) {
            const v = logs[p] + centred[(rand() * centred.length) | 0];
            logs[p] = v;
            if (v > maxLog[p])
                maxLog[p] = v;
            if (v < minLog[p])
                minLog[p] = v;
        }
        sorted.set(logs);
        sorted.sort();
        steps.push({
            step: k,
            p5: Math.exp(quantile(sorted, 0.05)),
            p25: Math.exp(quantile(sorted, 0.25)),
            p50: Math.exp(quantile(sorted, 0.5)),
            p75: Math.exp(quantile(sorted, 0.75)),
            p95: Math.exp(quantile(sorted, 0.95)),
        });
    }
    return {
        horizonBars: horizon,
        paths,
        steps,
        maxMult: maxLog.map(Math.exp),
        minMult: minLog.map(Math.exp),
        sampleSize: centred.length,
    };
}
/**
 * Share of simulated paths that reach `level` at least once within the horizon, starting from
 * `price`. Works for levels above (needs a high that far up) and below (a low that far down).
 */
export function touchProbability(s, price, level) {
    if (!(price > 0) || !(level > 0))
        return 0;
    const target = level / price;
    let hits = 0;
    if (target >= 1) {
        for (let i = 0; i < s.paths; i++)
            if (s.maxMult[i] >= target)
                hits++;
    }
    else {
        for (let i = 0; i < s.paths; i++)
            if (s.minMult[i] <= target)
                hits++;
    }
    return hits / s.paths;
}
function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.min(sorted.length - 1, lo + 1);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
//# sourceMappingURL=scenario.js.map