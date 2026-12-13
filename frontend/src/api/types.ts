// Shapes of backend responses and socket messages (mirrors backend/src: bus.ts, ClientHub.ts, analysis/*).
import type { IndicatorValue } from '../shared/analysis/indicators';
import type { Levels } from '../shared/analysis/levels';
import type { AssetClass, Candle, Drawing, FeedMode, Timeframe } from '../shared/types';

export type { Levels };

export interface MarketEvent {
  id: string;
  t: number;
  kind: 'big_move' | 'level_break' | 'ema_cross' | 'macd_cross' | 'rsi_extreme' | 'activity_spike' | 'session_high' | 'session_low';
  severity: 1 | 2 | 3;
  title: string;
  detail: string;
  price: number;
  direction?: 'up' | 'down';
}

export interface ChartSummary {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  asOf: number;
  feed: FeedMode;
  price: number | null;
  change: { '1h': number | null; '24h': number | null; visibleRange: number | null };
  trend: { direction: 'up' | 'down' | 'sideways'; strength: 'strong' | 'moderate' | 'weak'; basis: string };
  momentum: { rsi: number | null; state: string };
  volatility: { atrPct: number | null; state: string };
  headline: string;
  plainEnglish: string[];
  disclaimer: string;
}

export interface MarketStatusLite {
  open: boolean;
  nextOpen: number | null;
  nextClose: number | null;
  headline?: string;
  /** provider = live state from the data provider; schedule = published hours only */
  source?: 'provider' | 'schedule' | 'always';
}

export interface MarketSymbol {
  symbol: string;
  name: string;
  class: AssetClass;
  icon?: string;
  /** null = not known yet */
  open: boolean | null;
}

export interface MarketClass {
  class: AssetClass;
  label: string;
  open: boolean;
  nextOpen: number | null;
  symbols: MarketSymbol[];
}

export interface SymbolHit {
  symbol: string;
  name: string;
  class: AssetClass;
  /** null = not known yet */
  open: boolean | null;
  exchange?: string;
}

export interface CandlePage {
  symbol: string;
  timeframe: Timeframe;
  count: number;
  candles: Candle[];
  hasMore: boolean;
  nextBefore: number | null;
  partial?: boolean;
  feed: FeedMode;
}

export interface Explanation {
  indicator: string;
  title: string;
  value: IndicatorValue;
  valueText: string;
  meaning: string;
  whatToWatch: string;
}

export type Horizon = '1h' | '1d' | '1w' | '1m';

/** Settings read from a sentence by POST /api/scenario/ask. Only the fields the sentence set. */
export interface AskResult {
  params: {
    symbol?: string;
    amount?: number;
    currency?: string;
    horizon?: Horizon;
    stopLossPct?: number;
    takeProfitPct?: number;
    volatility?: number;
  };
  unmatchedAsset?: string;
}

/** The form as it is now, sent with follow-ups. */
export interface AskCurrent {
  symbol: string;
  amount: number;
  currency: string;
  horizon: Horizon;
  stopLossPct: number | null;
  takeProfitPct: number | null;
  volatility: number;
}

/** Numbers of a result, for POST /api/scenario/explain. */
export interface ExplainBody {
  symbol: string;
  amount: number;
  currency: string;
  horizon: Horizon;
  stopLossPct?: number;
  takeProfitPct?: number;
  outcomes: { p5: number; p25: number; p50: number; p75: number; p95: number; probProfit: number; probLoss: number };
  stopLossHit?: number;
  takeProfitHit?: number;
}

export interface ScenarioParams {
  symbol: string;
  amount: number;
  currency: string;
  horizon: Horizon;
  stopLossPct?: number;
  takeProfitPct?: number;
  volatilityOverride?: number;
  paths?: number;
  seed?: number;
}

