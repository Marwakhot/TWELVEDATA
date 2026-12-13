// Scenario Lab "ask in a sentence": an LLM (via OpenRouter) turns a sentence into scenario settings.
// The LLM only extracts fields; the symbol is resolved by our own search and the numbers are checked
// by zod, so the simulation itself never depends on what the model says.
import { z } from 'zod';
import { ApiError } from '../errors.js';
import type { SymbolService } from './SymbolService.js';

const HORIZONS = ['1h', '1d', '1w', '1m'] as const;
const Sym = z.string().trim().min(1).max(30).regex(/^[A-Za-z0-9.:/_^-]+$/);

/** The form as it is now, so a follow-up ("now make it 2 weeks") changes only what it mentions. */
const CurrentSchema = z.object({
  symbol: Sym,
  amount: z.number().positive().max(1e12),
  currency: z.string().trim().length(3),
  horizon: z.enum(HORIZONS),
  stopLossPct: z.number().positive().max(98).nullable(),
  takeProfitPct: z.number().positive().max(10_000).nullable(),
  volatility: z.number().min(0.5).max(2),
});

export const AskSchema = z.object({
  text: z.string().trim().min(2, 'Type a sentence, e.g. "1000 dirhams in Bitcoin for a week".').max(500),
  current: CurrentSchema.optional(),
});
export type AskRequest = z.infer<typeof AskSchema>;

/** Numbers only (no free text from the client reaches the model): the result being explained. */
export const ExplainSchema = z.object({
  symbol: Sym,
  amount: z.number().positive().max(1e12),
  currency: z.string().trim().length(3),
  horizon: z.enum(HORIZONS),
  stopLossPct: z.number().positive().max(98).optional(),
  takeProfitPct: z.number().positive().max(10_000).optional(),
  outcomes: z.object({
    p5: z.number(), p25: z.number(), p50: z.number(), p75: z.number(), p95: z.number(),
    probProfit: z.number().min(0).max(1),
    probLoss: z.number().min(0).max(1),
  }),
  stopLossHit: z.number().min(0).max(1).optional(),
  takeProfitHit: z.number().min(0).max(1).optional(),
});
export type ExplainRequest = z.infer<typeof ExplainSchema>;

const HORIZON_WORDS: Record<(typeof HORIZONS)[number], string> = { '1h': '1 hour', '1d': '1 day', '1w': '1 week', '1m': '1 month' };

/** What the model may return. Everything optional: the form keeps its value for anything missing. */
const Extracted = z.object({
  asset: z.string().trim().min(1).max(60).nullish(),
  amount: z.number().positive().max(1e12).nullish(),
  currency: z.string().trim().length(3).toUpperCase().nullish(),
  horizon: z.enum(HORIZONS).nullish(),
  stopLossPct: z.number().min(0).max(98).nullish(),
  takeProfitPct: z.number().min(0).max(10_000).nullish(),
  volatility: z.number().min(0.5).max(2).nullish(),
  understood: z.boolean().default(true),
});

export interface AskResult {
  /** Only the fields the sentence set. */
  params: {
    symbol?: string;
    amount?: number;
    currency?: string;
    horizon?: (typeof HORIZONS)[number];
    /** 0 = switch the rule off */
    stopLossPct?: number;
    /** 0 = switch the rule off */
    takeProfitPct?: number;
    volatility?: number;
  };
  /** The asset name the model read, when it could not be matched to a symbol. */
  unmatchedAsset?: string;
}

const TOOL = {
  type: 'function',
  function: {
    name: 'set_scenario',
    description: 'Fill in the investment what-if scenario described by the user.',
    parameters: {
      type: 'object',
      properties: {
        asset: { type: 'string', description: 'Asset as the user named it, e.g. "bitcoin", "ETH", "Apple", "gold", "EUR/USD".' },
        amount: { type: 'number', description: 'Money put in. "5k" = 5000, "1.2m" = 1200000.' },
        currency: { type: 'string', description: 'ISO code of the amount. dirhams/AED → AED, dollars/$ → USD. Omit if not said.' },
        horizon: {
          type: 'string',
          enum: [...HORIZONS],
          description: 'Holding time, rounded to the nearest: 1h (hour), 1d (day/tomorrow/short term), 1w (week/few days), 1m (month or longer).',
        },
        stopLossPct: { type: 'number', description: 'Sell if down by this percent ("sell if it drops 10%" → 10). 0 = remove the rule.' },
        takeProfitPct: { type: 'number', description: 'Sell if up by this percent ("take profit at 25%" → 25). 0 = remove the rule.' },
        volatility: {
          type: 'number',
          description: 'Only if the user describes the market mood: 0.5 = very calm, 1 = normal, 1.5 = wild, 2 = extreme. Omit otherwise.',
        },
        understood: { type: 'boolean', description: 'false if the text is not about investing, or not a change to the current settings.' },
      },
      required: ['understood'],
    },
  },
} as const;

const SYSTEM =
  'You turn one sentence about investing money into settings for a price-simulation tool. ' +
  'Call set_scenario once. Only fill fields the user actually stated or clearly implied; leave the rest out. ' +
  'If current settings are given, the sentence may be a follow-up ("now 2 weeks", "what about Solana?", "double it", "drop the stop-loss"): ' +
  'return only the fields that change, working relative values out from the current ones. ' +
  'Never give advice or predictions.';

const EXPLAIN_SYSTEM =
  'You explain the result of a Monte Carlo price simulation to a beginner in 2 or 3 short, plain sentences. ' +
  'Use only the numbers given; do not invent figures, prices or reasons. Round money sensibly. ' +
  'Say it is a range of possibilities from recent price moves, not a forecast. No advice, no emojis, no markdown.';

