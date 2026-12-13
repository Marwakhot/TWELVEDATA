# chart-core

A small charting engine written from scratch: no chart libraries, no framework, no runtime dependencies.
Dev-only tools: TypeScript, vitest (tests) and esbuild (the script-tag bundle).

Why it is built this way (research, decisions, what was tried and dropped): [DECISIONS.md](DECISIONS.md).

## Use it

```js
import { createChart, INTERVALS } from 'chart-core';

const chart = createChart(document.getElementById('chart'), { intervalMs: INTERVALS['1m'] });
chart.setHistory(bars);                       // [{ t, o, h, l, c, v? }]  t = open time, ms UTC
socket.onmessage = (e) => chart.update(JSON.parse(e.data));
chart.on('crosshair', (e) => { /* e.bar, e.price, e.time, or null */ });
chart.destroy();                              // removes canvas, listeners, observer, timers, frames
```

Without a bundler, use the script-tag build (global `ChartCore`). It is 50.6 kB minified, 17.5 kB gzipped:

```html
<script src="dist/chart-core.min.js"></script>
<script>
  const chart = ChartCore.createChart(document.getElementById('chart'), { intervalMs: ChartCore.INTERVALS['1h'] });
</script>
```

`dist/chart-core.iife.js` is the readable version. ES module: `dist/index.js`. The app's Dev tab runs its browser checks on the minified bundle loaded with a plain `<script>` tag.

| Method | What it does |
|---|---|
| `setHistory(bars, { intervalMs? })` | Replace all bars; pass `intervalMs` to switch timeframe in the same call |
| `update(bar, { seq?, authoritative? })` | One live bar → `'appended' \| 'updated' \| 'inserted' \| 'duplicate' \| 'stale' \| 'misaligned' \| 'rejected' \| 'buffered'`. `authoritative: true` marks the server's official candle: it always replaces the bar, even if it looks "older" |
| `merge(bars)` | Many bars (backfill after reconnect) → counts per outcome |
| `applyOptions({ style, theme, pricePrecision, timeZone, rightOffsetBars, crosshair, legend })` | Change settings live |
| `resize(w, h)` | Manual size (default is automatic via ResizeObserver; `autoSize: false` to opt out) |
| `fitContent()` · `scrollToLive()` · `resetView()` | Move the view |
| `isAtLiveEdge()` · `getVisibleRange()` · `getViewState()` · `setViewState(s)` | Read / restore the view |
| `on('crosshair' \| 'viewchange' \| 'liveedge', cb)` | Events; returns an unsubscribe function |
| `getDataRange()` | `{ from, to }` of the bars held (after trimming), or `null` |
| `getStats()` | Counters for every outcome, plus `dropped`, `trimmed` and frames drawn |
| `destroy()` · `isDestroyed()` | Clean up; every later call is a safe no-op |

### Live data rules (`src/core/live/LiveSync.ts`)

| Situation | What the chart does | Result |
|---|---|---|
| Same bar, identical values | ignore | `duplicate` |
| Same bar, newer values | replace | `updated` |
| Same bar, **older** values arriving late | ignore. With `seq`: per-bar sequence number. Without: a lower high, higher low or smaller volume proves it is older | `stale` |
| New bar after the last one | add; if intervals were skipped, emit `gap` | `appended` |
| Missing bar arriving late | insert in place | `inserted` |
| Same bar, older values, but `authoritative: true` | replace (the server's candle wins) | `updated` |
| Bar not on the chart's bar grid (e.g. sent for another timeframe) | ignore | `misaligned` |
| Invalid (NaN, high < low, missing fields) | ignore | `rejected` |
| Reconnect | `beginResync()` holds live updates (up to 5,000; extra ones are counted as `dropped`) → `endResync(backfill)` merges the server's bars, then replays held ones under the rules above | `buffered` |
| Too many bars | keep the newest `maxBars` (default 50,000); trim only at the live edge, never bars on screen | counted as `trimmed` |
| Gap | stays visible as an empty, hatched slot; `merge(bars)` fills it | — |

`chart.getStats()` counts every outcome plus frames drawn.

**Bar grid.** Bars sit on a grid that starts at the first real bar: a stock's hourly bars at 09:30, weekly bars on Monday.
`setHistory` lines the grid up with the data, so crosshair, labels and gaps match the real candles.
A volume of `null`/missing in a live update keeps the volume already known for that bar.

**Known limit.** Timeframes of a day or more use fixed 24 h steps in UTC. Across a daylight-saving change, a local-time
daily series can be off by one hour in labels and gap detection.

### Features (overlays)

```js
import { LevelsOverlay, ScenarioOverlay, GapOverlay, MovingAverageOverlay } from 'chart-core';
const levels = new LevelsOverlay();
chart.addOverlay(levels);                                            // floors & ceilings, auto-detected
chart.addOverlay(new ScenarioOverlay({ horizonBars: 30, levels }));  // cone + "% touch" per level
chart.addOverlay(new GapOverlay());                                  // hatches missing data
chart.addOverlay(new MovingAverageOverlay({ period: 20 }));
```

An overlay is a plain object `{ id, layer?, draw(view), drawLabels?(view), rightBarsNeeded?() }`.
It reads bars and draws; it can't change data. A crashing overlay is reported once and skipped.

Interaction: mouse drag = pan (with momentum), wheel = zoom at cursor, shift/horizontal wheel = pan,
double-click = reset. Touch: drag = pan, pinch = zoom, tap = crosshair on/off, long-press + drag = move crosshair.
Keyboard (chart focused): arrows, `+`/`-`, Home (fit), End (live), Esc.

## Layout

```
src/core/            platform-free (type-checked WITHOUT the DOM: `npm run typecheck`)
  types.ts           Bar, Range, PriceExtent, Rect, UpsertResult
  data/              validate.ts (reject, never "repair") · CandleStore.ts (sorted, de-duplicated)
  scale/             TimeScale (time <-> x, pan/zoom) · PriceScale (price <-> y) · price/time ticks
  frame.ts           layout + autoscale per frame; text measurement is injected
  ChartModel.ts      all chart state + rules: live following, timeframe switch, scroll limits, crosshair
  gestures.ts        wheel mapping, pinch math, velocity, momentum
src/render/          CanvasRenderer.ts (DPR-aware, visible bars only) · theme.ts
src/web/             input.ts (pointer/wheel/keys) · watch.ts (resize, pixel ratio) · createChart.ts (public API, on-demand rendering)
```

## Commands

```bash
npm test            # unit tests (vitest)
npm run typecheck   # full check + core-without-DOM check
```

The interactive demo lives in the app's **Dev** tab (`../frontend`, route `/dev`, "just for dev purposes"):
simulated live feed with the feed-test buttons, stats and event log; real-browser input tests and the
`destroy()` leak check (in a sandbox frame, library loaded with a plain `<script>` tag); static renderer
scenes built from the low-level pieces; and the smallest integration snippet.
Code: `../frontend/src/pages/DevPage.tsx` and `../frontend/src/pages/dev/`.
