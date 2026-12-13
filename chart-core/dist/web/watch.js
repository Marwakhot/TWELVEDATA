// Browser watchers used by createChart. Each returns a stop function that removes everything it added.
/** Calls onResize(width, height) whenever the element's content box changes size. */
export function watchSize(el, onResize) {
    const ro = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1].contentRect;
        onResize(box.width, box.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
}
/**
 * Calls onChange when the device pixel ratio changes. That happens without any resize when the window
 * moves to another monitor or the page is zoomed. A media query only matches one ratio, so it re-arms
 * itself for the new ratio after every change.
 */
export function watchPixelRatio(onChange) {
    let query = null;
    let stopped = false;
    const handler = () => {
        arm();
        onChange();
    };
    function arm() {
        query?.removeEventListener('change', handler);
        query = null;
        if (stopped || typeof window.matchMedia !== 'function')
            return;
        query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        query.addEventListener?.('change', handler);
    }
    arm();
    return () => {
        stopped = true;
        query?.removeEventListener('change', handler);
        query = null;
    };
}
//# sourceMappingURL=watch.js.map