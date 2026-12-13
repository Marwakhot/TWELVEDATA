export interface Theme {
    background: string;
    grid: string;
    axisLine: string;
    text: string;
    textStrong: string;
    up: string;
    down: string;
    line: string;
    areaTop: string;
    areaBottom: string;
    /** Text colour on top of the coloured last-price tag. */
    tagText: string;
    crosshair: string;
    crosshairLabelBg: string;
    crosshairLabelText: string;
    fontFamily: string;
    /** CSS px */
    fontSize: number;
}
export declare const darkTheme: Theme;
export declare const lightTheme: Theme;
