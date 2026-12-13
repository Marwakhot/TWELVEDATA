// Market-level state: symbol, timeframe, mode, market tabs, watchlist quotes, connection.
import { create } from 'zustand';
import { api } from '../api/rest';
import { socket } from '../api/socket';
import type { MarketClass, MarketStatusLite, MarketSymbol } from '../api/types';
import { DEFAULT_SYMBOL } from '../config';
import { load, save } from '../lib/storage';
import { assetClassOf, catalogueEntry, CATALOGUE } from '../shared/analysis/assets';
import type { AssetClass, FeedMode, Timeframe } from '../shared/types';

export type Mode = 'simple' | 'pro';

export const TF_PRO: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
export const TF_SIMPLE: Timeframe[] = ['1m', '1h', '1d'];
export const TF_LABEL: Record<Timeframe, string> = {
  '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1D', '1w': '1W',
};

/** Tabs we show, in order (the spec's five classes). */
export const TAB_CLASSES: AssetClass[] = ['crypto', 'stock', 'forex', 'commodity', 'etf'];
export const TAB_LABEL: Record<AssetClass, string> = {
  crypto: 'Crypto',
  stock: 'Stocks',
  forex: 'Forex',
  commodity: 'Gold & oil',
  etf: 'ETFs',
  index: 'Indices',
};

export interface Quote {
  price: number | null;
  /** close ~24 h ago (for change %) */
  ref: number | null;
  changePct: number | null;
  spark: number[];
}

interface MarketState {
  markets: MarketClass[];
  marketsError: string | null;
  activeClass: AssetClass;
  watchlist: MarketSymbol[];
  symbol: string;
  tf: Timeframe;
  mode: Mode;
  focus: boolean;
  connected: boolean;
  hasConnected: boolean;
  feed: FeedMode;
  /** why there is no live data for the current symbol, when the server says */
  feedDetail: string | null;
  marketStatus: MarketStatusLite | null;
  quotes: Record<string, Quote>;

  setSymbol: (s: string) => void;
  setTf: (tf: Timeframe) => void;
  setMode: (m: Mode) => void;
  toggleMode: () => void;
  setFocus: (f: boolean) => void;
  selectClass: (c: AssetClass, loadFirst?: boolean) => void;
  loadMarkets: () => Promise<void>;
}

function fallbackWatchlist(cls: AssetClass): MarketSymbol[] {
  return CATALOGUE.filter((a) => a.class === cls)
    .slice(0, 8)
    // open is unknown until /api/markets answers; treat as not-known-open rather than claiming "open".
    .map((a) => ({ symbol: a.symbol, name: a.name, class: a.class, icon: a.icon, open: null }));
}

const initialSymbol = load<string>('lmc.symbol', DEFAULT_SYMBOL);
const initialClass = (TAB_CLASSES as string[]).includes(assetClassOf(initialSymbol)) ? assetClassOf(initialSymbol) : 'crypto';

export const useMarket = create<MarketState>((set, get) => ({
  markets: [],
  marketsError: null,
  activeClass: initialClass,
  watchlist: fallbackWatchlist(initialClass),
  symbol: initialSymbol,
  tf: load<Timeframe>('lmc.tf', '1m'),
  // Simple is the default (and the phone default); the choice is remembered.
  mode: load<Mode>('lmc.mode', 'simple'),
  focus: false,
  connected: false,
  hasConnected: false,
  // Nothing is "live" until the server says so.
  feed: 'connecting',
  feedDetail: null,
  marketStatus: null,
  quotes: {},

  setSymbol: (symbol) => {
    if (symbol === get().symbol) return;
    save('lmc.symbol', symbol);
    const cls = assetClassOf(symbol);
    const patch: Partial<MarketState> = { symbol, marketStatus: null, feed: 'connecting', feedDetail: null };
    // Keep the watchlist in sync with the symbol's market when it belongs to one of our tabs.
    if (cls !== get().activeClass && (TAB_CLASSES as string[]).includes(cls)) {
      patch.activeClass = cls;
      patch.watchlist = watchlistFor(get().markets, cls);
    }
    set(patch);
  },
  setTf: (tf) => {
    if (tf === get().tf) return;
    save('lmc.tf', tf);
    set({ tf });
  },
  setMode: (mode) => {
    save('lmc.mode', mode);
    set({ mode });
  },
  toggleMode: () => get().setMode(get().mode === 'simple' ? 'pro' : 'simple'),
  setFocus: (focus) => set({ focus }),
  selectClass: (cls, loadFirst = true) => {
    const watchlist = watchlistFor(get().markets, cls);
    set({ activeClass: cls, watchlist });
    if (loadFirst && watchlist[0]) get().setSymbol(watchlist[0].symbol);
  },
  loadMarkets: async () => {
    try {
      const r = await api.markets();
      const cls = get().activeClass;
      set({ markets: r.classes, marketsError: null, watchlist: watchlistFor(r.classes, cls) });
    } catch {
      set({ marketsError: "Couldn't load the market list. Showing the defaults." });
    }
  },
}));

