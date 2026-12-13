// Time-axis labels that land on round wall-clock moments (every 15 min, every hour, midnights,
// month starts...). Pure arithmetic on numbers: the timezone comes in as an offset, so this
// file has no dependency on the host's clock or locale and ports directly.
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const AVG_MONTH = 30.44 * DAY;
/** Fixed-length steps, smallest first. Above a few days we switch to calendar months. */
const FIXED_STEPS = [
    1 * MIN, 2 * MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN,
    1 * HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR,
    1 * DAY, 2 * DAY, 7 * DAY, 14 * DAY,
];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Ticks for the visible time range [from, to] at `pxPerMs` horizontal density. */
export function timeTicks(from, to, pxPerMs, opts = {}) {
    if (!(to > from) || !(pxPerMs > 0))
        return [];
    const tz = opts.tzOffsetMs ?? 0;
    const minStep = Math.max((opts.minLabelPx ?? 80) / pxPerMs, opts.intervalMs ?? 0);
    const fixed = FIXED_STEPS.find((s) => s >= minStep);
    if (fixed !== undefined) {
        const out = [];
        // Align in local time: the first local multiple of `fixed` at or after `from`.
        let local = Math.ceil((from + tz) / fixed) * fixed;
        for (; local - tz <= to && out.length < 1000; local += fixed)
            out.push(makeTick(local - tz, tz));
        return out;
    }
    const months = MONTH_STEPS.find((m) => m * AVG_MONTH >= minStep) ?? MONTH_STEPS[MONTH_STEPS.length - 1];
    const start = new Date(from + tz);
    let index = start.getUTCFullYear() * 12 + start.getUTCMonth();
    index = Math.ceil(index / months) * months;
    const out = [];
    for (; out.length < 1000; index += months) {
        const t = Date.UTC(Math.floor(index / 12), index % 12, 1) - tz;
        if (t > to)
            break;
        if (t >= from)
            out.push(makeTick(t, tz));
    }
    return out;
}
function makeTick(t, tz) {
    const d = new Date(t + tz); // read with getUTC* = local wall clock for the given offset
    const h = d.getUTCHours();
    const m = d.getUTCMinutes();
    if (h === 0 && m === 0) {
        if (d.getUTCDate() === 1) {
            if (d.getUTCMonth() === 0)
                return { t, kind: 'year', label: String(d.getUTCFullYear()) };
            return { t, kind: 'month', label: MONTHS[d.getUTCMonth()] };
        }
        return { t, kind: 'day', label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` };
    }
    return { t, kind: 'time', label: `${pad2(h)}:${pad2(m)}` };
}
function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
}
/** Label for an arbitrary moment (crosshair, tooltips): "13 Dec 2026 14:30". */
export function formatDateTime(t, tzOffsetMs = 0, withTime = true) {
    const d = new Date(t + tzOffsetMs);
    const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    return withTime ? `${date} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}` : date;
}
//# sourceMappingURL=timeTicks.js.map