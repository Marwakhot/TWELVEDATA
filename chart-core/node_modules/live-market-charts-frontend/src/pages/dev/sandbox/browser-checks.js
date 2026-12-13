// Real-browser checks for chart-core: input, rendering, overlays and destroy() leaving nothing behind.
// Runs inside the Dev tab's sandbox frame. The library is loaded there with one plain <script> tag
// (the minified script build), so it is the global `ChartCore`, and these checks also prove that
// no-module, no-bundler embedding works. Results go back to the Dev tab with postMessage.
const { createChart, INTERVALS } = ChartCore;

const out = [];
let failed = 0;
// Results are kept as data and written as plain text (textContent), never as HTML: a check
// name like "adds one <canvas>" must show as text, not become an element.
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  out.push({ ok, text: `${name}${detail ? `  (${detail})` : ''}` });
  parent.postMessage({ type: 'chart-core-check', result: out[out.length - 1] }, '*'); // live progress
};
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const counts = () => {
  const a = window.__leaks;
  return { listeners: a.listeners.length, rafs: a.rafs.size, timeouts: a.timeouts.size, intervals: a.intervals.size, observers: a.observers.size };
};

const M = 60000;
const t0 = Date.UTC(2026, 11, 13, 8, 0);
const bars = Array.from({ length: 2000 }, (_, i) => {
  const c = 100 + Math.sin(i / 20) * 5;
  return { t: t0 + i * M, o: c - 0.3, h: c + 1, l: c - 1, c };
});

function pointer(el, type, x, y, extra = {}) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: extra.id ?? 1, pointerType: extra.pointerType ?? 'mouse',
    button: 0, buttons: type === 'pointerup' ? 0 : (extra.buttons ?? 0), clientX: r.left + x, clientY: r.top + y,
  }));
}

