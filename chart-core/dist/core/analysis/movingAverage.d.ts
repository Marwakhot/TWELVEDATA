export type MaKind = 'sma' | 'ema';
export declare function movingAverage(closes: ArrayLike<number>, period: number, kind: MaKind): Float64Array;
