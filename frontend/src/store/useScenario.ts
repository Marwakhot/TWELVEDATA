// Scenario Lab: form, result, live updates (WS scenario:watch), "show on chart".
import { create } from 'zustand';
import { api, friendlyError } from '../api/rest';
import { socket } from '../api/socket';
import type { Horizon, ScenarioParams, ScenarioResult } from '../api/types';
import { DEFAULT_CURRENCY } from '../config';
import { friendlyName } from '../lib/format';
import { useMarket } from './useMarket';

export const HORIZONS: { value: Horizon; label: string; short: string }[] = [
  { value: '1h', label: '1 hour', short: '1H' },
  { value: '1d', label: '1 day', short: '1D' },
  { value: '1w', label: '1 week', short: '1W' },
  { value: '1m', label: '1 month', short: '1M' },
];

export const CURRENCIES = ['AED', 'USD'];

type Editable =
  | 'amount'
  | 'currency'
  | 'symbol'
  | 'horizon'
  | 'stopLossOn'
  | 'stopLossPct'
  | 'takeProfitOn'
  | 'takeProfitPct'
  | 'volatility'
  | 'showOnChart';

interface ScenarioState {
  amount: string;
  currency: string;
  symbol: string | null; // null = follow the chart symbol
  horizon: Horizon;
  stopLossOn: boolean;
  stopLossPct: string;
  takeProfitOn: boolean;
  takeProfitPct: string;
  /** Multiplier on recent volatility: 1 = as it has been. */
  volatility: number;
  /** Kept between runs so moving a slider changes the answer, not the dice. */
  seed: number | null;
  amountError: string | null;
  loading: boolean;
  error: string | null;
  result: ScenarioResult | null;
  /** bumps on each fresh result, so the dot grid animates; quiet re-runs (sliders) don't bump it */
  revealId: number;
  showOnChart: boolean;
  /** Sentence box: null = not checked yet. */
  askEnabled: boolean | null;
  asking: boolean;
  askError: string | null;
  /** What the last sentence was read as, e.g. ["Ethereum", "AED 5,000", "1 month"]. */
  askedAs: string[];
  /** AI reading of the current result; cleared whenever a new result arrives. */
  explanation: string | null;
  explaining: boolean;
  explainError: string | null;
  set: (patch: Partial<Pick<ScenarioState, Editable>>) => void;
  submit: (opts?: { quiet?: boolean }) => Promise<void>;
  tryExample: () => void;
  clear: () => void;
  checkAsk: () => Promise<void>;
  ask: (text: string) => Promise<void>;
  explain: () => Promise<void>;
}

let runId = 0;

