// COPIED from backend/src/analysis/explain.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Plain-English explanations of indicators + a beginner glossary. Pure, shareable with the frontend.
import { assetName } from './assets.js';
import { formatPct, formatPrice } from './format.js';
import type { BandsValue, IndicatorSpec, IndicatorValue, MacdValue } from './indicators.js';

export interface Explanation {
  indicator: string;
  title: string;
  value: IndicatorValue;
  valueText: string;
  meaning: string;
  whatToWatch: string;
}

export interface ExplainContext {
  symbol: string;
  price: number;
  spec?: IndicatorSpec;
  /** previous value, for direction (optional) */
  previous?: IndicatorValue;
}

export function explainIndicator(name: string, value: IndicatorValue, ctx: ExplainContext): Explanation {
  const kind = name.toLowerCase().split(':')[0];
  const asset = assetName(ctx.symbol);
  const p = ctx.spec?.params ?? [];
  const fp = (x: number) => formatPrice(ctx.symbol, x);
  const base = { indicator: ctx.spec?.key ?? kind, value };

  if (value === null || value === undefined) {
    return {
      ...base, title: kind.toUpperCase(), valueText: 'not enough data yet',
      meaning: 'There are not enough candles yet to calculate this indicator.',
      whatToWatch: 'Wait for more candles, or switch to a longer history.',
    };
  }

  switch (kind) {
    case 'rsi': {
      const v = value as number;
      const r = Math.round(v);
      const period = p[0] ?? 14;
      let meaning: string;
      let watch: string;
      if (v > 70) {
        meaning = `Price has risen fast recently. Above 70 is often called overbought; it can mean a pause is coming, but strong trends can stay up here.`;
        watch = 'Watch for RSI dropping back under 70: that often signals the push is fading.';
      } else if (v < 30) {
        meaning = `Price has fallen fast recently. Below 30 is often called oversold; it can mean a bounce is coming, but strong sell-offs can stay down here.`;
        watch = 'Watch for RSI climbing back over 30: that often signals selling is easing.';
      } else if (v >= 60) {
        meaning = 'Buyers have had the upper hand recently, but the move is not stretched yet.';
        watch = 'Above 70 would mean the rise is getting stretched.';
      } else if (v <= 40) {
        meaning = 'Sellers have had the upper hand recently, but the move is not stretched yet.';
        watch = 'Below 30 would mean the drop is getting stretched.';
      } else {
        meaning = 'Neither buyers nor sellers are pushing hard right now; momentum is balanced.';
        watch = 'A move above 60 or below 40 would show one side taking control.';
      }
      return { ...base, title: `RSI (${period})`, valueText: `${r} out of 100`, meaning, whatToWatch: watch };
    }
    case 'macd': {
      const m = value as MacdValue;
      const above = m.signal !== null && m.macd > m.signal;
      const below = m.signal !== null && m.macd < m.signal;
      const meaning = above
        ? 'Short-term momentum is stronger than the longer-term average.'
        : below
          ? 'Short-term momentum is weaker than the longer-term average.'
          : 'Short-term and longer-term momentum are about even.';
      const sideOfZero = m.macd > 0 ? 'The fast average is above the slow one, so the bigger picture leans up.' : 'The fast average is below the slow one, so the bigger picture leans down.';
      return {
        ...base,
        title: `MACD (${p.join(', ') || '12, 26, 9'})`,
        valueText: `MACD ${m.macd.toFixed(4)}, signal ${m.signal === null ? 'n/a' : m.signal.toFixed(4)}`,
        meaning: `${meaning} ${sideOfZero}`,
        whatToWatch: above
          ? 'If MACD drops back below its signal line, the upward push is fading.'
          : 'If MACD crosses above its signal line, momentum is turning up.',
      };
    }
    case 'bb': {
      const b = value as BandsValue;
      const width = b.middle !== 0 ? ((b.upper - b.lower) / b.middle) * 100 : 0;
      const pos = b.upper === b.lower ? 0.5 : (ctx.price - b.lower) / (b.upper - b.lower);
      let meaning: string;
      if (pos >= 0.95) meaning = 'Price is at the top of its usual range.';
      else if (pos <= 0.05) meaning = 'Price is at the bottom of its usual range.';
      else if (pos > 0.6) meaning = 'Price is in the upper part of its usual range.';
      else if (pos < 0.4) meaning = 'Price is in the lower part of its usual range.';
      else meaning = 'Price is near the middle of its usual range.';
      return {
        ...base,
        title: `Bollinger Bands (${p[0] ?? 20}, ${p[1] ?? 2})`,
        valueText: `${fp(b.lower)} – ${fp(b.upper)} (middle ${fp(b.middle)})`,
        meaning: `${meaning} The bands are ${formatPct(width)} wide; wider bands mean bigger swings.`,
        whatToWatch: 'Closes outside the bands show an unusually strong move; very narrow bands often come before a breakout.',
      };
    }
    case 'sma':
    case 'ema': {
      const v = value as number;
      const above = ctx.price >= v;
      const dist = v !== 0 ? ((ctx.price - v) / v) * 100 : 0;
      const label = kind === 'ema' ? 'exponential moving average' : 'simple moving average';
      return {
        ...base,
        title: `${kind.toUpperCase()} (${p[0] ?? 20})`,
        valueText: fp(v),
        meaning: `This is the ${label} of the last ${p[0] ?? 20} closes. ${asset} is ${formatPct(Math.abs(dist))} ${above ? 'above' : 'below'} it, so ${above ? 'recent prices are stronger than the average' : 'recent prices are weaker than the average'}.`,
        whatToWatch: above ? 'A close back below the average would weaken the picture.' : 'A close back above the average would improve the picture.',
      };
    }
    case 'atr': {
      const v = value as number;
      const pct = ctx.price ? (v / ctx.price) * 100 : 0;
      return {
        ...base,
        title: `ATR (${p[0] ?? 14})`,
        valueText: `${fp(v)} (${formatPct(pct, 2)} of price)`,
        meaning: `A typical candle moves about ${fp(v)} from high to low, which is ${formatPct(pct, 2)} of the price.`,
        whatToWatch: 'A rising ATR means swings are getting bigger; a falling ATR means the market is calming down.',
      };
    }
    case 'activity': {
      const v = value as number;
      return {
        ...base, title: 'Activity (tick count)', valueText: `${v} price updates this candle`,
        meaning: 'How many price updates arrived in this candle. Crypto feeds have no volume, so this shows how busy the market is.',
        whatToWatch: 'Sudden jumps in activity often come with big moves or news.',
      };
    }
    case 'volume': {
      const v = value as number;
      return {
        ...base, title: 'Volume', valueText: `${Math.round(v).toLocaleString('en-US')}`,
        meaning: 'How much was traded in this candle. High volume means many traders took part in the move.',
        whatToWatch: 'Moves on high volume are usually more reliable than moves on low volume.',
      };
    }
    default:
      return {
        ...base, title: kind, valueText: JSON.stringify(value),
        meaning: 'No explanation available for this indicator.',
        whatToWatch: 'Try rsi, macd, bb, sma, ema, atr, activity or volume.',
      };
  }
}

