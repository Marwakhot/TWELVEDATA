# chart-core: design decisions

This doc records what we built, what we researched, what we picked, and what we tried and dropped,
with the reason for each.

**In one paragraph:** `chart-core` is a candlestick/line/area chart engine written from scratch in
TypeScript. It has no runtime dependencies and no framework. It draws on a `<canvas>`, takes
history plus live WebSocket-style updates, and handles reconnects, duplicates, out-of-order
updates and missing bars by explicit rules. It supports pan, zoom, crosshair and timeframe
switching with mouse, touch, pen and keyboard. `destroy()` leaves nothing behind, and a browser
test checks that. The app in `../frontend` now uses it in place of TradingView Lightweight Charts.
The library's demo is the app's **Dev** tab (`/dev`, marked "just for dev purposes"). The React app is
just one host that embeds it; the demo's feed logic (`frontend/src/pages/dev/devLab.ts`) is plain
TypeScript with no React in it.

| | |
|---|---|
| Source | about 3,600 lines of TypeScript: core 1,680 · render 610 · overlays 410 · web 850 |
| Built output | ES modules (`dist/index.js`, `tsc`), plus a script-tag bundle: `dist/chart-core.min.js` is 52.0 KB minified, 17.9 KB gzipped |
| Runtime dependencies | none |
| Build | `tsc` for the modules, then one esbuild command for the script-tag file (no config, no plugins). Vite is used only by the React app. |
| Tests | 135 unit tests (vitest) and in-browser checks (Dev tab → Browser checks), including a 50× create/destroy leak check |

How to check it yourself:

```
cd chart-core
npm install
npm test            # unit tests
npm run typecheck   # full check + a second check of src/core with no DOM types at all
cd ../frontend && npm run dev   # then open /dev: feed tests, browser checks (leak + interaction), renderer scenes
```

---

## 1. Research: what we looked at, what we took, what we avoided

These notes come from reading each library's public docs and examples, and from using
Lightweight Charts in this app before the switch. They describe design choices, not benchmarks.

| Library | What we took | What we avoided, and why |
|---|---|---|
| **TradingView Lightweight Charts** (what the app used before) | The overall look (price axis on the right, last-price tag, crosshair labels on the axes); a right offset of empty bars before "now"; plug-ins that draw into the chart's own canvas. | **A bar-index time axis.** Bars are placed by their position in the array, so a missing hour takes no space and the chart looks complete when it isn't. **`update()` only touches the last bar:** an update older than the last bar is an error, so the app had to guard every late update itself. It is also a banned dependency for this brief. |
| **uPlot** | Stay small, draw only when something changed, don't animate data. | Its data API is column arrays you replace as a whole. That's great for fixed datasets, but awkward for "one bar changed, keep everything else". |
| **Chart.js** | Nothing specific. | It's a general chart library with financial charts as an add-on. Its default animations fight a 1-second live feed (that's flicker). |
| **ECharts** | A zoom that is anchored under the cursor and kept within the data range. | One large option object holds everything. The bundle is big for a single chart type. |
| **Highcharts Stock** | The idea that a **gap in the data should be visible**, not hidden (Highcharts has a gap setting for line series). | Commercial licence; size. |
| **D3** | Thinking in scales: pure functions from data to pixels, testable with no screen. | It's a toolkit, not a chart. We'd still have to write every feature, and SVG is slow for thousands of candles updating every second. |
| **TradingView (the full product, as a user)** | On a phone: tap toggles the crosshair, long-press then drag moves it, a one-finger drag pans. | — |

What came out of this research:
1. Place time by **real clock time**, not by array position, so gaps take space and are visible.
2. Make live updates **a set of named rules with counters**, not "replace the last bar".
3. Keep the core **pure functions plus plain data**, so it can be tested without a browser and
   ported to Flutter.

---

## 2. Architecture

```
src/core      pure TypeScript, no DOM. A second tsc pass (tsconfig.core.json, lib ES2020 only) enforces it.
  data/       CandleStore: sorted, de-duplicated, validated; binary search; private copies
  live/       LiveSync: the live-update rules, gap detection, reconnect buffering
  scale/      TimeScale, PriceScale, tick generators (pure maths)
  frame.ts    layout: plot / main / reserve / axes rects, given a text-measuring function
  gestures.ts wheel → action, pinch maths, velocity tracker, inertia (pure)
  analysis/   floors & ceilings, Monte Carlo scenario, moving averages
src/render    CanvasRenderer: draws a computed frame; Overlay plug-in interface
src/overlays  built-in overlays: levels, scenario cone, gap shading, SMA/EMA
src/web       createChart(): canvas, DPR, ResizeObserver, Pointer Events, keyboard, rAF loop, public API
```