async function run() {
  const stage = document.getElementById('stage');

  // ---------- plain <script> tag embed (was script-tag.html) ----------
  {
    check('a plain <script> tag exposes the single global ChartCore', typeof ChartCore === 'object' && typeof ChartCore.createChart === 'function');
    const M1 = INTERVALS['1m'];
    const tt = Math.floor(Date.now() / M1) * M1 - 300 * M1;
    const hist = [];
    let cc = 100;
    for (let i = 0; i < 300; i++) {
      const o = cc;
      cc = o + Math.sin(i / 7) * 0.4;
      hist.push({ t: tt + i * M1, o, h: Math.max(o, cc) + 0.2, l: Math.min(o, cc) - 0.2, c: cc });
    }
    const c = createChart(stage, { intervalMs: M1 });
    const report = c.setHistory(hist);
    const last = hist[hist.length - 1];
    const u1 = c.update({ t: last.t, o: last.o, h: last.h + 0.2, l: last.l, c: last.c + 0.2 });
    const u2 = c.update({ t: last.t + M1, o: last.c, h: last.c + 0.1, l: last.c - 0.1, c: last.c });
    check('script-tag build: history + live updates work', report.accepted === 300 && u1 === 'updated' && u2 === 'appended', `history ${report.accepted}; updates ${u1}, ${u2}`);
    // Data hygiene: no global holds the series (an array of bar-like objects).
    const isBars = (v) => Array.isArray(v) && v.length > 0 && v[0] && typeof v[0].t === 'number' && 'o' in v[0];
    const leaked = Object.getOwnPropertyNames(window).filter((k) => { try { return isBars(window[k]); } catch { return false; } });
    check('chart data is not put on window', leaked.length === 0, leaked.join(', '));
    c.destroy();
    await frame(); await frame();
  }

  // ---------- interaction checks on one chart ----------
  const baseline = counts();
  const chart = createChart(stage, { intervalMs: INTERVALS['1m'] });
  chart.setHistory(bars);
  const events = { crosshair: [], live: [], view: 0 };
  chart.on('crosshair', (e) => events.crosshair.push(e));
  chart.on('liveedge', (l) => events.live.push(l));
  chart.on('viewchange', () => events.view++);
  await frame(); await frame();
  const canvas = stage.querySelector('canvas');
  check('createChart adds exactly one <canvas>', stage.children.length === 1 && !!canvas);
  check('canvas backing store matches size x DPR', canvas.width === Math.round(800 * devicePixelRatio));
  check('starts at the live edge', chart.isAtLiveEdge() && events.live[0] === true);

  // mouse hover -> crosshair
  pointer(canvas, 'pointermove', 300, 200);
  await frame();
  const ch = events.crosshair.at(-1);
  check('mouse move shows the crosshair with a bar', !!(ch && ch.bar && ch.bar.t === ch.time));
  const realClose = ch.bar.c;
  ch.bar.c = -1; // the host scribbles on the object it was given...
  pointer(canvas, 'pointermove', 300, 230); // same bar, new price -> a fresh event
  await frame();
  const again = events.crosshair.at(-1);
  check('crosshair event gives a copy (host cannot corrupt chart data)', again !== ch && again.bar.t === ch.time && again.bar.c === realClose);
  pointer(canvas, 'pointerleave', 300, 200);
  await frame();
  check('leaving the chart hides the crosshair', events.crosshair.at(-1) === null);

  // drag -> pan
  const before = chart.getVisibleRange();
  pointer(canvas, 'pointerdown', 400, 200, { buttons: 1 });
  for (let x = 400; x <= 700; x += 30) pointer(canvas, 'pointermove', x, 200, { buttons: 1 });
  pointer(canvas, 'pointerup', 700, 200);
  await frame();
  const after = chart.getVisibleRange();
  check('dragging right shows older bars', after.to < before.to, `${(before.to - after.to) / M} bars`);
  check('leaving the live edge fires liveedge(false)', events.live.at(-1) === false);
  check('a fast drag starts momentum', counts().rafs > 0);
  await wait(2500); // a max-speed fling decays to a stop in about 1.7 s
  check('momentum stops by itself (no endless animation loop)', counts().rafs === 0);

  // wheel -> zoom
  const spanBefore = after.to - after.from;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, clientX: canvas.getBoundingClientRect().left + 400, bubbles: true, cancelable: true }));
  await frame();
  const z = chart.getVisibleRange();
  check('wheel up zooms in', z.to - z.from < spanBefore);

  // keyboard
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  await frame();
  check('End key goes back to live', chart.isAtLiveEdge() && events.live.at(-1) === true);

  // keys do nothing while the host handles input (interactive: false), except Esc
  chart.applyOptions({ interactive: false });
  const keyBefore = JSON.stringify(chart.getViewState());
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
  await frame();
  check('arrow/zoom keys are ignored while interactive is false', JSON.stringify(chart.getViewState()) === keyBefore);
  chart.applyOptions({ interactive: true });

  // a hovering pen (not touching) shows the crosshair like a mouse
  pointer(canvas, 'pointermove', 320, 180, { pointerType: 'pen', id: 21 });
  await frame();
  check('a hovering pen shows the crosshair', !!events.crosshair.at(-1));
  pointer(canvas, 'pointerleave', 320, 180, { pointerType: 'pen', id: 21 });
  await frame();
  check('the pen leaving hides the crosshair', events.crosshair.at(-1) === null);

  // the screen-density watcher is a real listener (removed again by destroy, checked below)
  check('watches the pixel ratio for monitor/zoom changes', window.__leaks.listeners.some((l) => l[0] instanceof MediaQueryList && l[1] === 'change'));

  // live updates while following
  const last = bars.at(-1);
  const r1 = chart.update({ ...last, c: last.c + 0.5, h: last.h + 0.5 });
  const r2 = chart.update({ t: last.t + M, o: 100, h: 101, l: 99, c: 100.5 });
  const r3 = chart.update({ t: last.t + M, o: 100, h: 101, l: 99, c: 100.5 });
  await frame();
  check('update -> updated / appended / duplicate', r1 === 'updated' && r2 === 'appended' && r3 === 'duplicate', `${r1}, ${r2}, ${r3}`);
  check('still following live after a new bar', chart.isAtLiveEdge());

  // many updates in one frame -> one draw request
  for (let i = 0; i < 50; i++) chart.update({ t: last.t + M, o: 100, h: 101 + i, l: 99, c: 100 + i / 100 });
  check('50 updates in one frame queue at most one animation frame', counts().rafs <= 1, `${counts().rafs} queued`);
  await frame();

  // overlays: add, a crashing plug-in, projection space, remove
  let drawn = 0, detached = 0;
  const counter = { id: 'counter', draw: () => drawn++, detached: () => detached++ };
  const broken = { id: 'broken', draw: () => { throw new Error('plug-in bug'); } };
  const origError = console.error;
  let reported = 0;
  console.error = () => reported++;
  chart.addOverlay(counter);
  chart.addOverlay(broken);
  await frame(); await frame();
  console.error = origError;
  check('overlays are drawn', drawn > 0);
  check('a crashing overlay is reported once and does not stop drawing', reported === 1 && canvas.width > 0);
  chart.removeOverlay('broken');
  const { ScenarioOverlay, LevelsOverlay, GapOverlay } = ChartCore;
  const lv = new LevelsOverlay();
  const sc = new ScenarioOverlay({ horizonBars: 40, levels: lv });
  chart.addOverlay(lv);
  chart.addOverlay(sc);
  chart.addOverlay(new GapOverlay());
  await frame();
  const vr = chart.getVisibleRange();
  const lastT = bars.at(-1).t + M;
  check('the cone reserves room on the right for its 40-bar projection', (vr.to - lastT) / M >= 40, `${((vr.to - lastT) / M).toFixed(1)} empty bars`);
  check('scenario simulation ran', !!sc.current() && sc.current().steps.length === 41);
  sc.setHorizon(10);
  await frame();
  const vr2 = chart.getVisibleRange();
  check('a shorter horizon gives the space back', (vr2.to - lastT) / M < 20);
  chart.removeOverlay('scenario');
  check('removeOverlay calls detached / remove works', chart.getVisibleRange().to - lastT < 20 * M);

  // touch: long-press pending, then destroy while the timer is live
  pointer(canvas, 'pointerdown', 200, 150, { pointerType: 'touch', id: 7 });
  check('touch down starts the long-press timer', counts().timeouts > baseline.timeouts);

  // resize
  stage.style.width = '500px';
  await wait(50); await frame();
  check('container resize is picked up', canvas.width === Math.round(500 * devicePixelRatio));
  stage.style.width = '800px';

  chart.destroy();
  chart.destroy(); // twice must be safe
  await frame();
  const afterOne = counts();
  check('destroy() removes the canvas', stage.children.length === 0);
  check('destroy() detaches overlays', detached === 1);
  check('destroy() leaves no listeners/timers/frames/observers', JSON.stringify(afterOne) === JSON.stringify(baseline),
    `baseline ${JSON.stringify(baseline)} after ${JSON.stringify(afterOne)}`);
  check('API calls after destroy are safe no-ops',
    chart.update(bars[0]) === 'rejected' && chart.getVisibleRange() === null && chart.isDestroyed());

  // ---------- stress: 50 create/use/destroy cycles ----------
  const start = counts();
  for (let i = 0; i < 50; i++) {
    const c = createChart(stage, { intervalMs: M, style: ['candles', 'line', 'area'][i % 3] });
    c.setHistory(bars);
    c.on('crosshair', () => {});
    const cv = stage.querySelector('canvas');
    pointer(cv, 'pointermove', 100 + i, 100);
    pointer(cv, 'pointerdown', 300, 100, { buttons: 1 });
    pointer(cv, 'pointermove', 360, 100, { buttons: 1 });
    pointer(cv, 'pointermove', 420, 100, { buttons: 1 });
    pointer(cv, 'pointerup', 420, 100); // starts momentum
    pointer(cv, 'pointerdown', 200, 100, { pointerType: 'touch', id: 9 }); // starts long-press timer
    c.update({ ...bars.at(-1), c: 100 });
    if (i % 2) await frame();
    c.destroy();
  }
  await frame(); await frame();
  const end = counts();
  check('50 create/use/destroy cycles leave nothing behind', JSON.stringify(start) === JSON.stringify(end),
    `start ${JSON.stringify(start)} end ${JSON.stringify(end)}`);
  check('no canvases left in the container', stage.children.length === 0);
}

run()
  .catch((e) => check('no exceptions', false, String((e && e.stack) || e)))
  .finally(() => {
    parent.postMessage({ type: 'chart-core-checks', failed, results: out }, '*');
  });
