// COPIED from backend/src/analysis/assets.ts by scripts/sync-shared.mjs. Do not edit here; edit the backend and re-run `npm run sync-shared`.
// Asset catalogue and symbol classification. Pure data + functions, shareable with the frontend.
import type { AssetClass } from '../types.js';

export interface AssetInfo {
  symbol: string;
  name: string;
  class: AssetClass;
  icon: string;
  aliases: string[];
}

// DECISION: a curated catalogue covers the menu and friendly-name search; wider search goes to /symbol_search.
export const CATALOGUE: AssetInfo[] = [
  // crypto
  { symbol: 'BTC/USD', name: 'Bitcoin', class: 'crypto', icon: 'btc', aliases: ['bitcoin', 'btc', 'xbt', 'btcusd'] },
  { symbol: 'ETH/USD', name: 'Ethereum', class: 'crypto', icon: 'eth', aliases: ['ethereum', 'ether', 'eth', 'ethusd'] },
  { symbol: 'SOL/USD', name: 'Solana', class: 'crypto', icon: 'sol', aliases: ['solana', 'sol'] },
  { symbol: 'XRP/USD', name: 'XRP', class: 'crypto', icon: 'xrp', aliases: ['xrp', 'ripple'] },
  { symbol: 'BNB/USD', name: 'BNB', class: 'crypto', icon: 'bnb', aliases: ['bnb', 'binance coin'] },
  { symbol: 'DOGE/USD', name: 'Dogecoin', class: 'crypto', icon: 'doge', aliases: ['dogecoin', 'doge'] },
  { symbol: 'ADA/USD', name: 'Cardano', class: 'crypto', icon: 'ada', aliases: ['cardano', 'ada'] },
  // stocks
  { symbol: 'AAPL', name: 'Apple', class: 'stock', icon: 'aapl', aliases: ['apple', 'aapl'] },
  { symbol: 'MSFT', name: 'Microsoft', class: 'stock', icon: 'msft', aliases: ['microsoft', 'msft'] },
  { symbol: 'NVDA', name: 'NVIDIA', class: 'stock', icon: 'nvda', aliases: ['nvidia', 'nvda'] },
  { symbol: 'TSLA', name: 'Tesla', class: 'stock', icon: 'tsla', aliases: ['tesla', 'tsla'] },
  { symbol: 'AMZN', name: 'Amazon', class: 'stock', icon: 'amzn', aliases: ['amazon', 'amzn'] },
  { symbol: 'GOOGL', name: 'Alphabet', class: 'stock', icon: 'googl', aliases: ['google', 'alphabet', 'googl'] },
  { symbol: 'META', name: 'Meta', class: 'stock', icon: 'meta', aliases: ['meta', 'facebook'] },
  // forex
  { symbol: 'EUR/USD', name: 'Euro / US Dollar', class: 'forex', icon: 'eur', aliases: ['euro', 'eurusd', 'eur'] },
  { symbol: 'GBP/USD', name: 'British Pound / US Dollar', class: 'forex', icon: 'gbp', aliases: ['pound', 'sterling', 'cable', 'gbpusd', 'gbp'] },
  { symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', class: 'forex', icon: 'jpy', aliases: ['yen', 'usdjpy', 'jpy'] },
  { symbol: 'USD/CHF', name: 'US Dollar / Swiss Franc', class: 'forex', icon: 'chf', aliases: ['franc', 'swissy', 'usdchf'] },
  { symbol: 'AUD/USD', name: 'Australian Dollar / US Dollar', class: 'forex', icon: 'aud', aliases: ['aussie', 'audusd'] },
  // commodities
  { symbol: 'XAU/USD', name: 'Gold', class: 'commodity', icon: 'gold', aliases: ['gold', 'xau', 'xauusd'] },
  { symbol: 'XAG/USD', name: 'Silver', class: 'commodity', icon: 'silver', aliases: ['silver', 'xag', 'xagusd'] },
  // DECISION: WTI/USD is Twelve Data's crude oil symbol; verify with /commodities if the event feed differs.
  { symbol: 'WTI/USD', name: 'Crude Oil (WTI)', class: 'commodity', icon: 'oil', aliases: ['oil', 'crude', 'crude oil', 'wti'] },
  // ETFs
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF', class: 'etf', icon: 'spy', aliases: ['spy', 's&p etf'] },
  { symbol: 'QQQ', name: 'Invesco QQQ (Nasdaq-100)', class: 'etf', icon: 'qqq', aliases: ['qqq', 'nasdaq etf'] },
  { symbol: 'GLD', name: 'SPDR Gold Shares', class: 'etf', icon: 'gld', aliases: ['gld', 'gold etf'] },
  { symbol: 'IWM', name: 'iShares Russell 2000 ETF', class: 'etf', icon: 'iwm', aliases: ['iwm', 'russell'] },
  // indices
  { symbol: 'SPX', name: 'S&P 500', class: 'index', icon: 'spx', aliases: ['s&p 500', 's&p', 'sp500', 'spx'] },
  { symbol: 'IXIC', name: 'Nasdaq Composite', class: 'index', icon: 'ixic', aliases: ['nasdaq', 'ixic'] },
  { symbol: 'DJI', name: 'Dow Jones Industrial Average', class: 'index', icon: 'dji', aliases: ['dow', 'dow jones', 'dji'] },
];

const BY_SYMBOL = new Map(CATALOGUE.map((a) => [a.symbol, a]));

export const FIAT = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD', 'AED', 'SEK', 'NOK', 'DKK', 'CNY', 'CNH', 'HKD',
  'SGD', 'INR', 'ZAR', 'MXN', 'TRY', 'SAR', 'PLN', 'KRW', 'BRL', 'QAR', 'KWD',
]);
const COMMODITY_BASES = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'WTI', 'XBR', 'BRENT', 'NG', 'XCU']);

export function catalogueEntry(symbol: string): AssetInfo | undefined {
  return BY_SYMBOL.get(symbol);
}

export function assetClassOf(symbol: string): AssetClass {
  const known = BY_SYMBOL.get(symbol);
  if (known) return known.class;
  if (symbol.includes('/')) {
    const [base, quote] = symbol.split('/');
    if (COMMODITY_BASES.has(base)) return 'commodity';
    if (FIAT.has(base) && FIAT.has(quote)) return 'forex';
    return 'crypto';
  }
  return 'stock';
}

/** Friendly name for sentences: "Bitcoin", "Apple", "EUR/USD" */
export function assetName(symbol: string): string {
  const known = BY_SYMBOL.get(symbol);
  if (!known) return symbol;
  return known.class === 'forex' ? symbol : known.name;
}

/** Quote currency: the part after "/" or USD for stocks/ETFs/indices. */
export function quoteCurrency(symbol: string): string {
  if (symbol.includes('/')) return symbol.split('/')[1];
  return 'USD';
}

/** Normalise a user/URL symbol: "btc-usd" → "BTC/USD", "BTC%2FUSD" → "BTC/USD", "aapl" → "AAPL". */
export function normalizeSymbol(raw: string): string {
  let s = raw.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // keep as is
  }
  s = s.toUpperCase().replace(/\s+/g, '');
  if (!s.includes('/') && /^[A-Z0-9.]{1,12}[-_][A-Z]{3,4}$/.test(s)) s = s.replace(/[-_]/, '/');
  return s;
}

