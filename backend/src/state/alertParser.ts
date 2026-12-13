// Rule-based natural-language alert parser (no LLM).
// "tell me if bitcoin drops below 95k", "alert when ETH goes above 4,000", "RSI over 70 on BTC".
import { CATALOGUE } from '../analysis/assets.js';
import { isTimeframe } from '../analysis/time.js';
import type { Timeframe } from '../types.js';

export type ParsedAlert =
  | { kind: 'price'; symbol: string; op: 'above' | 'below' | 'cross'; price: number }
  | { kind: 'indicator'; symbol: string; indicator: 'rsi'; period: number; tf: Timeframe; op: 'above' | 'below' | 'cross'; threshold: number };

export const ALERT_EXAMPLES = [
  'tell me if bitcoin drops below 95k',
  'alert when ETH goes above 4,000',
  'RSI over 70 on BTC',
  'gold crosses 2,700',
  'notify me when SOL/USD falls under 180.5',
];

export class AlertParseError extends Error {
  readonly examples = ALERT_EXAMPLES;
}

const STOPWORDS = new Set(['RSI', 'MACD', 'EMA', 'SMA', 'USD', 'ME', 'IF', 'ON', 'THE', 'AND', 'OR', 'A', 'I', 'IT', 'TO', 'AT', 'IS', 'K', 'M', 'BB', 'ATR', 'ALERT', 'WHEN']);

/** Parse "95k", "4,000", "1.2m", "$95,000.50". */
export function parseAmount(numStr: string, suffix?: string): number {
  const n = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(n)) return NaN;
  const s = (suffix ?? '').toLowerCase();
  return s === 'k' ? n * 1_000 : s === 'm' ? n * 1_000_000 : n;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ALIAS_LIST: { alias: string; symbol: string }[] = CATALOGUE.flatMap((a) =>
  [...a.aliases, a.name.toLowerCase()].map((alias) => ({ alias, symbol: a.symbol })),
).sort((x, y) => y.alias.length - x.alias.length);

export function findSymbol(text: string): string | undefined {
  const pair = /\b([A-Za-z]{2,6})\s*\/\s*([A-Za-z]{3,4})\b/.exec(text);
  if (pair) return `${pair[1]}/${pair[2]}`.toUpperCase();
  const lower = text.toLowerCase();
  for (const { alias, symbol } of ALIAS_LIST) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(alias)}([^a-z0-9]|$)`);
    if (re.test(lower)) return symbol;
  }
  // a bare ticker typed in capitals, e.g. "NVDA above 150"
  const tick = text.match(/\b[A-Z]{2,5}\b/g)?.find((w) => !STOPWORDS.has(w));
  return tick;
}

const OP_WORDS: Record<string, 'above' | 'below' | 'cross'> = {
  below: 'below', under: 'below', beneath: 'below', '<': 'below',
  above: 'above', over: 'above', past: 'above', '>': 'above', exceeds: 'above',
  crosses: 'cross', cross: 'cross', hits: 'cross', hit: 'cross', reaches: 'cross', reach: 'cross', touches: 'cross', touch: 'cross',
};

const NUM = String.raw`\$?\s*(\d[\d,]*(?:\.\d+)?)\s*([km])?(?![a-z0-9])`;

function findTimeframe(lower: string): Timeframe | undefined {
  const m = /\b(?:on|using)\s+(?:the\s+)?(1m|5m|15m|30m|1h|4h|1d|1w)\b/.exec(lower);
  if (m && isTimeframe(m[1])) return m[1];
  const m2 = /\b(1|5|15|30)\s*-?\s*min(?:ute)?s?\b/.exec(lower);
  if (m2) return `${m2[1]}m` as Timeframe;
  const m3 = /\b(1|4)\s*-?\s*h(?:our)?s?\b(?:\s+chart)?/.exec(lower);
  if (m3) return `${m3[1]}h` as Timeframe;
  if (/\bdaily\b/.test(lower)) return '1d';
  if (/\bweekly\b/.test(lower)) return '1w';
  return undefined;
}

export function parseAlertText(text: string): ParsedAlert {
  const raw = text.trim();
  const lower = raw.toLowerCase();
  const symbol = findSymbol(raw);

  // 1) RSI alerts first (so "rsi over 70" is not read as a price alert)
  const rsi = new RegExp(
    String.raw`\brsi\b(?:\s*\(?\s*(\d{1,3})\s*\)?)?\s*(?:is\s+|goes\s+|gets\s+|rises\s+|climbs\s+|falls\s+|drops\s+|moves\s+)?(above|over|>|below|under|<|crosses|cross)\s*(\d{1,3}(?:\.\d+)?)`,
  ).exec(lower);
  if (rsi) {
    if (!symbol) throw new AlertParseError('Which market should I watch? Add a name like "bitcoin" or a symbol like BTC/USD.');
    const period = rsi[1] ? Number(rsi[1]) : 14;
    const threshold = Number(rsi[3]);
    if (!(threshold >= 0 && threshold <= 100)) throw new AlertParseError('RSI goes from 0 to 100; pick a level in that range.');
    // DECISION: indicator alerts default to the 1m chart unless a timeframe is named ("on 1h").
    return { kind: 'indicator', symbol, indicator: 'rsi', period, tf: findTimeframe(lower) ?? '1m', op: OP_WORDS[rsi[2]], threshold };
  }

  // 2) price alerts
  let op: 'above' | 'below' | 'cross' | undefined;
  let price: number | undefined;
  const direct = new RegExp(String.raw`(below|under|beneath|above|over|past|exceeds|crosses|cross|hits|hit|reaches|reach|touches|touch|<|>)\s*(?:of\s+)?${NUM}`).exec(lower);
  if (direct) {
    op = OP_WORDS[direct[1]];
    price = parseAmount(direct[2], direct[3]);
  } else {
    const toForm = new RegExp(String.raw`\b(drops?|falls?|dips?|sinks?|slides?|rises?|climbs?|jumps?|rallies|gets|goes up)\s+to\s+${NUM}`).exec(lower);
    if (toForm) {
      op = /^(drop|fall|dip|sink|slide)/.test(toForm[1]) ? 'below' : 'above';
      price = parseAmount(toForm[2], toForm[3]);
    }
  }
  if (!op || price === undefined) {
    throw new AlertParseError(`I couldn't find a condition in "${raw}". Try a phrase like the examples.`);
  }
  if (!symbol) throw new AlertParseError('Which market should I watch? Add a name like "bitcoin" or a symbol like BTC/USD.');
  if (!(price > 0)) throw new AlertParseError('The price must be a positive number, like 95k or 4,000.');
  return { kind: 'price', symbol, op, price };
}