**Why this split:** everything that decides *what* to draw lives in `core` and has no idea a
browser exists. Only `web` touches the DOM and only `render` touches a canvas context. Porting
to Flutter means rewriting the two thin outer layers and translating `core` line by line:

| Here | Flutter |
|---|---|
| `core/*` (scales, store, live rules, gestures maths) | Dart classes, same logic, same tests |
| `CanvasRenderer` (Canvas 2D) | `CustomPainter.paint(Canvas, Size)`; the calls map almost one-to-one (`drawRect`, `drawLine`, `Path`, `TextPainter`) |
| Pointer Events, wheel, keys | `Listener` / `GestureDetector` (`onScaleUpdate` for pinch), `Focus` for keys |
| `requestAnimationFrame` + dirty flag | `CustomPainter.shouldRepaint` / `markNeedsPaint` |
| `ResizeObserver` | `LayoutBuilder` |
| `destroy()` | `dispose()` |

Text is measured by a function passed in (`computeFrame(..., measure)`), so `core` never needs
a canvas just to know how wide "64,123.50" is.

---

## 3. Key decisions

| Decision | Why | What we rejected |
|---|---|---|
| **Time axis in real time slots** (`slot = (t − origin) / interval`, `x = width − (rightSlot − slot) × barSpacing`; `origin` is taken from the data, so 09:30 stock bars and Monday weekly bars sit exactly on slots) | Missing bars take space, so you can see them. Inserting a late bar or prepending history never shifts the view. Switching timeframe keeps the same moment at the right edge. | A bar-index axis (Lightweight Charts, most libraries). It's simpler, but it hides gaps, and prepending history moves every bar, so the view has to be corrected by hand. Downside we accept: closed markets (weekends) show as empty space. That's fine for crypto and FX here. |
| **Reject bad bars, never repair them** | A bar with NaN, high < low, or an open/close outside high/low is a feed bug. "Fixing" it would draw made-up prices. It's counted as `rejected` and the user can see the count. | Clamping into range, or dropping silently. |
| **Private copies of every bar** | The caller can reuse or mutate its objects (many socket libraries do). Our store can't be changed from outside. | Keeping references. It's cheaper, but a whole class of "chart changed by itself" bugs comes with it. |
| **Draw on demand, at most one frame per change batch** | 1,000 updates in one tick → 1 frame (tested: Burst ×1000 → 1 frame). An idle chart uses no CPU. | A permanent 60 fps loop (wastes battery). Drawing on every update (1,000 draws). |
| **No data animation** | Flicker comes from tweening values that keep changing. Live bars just change in place. | Animated transitions. |
| **Price axis width only shrinks past a threshold** | Otherwise the plot jumps sideways each time a price gains or loses a digit (99.99 → 100.00). | Recomputing the width every frame. |
| **Read the device pixel ratio every frame** | Dragging a window to another monitor, or zooming the browser, changes it without a resize event. | Reading it once at start (blurry after a monitor change). |
| **View follows new bars only if the user is already watching the live edge** | Someone studying an old move must not be yanked to "now" every second. A `liveedge` event lets the app show a "back to live" button. | Always following, or never following. |
| **Keep some data on screen** (at least max(3, 20% of visible bars)) | A fast fling could leave 3 bars on screen and the user lost in empty space. | No limit (found in testing: flinging into the past). Also skipped until the chart has a width; see §6. |
| **Pointer Events for mouse, touch and pen, plus `touch-action: none` on the canvas** | One code path for all three. The browser won't scroll the page or zoom while the user drags the chart. | Separate mouse and touch handlers (twice the bugs). |
| **Touch: tap toggles crosshair; long-press (400 ms) then drag moves it; one finger pans** | Panning is the most common touch action, so it gets the plain drag. This matches what phone users already know from trading apps. | A crosshair that follows every touch (makes panning impossible). |
| **Pinch zooms on horizontal finger distance only, ignored below 40 px** | Time is the horizontal axis. Vertical finger movement during a pinch is mostly noise, and tiny distances give wild zoom ratios. | Diagonal distance (felt jumpy in testing). |
| **Momentum after a fling** (325 ms time constant, max 4 px/ms) | Feels like native scrolling. The max speed stops a flick from flying 10,000 bars. | No momentum (feels dead on phones). |
| **Overlays as plug-ins with a read-only view** (`timeToX`, `priceToY`, bars, visible range, layers below / above / labels) | Features don't touch engine internals. An overlay that throws is reported once and skipped, so one broken feature can't blank the chart. | Building features into the renderer. |
| **Drawing tools stay in the app, not the engine** | Drawings belong to the app (saved, shared, made by agents). The engine gives `xToTime` / `yToPrice` and a click event, and that's enough. | A drawing-tools module in the engine (would double its size). |
| **`destroy()` makes every later call a safe no-op** | React effects and hot reload call things in odd orders. A late socket message must not crash the page. | Throwing after destroy. |