function watchlistFor(markets: MarketClass[], cls: AssetClass): MarketSymbol[] {
  const m = markets.find((x) => x.class === cls);
  return m && m.symbols.length ? m.symbols.slice(0, 8) : fallbackWatchlist(cls);
}

export function friendlySymbolName(symbol: string): string {
  return catalogueEntry(symbol)?.name ?? symbol;
}

// ---------------------------------------------------------------- watchlist live quotes

const WATCH_TF: Timeframe = '1h';

/**
 * Subscribes to every watchlist symbol (1h candles → 24-point sparkline + 24 h change; ticks → live price).
 * UI updates are throttled to 2 per second. Returns cleanup.
 */
export function startWatchlist(): () => void {
  const releases = new Map<string, () => void>();
  let staggerTimers: ReturnType<typeof setTimeout>[] = [];
  const pending = new Map<string, Partial<Quote>>();
  const watched = () => new Set(useMarket.getState().watchlist.map((w) => w.symbol));

  const merge = (sym: string, patch: Partial<Quote>) => {
    pending.set(sym, { ...(pending.get(sym) ?? {}), ...patch });
  };

  const flush = setInterval(() => {
    if (!pending.size) return;
    const quotes = { ...useMarket.getState().quotes };
    for (const [sym, p] of pending) {
      const q: Quote = { ...(quotes[sym] ?? { price: null, ref: null, changePct: null, spark: [] }), ...p };
      q.changePct = q.price !== null && q.ref ? ((q.price - q.ref) / q.ref) * 100 : null;
      quotes[sym] = q;
    }
    pending.clear();
    useMarket.setState({ quotes });
  }, 500);

  const offSnap = socket.on('snapshot', (m) => {
    if (m.tf !== WATCH_TF || !watched().has(m.symbol)) return;
    const cs = m.candles;
    if (!cs.length) return;
    const spark = cs.slice(-24).map((c) => c.c);
    // Real 24-hour reference: the last candle at or before (latest − 24 h). Unknown if history doesn't reach back.
    const target = cs[cs.length - 1].t - 24 * 3_600_000;
    let ref: number | null = null;
    for (let i = cs.length - 1; i >= 0; i--) if (cs[i].t <= target) { ref = cs[i].c; break; }
    merge(m.symbol, { spark, ref, changePct: null, price: cs[cs.length - 1].c });
  });

  const offCandle = socket.on('candle', (m) => {
    if (m.tf !== WATCH_TF || !watched().has(m.symbol)) return;
    const q = useMarket.getState().quotes[m.symbol];
    const spark = q?.spark?.length ? [...q.spark.slice(0, -1), m.candle.c] : [m.candle.c];
    merge(m.symbol, { price: m.candle.c, spark });
  });

  const offClose = socket.on('candle:close', (m) => {
    if (m.tf !== WATCH_TF || !watched().has(m.symbol)) return;
    const q = useMarket.getState().quotes[m.symbol];
    const spark = q?.spark?.length ? [...q.spark.slice(-23), m.candle.c] : [m.candle.c];
    merge(m.symbol, { spark });
  });

  const offTick = socket.on('tick', (m) => {
    if (watched().has(m.symbol)) merge(m.symbol, { price: m.price });
  });

  const sync = () => {
    for (const t of staggerTimers) clearTimeout(t);
    staggerTimers = [];
    const want = watched();
    for (const [sym, rel] of [...releases]) {
      if (!want.has(sym)) {
        rel();
        releases.delete(sym);
      }
    }
    // Stagger new subscriptions so the main chart loads first.
    let i = 0;
    for (const sym of want) {
      if (releases.has(sym)) continue;
      staggerTimers.push(
        setTimeout(() => {
          if (!watched().has(sym) || releases.has(sym)) return;
          releases.set(sym, socket.subscribe(sym, WATCH_TF));
        }, 400 + i++ * 150),
      );
    }
  };

  sync();
  const unsub = useMarket.subscribe((s, prev) => {
    if (s.watchlist !== prev.watchlist) sync();
  });

  return () => {
    unsub();
    clearInterval(flush);
    for (const t of staggerTimers) clearTimeout(t);
    offSnap();
    offCandle();
    offClose();
    offTick();
    for (const rel of releases.values()) rel();
    releases.clear();
  };
}

