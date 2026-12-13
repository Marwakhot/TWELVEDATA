import { z } from 'zod';
import { normalizeSymbol } from '../analysis/assets.js';
import { badRequest } from '../errors.js';
import { TimeframeSchema } from '../schemas.js';
import type { FeedMode } from '../types.js';

/** Every response carries asOf (ms) and feed. */
export function respond<T extends object>(feed: FeedMode, data: T): T & { asOf: number; feed: FeedMode } {
  return { ...data, asOf: Date.now(), feed };
}

/** Accepts "BTC-USD", "BTC%2FUSD", "btc/usd" → "BTC/USD". */
export function symbolParam(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw badRequest('Missing symbol', 'Use e.g. /api/candles/BTC-USD');
  const s = normalizeSymbol(raw);
  if (!/^[A-Z0-9.:/_^-]{1,30}$/.test(s)) throw badRequest(`Invalid symbol "${raw}"`, 'Symbols look like BTC-USD, AAPL or EUR-USD');
  return s;
}

const boolish = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');

export const TfQuery = z.object({ tf: TimeframeSchema.default('1m'), verbose: boolish });

export const CandlesQuery = z.object({
  tf: TimeframeSchema.default('1m'),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});

export const IndicatorsQuery = CandlesQuery.extend({
  indicators: z.string().max(300).optional(),
});

export const ChartStateQuery = z.object({
  tf: TimeframeSchema.default('1m'),
  from: z.coerce.number().int().nonnegative().optional(),
  to: z.coerce.number().int().positive().optional(),
  indicators: z.string().max(300).optional(),
  verbose: boolish,
});

export const EventsQuery = z.object({
  tf: TimeframeSchema.default('1m'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const ExplainQuery = z.object({
  tf: TimeframeSchema.default('1m'),
  indicator: z.string().max(40).default('rsi'),
});
