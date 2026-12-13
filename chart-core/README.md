# chart-core

A charting engine written from scratch: no chart library, no framework, **no runtime dependencies**. One file for script tags: 52 kB minified, 18 kB gzipped. Design notes: [DECISIONS.md](DECISIONS.md).

## Use it

```js
import { createChart, INTERVALS } from 'chart-core';

const chart = createChart(document.getElementById('chart'), { intervalMs: INTERVALS['1m'] });
chart.setHistory(bars);                                   // [{ t, o, h, l, c, v? }]
socket.onmessage = (e) => chart.update(JSON.parse(e.data));
chart.destroy();                                          // removes every listener, timer and frame
```

No bundler: `<script src="dist/chart-core.min.js"></script>`, then `ChartCore.createChart(...)`.

Main API: `setHistory`, `update`, `merge`, `applyOptions`, `fitContent`, `scrollToLive`, `on('crosshair' | 'viewchange' | 'liveedge' | 'gap')`, `getStats`, `destroy`. Overlays: `LevelsOverlay`, `ScenarioOverlay`, `GapOverlay`, `MovingAverageOverlay`.

## Live data handling

Every `update()` returns what happened: `appended`, `updated`, `inserted` (late bar), `duplicate`, `stale` (older values, by `seq` or a high/low/volume rule), `misaligned`, `rejected` (invalid) or `buffered` (during `beginResync()` / `endResync(backfill)` after a reconnect). Gaps are detected and shown; `merge()` fills them.

## Commands

```bash
npm test            # vitest
npm run typecheck   # includes a core-only check without the DOM
npm run build       # dist/ + script-tag bundle
```

Live demo: the standalone dev page (`../dev-site`, see the main README for its link) or `/dev` in the app.
