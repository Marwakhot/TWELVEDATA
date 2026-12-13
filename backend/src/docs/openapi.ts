// OpenAPI 3.1 spec, served at /openapi.json. Hand-written so every endpoint has a description and an example.

type Json = Record<string, unknown>;

const TF = { name: 'tf', in: 'query', description: 'Timeframe', schema: { type: 'string', enum: ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'], default: '1m' } };
const SYMBOL = {
  name: 'symbol', in: 'path', required: true,
  description: 'Symbol. Use a dash or URL-encode the slash: BTC-USD or BTC%2FUSD. Stocks: AAPL.',
  schema: { type: 'string' }, example: 'BTC-USD',
};
const q = (name: string, description: string, schema: Json, example?: unknown) => ({ name, in: 'query', description, schema, ...(example !== undefined ? { example } : {}) });

const ENVELOPE = 'Every response includes `asOf` (ms UTC, when the response was built) and `feed`: "live" (real ticks arriving), "closed" (market shut), "connecting" (waiting for the first live tick), "disconnected" (live connection down), "rejected" (the provider refused to stream this symbol), or "history" (practice mode).';

const ERROR = {
  description: 'Error',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
      example: { error: { code: 'bad_request', message: 'Invalid symbol "???"', hint: 'Symbols look like BTC-USD, AAPL or EUR-USD' }, asOf: 1765612345000, feed: 'live' },
    },
  },
};

function op(summary: string, description: string, example: unknown, extra: Json = {}): Json {
  const { created, ...rest } = extra;
  return {
    summary,
    description: `${description}\n\n${ENVELOPE}`,
    ...rest,
    responses: {
      [created ? '201' : '200']: { description: 'OK', content: { 'application/json': { example } } },
      '400': ERROR,
      '429': { description: 'Rate limited (120 requests/min per IP)', content: { 'application/json': { example: { error: { code: 'rate_limited', message: 'Too many requests: limit is 120 per minute per IP.', hint: 'Retry after 12 s.' } } } } },
    },
  };
}

function body(example: unknown, schema?: Json): Json {
  return { requestBody: { required: true, content: { 'application/json': { schema: schema ?? { type: 'object' }, example } } } };
}

const T = 1765612340000;
const CANDLE = { t: T, o: 97380.1, h: 97420.5, l: 97350.0, c: 97412.5, v: null, n: 42, closed: false };
const LEVEL = { price: 96800, kind: 'support', touches: 2, strength: 0.82, lastTouchedAt: T - 3_600_000 };
const EVENT = { id: 'big_move:1765612200000:10', t: T - 140_000, kind: 'big_move', severity: 2, direction: 'down', title: 'Dropped 1.6% in 10 minutes', detail: 'Bitcoin fell 1.6% over the last 10 minutes, faster than it usually moves.', price: 96950.2 };
const DRAWING = {
  id: 'd_3f9a1c2b4d5e6f70', symbol: 'BTC/USD', kind: 'level', points: [{ t: T - 7_200_000, p: 96800 }], text: 'Floor',
  author: { type: 'agent', name: 'research-bot' }, createdAt: T, updatedAt: T,
  analysis: { kind: 'level', summary: 'Price is 0.6% above this level; it held twice.', computedAt: T, distancePct: 0.63, touches: 2, status: 'holding', position: 'above' },
};
const SUMMARY = {
  symbol: 'BTC/USD', name: 'Bitcoin', timeframe: '1m', asOf: T, feed: 'live', price: 97412.5,
  change: { '1h': 2.1, '24h': -0.8, visibleRange: 3.4 },
  trend: { direction: 'up', strength: 'strong', basis: 'price above EMA20 > EMA50, rising highs and lows' },
  momentum: { rsi: 71.2, state: 'overbought' }, volatility: { atrPct: 0.042, state: 'normal' },
  keyLevels: { support: [LEVEL], resistance: [] }, recentEvents: [EVENT],
  headline: 'Bitcoin is up 2.1% in the last hour and climbing fast.',
  plainEnglish: [
    'The price has been making higher highs, so buyers are in control.',
    'RSI is 71, so it has risen quickly; moves like this often cool off.',
    'The nearest floor is around $96,800.00, where buyers stepped in twice.',
  ],
  disclaimer: 'Describes what the chart shows. Not financial advice.',
};

