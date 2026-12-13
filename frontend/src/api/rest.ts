// Typed fetch helpers for every backend endpoint used by the UI.
import { API_URL, CLIENT_ID } from '../config';
import { urlSymbol } from '../lib/format';
import type { Drawing, DrawingAuthor, DrawingKind, DrawingPoint, Timeframe } from '../shared/types';
import type {
  Alert,
  AskCurrent,
  AskResult,
  ExplainBody,
  CandlePage,
  ChartSummary,
  Explanation,
  MarketClass,
  MarketEvent,
  PracticeGuess,
  PracticeStart,
  PracticeStep,
  ScenarioParams,
  ScenarioResult,
  Story,
  SymbolHit,
} from './types';

/** Error with a friendly one-line message (never raw JSON). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly hint?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit & { json?: unknown; signal?: AbortSignal }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...rest,
      headers: { 'x-client-id': CLIENT_ID, ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...((rest.headers as Record<string, string>) ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') throw e;
    throw new ApiError("Can't reach the server. Check your connection.", 0, 'network');
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON
  }
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; hint?: string } } | null)?.error;
    throw new ApiError(err?.message ?? `Request failed (${res.status}).`, res.status, err?.code ?? 'http_error', err?.hint);
  }
  return body as T;
}

const enc = (s: string) => encodeURIComponent(urlSymbol(s));

export const api = {
  markets: () => request<{ classes: MarketClass[]; headline: string }>('/api/markets'),

  search: (q: string, signal?: AbortSignal) =>
    request<{ results: SymbolHit[]; headline: string }>(`/api/symbols/search?q=${encodeURIComponent(q)}&limit=12`, { signal }),

  candles: (symbol: string, tf: Timeframe, opts: { before?: number; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams({ tf, limit: String(opts.limit ?? 500) });
    if (opts.before) q.set('before', String(opts.before));
    return request<CandlePage>(`/api/candles/${enc(symbol)}?${q}`, { signal });
  },

  explain: (symbol: string, tf: Timeframe, indicator: string) =>
    request<Explanation & { headline: string }>(`/api/explain/${enc(symbol)}?tf=${tf}&indicator=${encodeURIComponent(indicator)}`),

  summary: (symbol: string, tf: Timeframe, signal?: AbortSignal) =>
    request<ChartSummary>(`/api/summary/${enc(symbol)}?tf=${tf}`, { signal }),

  events: (symbol: string, tf: Timeframe, limit = 5, signal?: AbortSignal) =>
    request<{ events: MarketEvent[]; headline: string }>(`/api/events/${enc(symbol)}?tf=${tf}&limit=${limit}`, { signal }),

  chartState: (symbol: string, tf: Timeframe, signal?: AbortSignal) =>
    request<Record<string, unknown>>(`/api/chart-state/${enc(symbol)}?tf=${tf}`, { signal }),

  scenario: (params: ScenarioParams) => request<ScenarioResult>('/api/scenario', { method: 'POST', json: params }),
  askEnabled: () => request<{ enabled: boolean }>('/api/scenario/ask'),
  askScenario: (text: string, current?: AskCurrent) => request<AskResult>('/api/scenario/ask', { method: 'POST', json: { text, current } }),
  explainScenario: (body: ExplainBody) => request<{ text: string }>('/api/scenario/explain', { method: 'POST', json: body }),

  createDrawing: (d: { symbol: string; kind: DrawingKind; points: DrawingPoint[]; text?: string; author: DrawingAuthor }) =>
    request<{ drawing: Drawing; headline: string }>('/api/drawings', { method: 'POST', json: d }),

  drawings: (symbol: string) => request<{ drawings: Drawing[] }>(`/api/drawings/${encodeURIComponent(symbol.replace('/', '-'))}`),

  deleteDrawing: (id: string) => request<{ deleted: string }>(`/api/drawings/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  alerts: () => request<{ alerts: Alert[]; headline: string }>('/api/alerts'),
  createAlert: (text: string) => request<{ alert: Alert; headline: string }>('/api/alerts', { method: 'POST', json: { text } }),
  deleteAlert: (id: string) => request<{ deleted: string }>(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  stories: () => request<{ stories: Story[] }>('/api/practice/stories'),
  practiceStart: (body: { mode: 'random' | 'story'; symbol?: string; timeframe?: Timeframe; storyId?: string }) =>
    request<PracticeStart>('/api/practice/start', { method: 'POST', json: body }),
  practiceStep: (id: string, n = 1) => request<PracticeStep>(`/api/practice/${encodeURIComponent(id)}/step`, { method: 'POST', json: { n } }),
  practiceGuess: (id: string, direction: 'up' | 'down', horizonBars = 10) =>
    request<PracticeGuess>(`/api/practice/${encodeURIComponent(id)}/guess`, { method: 'POST', json: { direction, horizonBars } }),
};

/** "Couldn't load Apple. Try again." style message for any thrown value. */
export function friendlyError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (e instanceof ApiError) return e.message;
  return fallback;
}
