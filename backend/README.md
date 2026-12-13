# Live Market Charts: backend

**Every chart explains itself, in plain English for people and in JSON for agents.**

Fastify + TypeScript service that turns a Twelve Data tick stream into live candles for every timeframe. It computes indicators, support/resistance, story markers and plain-English summaries as data arrives. It also runs Scenario Lab (Monte Carlo "what if I invest") and keeps a shared drawing layer that people and agents both draw on. Everything is available over REST, WebSocket, SSE and MCP.

## Quick start

```bash
cd backend
npm install
cp .env.example .env          # add TWELVEDATA_API_KEY for live data

# Live crypto feed
FEED=twelvedata TWELVEDATA_API_KEY=xxx npm run dev
```

Open http://localhost:8080/docs. Try:

```bash
curl "localhost:8080/api/chart-state/BTC-USD?tf=1m"
curl "localhost:8080/api/candles/BTC-USD?tf=5m&limit=500"
curl -X POST localhost:8080/api/scenario -H 'content-type: application/json' \
  -d '{"symbol":"BTC/USD","amount":1000,"currency":"AED","horizon":"1w","stopLossPct":10}'
curl -N "localhost:8080/api/stream?symbols=BTC/USD&include=summary,events,drawings"
```

Build and run in production mode with `npm run build && npm start`. Run the tests with `npm test`. They work offline, using test-only fixture data in `test/fixtures` (never used by the app).

## Environment variables

| Var | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | HTTP port |
| `HOST` | `127.0.0.1` | Interface to listen on. `0.0.0.0` makes it reachable from other machines (the Dockerfile sets this) |
| `TWELVEDATA_API_KEY` | (empty) | **Required.** The app only shows live data; it will not start without a key |
| `TWELVEDATA_WS_URL` | `wss://ws.twelvedata.com/v1/quotes/price` | Upstream WebSocket |
| `TWELVEDATA_REST_URL` | `https://api.twelvedata.com` | Upstream REST |
| `FEED` | `twelvedata` | `twelvedata` (the only live adapter; add more in `src/feed`) |
| `WARM_SYMBOLS` | `BTC/USD,ETH/USD,SOL/USD` | Always subscribed and seeded, so the first page load is instant |
| `REST_RATE_PER_MIN` | 8 | Token bucket for REST calls. Set it just under your plan's limit: `GET https://api.twelvedata.com/api_usage` shows `plan_limit` |
| `RECORD_TICKS` | false | Append live ticks to `data/ticks-YYYYMMDD.jsonl` (replayable) |
| `ALLOWED_ORIGINS` | `*` | CORS origins (comma-separated). **Set it to your frontend's origin in production**; the server logs a warning when it is `*` with `NODE_ENV=production` |
| `TRUST_PROXY` | (empty = none) | Proxies trusted for the client IP (`X-Forwarded-For`). Behind one load balancer (Railway, Render, Fly) use `1`. Also accepts `true` or comma-separated proxy IPs/CIDRs. Left empty, clients can't fake their IP to dodge rate limits |
| `PUBLIC_BASE_URL` | (empty) | Public URL of this API, used for links in `/docs`, `/llms.txt`, `/openapi.json`. Empty = the request's own host |
| `ADMIN_TOKEN` | (empty) | Reserved for admin routes (none at the moment) |
| `DEFAULT_CURRENCY` | AED | Scenario Lab currency |
| `API_RATE_PER_MIN` | 120 | Per-IP HTTP rate limit |
| `SCENARIO_RATE_PER_MIN` | 20 | Per-IP limit for `POST /api/scenario` (Monte Carlo is CPU-heavy) |
| `LOG_LEVEL` | info | pino level |

## Endpoints