---

## 4. Live data rules

Every incoming bar gets exactly one outcome, and each outcome is counted in `getStats()`:

| Situation | Outcome | What happens |
|---|---|---|
| New bar after the last one | `appended` | Added. If there's a jump of more than one interval, a `gap` event fires. |
| Same time, newer values | `updated` | Replaced. |
| Same time, identical values | `duplicate` | Ignored. |
| Same time but an **older** snapshot | `stale` | Ignored. With sequence numbers, a lower number is older. Without them: within one bar the high can only go up, the low only down, and volume only up. So an update with a lower high, a higher low or less volume must be older. |
| A missing bar that arrives late | `inserted` | Put in its place. The view doesn't move (time-based axis). |
| Same time, older-looking values, sent with `authoritative: true` | `updated` | Replaced. The server's official candle beats the snapshot rule, so a real correction (e.g. a bad spike removed) is never locked out. |
| Not on the bar grid (e.g. a bar from the previous timeframe after a switch) | `misaligned` | Ignored and counted. |
| Invalid values | `rejected` | Dropped and counted. |
| Too many bars | `trimmed` (count) | Only the newest `maxBars` (default 50,000) are kept. Trimming happens only at the live edge and never removes bars on screen. |
| Reconnect | — | `beginResync()` buffers live updates (at most 5,000; any extra are counted as `dropped`). `endResync(backfill)` merges the server's backfill (the backfill wins), then replays the buffer under the normal rules. Nothing is lost or applied twice. |

You can try each rule from the Dev tab's feed-test buttons: *Drop connection*, *Skip 6 bars*,
*Duplicates ×5*, *Out-of-order ×6*, *Bad data ×5*, *Burst ×1000*. A stats panel and an event
log show what the engine decided.

**Why the high/low/volume rule:** many feeds don't send sequence numbers. Without one, a delayed
snapshot of the current bar would overwrite a newer one, and the candle would visibly shrink.
The rule only uses facts that are always true of a single bar. It can't catch an older snapshot
whose high, low and volume all match, but then only the close differs and the next update fixes it.
Its weak spot is the other way round: a bad spike followed by the server's corrected candle looks "older".
That is why the server's official candles are sent with `authoritative: true`, and only ticks use the rule.
A live update without volume keeps the volume already known for that bar.

---

## 5. Features not in TradingView's standard chart

As far as we found, TradingView's chart doesn't offer these. Each one is a normal overlay plug-in.

1. **Scenario cone with touch odds** (`ScenarioOverlay`). It runs 1,000 seeded Monte Carlo
   paths (configurable) forward by resampling the symbol's own recent bar-to-bar returns, with the
   average drift removed so the cone doesn't invent a trend. It draws the 50% and 90% bands, then
   labels each floor or ceiling with **the share of paths that touch it** ("38% touch"). It
   answers "how likely is price to reach that level in the next 30 bars?" in plain numbers.
   It re-simulates only when a new bar closes, not on every tick, and stores multipliers so the
   cone moves with the live price without re-running.
2. **Visible missing data** (`GapOverlay`, plus the `gap` event and `getGaps()`). Missing
   intervals are shaded with a hatched "no data" band. Because the axis is time-based, a gap
   can't hide. TradingView-style bar-index charts close the gap up, so a feed outage looks like
   a normal (often dramatic) candle.
