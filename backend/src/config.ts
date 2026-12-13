import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return def;
      if (typeof v === 'boolean') return v;
      return ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase());
    });

const csv = (def: string) =>
  z
    .string()
    .optional()
    .transform((v) =>
      (v && v.trim() ? v : def)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );

const stripComment = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+#.*$/, '').trim() : v);

/**
 * Which proxies to trust for the client IP (X-Forwarded-For). Default: none, so a client cannot
 * fake its IP to dodge the per-IP rate limit. Behind one load balancer (Railway, Render, Fly) use 1.
 * Accepts: false/true, a hop count, or comma-separated proxy IPs/CIDRs.
 */
const trustProxy = z
  .preprocess(stripComment, z.string().optional())
  .transform((v): boolean | number | string[] => {
    const s = (v ?? '').trim().toLowerCase();
    if (!s || s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
    if (s === 'true' || s === 'yes' || s === 'on') return true;
    if (/^\d+$/.test(s)) return Number(s);
    return s.split(',').map((x) => x.trim()).filter(Boolean);
  });

const ConfigSchema = z.object({
  PORT: z.preprocess(stripComment, z.coerce.number().int().min(0).max(65535).default(8080)),
  // Local by default; containers set HOST=0.0.0.0 (see Dockerfile).
  HOST: z.preprocess(stripComment, z.string().default('127.0.0.1')),
  TRUST_PROXY: trustProxy,
  /** Public URL of this API, used for links in /docs, /llms.txt and /openapi.json. Empty = this request's own host (no forwarded headers). */
  PUBLIC_BASE_URL: z.preprocess(stripComment, z.union([z.literal(''), z.string().url()]).default('')),
  TWELVEDATA_API_KEY: z.preprocess(stripComment, z.string().default('')),
  TWELVEDATA_WS_URL: z.string().url().default('wss://ws.twelvedata.com/v1/quotes/price'),
  TWELVEDATA_REST_URL: z.string().url().default('https://api.twelvedata.com'),
  FEED: z.preprocess(stripComment, z.enum(['twelvedata']).default('twelvedata')),
  WARM_SYMBOLS: csv('BTC/USD,ETH/USD,SOL/USD'),
  REST_RATE_PER_MIN: z.preprocess(stripComment, z.coerce.number().positive().default(8)),
  RECORD_TICKS: z.preprocess(stripComment, bool(false)),
  // Browsers send Origin without a trailing slash or path, so "https://x.app/" would never match: normalise.
  ALLOWED_ORIGINS: csv('*').transform((list) => list.map((o) => o.replace(/\/+$/, ''))),
  ADMIN_TOKEN: z.preprocess(stripComment, z.string().default('')),
  DEFAULT_CURRENCY: z.preprocess(stripComment, z.string().length(3).toUpperCase().default('AED')),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATA_DIR: z.string().default('data'),
  /** Requests per minute per IP for the HTTP API */
  API_RATE_PER_MIN: z.preprocess(stripComment, z.coerce.number().int().positive().default(120)),
  /** Scenario Lab runs (Monte Carlo, CPU-heavy) per minute per IP */
  SCENARIO_RATE_PER_MIN: z.preprocess(stripComment, z.coerce.number().int().positive().default(20)),
  /** OpenRouter key for the Scenario Lab's "ask in a sentence" box. Empty = that box is switched off. */
  OPENROUTER_API_KEY: z.preprocess(stripComment, z.string().default('')),
  OPENROUTER_MODEL: z.preprocess(stripComment, z.string().min(1).default('anthropic/claude-haiku-4.5')),
  OPENROUTER_URL: z.string().url().default('https://openrouter.ai/api/v1/chat/completions'),
  /** Sentence → scenario requests per minute per IP (each one costs an LLM call). */
  ASK_RATE_PER_MIN: z.preprocess(stripComment, z.coerce.number().int().positive().default(10)),
});

export type Config = z.infer<typeof ConfigSchema>;

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid configuration: ${msg}`);
  }
  const cfg = parsed.data;
  if (!cfg.TWELVEDATA_API_KEY) {
    throw new ConfigError('TWELVEDATA_API_KEY is missing. This app only shows live data, so it needs a Twelve Data API key.');
  }
  cfg.WARM_SYMBOLS = cfg.WARM_SYMBOLS.map((s) => s.toUpperCase());
  return cfg;
}
