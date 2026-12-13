export declare function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, opts: {
    bg: string;
    fg: string;
    align?: 'left' | 'right' | 'center';
    font: string;
    alpha?: number;
}): {
    x: number;
    w: number;
};
export declare function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void;
export declare function fontOf(size: number, family: string, weight?: string): string;
/** Format a price with thousands separators, for labels people read (not axis ticks). */
export declare function money(v: number, decimals: number): string;
