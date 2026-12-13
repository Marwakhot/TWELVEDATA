# Openbell

Live market charts that explain themselves, in plain English for people and JSON for agents. Charts are drawn by **chart-core**, our own zero-dependency canvas engine.

## Live sites

| What | Link |
|---|---|
| App (frontend) | https://frontend-smoky-beta-84.vercel.app/ |
| chart-core dev page (library only, no backend) | https://twelvedata-dev-site.vercel.app/ |
| API | https://twelvedata-lkib.onrender.com/ |
| API docs | https://twelvedata-lkib.onrender.com//docs |

## Repo

| Folder | What | Deploys to |
|---|---|---|
| [`frontend/`](frontend/README.md) | Vite + React app: charts, Practice, Scenario Lab, Agents | Vercel (root `frontend`) |
| [`backend/`](backend/README.md) | Fastify API: live candles, indicators, scenarios, WebSocket/SSE/MCP | Render (always-on) |
| [`chart-core/`](chart-core/README.md) | The chart engine, no runtime dependencies | npm-style local package |
| `dev-site/` | Static page proving chart-core runs alone: one `<script>` tag, simulated feed | Vercel (root `dev-site`, preset Other, no build) |

## Run locally

```bash
cd backend && npm install && cp .env.example .env   # add TWELVEDATA_API_KEY
npm run dev                                          # http://localhost:8080
cd ../frontend && npm install && npm run dev         # http://localhost:5173
npx serve dev-site                                   # dev page, no backend needed
```
