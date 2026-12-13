# Openbell: backend

Fastify + TypeScript. Turns a Twelve Data tick stream into live candles for every timeframe, with indicators, support/resistance, plain-English summaries, Scenario Lab and shared drawings. Served over REST, WebSocket, SSE and MCP.

## Run

```bash
npm install
cp .env.example .env    # TWELVEDATA_API_KEY is required (live data only)
npm run dev             # http://localhost:8080/docs
npm test                # offline, uses test/fixtures
```

## Key env vars

| Var | Meaning |
|---|---|
| `TWELVEDATA_API_KEY` | **Required** |
| `PORT` / `HOST` | Default `8080` / `127.0.0.1` (Docker sets `0.0.0.0`) |
| `ALLOWED_ORIGINS` | Frontend origin in production |
| `TRUST_PROXY` | `1` behind Render |
| `PUBLIC_BASE_URL` | This API's public URL |

Others (rate limits, warm symbols, currency) are in `.env.example`.

## Main endpoints

Full list at `/docs` and `/openapi.json`.

- `GET /api/chart-state/:symbol`: everything the chart shows (the agent endpoint)
- `GET /api/candles/:symbol?tf=&before=&limit=` · `GET /api/quote/:symbol`
- `POST /api/scenario` · `/api/alerts` · `/api/drawings`
- `GET /ws` (browser) · `GET /api/stream` (SSE) · `POST /mcp`

## Deploy

Needs an **always-on** host (holds a live WebSocket). Render: New → Web Service, root `backend`, runtime Docker, health check `/api/health`, an instance type that does not sleep. Set `TWELVEDATA_API_KEY`, `TRUST_PROXY=1`, `ALLOWED_ORIGINS` and `PUBLIC_BASE_URL`.

New data source: implement `FeedAdapter` in `src/feed/`, register it in `src/feed/index.ts`, add it to `FEED` in `src/config.ts`.
