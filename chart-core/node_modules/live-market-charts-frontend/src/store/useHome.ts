// Home page feed: for each market (crypto, stocks, forex, gold & oil, ETFs) the latest plain-English
// summary and notable events of its lead asset. Loaded one market at a time (gentle on the data
// provider's rate limit), refreshed every minute while the Home tab is open.
import { create } from 'zustand';
import { api } from '../api/rest';
import type { ChartSummary, MarketEvent } from '../api/types';
import { CATALOGUE } from '../shared/analysis/assets';
import type { AssetClass } from '../shared/types';
import { TAB_CLASSES, TAB_LABEL, useMarket } from './useMarket';

export interface MarketStory {
  cls: AssetClass;
  label: string;
  symbol: string;
  name: string;
  open: boolean | null;
  summary: ChartSummary | null;
  events: MarketEvent[];
  error: string | null;
  loading: boolean;
  /** when the shown summary was fetched; stale = the latest refresh failed */
  updatedAt: number | null;
  stale: boolean;
}

interface HomeState {
  stories: MarketStory[];
  loadedAt: number | null;
  refresh: () => Promise<void>;
}

const TF = '1h' as const;

function leadFor(cls: AssetClass): { symbol: string; name: string } {
  const m = useMarket.getState().markets.find((x) => x.class === cls);
  const first = m?.symbols[0] ?? CATALOGUE.find((a) => a.class === cls)!;
  return { symbol: first.symbol, name: first.name };
}

function initial(): MarketStory[] {
  return TAB_CLASSES.map((cls) => {
    const lead = leadFor(cls);
    return { cls, label: TAB_LABEL[cls], ...lead, open: null, summary: null, events: [], error: null, loading: true, updatedAt: null, stale: false };
  });
}

let inflight: Promise<void> | null = null;

export const useHome = create<HomeState>((set, get) => ({
  stories: initial(),
  loadedAt: null,
  refresh: () => {
    if (inflight) return inflight;
    inflight = (async () => {
      const markets = useMarket.getState().markets;
      for (const cls of TAB_CLASSES) {
        const lead = leadFor(cls);
        const open = markets.find((m) => m.class === cls)?.open ?? null;
        try {
          const [summary, ev] = await Promise.all([api.summary(lead.symbol, TF), api.events(lead.symbol, TF, 6).catch(() => null)]);
          const events = (ev?.events ?? []).slice().sort((a, b) => b.t - a.t);
          patch(cls, { ...lead, open, summary, events, error: null, loading: false, updatedAt: Date.now(), stale: false });
        } catch {
          const prev = get().stories.find((s) => s.cls === cls);
          // Keep the last real summary but mark it as out of date, never pass it off as current.
          patch(cls, { ...lead, open, loading: false, stale: !!prev?.summary, error: prev?.summary ? null : "Couldn't load the latest for this market." });
        }
      }
      set({ loadedAt: Date.now() });
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  },
}));

function patch(cls: AssetClass, p: Partial<MarketStory>) {
  useHome.setState((st) => ({ stories: st.stories.map((s) => (s.cls === cls ? { ...s, ...p } : s)) }));
}
