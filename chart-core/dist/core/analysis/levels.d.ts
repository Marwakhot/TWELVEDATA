import type { Bar } from '../types.js';
export interface Level {
    price: number;
    kind: 'support' | 'resistance';
    /** How many swing points make up this level. */
    touches: number;
    /** 0..1: 60% how often price turned here, 40% how recently. */
    strength: number;
    lastTouchedAt: number;
}
export interface Levels {
    support: Level[];
    resistance: Level[];
    /** Half-width of a level's zone, in price units (based on recent volatility). */
    tolerance: number;
}
export interface LevelOptions {
    window?: number;
    maxPerSide?: number;
    /** Reference price; default last close. */
    price?: number;
}
interface Pivot {
    i: number;
    t: number;
    price: number;
}
export declare function findPivots(bars: readonly Bar[], window?: number): {
    highs: Pivot[];
    lows: Pivot[];
};
/** Average true range over the last `period` bars (Wilder's smoothing). */
export declare function atr(bars: readonly Bar[], period?: number): number | null;
export declare function detectLevels(bars: readonly Bar[], opts?: LevelOptions): Levels;
export {};
