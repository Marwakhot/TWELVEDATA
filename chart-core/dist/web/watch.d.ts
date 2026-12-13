/** Calls onResize(width, height) whenever the element's content box changes size. */
export declare function watchSize(el: Element, onResize: (width: number, height: number) => void): () => void;
/**
 * Calls onChange when the device pixel ratio changes. That happens without any resize when the window
 * moves to another monitor or the page is zoomed. A media query only matches one ratio, so it re-arms
 * itself for the new ratio after every change.
 */
export declare function watchPixelRatio(onChange: () => void): () => void;
