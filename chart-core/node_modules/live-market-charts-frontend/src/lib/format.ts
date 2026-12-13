// UI formatting helpers on top of the shared backend formatters (same numbers as the API).
import { assetClassOf, assetName, catalogueEntry } from '../shared/analysis/assets';
import { decimalsFor, formatMoney, formatNumber, formatPct, formatPrice } from '../shared/analysis/format';
import type { AssetClass } from '../shared/types';

export { assetClassOf, assetName, decimalsFor, formatMoney, formatNumber, formatPct, formatPrice };

/** Price without currency sign, at the symbol's precision: "97,412.50" */
export function formatPlain(symbol: string, price: number): string {
  return formatNumber(price, decimalsFor(symbol, price));
}

/** "▲ +2.1%" / "▼ −0.4%" so up/down never relies on colour alone. */
export function signedPct(x: number | null | undefined, decimals = 2): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  const arrow = x > 0 ? '▲' : x < 0 ? '▼' : '•';
  return `${arrow} ${formatPct(x, decimals, true).replace('-', '−')}`;
}

export function dirClass(x: number | null | undefined): 'up' | 'down' | 'flat' {
  if (x === null || x === undefined || !Number.isFinite(x) || x === 0) return 'flat';
  return x > 0 ? 'up' : 'down';
}

/** Friendly name for a symbol, falling back to the symbol itself. */
export function friendlyName(symbol: string): string {
  return catalogueEntry(symbol)?.name ?? assetName(symbol);
}

export const CLASS_EMOJI: Record<AssetClass, string> = {
  crypto: '₿',
  stock: '📈',
  forex: '💱',
  commodity: '🛢',
  etf: '🧺',
  index: '📊',
};

/** Symbol in a URL path: "BTC/USD" → "BTC-USD" (the backend normalises it back). */
export function urlSymbol(symbol: string): string {
  return symbol.replace('/', '-');
}

/** Compact large numbers: 1.2k, 3.4M */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}