export interface GlossaryEntry {
  term: string;
  definition: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  { term: 'Candle', definition: 'One bar on the chart. It shows where the price started, how high and low it went, and where it ended during one time period.' },
  { term: 'OHLC', definition: 'Open, High, Low, Close: the four prices each candle shows.' },
  { term: 'Timeframe', definition: 'How much time each candle covers, such as 1 minute, 1 hour or 1 day.' },
  { term: 'Support', definition: 'A price level where buyers have stepped in before, acting like a floor.' },
  { term: 'Resistance', definition: 'A price level where sellers have pushed back before, acting like a ceiling.' },
  { term: 'Trend', definition: 'The general direction of price over time: up, down or sideways.' },
  { term: 'Volatility', definition: 'How much the price swings around. High volatility means bigger, faster moves.' },
  { term: 'Volume', definition: 'How much of an asset was traded in a period. Crypto price feeds often have no volume.' },
  { term: 'Activity', definition: 'How many price updates arrived during a candle. We use it as a stand-in for volume on crypto.' },
  { term: 'SMA', definition: 'Simple Moving Average: the plain average of the last N closing prices. It smooths out noise.' },
  { term: 'EMA', definition: 'Exponential Moving Average: like the SMA but gives more weight to recent prices, so it reacts faster.' },
  { term: 'Bollinger Bands', definition: 'A band around a moving average showing the usual price range. Price near the top band is high for its recent range.' },
  { term: 'RSI', definition: 'Relative Strength Index, 0 to 100. Above 70 means price rose fast (overbought); below 30 means it fell fast (oversold).' },
  { term: 'MACD', definition: 'Moving Average Convergence Divergence: compares a fast and a slow average to show momentum. Crossing its signal line hints at a change in momentum.' },
  { term: 'ATR', definition: 'Average True Range: the typical size of a candle. Used to measure volatility.' },
  { term: 'Overbought / Oversold', definition: 'Price has moved up (or down) unusually fast. It does not mean it must reverse, only that the move is stretched.' },
  { term: 'Breakout', definition: 'When price moves through a support or resistance level and keeps going.' },
  { term: 'Stop-loss', definition: 'A rule to sell automatically if price falls to a set level, to limit losses.' },
  { term: 'Take-profit', definition: 'A rule to sell automatically when price rises to a set level, to lock in gains.' },
  { term: 'Percentile', definition: 'In Scenario Lab, the p25–p75 range is where the middle half of simulated outcomes landed.' },
];
