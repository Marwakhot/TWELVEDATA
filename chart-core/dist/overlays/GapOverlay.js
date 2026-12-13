import { fontOf, pill } from './draw.js';
/**
 * Hatches every run of missing bars and labels it "no data". Most charting tools silently close
 * gaps (or draw a line straight across them), which hides feed outages and makes a 3-hour hole
 * look like normal trading. Here a gap is always visible, so nobody reads meaning into prices
 * that never existed. Only the visible bars are scanned.
 */
export class GapOverlay {
    constructor(id = 'gaps') {
        this.id = id;
        this.layer = 'below';
    }
    draw(v) {
        const { ctx, plot, theme, bars } = v;
        const iv = v.intervalMs;
        const half = v.barSpacing / 2;
        const font = fontOf(theme.fontSize - 1, theme.fontFamily);
        const last = Math.min(bars.length - 1, v.visible.end);
        for (let i = Math.max(1, v.visible.start); i <= last; i++) {
            const a = bars.at(i - 1);
            const b = bars.at(i);
            const missing = Math.round((b.t - a.t) / iv) - 1;
            if (missing < 1)
                continue;
            const x1 = Math.max(plot.x, v.timeToX(a.t) + half);
            const x2 = Math.min(plot.x + plot.w, v.timeToX(b.t) - half);
            if (x2 - x1 < 2)
                continue;
            ctx.save();
            ctx.beginPath();
            ctx.rect(x1, plot.y, x2 - x1, plot.h);
            ctx.clip();
            ctx.globalAlpha = 0.05;
            ctx.fillStyle = theme.textStrong;
            ctx.fillRect(x1, plot.y, x2 - x1, plot.h);
            ctx.globalAlpha = 0.14;
            ctx.strokeStyle = theme.textStrong;
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = x1 - plot.h; x < x2; x += 8) {
                ctx.moveTo(x, plot.y + plot.h);
                ctx.lineTo(x + plot.h, plot.y);
            }
            ctx.stroke();
            ctx.restore();
            const label = x2 - x1 > 110 ? `no data · ${missing} bar${missing === 1 ? '' : 's'}` : x2 - x1 > 54 ? 'no data' : '';
            if (label)
                pill(ctx, label, (x1 + x2) / 2, plot.y + 34, { bg: theme.crosshairLabelBg, fg: theme.crosshairLabelText, font, align: 'center', alpha: 0.85 });
        }
    }
}
//# sourceMappingURL=GapOverlay.js.map