3. **Live feed health you can see.** `getStats()` counts appended / updated / duplicate / stale
   / inserted / rejected bars and resyncs. The demo shows them live. This lets a user or support
   engineer tell "the market is quiet" apart from "the feed is broken".

Also: plain-English **floors and ceilings** (`LevelsOverlay`), support and resistance found
from turning points grouped by ATR, labelled "Floor" / "Ceiling" with a touch count for new
users. SMA and EMA are included as basics.

---

## 6. Tried and dropped

An honest log of things that didn't work the first time.

| Tried | Problem | Now |
|---|---|---|
| Keeping Lightweight Charts in the app | Banned by the brief, and its bar-index axis and last-bar-only `update()` made gap and late-bar handling the app's problem. | Replaced by chart-core. The app's controller kept its public API, so no React component changed. |
| Keeping at least 3 bars on screen | After a fast fling into the past, 3 bars on a wide screen looks empty and lost. | max(3, 20% of visible bars), with a test. |
| Applying that limit at all times | **Found while switching the app over:** the app sets "latest bars + 8 empty slots" before the canvas has a width. With zero visible bars the limit pushed the newest 4 bars off screen, and the chart then thought the user had scrolled away from live. | The limit is skipped until the chart has a width. Regression test added. |
| Thick level zones (full tolerance band) | Covered the candles; labels hidden under price. | Half-tolerance band, lower opacity, labels in a top "labels" layer. |
| Two separate cone labels | Overlapped and went off screen. | One clamped label: "In N bars, 90% of P paths: a – b". |
| Price-tag text over tick labels | The last-price tag and crosshair labels sat on top of tick numbers. | Ticks within a tag's height are skipped. |
| A demo burst generator with random high/low | Made 951 of 1,000 updates "stale". The rule was right; the test data was impossible (the high went down within a bar). | The generator keeps a running high/low. Worth noting: the stale rule caught a bug in our own test tool. |
| "Skip 6 bars" via `skip(6 × interval)` | Produced 5 missing bars (off by one). | `skip(7 × interval)`. |
| Backfill not counted in stats | After a reconnect the stats didn't add up. | `merge` and backfill results are counted too. |
| Headless checks via `--dump-dom` | Hung with a virtual time budget. | A small DevTools-protocol script that waits for the page to report PASS/FAIL. |

---

## 7. Data hygiene, and its limits

- **Validation at the door:** every bar is checked (finite numbers, time ≥ 0, high ≥ open/close ≥ low,
  volume ≥ 0 when present). Bad bars are rejected and counted, never repaired.
- **Private copies:** caller objects are copied on the way in and on the way out (crosshair
  events), so nothing outside can change chart data.
- **Listener isolation:** an error in an app's event listener or overlay is caught and reported,
  and never stops the chart.
- **Limits:** anything sent to a browser can be copied by the user who receives it, through
  DevTools, the network tab or a screenshot. A chart library can't prevent that. Protecting
  data is the server's job (auth, rate limits, how much history each user gets). We don't claim
  otherwise.

---

## 8. Known limits and next steps

- **One price series per chart.** Indicator panes in the app are an overlay drawn into a
  reserved strip at the bottom (`bottomReserve`), not separate engine panes.
- **No closed-market compression.** It would be an option on the time scale.
- **Log scale** (`priceScaleMode: 'log'`) was added after review: the same mapping runs on log10(price) inside `PriceScale`, so nothing else changed. Ticks are 1/2/5 × 10^k (plus a finer step when the range spans less than one decade), filtered by pixel distance. If the visible range touches 0 or below, it draws linearly, because log is undefined there.
- **Daylight saving.** Day and longer timeframes step in fixed 24 h units in UTC. A series that
  follows local midnight can show labels and gap hatching one hour off around a DST change.
- **The Flutter port is designed for but not written.** §2 maps each part.
- **The app depends on the library through `file:../chart-core`.** Deploying the frontend needs
  the whole repo, not just `frontend/` (on Vercel, turn on "include files outside the root directory"). `npm run dev` and `npm run build` build chart-core first.
- **Verification of the app:** the app has been tested against the live Twelve Data feed
  through the backend, as well as with generated candles in headless browsers.
- **Bundle size:** 17.9 KB gzipped for the whole library (minified script-tag build).
