import { detectLevels, type Levels } from '../core/analysis/levels.js';
import type { Bar } from '../core/types.js';
import type { BarSource, Overlay, OverlayView } from '../render/overlay.js';
import { fontOf, money, pill } from './draw.js';

export interface LevelsOverlayOptions {
  /** Bars (most recent) to look for levels in. Default 600. */
  lookbackBars?: number;
  /** Levels per side. Default 3. */
  maxPerSide?: number;
}

/**
 * Floors and ceilings drawn as zones: price turned around in this band several times.
 * Darker zones are stronger (more touches, more recent). Recomputed only when the data changes.
 *
 * Why automatic: in TradingView you draw these by hand, and every person draws them differently.
 * Detecting them gives a consistent, explainable starting point ("4 touches, last 2 h ago").
 */
export class LevelsOverlay implements Overlay {
  readonly layer = 'below' as const;
  private version = -1;
  private source: BarSource | null = null;
  private levels: Levels | null = null;

  constructor(
    private readonly opts: LevelsOverlayOptions = {},
    readonly id = 'levels',
  ) {}

  /** Latest detected levels (null before the first draw or with too little data). */
  current(): Levels | null {
    return this.levels;
  }

  /** Recompute if the data changed. Public so other overlays can depend on the same result. */
  compute(bars: BarSource): Levels | null {
    // Cache per data source AND version: the same overlay can be moved to another chart.
    if (bars === this.source && bars.version === this.version) return this.levels;
    this.source = bars;
    this.version = bars.version;
    const n = bars.length;
    const from = Math.max(0, n - (this.opts.lookbackBars ?? 600));
    const recent: Bar[] = [];
    for (let i = from; i < n; i++) recent.push(bars.at(i)!);
    const lv = detectLevels(recent, { maxPerSide: this.opts.maxPerSide ?? 3 });
    this.levels = lv.support.length || lv.resistance.length ? lv : null;
    return this.levels;
  }

  draw(v: OverlayView): void {
    const lv = this.compute(v.bars);
    if (!lv) return;
    const { ctx, plot, theme } = v;
    // The zone is the core of the level (half the clustering tolerance each side): wide enough to
    // read as "an area, not an exact price", narrow enough that neighbouring levels don't merge.
    const half = lv.tolerance / 2;
    for (const level of [...lv.resistance, ...lv.support]) {
      const color = level.kind === 'support' ? theme.up : theme.down;
      const yTop = v.priceToY(level.price + half);
      const yBot = v.priceToY(level.price - half);
      const y = v.priceToY(level.price);
      if (yBot < plot.y || yTop > plot.y + plot.h) continue;

      ctx.globalAlpha = 0.04 + 0.1 * level.strength;
      ctx.fillStyle = color;
      ctx.fillRect(plot.x, yTop, plot.w, Math.max(1, yBot - yTop));
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(plot.x, Math.round(y) + 0.5);
      ctx.lineTo(plot.x + plot.w, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  /** Labels go on the top layer so candles never cover them. */
  drawLabels(v: OverlayView): void {
    const lv = this.compute(v.bars);
    if (!lv) return;
    const { ctx, plot, theme } = v;
    const font = fontOf(theme.fontSize - 1, theme.fontFamily, '600');
    for (const level of [...lv.resistance, ...lv.support]) {
      const y = v.priceToY(level.price);
      if (y < plot.y + 8 || y > plot.y + plot.h - 8) continue;
      const name = level.kind === 'support' ? 'Floor' : 'Ceiling';
      const touches = `${level.touches} touch${level.touches === 1 ? '' : 'es'}`;
      pill(ctx, `${name} ${money(level.price, v.priceDecimals)} · ${touches}`, plot.x + 8, y, {
        bg: level.kind === 'support' ? theme.up : theme.down,
        fg: theme.tagText,
        font,
        alpha: 0.55 + 0.4 * level.strength,
      });
    }
  }
}
