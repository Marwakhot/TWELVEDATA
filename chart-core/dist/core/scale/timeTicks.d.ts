export type TickKind = 'year' | 'month' | 'day' | 'time';
export interface TimeTick {
    /** UTC ms */
    t: number;
    kind: TickKind;
    label: string;
}
export interface TimeTickOptions {
    /** Minimum horizontal distance between labels, px. */
    minLabelPx?: number;
    /** Local-time offset from UTC in ms (UTC+4 -> 4 * 3600_000). Default 0 = UTC. */
    tzOffsetMs?: number;
    /** Never place ticks closer than one bar interval. */
    intervalMs?: number;
}
/** Ticks for the visible time range [from, to] at `pxPerMs` horizontal density. */
export declare function timeTicks(from: number, to: number, pxPerMs: number, opts?: TimeTickOptions): TimeTick[];
/** Label for an arbitrary moment (crosshair, tooltips): "13 Dec 2026 14:30". */
export declare function formatDateTime(t: number, tzOffsetMs?: number, withTime?: boolean): string;
