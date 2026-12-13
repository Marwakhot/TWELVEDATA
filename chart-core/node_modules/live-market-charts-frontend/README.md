# Plainchart: frontend

Live market charts for people and agents. Vite + React 18 + TypeScript (strict) + chart-core (our own canvas chart engine in `../chart-core`, no chart library) + Zustand.

- **Simple mode** (default): area chart, a plain-English summary bar, story markers, floors and ceilings, the Scenario Lab cone.
- **Pro mode**: candlesticks, a drawing toolbar (trend line, level, zone, measure, note), indicators (SMA, EMA, Bollinger, RSI, MACD, Volume/Activity) in their own panes.
- **Practice**: replay a random past moment or a famous one, guess up or down, and build a score and a streak.
- **/agents**: live `chart-state` JSON next to a mini chart, curl snippets, a "make an agent draw" demo, and the MCP config.

## Requirements

- Node 20+
- The backend in `../backend` running (see its README) with a Twelve Data key. There is no offline/replay mode: the app shows live data only.
- The `../chart-core` folder next to this one. It is a local package (`"chart-core": "file:../chart-core"`) that is built before every dev/build run.

## Configure

Copy `.env.example` to `.env` and point it at the backend:

```
VITE_API_URL=http://localhost:8080
VITE_WS_URL=ws://localhost:8080/ws
VITE_DEFAULT_SYMBOL=BTC/USD
VITE_DEFAULT_CURRENCY=AED
```

These values are **baked in at build time**, so set the backend URL **before** you run `npm run build`.
If `VITE_WS_URL` is empty, it is derived from `VITE_API_URL` (`http→ws`, `https→wss`, plus `/ws`).

## Run

```bash
npm install
npm run dev          # http://localhost:5173
```

## Build

```bash
npm run build        # type-check + production build into dist/
npm run preview      # serve dist/ locally
```

## Deploy

The build is a static site in `dist/`. It needs SPA fallback so `/agents` loads `index.html`:

- **Vercel**: import the repo with root directory `frontend` and turn on **"Include files outside the root directory in the Build Step"** (the build needs `../chart-core`). `vercel.json` already rewrites every path to `index.html`. Set the `VITE_*` env vars in the project settings.
- **Netlify**: base directory `frontend`, build command `npm run build`, publish directory `dist`. Netlify clones the whole repo, so `../chart-core` is there. `public/_redirects` already handles the fallback. Set the `VITE_*` env vars.
- **Served by the backend**: copy `dist/` into a static folder served by the backend, with any unknown path returning `index.html`.

The backend must allow the frontend's origin: set `ALLOWED_ORIGINS` to it in production (the default `*` is for local development).

## Shared analysis code

`src/shared/` holds copies of the backend's pure analysis files (indicators, explain, format, time, assets, levels, drawings, types), so the numbers on screen match the API exactly. After changing the backend's analysis code, run:

```bash
npm run sync-shared
```

## Keyboard

`⌘/Ctrl+K` command bar · `1–6` timeframes · `T L Z M N` drawing tools (Pro) · `Del` delete selected drawing · `Esc` cancel/close · `Space` play/pause practice · `→` step practice · `P` Simple/Pro · `F` focus mode · `?` help.

## How it stays fast

- One WebSocket for the whole app with backoff reconnect (0.5 s → 8 s), ref-counted subscriptions, and a resubscribe on reconnect.
- Live candles never go through React state. They are written straight to the chart series in one `requestAnimationFrame` batch (the latest bar per time wins). The price ticker updates at most 10 times a second, the watchlist twice a second.
- The chart keeps at most 50,000 bars (`maxBars`). Older bars are trimmed only while you are at the live edge, and the app's own candle copy is trimmed to match (`chart.getDataRange()`).
- Server candles (`candle`, `candle:close`) are treated as authoritative and always replace the live bar. Ticks are only used to paint the current bar in between.
- The sidebar's **Feed health** tab shows the chart's live counters (updated, duplicates, stale, misaligned, buffer drops, trimmed bars) in plain English.
- Indicators are computed locally with the backend's own incremental states: closed bars are pushed, the live bar is peeked.
- Scrolling left loads 500 more candles when you get within 50 bars of the oldest one, and keeps the view steady.
- The `/agents` page and the command bar are code-split.

Charts are drawn by `chart-core` (`../chart-core`), built for this project. React is only the host app here; chart-core itself has no framework, and its demo is the **Dev** tab (`/dev`, "just for dev purposes"): simulated feed with feed-test buttons, browser checks with a leak counter, and renderer scenes. `npm run dev` / `npm run build` build it first.