Every JSON response includes `asOf` (ms) and `feed` (`live` | `closed` | `connecting` | `disconnected` | `rejected`; practice routes say `history`). Errors look like `{ "error": { "code", "message", "hint" } }`. Symbols in URLs can use a dash (`BTC-USD`) or an encoded slash (`BTC%2FUSD`).

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Uptime, feed status, symbols with last-tick age, rate limiter |
| GET | `/api/markets` | Asset classes + popular symbols + open/closed |
| GET | `/api/symbols/search?q=` | Search by ticker or name ("bitcoin", "apple", "gold") |
| GET | `/api/market-status?symbol=` | Open/closed, next open/close |
| GET | `/api/quote/:symbol` | Price, 1h/24h change, day high/low |
| GET | `/api/candles/:symbol?tf=&before=&limit=` | Candle pages for zoom & scroll (`hasMore`, `nextBefore`) |
| GET | `/api/indicators/:symbol?tf=&indicators=` | Indicator series (`sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9`) |
| GET | `/api/chart-state/:symbol?tf=&from=&to=` | **Agent endpoint**: everything the chart shows |
| GET | `/api/summary/:symbol` · `/api/events/:symbol` · `/api/levels/:symbol` · `/api/explain/:symbol?indicator=` | Analysis |
| GET | `/api/glossary` | Beginner glossary |
| POST | `/api/scenario` | Scenario Lab |
| GET/POST/PATCH/DELETE | `/api/drawings…` | Shared drawings (+ `POST /api/drawings/snap`, `POST /api/measure`) |
| GET/POST/DELETE | `/api/alerts` | Alerts, including natural language: `{"text":"tell me if bitcoin drops below 95k"}` |
| POST | `/api/practice/start`, `/:id/step`, `/:id/guess`; GET `/api/practice/stories` | Practice mode |
| GET | `/api/stream` | SSE for agents |
| GET | `/ws` | Browser WebSocket (see `x-websocket` in the OpenAPI spec) |
| POST | `/mcp` | MCP server (streamable HTTP, stateless) |
| GET | `/openapi.json` · `/llms.txt` · `/docs` | Docs |

## Who owns what

- **Drawings** are shared: everyone looking at a symbol sees them. Only the caller that made a drawing can change or delete it (others get `403 not_owner`).
- **Alerts** are private to whoever made them.
- **Who a caller is:** a browser's random id (the `x-client-id` header, or `?clientId=` on `/ws`). Callers without one (curl, agents, MCP) are identified by their IP address. That is why `TRUST_PROXY` must be right in production.
- **Limits:** 30 new drawings per minute per caller, plus 20 per agent name. At most 50 drawings per caller per symbol (200 per symbol in total). At most 50 alerts per caller. At most 30 chart subscriptions per WebSocket.
- **Symbols are checked** before anything subscribes to live data or spends provider credits for them: alerts, `/ws` subscriptions, SSE, practice and scenarios. Unknown symbols get `404 unknown_symbol`. Alerts on a symbol the provider later rejects are stopped, and the reason is shown in `stoppedReason`.
- **Alerts that are already true** are refused with `409 already_true` and the current value. For example, "drops below 95k" while the price is at 48k. Use "crosses" to hear about the next crossing.

## Deploy

The server holds a long-lived upstream WebSocket, so it needs an **always-on** host, not serverless.

On every host, also set `TRUST_PROXY=1`, `ALLOWED_ORIGINS=<your frontend origin>` and `PUBLIC_BASE_URL=<this API's public URL>`. The Dockerfile already sets `HOST=0.0.0.0`.

**Railway:** New Project → Deploy from repo → set the root directory to `backend`. Railway detects the `Dockerfile`. Add `TWELVEDATA_API_KEY` and any other variables. Railway injects `PORT`.

**Render:** New → Web Service → root `backend`, runtime Docker. Add the env vars and set the health check path to `/api/health`. Use an instance type that doesn't sleep.

**Fly.io:** run `fly launch` inside `backend` (it uses the Dockerfile), then `fly secrets set TWELVEDATA_API_KEY=...`. Set `min_machines_running = 1` so the WebSocket stays up.

## Adding a new feed adapter

When the organisers' event feed differs from Twelve Data:

There is no offline or replay mode: the app only shows live data (`src/feed/ReplayFeed.ts` is kept commented out, for reference). The tests run offline on fixtures in `test/fixtures`.

1. Create `src/feed/MyFeed.ts` implementing `FeedAdapter` (`src/feed/FeedAdapter.ts`). Emit `Tick`s with price > 0, `ts` in ms, `receivedAt = Date.now()` and `source: 'live'`.
2. Register it in `createLiveAdapter()` in `src/feed/index.ts`.
3. Add the value to the `FEED` enum in `src/config.ts`, then set `FEED=<value>`.

Candles, indicators, alerts, the WebSocket, SSE and MCP all work on `Tick`s, so nothing else changes.

## Architecture

```
FeedAdapter (Twelve Data WS) → FeedManager (ref counts, warm symbols, honest per-symbol status: no simulated fallback)
   → CandleEngine (ticks → candles × 8 timeframes on the history's bar grid, e.g. 09:30 stock sessions; ring buffers, late ticks, no invented candles, cached incremental indicators)
   → AlertStore (every tick) → Bus → ClientHub (WS, 50 ms coalescing) / SseHub (agents)
HistoryService (REST pages + LRU + rate limiter, merged with live buffers) seeds the engine.
InsightService wraps src/analysis (pure, shareable with the frontend): indicators, levels, events, summary, drawings, scenario.
```

`src/analysis/` has no Node imports. The frontend can import `src/analysis/index.ts` so the numbers on screen match the API exactly.
