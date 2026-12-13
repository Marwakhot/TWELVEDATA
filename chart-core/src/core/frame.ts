import type { CandleStore } from './data/CandleStore.js';
import type { PriceScale } from './scale/PriceScale.js';
import { formatPrice, type PriceTicks } from './scale/priceTicks.js';
import type { TimeScale } from './scale/TimeScale.js';
import type { Rect } from './types.js';

// One "frame" = everything the renderer needs to know before it draws: where the plot and
// axes are, which bars are visible, and the price range/ticks for them. Computing it is pure
// math; the only platform service needed is text measurement, which is passed in as a function
// (canvas measureText on the web, TextPainter in Flutter).

export interface ChartLayout {
  width: number;
  height: number;
  plot: Rect;
  /** The part of the plot the price series uses (plot minus the bottom reserve). */
  main: Rect;
  /** Space at the bottom of the plot left to the host (indicator panes). Zero height when unused. */
  reserve: Rect;
  priceAxis: Rect;
  timeAxis: Rect;
}

export function computeLayout(width: number, height: number, priceAxisWidth: number, timeAxisHeight: number, bottomReserve = 0): ChartLayout {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const axisW = Math.min(w, Math.max(0, priceAxisWidth));
  const axisH = Math.min(h, Math.max(0, timeAxisHeight));
  const plotW = w - axisW;
  const plotH = h - axisH;
  const reserve = Math.min(plotH * 0.8, Math.max(0, bottomReserve));
  return {
    width: w,
    height: h,
    plot: { x: 0, y: 0, w: plotW, h: plotH },
    main: { x: 0, y: 0, w: plotW, h: plotH - reserve },
    reserve: { x: 0, y: plotH - reserve, w: plotW, h: reserve },
    priceAxis: { x: plotW, y: 0, w: axisW, h: plotH },
    timeAxis: { x: 0, y: plotH, w: plotW, h: axisH },
  };
}

export interface FrameOptions {
  timeAxisHeight?: number;
  /** Horizontal padding inside the price axis, each side. */
  axisPadding?: number;
  minPriceAxisWidth?: number;
  /** Minimum pixel gap between price grid lines. */
  priceTickGap?: number;
  /** Decimals for the last-price label. Default: max(2, tick decimals). */
  pricePrecision?: number;
  /**
   * The price axis only shrinks when it would free more than this many px. Without this,
   * a live price going 99.99 -> 100.00 -> 99.99 would make the whole plot jump sideways.
   */
  shrinkHysteresis?: number;
  /** Px at the bottom of the plot reserved for host-drawn panes (e.g. RSI, MACD). Default 0. */
  bottomReserve?: number;
}

export interface Frame {
  layout: ChartLayout;
  /** Index range [start, end) of bars to draw: the visible ones plus one on each side. */
  visible: { start: number; end: number };
  priceTicks: PriceTicks;
  /** Decimals used for the last-price label. */
  priceDecimals: number;
}

export type MeasureText = (text: string) => number;

/** Bars to draw for the current view: visible slots plus one slot of margin on each side. */
export function visibleIndexRange(store: CandleStore, time: TimeScale): { start: number; end: number } {
  const v = time.visibleSlots();
  return store.range(time.slotToTime(Math.floor(v.from) - 1), time.slotToTime(Math.ceil(v.to) + 1));
}

/**
 * Lay out the chart and autoscale the price axis to the visible bars.
 * Mutates `time` (width) and `price` (height, range): they are the view state for this frame.
 * Pass the previous frame's axis width as `prevAxisWidth` to keep it stable.
 */
export function computeFrame(
  width: number,
  height: number,
  store: CandleStore,
  time: TimeScale,
  price: PriceScale,
  measureText: MeasureText,
  opts: FrameOptions = {},
  prevAxisWidth?: number,
): Frame {
  const timeAxisHeight = opts.timeAxisHeight ?? 26;
  const pad = opts.axisPadding ?? 8;
  const minAxis = opts.minPriceAxisWidth ?? 48;
  const hysteresis = opts.shrinkHysteresis ?? 12;
  const plotH = Math.max(0, height - timeAxisHeight);
  const reserve = Math.min(plotH * 0.8, Math.max(0, opts.bottomReserve ?? 0));
  price.setHeight(plotH - reserve);

  let axisW = Math.max(minAxis, prevAxisWidth ?? minAxis);
  let visible = { start: 0, end: 0 };
  let ticks: PriceTicks = { step: 1, decimals: 0, values: [] };
  let decimals = 2;

  // The axis width depends on the labels, the labels on the price range, and the price range
  // on which bars fit in the remaining width. Two passes settle it in practice; three is a cap.
  for (let pass = 0; pass < 3; pass++) {
    time.setWidth(Math.max(0, width - axisW));
    visible = visibleIndexRange(store, time);
    price.autoscale(store.extent(visible.start, visible.end));
    ticks = price.ticks(opts.priceTickGap ?? 30);
    decimals = opts.pricePrecision ?? Math.max(2, ticks.decimals);

    const labels = ticks.values.map((v) => formatPrice(v, ticks.decimals));
    const last = store.last();
    if (last) labels.push(formatPrice(last.c, decimals));
    let widest = 0;
    for (const s of labels) widest = Math.max(widest, measureText(s));
    const need = Math.max(minAxis, Math.ceil(widest + pad * 2));

    let next = axisW;
    if (need > axisW) next = need; // grow at once, or labels get cut off
    else if (need < axisW - hysteresis) next = need; // shrink only when it is worth it
    if (next === axisW) break;
    axisW = next;
  }

  return { layout: computeLayout(width, height, axisW, timeAxisHeight, reserve), visible, priceTicks: ticks, priceDecimals: decimals };
}