export interface ScenarioResult {
  input: ScenarioParams;
  seed: number;
  asOf: number;
  basedOn: string;
  headline: string;
  position: { priceAtStart: number; quoteCurrency: string; fxRate: number; units: number };
  outcomes: { p5: number; p10: number; p25: number; p50: number; p75: number; p90: number; p95: number; mean: number; probProfit: number; probLoss: number };
  stopLoss: { hitProbability: number } | null;
  takeProfit: { hitProbability: number } | null;
  dots: { value: number; outcome: 'gain' | 'loss' | 'flat' }[];
  cone: { t: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  plainEnglish: { typical: string; good: string; bad: string; rule?: string; howItWorks: string };
  computeMs: number;
  /** where the exchange rate came from, and when it was fetched (ms) */
  fxSource?: string;
  fxAt?: number;
  /** feed state of the scenario's symbol when this result was built */
  feed?: FeedMode;
}

export interface Story {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  title: string;
  start: string;
  end: string;
  caption: string;
}

export interface PracticeStart {
  sessionId: string;
  symbol: string;
  timeframe: Timeframe;
  mode: 'random' | 'story';
  story?: { id: string; title: string; caption: string; start: string; end: string };
  context: Candle[];
  totalSteps: number;
  headline: string;
}

export interface PracticeStep {
  sessionId: string;
  candles: Candle[];
  cursor: number;
  remaining: number;
  done: boolean;
}

export interface PracticeGuess {
  sessionId: string;
  correct: boolean;
  direction: 'up' | 'down';
  changePct: number;
  points: number;
  score: number;
  streak: number;
  bestStreak: number;
  accuracy: number;
  revealed: Candle[];
  events: MarketEvent[];
  cursor: number;
  remaining: number;
  done: boolean;
  explanation: string;
}

export interface Alert {
  id: string;
  symbol: string;
  kind: 'price' | 'indicator' | 'drawing';
  op: 'above' | 'below' | 'cross';
  price?: number;
  description: string;
  createdAt: number;
  active: boolean;
  triggeredAt?: number;
  message?: string;
}

export type IndicatorPayload = Record<string, { kind: string; params: number[]; points: unknown[] }>;

// ---------------------------------------------------------------- socket messages (server → client)

export interface SnapshotMsg {
  type: 'snapshot';
  symbol: string;
  tf: Timeframe;
  feed: FeedMode;
  /** plain-English reason when there is no live data (e.g. the provider rejected the subscription) */
  feedDetail: string | null;
  marketStatus: MarketStatusLite;
  candles: Candle[];
  indicators: IndicatorPayload;
  summary: ChartSummary;
  levels: Levels;
  events: MarketEvent[];
  drawings: Drawing[];
  sentAt: number;
}

export interface TickMsg {
  type: 'tick';
  symbol: string;
  price: number;
  ts: number;
  receivedAt: number;
  sentAt: number;
  source: 'live';
}

export interface CandleMsgBase {
  symbol: string;
  tf: Timeframe;
  candle: Candle;
  indicators?: Record<string, IndicatorValue>;
  sentAt: number;
}

export type ServerMsg =
  | SnapshotMsg
  | TickMsg
  | ({ type: 'candle' } & CandleMsgBase)
  | ({ type: 'candle:close' } & CandleMsgBase)
  | { type: 'summary'; symbol: string; tf: Timeframe; summary: ChartSummary }
  | { type: 'event'; symbol: string; tf: Timeframe; event: MarketEvent }
  | { type: 'levels'; symbol: string; tf: Timeframe; levels: Levels }
  | { type: 'drawing:upsert'; symbol: string; drawing: Drawing; sentAt: number }
  | { type: 'drawing:delete'; symbol: string; id: string; sentAt: number }
  | { type: 'alert:triggered'; symbol: string; alert: Alert; message: string; price: number }
  | ({ type: 'scenario' } & ScenarioResult)
  | { type: 'practice:candle'; sessionId: string; candle: Candle; cursor: number; remaining: number; done: boolean }
  | { type: 'status'; feed: FeedMode; connected: boolean; detail?: string; symbol?: string }
  | { type: 'pong'; clientTs: number | null; serverTs: number }
  | { type: 'error'; code: string; message: string; hint?: string };

export type ServerMsgType = ServerMsg['type'];
export type MsgOf<T extends ServerMsgType> = Extract<ServerMsg, { type: T }>;