export class ScenarioAsk {
  constructor(
    private readonly opts: { apiKey: string; model: string; url: string; publicUrl?: string },
    private readonly symbols: Pick<SymbolService, 'search'>,
  ) {}

  get enabled(): boolean {
    return !!this.opts.apiKey;
  }

  private requireKey() {
    if (!this.enabled) {
      throw new ApiError(503, 'ask_unavailable', 'Asking in a sentence is not switched on for this server.', 'Set OPENROUTER_API_KEY on the backend.');
    }
  }

  async parse({ text, current }: AskRequest): Promise<AskResult> {
    this.requireKey();
    const user = current
      ? `Current settings: ${JSON.stringify({ ...current, stopLossPct: current.stopLossPct ?? 'off', takeProfitPct: current.takeProfitPct ?? 'off' })}\nMessage: ${text}`
      : text;
    const msg = await this.chat(
      [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: user },
      ],
      { max_tokens: 300, tools: [TOOL], tool_choice: { type: 'function', function: { name: 'set_scenario' } } },
    );
    const raw = toJson(msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content ?? '');
    const ex = Extracted.safeParse(raw);
    if (!ex.success || !ex.data.understood) {
      throw new ApiError(422, 'not_understood', "I couldn't turn that into a scenario.", 'Try e.g. "5,000 AED in Ethereum for a month, sell if it drops 10%".');
    }
    const d = ex.data;
    const params: AskResult['params'] = {};
    let unmatchedAsset: string | undefined;
    if (d.asset) {
      const hit = (await this.symbols.search(d.asset, 1)).results[0];
      if (hit) params.symbol = hit.symbol;
      else unmatchedAsset = d.asset;
    }
    if (d.amount != null) params.amount = d.amount;
    if (d.currency) params.currency = d.currency;
    if (d.horizon) params.horizon = d.horizon;
    if (d.stopLossPct != null) params.stopLossPct = d.stopLossPct;
    if (d.takeProfitPct != null) params.takeProfitPct = d.takeProfitPct;
    if (d.volatility != null) params.volatility = d.volatility;
    if (!Object.keys(params).length) {
      throw new ApiError(
        422,
        'not_understood',
        unmatchedAsset ? `I couldn't find "${unmatchedAsset}".` : "I couldn't find any settings in that sentence.",
        'Name an asset, an amount or a time, e.g. "1000 dollars in Solana for a day".',
      );
    }
    return { params, ...(unmatchedAsset ? { unmatchedAsset } : {}) };
  }

  /** A short plain-English reading of a result. Only numbers go in, so the model can't be steered by client text. */
  async explain(r: ExplainRequest): Promise<{ text: string }> {
    this.requireKey();
    const pct = (p: number) => `${Math.round(p * 100)}%`;
    const facts = [
      `Asset: ${r.symbol}. Put in: ${r.amount} ${r.currency}. Held for: ${HORIZON_WORDS[r.horizon]}.`,
      `Simulated end values (${r.currency}): worst 5% below ${r.outcomes.p5.toFixed(2)}, middle half between ${r.outcomes.p25.toFixed(2)} and ${r.outcomes.p75.toFixed(2)}, typical ${r.outcomes.p50.toFixed(2)}, best 5% above ${r.outcomes.p95.toFixed(2)}.`,
      `Chance of ending up: ${pct(r.outcomes.probProfit)}. Chance of ending down: ${pct(r.outcomes.probLoss)}.`,
      r.stopLossPct != null && r.stopLossHit != null ? `Safety rule sells at -${r.stopLossPct}%: triggers in ${pct(r.stopLossHit)} of runs.` : '',
      r.takeProfitPct != null && r.takeProfitHit != null ? `Take-profit sells at +${r.takeProfitPct}%: triggers in ${pct(r.takeProfitHit)} of runs.` : '',
    ].filter(Boolean);
    const msg = await this.chat(
      [
        { role: 'system', content: EXPLAIN_SYSTEM },
        { role: 'user', content: facts.join('\n') },
      ],
      { max_tokens: 220 },
    );
    const text = (msg?.content ?? '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700);
    if (!text) throw new ApiError(502, 'ask_failed', "The language model didn't answer. Try again.");
    return { text };
  }

  private async chat(messages: { role: string; content: string }[], extra: Record<string, unknown>): Promise<ChatMessage | undefined> {
    let res: Response;
    try {
      res = await fetch(this.opts.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.opts.apiKey}`,
          'content-type': 'application/json',
          'x-title': 'Openbell Scenario Lab',
          ...(this.opts.publicUrl ? { 'http-referer': this.opts.publicUrl } : {}),
        },
        body: JSON.stringify({ model: this.opts.model, temperature: 0, messages, ...extra }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ApiError(502, 'ask_failed', "The language model didn't answer. Try again.");
    }
    if (!res.ok) {
      throw new ApiError(502, 'ask_failed', res.status === 429 ? 'The language model is busy. Try again in a moment.' : "The language model didn't answer. Try again.");
    }
    const body = (await res.json().catch(() => null)) as { choices?: { message?: ChatMessage }[] } | null;
    return body?.choices?.[0]?.message;
  }
}

interface ChatMessage {
  content?: string | null;
  tool_calls?: { function?: { arguments?: string } }[];
}

/** Some models wrap JSON in prose or code fences when they answer in content. */
function toJson(s: string): unknown {
  try {
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
}