export function buildOpenApi(serverUrl?: string): Json {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Live Market Charts API',
      version: '1.0.0',
      description:
        'Live market charts for people and agents. Every chart explains itself: plain English for people (`headline`, `plainEnglish`) and JSON for agents. ' +
        'Timestamps are milliseconds since the Unix epoch (UTC). Percent fields end in `Pct` or sit under a `change`/`changePct` object and are in percent (2.1 = 2.1%). ' +
        'Prices are in the quote currency of the symbol. Real-time: WebSocket at /ws, SSE at /api/stream, MCP at /mcp (streamable HTTP). ' +
        'Error codes worth handling: `unknown_symbol` (404), `not_owner` (403: only the creator can change or delete a drawing), `already_true` (409: the alert condition is already met; use a "crosses" alert), `cannot_verify_symbol` (503), `rate_limited` (429). ' +
        'Callers are identified by the `x-client-id` header, or by IP address without one.',
    },
    servers: [{ url: serverUrl ?? '/' }],
    tags: [
      { name: 'market' }, { name: 'analysis' }, { name: 'agents' }, { name: 'drawings' }, { name: 'alerts' }, { name: 'scenario' }, { name: 'practice' }, { name: 'system' },
    ],
    paths: {
      '/api/health': {
        get: op('Health', 'Uptime, feed connection, subscribed symbols with last tick age, REST rate-limiter state.', {
          status: 'ok', uptimeSec: 3600, restSource: 'twelvedata',
          feedStatus: { mode: 'twelvedata', globalFeed: 'live', liveConnected: true, symbols: [{ symbol: 'BTC/USD', refs: 2, warm: true, mode: 'live', feed: 'live', lastTickAgeMs: 412 }] },
          rest: { limiter: { perMinute: 8, tokens: 6.5, queued: 0, blockedForMs: 0 } },
          clients: { websocket: 3, sse: 1 }, headline: 'Feed is live; 3 symbols streaming.', asOf: T, feed: 'live',
        }, { tags: ['system'] }),
      },
      '/api/markets': {
        get: op('Markets', 'Asset classes with curated popular symbols and open/closed status.', {
          classes: [{ class: 'crypto', label: 'Crypto', open: true, nextOpen: null, symbols: [{ symbol: 'BTC/USD', name: 'Bitcoin', class: 'crypto', icon: 'btc', open: true }] }],
          headline: 'Open now: Crypto.', asOf: T, feed: 'live',
        }, { tags: ['market'] }),
      },
      '/api/symbols/search': {
        get: op('Search symbols', 'Search by ticker or friendly name ("bitcoin", "apple", "gold").', {
          query: 'gold', results: [{ symbol: 'XAU/USD', name: 'Gold', class: 'commodity', open: false }], source: ['catalogue', 'twelvedata'],
          headline: 'Found 1 match for "gold".', asOf: T, feed: 'live',
        }, { tags: ['market'], parameters: [q('q', 'Query', { type: 'string' }, 'bitcoin'), q('limit', 'Max results', { type: 'integer', default: 20 })] }),
      },
      '/api/market-status': {
        get: op('Market status', 'Open/closed and next open/close time (ms UTC).', {
          symbol: 'AAPL', assetClass: 'stock', open: false, nextOpen: 1765809000000, nextClose: null, hours: 'Mon–Fri 09:30–16:00 New York time',
          headline: 'The stocks market is closed; it opens 2025-12-15 14:30 UTC. Showing the last known prices.', asOf: T, feed: 'closed',
        }, { tags: ['market'], parameters: [q('symbol', 'Symbol', { type: 'string' }, 'AAPL')] }),
      },
      '/api/quote/{symbol}': {
        get: op('Quote', 'Latest price, percent change over 1h/24h, day high/low (UTC day), last tick time.', {
          symbol: 'BTC/USD', name: 'Bitcoin', assetClass: 'crypto', price: 97412.5, changePct: { '1h': 2.1, '24h': -0.8 },
          dayHigh: 98010, dayLow: 95880, lastTickAt: T, lastTickTs: T - 120, marketStatus: { open: true, nextOpen: null, nextClose: null },
          headline: 'Bitcoin is at $97,412.50, down 0.8% in 24 hours.', asOf: T, feed: 'live',
        }, { tags: ['market'], parameters: [SYMBOL] }),
      },
      '/api/candles/{symbol}': {
        get: op('Candles (zoom & scroll)', 'A page of OHLC candles, oldest first. Scroll left by passing `before=nextBefore`. The newest candle may have `closed:false`. `v` is volume (null for live crypto), `n` is the tick count (activity).', {
          symbol: 'BTC/USD', timeframe: '1m', count: 500, candles: [CANDLE], hasMore: true, nextBefore: T - 500 * 60_000, partial: false, asOf: T, feed: 'live',
        }, {
          tags: ['market'],
          parameters: [SYMBOL, TF, q('before', 'Only candles with open time < before (ms)', { type: 'integer' }), q('limit', 'Candles per page (max 2000)', { type: 'integer', default: 500 })],
        }),
      },
      '/api/indicators/{symbol}': {
        get: op('Indicator series', 'Indicator values aligned with candle times; null during warm-up. Spec format: `sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9,atr:14,activity,volume`.', {
          symbol: 'BTC/USD', timeframe: '1m', t: [T],
          indicators: {
            'rsi:14': { kind: 'rsi', params: [14], points: [{ t: T, value: 71.2 }] },
            'bb:20:2': { kind: 'bb', params: [20, 2], points: [{ t: T, upper: 97500, middle: 97200, lower: 96900 }] },
            'macd:12:26:9': { kind: 'macd', params: [12, 26, 9], points: [{ t: T, macd: 42.1, signal: 30.5, histogram: 11.6 }] },
          },
          hasMore: true, nextBefore: T, asOf: T, feed: 'live',
        }, {
          tags: ['analysis'],
          parameters: [SYMBOL, TF, q('indicators', 'Indicator specs', { type: 'string' }, 'ema:20,rsi:14'), q('before', 'ms', { type: 'integer' }), q('limit', 'max 2000', { type: 'integer', default: 500 })],
        }),
      },
      '/api/chart-state/{symbol}': {
        get: op('Chart state (the agent endpoint)', 'Everything the chart shows: plain-English headline and lines, visible-range stats, latest indicator values with explanations, support/resistance, story markers and drawings (including agent drawings). Pass the visible range with `from`/`to` (ms).', {
          symbol: 'BTC/USD', name: 'Bitcoin', assetClass: 'crypto', timeframe: '1m', feed: 'live',
          marketStatus: { open: true, nextOpen: null, nextClose: null, headline: 'Bitcoin trades around the clock.' },
          headline: SUMMARY.headline, plainEnglish: SUMMARY.plainEnglish, price: 97412.5,
          visible: { from: T - 99 * 60_000, to: T, candles: 100, open: 95400, high: 97500, low: 95320, close: 97412.5, changePct: 2.11, rangePct: 2.29, highAt: T - 60_000, lowAt: T - 90 * 60_000, avgActivityTicks: 38.2, totalVolume: null },
          summary: { change: SUMMARY.change, trend: SUMMARY.trend, momentum: SUMMARY.momentum, volatility: SUMMARY.volatility },
          indicators: { 'rsi:14': { value: 71.2, title: 'RSI (14)', meaning: 'Price has risen fast recently...', whatToWatch: 'Watch for RSI dropping back under 70...' } },
          keyLevels: SUMMARY.keyLevels, events: [EVENT], drawings: [DRAWING], disclaimer: SUMMARY.disclaimer, asOf: T,
        }, {
          tags: ['agents', 'analysis'],
          parameters: [SYMBOL, TF, q('from', 'Visible range start (ms)', { type: 'integer' }), q('to', 'Visible range end (ms)', { type: 'integer' }), q('indicators', 'Indicator specs', { type: 'string' }), q('verbose', 'Include visible candles', { type: 'boolean' })],
        }),
      },
      '/api/summary/{symbol}': {
        get: op('Summary', 'Deterministic, template-based summary (no LLM): headline, up to 3 plain-English lines and structured fields.', SUMMARY, { tags: ['analysis', 'agents'], parameters: [SYMBOL, TF] }),
      },
      '/api/events/{symbol}': {
        get: op('Story markers', 'Big moves, level breaks, EMA/MACD crosses, RSI extremes, activity spikes, 24h highs/lows.', {
          symbol: 'BTC/USD', timeframe: '1m', events: [EVENT], headline: 'Latest on Bitcoin: Dropped 1.6% in 10 minutes.', asOf: T, feed: 'live',
        }, { tags: ['analysis'], parameters: [SYMBOL, TF, q('limit', 'max 50', { type: 'integer', default: 20 })] }),
      },
      '/api/levels/{symbol}': {
        get: op('Support & resistance', 'Top 3 supports below and resistances above the price. strength is 0–1.', {
          symbol: 'BTC/USD', timeframe: '1m', support: [LEVEL], resistance: [{ ...LEVEL, price: 98100, kind: 'resistance' }],
          headline: 'Bitcoin: nearest floor $96,800.00, nearest ceiling $98,100.00.', asOf: T, feed: 'live',
        }, { tags: ['analysis'], parameters: [SYMBOL, TF] }),
      },
      '/api/explain/{symbol}': {
        get: op('Explain an indicator', 'Plain-English explanation of one indicator right now.', {
          symbol: 'BTC/USD', timeframe: '1m', indicator: 'rsi:14', title: 'RSI (14)', value: 72.4, valueText: '72 out of 100',
          meaning: 'Price has risen fast recently. Above 70 is often called overbought; it can mean a pause is coming, but strong trends can stay up here.',
          whatToWatch: 'Watch for RSI dropping back under 70: that often signals the push is fading.', headline: 'RSI (14): Price has risen fast recently...', asOf: T, feed: 'live',
        }, { tags: ['analysis'], parameters: [SYMBOL, TF, q('indicator', 'rsi | macd | bb | sma:50 | ema:20 | atr | activity | volume', { type: 'string', default: 'rsi' })] }),
      },
      '/api/glossary': {
        get: op('Glossary', 'Beginner glossary.', { terms: [{ term: 'Candle', definition: 'One bar on the chart...' }], asOf: T, feed: 'live' }, { tags: ['analysis'] }),
      },
      '/api/scenario': {
        post: op('Scenario Lab', '"If I put AED 1,000 into Bitcoin for 1 week…": Monte Carlo with bootstrap resampling of recent returns (zero drift). Returns percentiles, 100 dots, a cone for the chart and plain-English sentences. Money values are in `currency`.', {
          input: { symbol: 'BTC/USD', amount: 1000, currency: 'AED', horizon: '1w', stopLossPct: 10, paths: 2000 }, seed: 12345, asOf: T, basedOn: 'last 500 × 1h candles',
          headline: 'AED 1,000 in Bitcoin for 1 week: most likely AED 960 to AED 1,050.',
          position: { priceAtStart: 97412.5, quoteCurrency: 'USD', fxRate: 3.6725, units: 0.002795 },
          outcomes: { p5: 890, p10: 912, p25: 960, p50: 1003, p75: 1050, p90: 1098, p95: 1120, mean: 1004, probProfit: 0.51, probLoss: 0.49 },
          stopLoss: { hitProbability: 0.15 }, takeProfit: null,
          dots: [{ value: 901.2, outcome: 'loss' }, { value: 1012.4, outcome: 'gain' }],
          cone: [{ t: T, p5: 1000, p25: 1000, p50: 1000, p75: 1000, p95: 1000 }, { t: T + 3600_000 * 6, p5: 970, p25: 990, p50: 1000, p75: 1011, p95: 1030 }],
          plainEnglish: {
            typical: "Most likely you'd have between AED 960 and AED 1,050.", good: "1 in 10 chance you'd have more than AED 1,098.", bad: "1 in 10 chance you'd have less than AED 912.",
            rule: 'About 15 out of 100 times, your 10% safety rule would have kicked in.', howItWorks: "Based on how much Bitcoin's price has moved recently... not a prediction or advice.",
          },
          computeMs: 38.2, fxSource: 'twelvedata', feed: 'live',
        }, {
          tags: ['scenario'],
          ...body({ symbol: 'BTC/USD', amount: 1000, currency: 'AED', horizon: '1w', stopLossPct: 10 }, {
            type: 'object', required: ['symbol', 'amount', 'horizon'],
            properties: {
              symbol: { type: 'string' }, amount: { type: 'number' }, currency: { type: 'string', default: 'AED' },
              horizon: { type: 'string', enum: ['1h', '1d', '1w', '1m'] }, stopLossPct: { type: 'number' }, takeProfitPct: { type: 'number' },
              volatilityOverride: { type: 'number', description: 'Multiplier on recent volatility (1 = as is, 0 = no movement)' },
              paths: { type: 'integer', default: 2000 }, seed: { type: 'integer' },
            },
          }),
        }),
      },
      '/api/drawings/{symbol}': {
        get: op('List drawings', 'Drawings (people and agents) with live analysis.', { symbol: 'BTC/USD', drawings: [DRAWING], headline: '1 drawing on Bitcoin (1 by agents).', asOf: T, feed: 'live' }, { tags: ['drawings', 'agents'], parameters: [SYMBOL] }),
      },
      '/api/drawings': {
        post: op('Create a drawing', 'Adds a drawing that appears live on every chart watching the symbol (within ~100 ms). Agents: set author.type="agent" (shown with a 🤖 badge). 1 point for level/note/arrow, 2 for trendline/zone/measure. Agents may create 20 per minute.', {
          drawing: DRAWING, headline: 'Price is 0.6% above this level; it held twice.', asOf: T, feed: 'live',
        }, {
          tags: ['drawings', 'agents'], created: true,
          ...body({ symbol: 'BTC/USD', kind: 'level', points: [{ t: T, p: 96800 }], text: 'Floor', author: { type: 'agent', name: 'research-bot' }, alert: { enabled: true, direction: 'below' } }),
        }),
      },
      '/api/drawings/{id}': {
        patch: op('Update a drawing', 'Update points, text, color or alert.', { drawing: DRAWING, headline: 'Price is 0.6% above this level; it held twice.', asOf: T, feed: 'live' }, {
          tags: ['drawings'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], ...body({ text: 'Strong floor', alert: { enabled: true, direction: 'cross' } }),
        }),
        delete: op('Delete a drawing', 'Removes it from every chart.', { deleted: 'd_3f9a1c2b4d5e6f70', headline: 'Deleted level d_3f9a1c2b4d5e6f70.', asOf: T, feed: 'live' }, {
          tags: ['drawings'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        }),
      },
      '/api/drawings/snap': {
        post: op('Snap a point', 'Moves a point to the nearest candle high/low within 0.3%.', { t: T, p: 97420.5, snapped: true, to: 'high', headline: 'Snapped to the candle high at $97,420.50.', asOf: T, feed: 'live' }, {
          tags: ['drawings'], ...body({ symbol: 'BTC/USD', tf: '1m', t: T, p: 97418 }),
        }),
      },
      '/api/measure': {
        post: op('Measure', 'Change between two points.', { symbol: 'BTC/USD', timeframe: '1m', summary: '+4.2% in 3 hours (180 candles).', changeAbs: 3920, changePct: 4.2, bars: 180, durationMs: 10_800_000, headline: '+4.2% in 3 hours (180 candles).', asOf: T, feed: 'live' }, {
          tags: ['drawings'], ...body({ symbol: 'BTC/USD', tf: '1m', from: { t: T - 10_800_000, p: 93500 }, to: { t: T, p: 97420 } }),
        }),
      },
      '/api/alerts': {
        get: op('List alerts', 'All alerts (active and fired).', { alerts: [{ id: 'a_1', symbol: 'BTC/USD', kind: 'price', op: 'below', price: 95000, description: 'Bitcoin drops below $95,000.00', createdAt: T, active: true }], headline: '1 active alert, 0 already fired.', asOf: T, feed: 'live' }, {
          tags: ['alerts'], parameters: [q('symbol', 'Filter by symbol', { type: 'string' })],
        }),
        post: op('Create an alert', 'Natural language ("tell me if bitcoin drops below 95k", "RSI over 70 on BTC") or structured ({symbol, op, price} / {symbol, indicator:"rsi", op, threshold}). Fires once, then disarms; delivered as `alert:triggered` on /ws and `alert` on /api/stream.', {
          alert: { id: 'a_1', symbol: 'BTC/USD', kind: 'price', op: 'below', price: 95000, description: 'Bitcoin drops below $95,000.00', createdAt: T, active: true },
          headline: "OK, I'll tell you when Bitcoin drops below $95,000.00.", asOf: T, feed: 'live',
        }, { tags: ['alerts', 'agents'], created: true, ...body({ text: 'tell me if bitcoin drops below 95k' }) }),
        delete: op('Delete an alert', 'Pass ?id=… (or use DELETE /api/alerts/{id}).', { deleted: 'a_1', headline: 'Alert a_1 deleted.', asOf: T, feed: 'live' }, {
          tags: ['alerts'], parameters: [q('id', 'Alert id', { type: 'string' })],
        }),
      },
      '/api/alerts/{id}': {
        delete: op('Delete an alert', 'Deletes one alert.', { deleted: 'a_1', headline: 'Alert a_1 deleted.', asOf: T, feed: 'live' }, {
          tags: ['alerts'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        }),
      },
      '/api/practice/stories': {
        get: op('Story-mode moments', 'Famous crypto moments to replay.', { stories: [{ id: 'btc-ftx', symbol: 'BTC/USD', timeframe: '1h', title: 'The FTX collapse', start: '2022-11-06T00:00:00Z', end: '2022-11-12T00:00:00Z', caption: '...' }], asOf: T, feed: 'history' }, { tags: ['practice'] }),
      },
      '/api/practice/start': {
        post: op('Start practice', 'Starts a replay from a random past moment or a story. Returns only the past (context); the future is revealed step by step, so the game is cheat-proof.', {
          sessionId: 'p_9c1b2a3d4e5f6a7b', symbol: 'BTC/USD', timeframe: '1m', mode: 'random', context: [CANDLE], totalSteps: 812, headline: 'Practice on Bitcoin (1m): what happens next? Guess up or down.', asOf: T, feed: 'history',
        }, { tags: ['practice'], created: true, ...body({ symbol: 'BTC/USD', timeframe: '1m', mode: 'random' }) }),
      },
      '/api/practice/{id}/step': {
        post: op('Reveal next candles', 'Reveals the next n candles.', { sessionId: 'p_9c1b2a3d4e5f6a7b', candles: [CANDLE], cursor: 1, remaining: 811, done: false, asOf: T, feed: 'history' }, {
          tags: ['practice'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], ...body({ n: 1 }),
        }),
      },
      '/api/practice/{id}/guess': {
        post: op('Guess up or down', 'Reveals the next horizonBars candles and scores the guess (correct if the close after horizonBars moved that way).', {
          sessionId: 'p_9c1b2a3d4e5f6a7b', correct: true, direction: 'up', changePct: 0.42, points: 10, score: 10, streak: 1, bestStreak: 1, accuracy: 1,
          revealed: [CANDLE], events: [], cursor: 11, remaining: 801, done: false,
          explanation: 'Bitcoin rose 0.4% over the next 10 candles, so your "up" guess was right. No big events along the way, just a steady drift.',
          headline: 'Bitcoin rose 0.4% over the next 10 candles, so your "up" guess was right.', asOf: T, feed: 'history',
        }, { tags: ['practice'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], ...body({ direction: 'up', horizonBars: 10 }) }),
      },
      '/api/stream': {
        get: {
          summary: 'Live stream for agents (SSE)',
          description:
            'Server-Sent Events. First a `snapshot` event per symbol, then live `candle` (closed candles + 1 live update/s), `summary`, `levels`, `event`, `drawing`, `alert`, `status`. ' +
            'Keep-alive comments every 15 s. Resume events (not candles) with the Last-Event-ID header.',
          tags: ['agents'],
          parameters: [
            q('symbols', 'Comma-separated symbols (max 10)', { type: 'string' }, 'BTC/USD,ETH/USD'),
            TF,
            q('include', 'Any of candles,summary,events,drawings,alerts', { type: 'string' }, 'candles,summary,events,drawings,alerts'),
          ],
          responses: {
            '200': {
              description: 'text/event-stream',
              content: { 'text/event-stream': { example: 'event: snapshot\ndata: {"symbol":"BTC/USD","tf":"1m",...}\n\nid: 17\nevent: drawing\ndata: {"action":"upsert","symbol":"BTC/USD","drawing":{...}}\n\n' } },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Error: {
          type: 'object',
          properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, hint: { type: 'string' } }, required: ['code', 'message'] } },
        },
        Candle: {
          type: 'object',
          properties: {
            t: { type: 'integer', description: 'Open time, ms UTC' }, o: { type: 'number' }, h: { type: 'number' }, l: { type: 'number' }, c: { type: 'number' },
            v: { type: ['number', 'null'], description: 'Volume if known' }, n: { type: 'integer', description: 'Tick count (activity)' }, closed: { type: 'boolean' },
          },
        },
      },
    },
    'x-websocket': {
      url: '/ws',
      clientMessages: ['subscribe {symbol, tf, indicators}', 'unsubscribe {symbol, tf}', 'scenario:watch {params}', 'scenario:unwatch', 'drawing:upsert {drawing}', 'drawing:delete {id}', 'practice:play {sessionId, speed}', 'practice:pause {sessionId}', 'ping {clientTs}'],
      serverMessages: ['snapshot', 'tick {price, ts, receivedAt, sentAt}', 'candle', 'candle:close', 'summary', 'event', 'levels', 'drawing:upsert', 'drawing:delete', 'alert:triggered', 'scenario', 'practice:candle', 'status', 'pong {clientTs, serverTs}', 'error'],
    },
    'x-mcp': { url: '/mcp', transport: 'streamable-http' },
  };
}