export const useScenario = create<ScenarioState>((set, get) => ({
  amount: '1000',
  currency: CURRENCIES.includes(DEFAULT_CURRENCY) ? DEFAULT_CURRENCY : 'AED',
  symbol: null,
  horizon: '1w',
  stopLossOn: false,
  stopLossPct: '10',
  takeProfitOn: false,
  takeProfitPct: '20',
  volatility: 1,
  seed: null,
  amountError: null,
  loading: false,
  error: null,
  result: null,
  revealId: 0,
  showOnChart: true,
  askEnabled: null,
  asking: false,
  askError: null,
  askedAs: [],
  explanation: null,
  explaining: false,
  explainError: null,

  set: (patch) => set({ ...patch, ...(patch.amount !== undefined ? { amountError: null } : {}) }),

  submit: async (opts) => {
    const s = get();
    const amount = Number(String(s.amount).replace(/,/g, ''));
    if (!s.amount.trim()) return set({ amountError: 'Enter an amount.' });
    if (!Number.isFinite(amount) || amount <= 0) return set({ amountError: 'Enter a number above 0.' });
    if (amount > 1e12) return set({ amountError: 'That amount is too large.' });
    const sl = Number(s.stopLossPct);
    if (s.stopLossOn && !(sl > 0 && sl < 99)) return set({ error: 'The safety rule needs a percentage between 1 and 98.' });
    const tp = Number(s.takeProfitPct);
    if (s.takeProfitOn && !(tp > 0 && tp <= 10_000)) return set({ error: 'The take-profit rule needs a percentage above 0.' });
    const symbol = s.symbol ?? useMarket.getState().symbol;
    const params: ScenarioParams = {
      symbol,
      amount,
      currency: s.currency,
      horizon: s.horizon,
      ...(s.stopLossOn ? { stopLossPct: sl } : {}),
      ...(s.takeProfitOn ? { takeProfitPct: tp } : {}),
      ...(Math.abs(s.volatility - 1) > 0.001 ? { volatilityOverride: s.volatility } : {}),
      ...(s.seed != null ? { seed: s.seed } : {}),
    };
    const id = ++runId;
    set({ loading: true, error: null, amountError: null });
    try {
      const result = await api.scenario(params);
      if (id !== runId) return; // a newer run started meanwhile
      set((st) => ({
        loading: false,
        result,
        seed: result.seed,
        explanation: null,
        explainError: null,
        revealId: opts?.quiet && st.result ? st.revealId : st.revealId + 1,
      }));
      // Same seed on the server so live updates change with the market, not with random noise.
      socket.watchScenario({ ...params, seed: result.seed });
    } catch (e) {
      if (id !== runId) return;
      set({ loading: false, error: friendlyError(e, "Couldn't run the scenario. Try again.") });
    }
  },

  tryExample: () => {
    set({ amount: '1000', currency: 'AED', symbol: 'BTC/USD', horizon: '1w', amountError: null, error: null });
    void get().submit();
  },

  checkAsk: async () => {
    if (get().askEnabled !== null) return;
    try {
      set({ askEnabled: (await api.askEnabled()).enabled });
    } catch {
      set({ askEnabled: false });
    }
  },

  ask: async (text) => {
    if (!text.trim() || get().asking) return;
    set({ asking: true, askError: null });
    try {
      const cur = get();
      const amountNow = Number(String(cur.amount).replace(/,/g, ''));
      // Once there is a result, a sentence is a follow-up on what's on screen.
      const current =
        cur.result && amountNow > 0
          ? {
              symbol: cur.symbol ?? useMarket.getState().symbol,
              amount: amountNow,
              currency: cur.currency,
              horizon: cur.horizon,
              stopLossPct: cur.stopLossOn ? Number(cur.stopLossPct) || null : null,
              takeProfitPct: cur.takeProfitOn ? Number(cur.takeProfitPct) || null : null,
              volatility: cur.volatility,
            }
          : undefined;
      const { params: p, unmatchedAsset } = await api.askScenario(text.trim(), current);
      const patch: Partial<ScenarioState> = {};
      const chips: string[] = [];
      if (p.symbol) {
        patch.symbol = p.symbol;
        chips.push(friendlyName(p.symbol));
      }
      if (p.currency && CURRENCIES.includes(p.currency)) patch.currency = p.currency;
      if (p.amount != null) {
        patch.amount = String(p.amount);
        chips.push(`${patch.currency ?? get().currency} ${p.amount.toLocaleString('en-US')}`);
      }
      if (p.horizon) {
        patch.horizon = p.horizon;
        chips.push(HORIZONS.find((h) => h.value === p.horizon)?.label ?? p.horizon);
      }
      if (p.stopLossPct === 0) {
        patch.stopLossOn = false;
        chips.push('no safety rule');
      } else if (p.stopLossPct != null) {
        Object.assign(patch, { stopLossOn: true, stopLossPct: String(p.stopLossPct) });
        chips.push(`sell at −${p.stopLossPct}%`);
      }
      if (p.takeProfitPct === 0) {
        patch.takeProfitOn = false;
        chips.push('no take-profit');
      } else if (p.takeProfitPct != null) {
        Object.assign(patch, { takeProfitOn: true, takeProfitPct: String(p.takeProfitPct) });
        chips.push(`take profit at +${p.takeProfitPct}%`);
      }
      if (p.volatility != null) {
        patch.volatility = p.volatility;
        chips.push(`${p.volatility.toFixed(1)}× bumpy`);
      }
      set({
        ...patch,
        asking: false,
        askedAs: chips,
        amountError: null,
        error: null,
        askError: unmatchedAsset ? `Couldn't find "${unmatchedAsset}", so the asset wasn't changed.` : null,
      });
      await get().submit();
      if (get().result && !get().error) void get().explain();
    } catch (e) {
      set({ asking: false, askError: friendlyError(e, "Couldn't read that. Try again.") });
    }
  },

  explain: async () => {
    const r = get().result;
    if (!r || get().explaining) return;
    set({ explaining: true, explainError: null });
    try {
      const o = r.outcomes;
      const { text } = await api.explainScenario({
        symbol: r.input.symbol,
        amount: r.input.amount,
        currency: r.input.currency,
        horizon: r.input.horizon,
        ...(r.input.stopLossPct != null ? { stopLossPct: r.input.stopLossPct } : {}),
        ...(r.input.takeProfitPct != null ? { takeProfitPct: r.input.takeProfitPct } : {}),
        outcomes: { p5: o.p5, p25: o.p25, p50: o.p50, p75: o.p75, p95: o.p95, probProfit: o.probProfit, probLoss: o.probLoss },
        ...(r.stopLoss ? { stopLossHit: r.stopLoss.hitProbability } : {}),
        ...(r.takeProfit ? { takeProfitHit: r.takeProfit.hitProbability } : {}),
      });
      // Only keep it if the result on screen is still the one we explained.
      const now = get().result;
      if (now && now.seed === r.seed && JSON.stringify(now.input) === JSON.stringify(r.input)) set({ explaining: false, explanation: text });
      else set({ explaining: false });
    } catch (e) {
      set({ explaining: false, explainError: friendlyError(e, "Couldn't write an explanation. Try again.") });
    }
  },

  clear: () => {
    socket.unwatchScenario();
    set({ result: null, error: null, seed: null });
  },
}));

/** Live scenario updates from the socket. Returns cleanup. */
export function startScenarioFeed(): () => void {
  return socket.on('scenario', (m) => {
    const cur = useScenario.getState().result;
    if (!cur || cur.input.symbol !== m.input.symbol) return;
    const { type: _t, ...result } = m;
    useScenario.setState({ result: result as ScenarioResult });
  });
}
