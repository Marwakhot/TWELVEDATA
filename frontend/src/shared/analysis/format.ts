// COPIED from backend/src/analysis/format.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Number formatting for plain-English output. Pure, shareable with the frontend.
import { assetClassOf, quoteCurrency } from './assets.js';

/** Display decimals per symbol: crypto 2, forex 5, JPY pairs 3, stocks 2; small prices get more. */
export function decimalsFor(symbol: string, price?: number): number {
  const cls = assetClassOf(symbol);
  if (cls === 'forex') return quoteCurrency(symbol) === 'JPY' ? 3 : 5;
  if (price !== undefined && Number.isFinite(price)) {
    const abs = Math.abs(price);
    if (abs < 1) return 5;
    if (abs < 10) return 4;
  }
  return 2;
}

export function roundTo(x: number, decimals: number): number {
  if (!Number.isFinite(x)) return x;
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

/** Round a price to the symbol's display precision. */
export function roundPrice(symbol: string, price: number): number {
  return roundTo(price, decimalsFor(symbol, price));
}

export function roundPct(x: number | null | undefined, decimals = 2): number | null {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  return roundTo(x, decimals);
}

/** 1234567.891 → "1,234,567.89" */
export function formatNumber(x: number, decimals: number): string {
  if (!Number.isFinite(x)) return String(x);
  const neg = x < 0;
  const fixed = Math.abs(x).toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${withCommas}${frac ? '.' + frac : ''}`;
}

const CURRENCY_SIGNS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', JPY: '¥' };

/** "$97,412.50" for USD-quoted assets, "1.08345" for forex, "158.20 JPY" otherwise. */
export function formatPrice(symbol: string, price: number): string {
  const d = decimalsFor(symbol, price);
  if (assetClassOf(symbol) === 'forex') return formatNumber(price, d);
  const q = quoteCurrency(symbol);
  const sign = CURRENCY_SIGNS[q];
  return sign ? `${sign}${formatNumber(price, d)}` : `${formatNumber(price, d)} ${q}`;
}

/** 2.134 → "2.1%"; signed → "+2.1%" */
export function formatPct(x: number, decimals = 1, signed = false): string {
  const r = roundTo(x, decimals);
  const s = formatNumber(Math.abs(r), decimals);
  const sign = r < 0 ? '-' : signed && r > 0 ? '+' : '';
  return `${sign}${s}%`;
}

/** "AED 1,050" (whole units from 100 up), "$12.40" */
export function formatMoney(amount: number, currency: string): string {
  const d = Math.abs(amount) >= 100 ? 0 : 2;
  const sign = CURRENCY_SIGNS[currency];
  const num = formatNumber(amount, d);
  return sign ? `${amount < 0 ? '-' : ''}${sign}${num.replace('-', '')}` : `${currency} ${num}`;
}

export function pctChange(from: number, to: number): number {
  if (!Number.isFinite(from) || from === 0) return 0;
  return ((to - from) / from) * 100;
}

/** "once", "twice", "3 times" */
export function times(n: number): string {
  if (n === 1) return 'once';
  if (n === 2) return 'twice';
  return `${n} times`;
}
