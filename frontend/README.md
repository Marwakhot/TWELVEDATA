# Openbell: frontend

Vite + React 18 + TypeScript + Zustand. Charts come from [`../chart-core`](../chart-core/README.md) (built automatically before dev/build).

- **Simple / Pro modes**: area chart with plain-English summary, or candles with drawing tools and indicators.
- **Practice**: replay past moments, guess up or down.
- **Scenario Lab**: "what if I invest" cones, asked in a sentence.
- **/agents**: live `chart-state` JSON, curl snippets and MCP config.
- **/dev**: chart-core on a simulated feed (also deployed standalone from `../dev-site`).

## Run

Needs Node 20+ and the backend running. Copy `.env.example` to `.env`:

```
VITE_API_URL=http://localhost:8080
VITE_WS_URL=ws://localhost:8080/ws
```

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # into dist/
```

## Deploy (Vercel)

Root directory `frontend`, turn on **Include files outside the root directory** (needs `../chart-core`), set the `VITE_*` vars (they are baked in at build time). Set the backend's `ALLOWED_ORIGINS` to this site's URL.

After changing backend analysis code, run `npm run sync-shared`.
