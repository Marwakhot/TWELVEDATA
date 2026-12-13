// zod schemas shared by REST routes, the browser WebSocket and MCP tools.
import { z } from 'zod';
import { normalizeSymbol } from './analysis/assets.js';
import { TIMEFRAMES } from './analysis/time.js';
import type { Timeframe } from './types.js';

export const TimeframeSchema = z.enum(TIMEFRAMES as unknown as [Timeframe, ...Timeframe[]]);

export const SymbolSchema = z
  .string()
  .min(1)
  .max(40)
  .transform((s) => normalizeSymbol(s))
  .refine((s) => /^[A-Z0-9.:/_^-]{1,30}$/.test(s), 'Invalid symbol');

/** 2000-01-01: earlier than any data the provider serves. */
const MIN_POINT_T = Date.UTC(2000, 0, 1);
/** Drawings may project into the future (targets), but not decades ahead. */
const MAX_FUTURE_MS = 5 * 365 * 24 * 3_600_000;

/** A time/price point (measure works on any times, e.g. relative ones). */
export const PointSchema = z.object({
  t: z.number().finite().nonnegative(),
  p: z.number().finite().positive(),
});

/** A point of a stored, shared drawing: within sane bounds, so nobody can wreck everyone's price scale. */
export const DrawingPointSchema = z.object({
  t: z
    .number()
    .finite()
    .refine((t) => t >= MIN_POINT_T && t <= Date.now() + MAX_FUTURE_MS, 'Time must be between 2000 and 5 years from now (ms UTC)'),
  p: z.number().finite().positive().max(1e12),
});

/** CSS colours only: #rgb/#rrggbb(aa), rgb()/rgba()/hsl()/hsla() with plain numbers, or a colour name. */
const ColorSchema = z
  .string()
  .max(32)
  .regex(/^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)|[a-zA-Z]{3,20})$/, 'Use a CSS colour like #ff8800, rgb(255,136,0) or orange');

export const AuthorSchema = z.object({
  type: z.enum(['human', 'agent']),
  name: z.string().trim().min(1).max(60),
});

export const DrawingKindSchema = z.enum(['trendline', 'level', 'zone', 'measure', 'note', 'arrow']);

export const DrawingAlertSchema = z.object({
  enabled: z.boolean(),
  direction: z.enum(['cross', 'above', 'below']).default('cross'),
});

const TWO_POINT = new Set(['trendline', 'zone', 'measure']);

export const DrawingCreateSchema = z
  .object({
    symbol: SymbolSchema,
    kind: DrawingKindSchema,
    points: z.array(DrawingPointSchema).min(1).max(2),
    text: z.string().max(500).optional(),
    color: ColorSchema.optional(),
    author: AuthorSchema,
    alert: DrawingAlertSchema.optional(),
  })
  .superRefine((d, ctx) => {
    if (TWO_POINT.has(d.kind) && d.points.length !== 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['points'], message: `A ${d.kind} needs exactly 2 points` });
    }
    if (d.alert?.enabled && !['level', 'trendline', 'zone'].includes(d.kind)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['alert'], message: 'Alerts work on level, trendline and zone drawings' });
    }
  });

export type DrawingCreateInput = z.infer<typeof DrawingCreateSchema>;

export const DrawingPatchSchema = z.object({
  points: z.array(DrawingPointSchema).min(1).max(2).optional(),
  text: z.string().max(500).optional(),
  color: ColorSchema.optional(),
  alert: DrawingAlertSchema.nullable().optional(),
});

export type DrawingPatchInput = z.infer<typeof DrawingPatchSchema>;

export const ScenarioSchema = z.object({
  symbol: SymbolSchema,
  amount: z.number().positive().max(1e12),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  horizon: z.enum(['1h', '1d', '1w', '1m']),
  stopLossPct: z.number().positive().max(99).optional(),
  takeProfitPct: z.number().positive().max(10_000).optional(),
  volatilityOverride: z.number().min(0).max(10).optional(),
  // Capped at 5,000: more paths barely change the percentiles but cost CPU on every run.
  paths: z.number().int().min(100).max(5_000).default(2000),
  seed: z.number().int().nonnegative().max(2 ** 32 - 1).optional(),
});

export type ScenarioRequest = z.infer<typeof ScenarioSchema>;

export const AlertCreateSchema = z.union([
  z.object({
    text: z.string().trim().min(3).max(300),
    author: AuthorSchema.optional(),
  }),
  z.object({
    symbol: SymbolSchema,
    op: z.enum(['above', 'below', 'cross']),
    price: z.number().positive(),
    author: AuthorSchema.optional(),
  }),
  z.object({
    symbol: SymbolSchema,
    indicator: z.literal('rsi'),
    period: z.number().int().min(2).max(100).default(14),
    tf: TimeframeSchema.default('1m'),
    op: z.enum(['above', 'below', 'cross']),
    threshold: z.number().min(0).max(100),
    author: AuthorSchema.optional(),
  }),
]);

export type AlertCreateInput = z.infer<typeof AlertCreateSchema>;
