// Scenario Lab "ask in a sentence": an LLM (via OpenRouter) turns a sentence into scenario settings.
// The LLM only extracts fields; the symbol is resolved by our own search and the numbers are checked
// by zod, so the simulation itself never depends on what the model says.
import { z } from 'zod';
import { ApiError } from '../errors.js';
import type { SymbolService } from './SymbolService.js';

export const AskSchema = z.object({
  text: z.string().trim().min(3, 'Type a sentence, e.g. "1000 dirhams in Bitcoin for a week".').max(500),
});

const HORIZONS = ['1h', '1d', '1w', '1m'] as const;

/** What the model may return. Everything optional: the form keeps its value for anything missing. */
const Extracted = z.object({
  asset: z.string().trim().min(1).max(60).nullish(),
  amount: z.number().positive().max(1e12).nullish(),
  currency: z.string().trim().length(3).toUpperCase().nullish(),
  horizon: z.enum(HORIZONS).nullish(),
  stopLossPct: z.number().positive().max(98).nullish(),
  takeProfitPct: z.number().positive().max(10_000).nullish(),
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
    stopLossPct?: number;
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
        stopLossPct: { type: 'number', description: 'Sell if down by this percent ("sell if it drops 10%" → 10).' },
        takeProfitPct: { type: 'number', description: 'Sell if up by this percent ("take profit at 25%" → 25).' },
        volatility: {
          type: 'number',
          description: 'Only if the user describes the market mood: 0.5 = very calm, 1 = normal, 1.5 = wild, 2 = extreme. Omit otherwise.',
        },
        understood: { type: 'boolean', description: 'false if the text is not about investing an amount in an asset.' },
      },
      required: ['understood'],
    },
  },
} as const;

const SYSTEM =
  'You turn one sentence about investing money into settings for a price-simulation tool. ' +
  'Call set_scenario once. Only fill fields the user actually stated or clearly implied; leave the rest out. ' +
  'Never give advice or predictions.';

export class ScenarioAsk {
  constructor(
    private readonly opts: { apiKey: string; model: string; url: string; publicUrl?: string },
    private readonly symbols: Pick<SymbolService, 'search'>,
  ) {}

  get enabled(): boolean {
    return !!this.opts.apiKey;
  }

  async parse(text: string): Promise<AskResult> {
    if (!this.enabled) {
      throw new ApiError(503, 'ask_unavailable', 'Asking in a sentence is not switched on for this server.', 'Set OPENROUTER_API_KEY on the backend.');
    }
    const raw = await this.callModel(text);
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

  private async callModel(text: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(this.opts.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.opts.apiKey}`,
          'content-type': 'application/json',
          'x-title': 'Plainchart Scenario Lab',
          ...(this.opts.publicUrl ? { 'http-referer': this.opts.publicUrl } : {}),
        },
        body: JSON.stringify({
          model: this.opts.model,
          temperature: 0,
          max_tokens: 300,
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: text },
          ],
          tools: [TOOL],
          tool_choice: { type: 'function', function: { name: 'set_scenario' } },
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ApiError(502, 'ask_failed', "The language model didn't answer. Try again.");
    }
    if (!res.ok) {
      throw new ApiError(502, 'ask_failed', res.status === 429 ? 'The language model is busy. Try again in a moment.' : "The language model didn't answer. Try again.");
    }
    const body = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string | null; tool_calls?: { function?: { arguments?: string } }[] } }[];
    } | null;
    const msg = body?.choices?.[0]?.message;
    const args = msg?.tool_calls?.[0]?.function?.arguments ?? msg?.content ?? '';
    try {
      // Some models wrap JSON in prose or code fences when they answer in content.
      const json = args.slice(args.indexOf('{'), args.lastIndexOf('}') + 1);
      return JSON.parse(json);
    } catch {
      return null;
    }
  }
}
