// Openbell · chart-core dev page. Plain browser JavaScript, no framework, no build step.
// Everything the chart does comes from the single global `ChartCore` (chart-core.min.js).
(function () {
  'use strict';
  var CC = window.ChartCore;
  var createChart = CC.createChart, formatDateTime = CC.formatDateTime, INTERVALS = CC.INTERVALS;
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  };
  var MIN = 60000;
  var tz = -new Date().getTimezoneOffset() * 60000;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function rng(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ================= simulated feed (the host's job, not the chart's) ================= */
  class SimFeed {
    constructor(o) {
      this.symbol = o.symbol; this.vol = o.vol; this.rand = rng(o.seed);
      this.speed = 1; this.connected = true; this.subs = new Set(); this.timer = null; this.seq = 0; this.m1 = [];
      var historyMinutes = o.historyMinutes || 6 * 24 * 60;
      var nowMin = Math.floor(Date.now() / MIN) * MIN, c = o.start, vol = o.vol;
      for (var i = historyMinutes; i > 0; i--) {
        var op = c;
        c = Math.max(vol, op + (this.rand() - 0.5) * vol * 2);
        var h = Math.max(op, c) + this.rand() * vol * 0.8, l = Math.min(op, c) - this.rand() * vol * 0.8;
        this.m1.push({ t: nowMin - i * MIN, o: op, h: h, l: l, c: c, v: Math.round(this.rand() * 500) });
      }
      this.price = c; this.clock = nowMin;
      this.m1.push({ t: nowMin, o: c, h: c, l: c, c: c, v: 0 });
    }
    history(iv) {
      if (iv === MIN) return this.m1.map(function (b) { return Object.assign({}, b); });
      var out = [];
      for (var b of this.m1) {
        var t = Math.floor(b.t / iv) * iv, cur = out[out.length - 1];
        if (cur && cur.t === t) { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; }
        else out.push({ t: t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
      }
      return out;
    }
    historySince(iv, from) { return this.history(iv).filter(function (b) { return b.t >= from; }); }
    skip(ms) { for (var d = 0; d < ms; d += 10000) this.advance(10000); }
    currentBar(iv) {
      var start = Math.floor(this.clock / iv) * iv, bar = null;
      for (var i = this.m1.length - 1; i >= 0 && this.m1[i].t >= start; i--) {
        var b = this.m1[i];
        if (!bar) bar = { t: start, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
        else { bar.o = b.o; bar.h = Math.max(bar.h, b.h); bar.l = Math.min(bar.l, b.l); bar.v += b.v; }
      }
      return bar;
    }
    subscribe(iv, cb) {
      var self = this, sub = { iv: iv, cb: cb };
      this.subs.add(sub);
      if (!this.timer) this.timer = setInterval(function () { self.tick(); }, 1000);
      return function () {
        self.subs.delete(sub);
        if (self.subs.size === 0 && self.timer) { clearInterval(self.timer); self.timer = null; }
      };
    }
    tick() {
      this.advance(this.speed * 1000);
      if (!this.connected) return;
      for (var s of this.subs) { var bar = this.currentBar(s.iv); if (bar) s.cb(bar, ++this.seq); }
    }
    advance(ms) {
      this.clock += ms;
      var stepVol = this.vol * Math.sqrt(ms / 60000);
      this.price = Math.max(this.vol, this.price + (this.rand() - 0.5) * stepVol * 2);
      var p = this.price, minute = Math.floor(this.clock / MIN) * MIN, last = this.m1[this.m1.length - 1];
      if (last.t === minute) { last.h = Math.max(last.h, p); last.l = Math.min(last.l, p); last.c = p; last.v += 1; }
      else this.m1.push({ t: minute, o: last.c, h: Math.max(last.c, p), l: Math.min(last.c, p), c: p, v: 1 });
    }
  }

  /* ================= config ================= */
  var SYMBOLS = [{ key: 'BTC', label: 'SIM BTC/USD' }, { key: 'EUR', label: 'SIM EUR/USD' }, { key: 'GOLD', label: 'SIM XAU/USD' }];
  var TFS = ['1m', '5m', '15m', '1h', '4h', '1d'], STYLES = ['candles', 'line', 'area'], SPEEDS = [1, 10, 60], HORIZONS = [15, 30, 60];
  var FEATURES = [
    { key: 'levels', label: 'Floors & ceilings', on: true },
    { key: 'scenario', label: 'Scenario cone + touch odds', on: true },
    { key: 'gaps', label: 'Gap shading', on: true },
    { key: 'ma20', label: 'SMA 20', color: '#f5a524', on: false },
    { key: 'ema50', label: 'EMA 50', color: '#c678dd', on: false },
  ];
  var PRECISION = { BTC: 2, EUR: 5, GOLD: 2 };
  var STAT_ROWS = [
    ['appended', 'appended'], ['updated', 'updated'], ['inserted', 'inserted (late / backfill)'], ['duplicate', 'duplicate (ignored)'],
    ['stale', 'stale / out-of-order (ignored)'], ['rejected', 'rejected (invalid)'], ['misaligned', 'misaligned (off the bar grid)'],
    ['buffered', 'held during resync'], ['dropped', 'dropped (resync buffer full)'], ['trimmed', 'trimmed (memory limit)'],
    ['gaps', 'gaps detected'], ['resyncs', 'resyncs'], ['frames', 'frames drawn'],
  ];
  var tally = function (results) {
    var m = {};
    results.forEach(function (r) { m[r] = (m[r] || 0) + 1; });
    return Object.keys(m).map(function (k) { return m[k] + ' ' + k; }).join(', ');
  };

  /* ================= UI helpers ================= */
  function log(text, kind) {
    var li = el('li');
    li.appendChild(el('time', null, new Date().toLocaleTimeString()));
    li.appendChild(el('span', kind ? { class: 'dev-' + kind } : null, text));
    var ul = $('log');
    ul.insertBefore(li, ul.firstChild);
    while (ul.children.length > 30) ul.removeChild(ul.lastChild);
  }
  function setStatus(kind, text) { var s = $('status'); s.className = 'dev-status ' + kind; s.textContent = text; }
  function seg(id, values, value, onChange, text) {
    var box = $(id);
    values.forEach(function (v) {
      var b = el('button', { 'aria-pressed': String(v === value) }, text ? text(v) : String(v));
      b.onclick = function () {
        box.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        onChange(v);
      };
      box.appendChild(b);
    });
  }
  function toggleChip(btn, on) { btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); }

  /* ================= the integration ================= */
  var lab = {
    symbol: 'BTC', tf: '1m', style: 'candles', theme: 'light', seq: true, autoFill: true,
    chart: null, unsubscribe: null, sent: [],
    feeds: {
      BTC: new SimFeed({ symbol: 'BTC/USD', start: 101200, vol: 45, seed: 11 }),
      EUR: new SimFeed({ symbol: 'EUR/USD', start: 1.0842, vol: 0.00018, seed: 22 }),
      GOLD: new SimFeed({ symbol: 'XAU/USD', start: 2650, vol: 1.1, seed: 33 }),
    },
    featureOn: {},
  };
  lab.levels = new CC.LevelsOverlay();
  lab.scenario = new CC.ScenarioOverlay({ horizonBars: 30, levels: lab.levels });
  lab.overlays = {
    levels: lab.levels,
    scenario: lab.scenario,
    gaps: new CC.GapOverlay(),
    ma20: new CC.MovingAverageOverlay({ period: 20, color: '#f5a524' }),
    ema50: new CC.MovingAverageOverlay({ period: 50, kind: 'ema', color: '#c678dd' }),
  };
  FEATURES.forEach(function (f) { lab.featureOn[f.key] = f.on; });
  var feed = function () { return lab.feeds[lab.symbol]; };
  var iv = function () { return INTERVALS[lab.tf]; };

  function hoverText(e) {
    if (!e) return 'Hover or tap the chart';
    var d = PRECISION[lab.symbol], time = formatDateTime(e.time, tz);
    return e.bar
      ? time + '  O ' + e.bar.o.toFixed(d) + '  H ' + e.bar.h.toFixed(d) + '  L ' + e.bar.l.toFixed(d) + '  C ' + e.bar.c.toFixed(d)
      : time + '  (no bar here)  price ' + e.price.toFixed(d);
  }
  function applyFeatures() {
    Object.keys(lab.overlays).forEach(function (k) {
      if (!lab.chart) return;
      if (lab.featureOn[k]) lab.chart.addOverlay(lab.overlays[k]);
      else lab.chart.removeOverlay(lab.overlays[k].id);
    });
  }
  function deliver(bar, seq) {
    lab.sent.push({ bar: Object.assign({}, bar), seq: seq });
    if (lab.sent.length > 20) lab.sent.shift();
    return lab.chart && lab.chart.update(bar, lab.seq ? { seq: seq } : undefined);
  }
  function load() {
    if (!lab.chart) return;
    if (lab.unsubscribe) lab.unsubscribe();
    lab.sent = [];
    lab.chart.setHistory(feed().history(iv()), { intervalMs: iv() });
    lab.chart.applyOptions({ pricePrecision: PRECISION[lab.symbol] });
    lab.unsubscribe = feed().subscribe(iv(), deliver);
  }
  async function onGap(gap) {
    log('Gap detected: ' + gap.bars + ' missing bar' + (gap.bars > 1 ? 's' : '') + ' (' + formatDateTime(gap.from, tz) + ' → ' + formatDateTime(gap.to, tz) + ')', 'warn');
    if (!lab.autoFill) return;
    await sleep(1200); // pretend to call the REST history endpoint
    if (!lab.chart) return;
    var bars = feed().historySince(iv(), gap.from - iv()).filter(function (b) { return b.t <= gap.to; });
    var r = lab.chart.merge(bars);
    log('Gap backfilled: ' + r.inserted + ' bar' + (r.inserted === 1 ? '' : 's') + ' inserted', 'ok');
  }
  function mount() {
    if (lab.chart) return;
    var chart = createChart($('chart'), { intervalMs: iv(), style: lab.style, theme: lab.theme, pricePrecision: PRECISION[lab.symbol] });
    lab.chart = chart;
    chart.on('crosshair', function (e) { $('hover').textContent = hoverText(e); });
    chart.on('liveedge', function (live) { $('live').hidden = live; });
    chart.on('viewchange', function (r) { $('range').textContent = formatDateTime(r.from, tz) + ' → ' + formatDateTime(r.to, tz); });
    chart.on('gap', function (g) { onGap(g); });
    applyFeatures();
    load();
    $('empty').hidden = true;
  }
  function unmount() {
    if (lab.unsubscribe) lab.unsubscribe();
    lab.unsubscribe = null;
    if (lab.chart) lab.chart.destroy();
    lab.chart = null;
    $('live').hidden = true;
    $('empty').hidden = false;
  }

  /* ---- feed tests ---- */
  var tests = {
    dropConnection: async function () {
      var f = feed();
      if (!lab.chart || !f.connected) return;
      var lastSeen = lab.sent.length ? lab.sent[lab.sent.length - 1].bar.t : Date.now();
      f.connected = false;
      setStatus('offline', 'Disconnected');
      log('Connection lost. The market keeps moving; nothing reaches the chart.', 'bad');
      await sleep(4000);
      setStatus('resync', 'Reconnecting · backfill');
      if (lab.chart) lab.chart.beginResync(); // from now on, live updates are held
      f.connected = true;
      log('Reconnected. Live updates are held while history since the drop is fetched…', 'warn');
      await sleep(1500);
      if (!lab.chart) { setStatus('live', 'Live'); return; }
      var r = lab.chart.endResync(f.historySince(iv(), lastSeen)), m = r.merged;
      log('Resync done: backfill ' + m.appended + ' new / ' + m.updated + ' corrected / ' + m.duplicate + ' same; ' + r.replayed + ' held update' + (r.replayed === 1 ? '' : 's') + ' replayed', 'ok');
      setStatus('live', 'Live');
    },
    skipBars: function () {
      if (!lab.chart) return;
      feed().skip(7 * iv()); // jump 7 intervals ahead: the 6 bars in between never arrive
      log('The client misses the next 6 ' + lab.tf + ' bars…', 'warn');
    },
    duplicates: function () {
      var last = lab.sent[lab.sent.length - 1];
      if (!lab.chart || !last) return;
      var res = [];
      for (var i = 0; i < 5; i++) res.push(lab.chart.update(last.bar, lab.seq ? { seq: last.seq } : undefined));
      log('Sent the same update 5×: ' + tally(res), 'ok');
    },
    outOfOrder: function () {
      if (!lab.chart || lab.sent.length < 2) return;
      var old = lab.sent.slice(-7, -1);
      var res = old.map(function (m) { return lab.chart.update(m.bar, lab.seq ? { seq: m.seq } : undefined); });
      log('Replayed ' + old.length + ' older updates out of order: ' + tally(res) + (lab.seq ? ' (by sequence number)' : ' (by high/low/volume rule)'), 'ok');
    },
    badData: function () {
      if (!lab.chart) return;
      var t = lab.sent.length ? lab.sent[lab.sent.length - 1].bar.t : Date.now();
      var bad = [{ t: t, o: NaN, h: 1, l: 1, c: 1 }, { t: t, o: 5, h: 4, l: 6, c: 5 }, { t: 'yesterday', o: 1, h: 1, l: 1, c: 1 }, { t: t }, null];
      var res = bad.map(function (b) { return lab.chart.update(b); });
      log('Sent 5 malformed messages: ' + tally(res) + '. Chart unchanged.', 'ok');
    },
    burst: async function () {
      var lastMsg = lab.sent[lab.sent.length - 1], chart = lab.chart;
      if (!chart || !lastMsg) return;
      var last = lastMsg.bar, before = chart.getStats().frames, res = [], h = last.h, l = last.l;
      var range = last.h - last.l || last.c * 0.0005;
      for (var i = 1; i <= 1000; i++) {
        var c = last.c + (Math.sin(i / 30) * range) / 2;
        h = Math.max(h, c); l = Math.min(l, c);
        res.push(chart.update(Object.assign({}, last, { c: c, h: h, l: l, v: (last.v || 0) + i })));
      }
      await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
      if (chart.isDestroyed()) return;
      var frames = chart.getStats().frames - before;
      log('1,000 updates in one go → ' + frames + ' frame' + (frames === 1 ? '' : 's') + ' drawn (' + tally(res) + ')', 'ok');
    },
  };

  /* ================= wire up controls ================= */
  SYMBOLS.forEach(function (s) { $('symbol').appendChild(el('option', { value: s.key }, s.label)); });
  $('symbol').onchange = function (e) { lab.symbol = e.target.value; load(); };
  seg('tf', TFS, '1m', function (v) { lab.tf = v; load(); });
  seg('style', STYLES, 'candles', function (v) { lab.style = v; if (lab.chart) lab.chart.applyOptions({ style: v }); }, function (v) { return v[0].toUpperCase() + v.slice(1); });
  seg('speed', SPEEDS, 1, function (v) { Object.values(lab.feeds).forEach(function (f) { f.speed = v; }); }, function (v) { return v + '×'; });
  seg('horizon', HORIZONS, 30, function (v) { lab.scenario.setHorizon(v); }, function (v) { return v + ' bars'; });
  FEATURES.forEach(function (f) {
    var b = el('button', { class: 'chip' + (f.on ? ' on' : ''), 'aria-pressed': String(f.on) });
    if (f.color) { var sw = el('span', { class: 'dev-sw' }); sw.style.background = f.color; b.appendChild(sw); }
    b.appendChild(document.createTextNode(f.label));
    b.onclick = function () { lab.featureOn[f.key] = !lab.featureOn[f.key]; toggleChip(b, lab.featureOn[f.key]); applyFeatures(); };
    $('features').appendChild(b);
  });
  $('fit').onclick = function () { if (lab.chart) lab.chart.fitContent(); };
  $('reset').onclick = function () { if (lab.chart) lab.chart.resetView(); };
  $('live').onclick = function () { if (lab.chart) lab.chart.scrollToLive(); };
  $('theme').onclick = function () {
    lab.theme = lab.theme === 'dark' ? 'light' : 'dark';
    $('theme').textContent = lab.theme === 'dark' ? 'Light chart' : 'Dark chart';
    if (lab.chart) lab.chart.applyOptions({ theme: lab.theme });
  };
  $('recreate').onclick = function () {
    if (lab.chart) { unmount(); renderStats(null); log('destroy(): chart removed with every listener, timer and frame.'); }
    else { mount(); log('createChart(): fresh chart, history reloaded.'); }
  };
  $('seq').onclick = function () { lab.seq = !lab.seq; toggleChip($('seq'), lab.seq); log('Sequence numbers: ' + (lab.seq ? 'on' : 'off')); };
  $('fill').onclick = function () { lab.autoFill = !lab.autoFill; toggleChip($('fill'), lab.autoFill); log('Auto-backfill gaps: ' + (lab.autoFill ? 'on' : 'off')); };
  document.querySelectorAll('[data-act]').forEach(function (b) { b.onclick = function () { tests[b.dataset.act](); }; });

  /* ---- stats ---- */
  var statCells = {};
  STAT_ROWS.forEach(function (r) {
    var row = el('div', { class: 'dev-stat' });
    row.appendChild(el('span', null, r[1]));
    statCells[r[0]] = row.appendChild(el('b', null, '–'));
    $('stats').appendChild(row);
  });
  function renderStats(s) { STAT_ROWS.forEach(function (r) { statCells[r[0]].textContent = s ? s[r[0]] : '–'; }); }
  setInterval(function () { if (lab.chart) renderStats(lab.chart.getStats()); }, 500);

  mount();
  log('Loaded 6 days of simulated history; live feed at ~1 event/second.');

  /* ================= browser checks (sandboxed frame) ================= */
  var checking = false;
  window.addEventListener('message', function (e) {
    if (e.origin !== 'null' || !e.data) return; // the sandbox has an opaque origin
    if (e.data.type === 'chart-core-check') {
      var r = e.data.result, li = el('li', { class: r.ok ? 'ok' : 'bad' });
      li.appendChild(el('b', null, r.ok ? 'PASS' : 'FAIL'));
      li.appendChild(document.createTextNode(' ' + r.text));
      $('results').appendChild(li);
      $('verdict').textContent = 'Running… ' + $('results').children.length + ' checked';
    }
    if (e.data.type === 'chart-core-checks') {
      checking = false;
      $('runChecks').disabled = false;
      $('verdict').className = 'dev-verdict ' + (e.data.failed ? 'bad' : 'ok');
      $('verdict').textContent = e.data.failed ? e.data.failed + ' FAILED' : 'ALL ' + e.data.results.length + ' PASSED';
    }
  });
  $('runChecks').onclick = function () {
    if (checking) return;
    checking = true;
    $('runChecks').disabled = true;
    $('runChecks').textContent = '▶ Run again';
    $('checks').hidden = false;
    $('results').innerHTML = '';
    $('verdict').className = 'dev-verdict';
    $('verdict').textContent = 'Running… 0 checked';
    var box = $('sandbox');
    box.innerHTML = '';
    var f = el('iframe', { title: 'chart-core browser checks sandbox', sandbox: 'allow-scripts', width: '840', height: '430', src: 'sandbox.html' });
    box.appendChild(f);
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  /* ================= renderer scenes (low-level pieces, no createChart) ================= */
  function walk(n, start, vol, ivMs, seed, t0) {
    t0 = t0 || Date.UTC(2026, 11, 12, 20, 0);
    var r = rng(seed), out = [], c = start;
    for (var i = 0; i < n; i++) {
      var o = c;
      c = o + (r() - 0.5) * vol;
      out.push({ t: t0 + i * ivMs, o: o, h: Math.max(o, c) + r() * vol * 0.6, l: Math.min(o, c) - r() * vol * 0.6, c: c, v: Math.round(r() * 1000) });
    }
    return out;
  }
  var M = MIN;
  var SCENES = [
    { title: '1m candles, dark, BTC-like price (axis sizes to 6-digit labels)', style: 'candles', theme: CC.darkTheme, interval: M, bars: function () { return walk(600, 101250, 60, M, 1); }, spacing: 8 },
    { title: 'Line with a 25-bar gap (line breaks, gap stays visible)', style: 'line', theme: CC.darkTheme, interval: M, bars: function () { return walk(300, 1.0842, 0.0004, M, 2).filter(function (_, i) { return i < 200 || i >= 225; }); }, spacing: 5 },
    { title: 'Area, light theme, 1h bars over ~2 months (date labels)', style: 'area', theme: CC.lightTheme, interval: 60 * M, bars: function () { return walk(1500, 2650, 12, 60 * M, 3, Date.UTC(2026, 9, 1)); }, spacing: 1.2 },
    { title: 'Zoomed in: wide candles, crisp wicks centred in bodies', style: 'candles', theme: CC.lightTheme, interval: 5 * M, bars: function () { return walk(120, 187.4, 0.6, 5 * M, 4); }, spacing: 28 },
    { title: 'Flat price (all bars equal) must not break the scale', style: 'candles', theme: CC.darkTheme, interval: M, bars: function () { return Array.from({ length: 80 }, function (_, i) { return { t: Date.UTC(2026, 11, 13, 9) + i * M, o: 42, h: 42, l: 42, c: 42 }; }); }, spacing: 8 },
    { title: 'Very zoomed out: 20,000 bars loaded, only the visible ones drawn', style: 'candles', theme: CC.darkTheme, interval: M, bars: function () { return walk(20000, 5000, 4, M, 5, Date.UTC(2026, 10, 30)); }, spacing: 0.6, timed: true },
  ];
  SCENES.forEach(function (s) {
    var fig = el('figure', { class: 'dev-scene' }), cap = el('figcaption', null, s.title), info = el('span', { class: 'dev-scene-info' });
    cap.appendChild(info);
    var box = el('div', { class: 'dev-scene-box' }), canvas = el('canvas');
    box.appendChild(canvas); fig.appendChild(cap); fig.appendChild(box);
    $('scenes').appendChild(fig);
    var rect = canvas.getBoundingClientRect();
    var store = new CC.CandleStore(), report = store.setHistory(s.bars());
    var time = new CC.TimeScale(s.interval, { barSpacing: s.spacing });
    time.scrollToTime(store.last().t, 3);
    var price = new CC.PriceScale(), renderer = new CC.CanvasRenderer(canvas, s.theme), dpr = window.devicePixelRatio || 1;
    renderer.setSize(rect.width, rect.height, dpr);
    var t0 = performance.now();
    var frame = CC.computeFrame(rect.width, rect.height, store, time, price, renderer.measureText);
    renderer.render({ store: store, time: time, price: price, frame: frame, style: s.style, tzOffsetMs: tz });
    var ms = performance.now() - t0;
    info.textContent = 'loaded ' + report.accepted + ', drawn ' + (frame.visible.end - frame.visible.start) + (s.timed ? ', ' + ms.toFixed(1) + ' ms' : '') + ' · dpr ' + dpr;
  });

  /* ================= dependency proof ================= */
  function showDeps() {
    var scripts = performance.getEntriesByType('resource').filter(function (r) { return r.initiatorType === 'script'; });
    var lib = scripts.filter(function (r) { return /chart-core\.min\.js/.test(r.name); })[0];
    var thirdParty = performance.getEntriesByType('resource').filter(function (r) { return new URL(r.name).origin !== location.origin; });
    var kb = lib && lib.encodedBodySize ? (lib.encodedBodySize / 1024).toFixed(1) + ' KB over the wire' : 'one file';
    var cells = [
      ['1', 'library file: chart-core.min.js (' + kb + ')'],
      [String(scripts.length), 'scripts on this page: the library + this page’s own app.js'],
      [String(thirdParty.length), 'requests to any other origin (CDNs, fonts, analytics)'],
      [typeof window.React === 'undefined' && typeof window.jQuery === 'undefined' ? '0' : '!', 'frameworks on window (React, jQuery…)'],
    ];
    var box = $('deps');
    cells.forEach(function (c) { var d = el('div'); d.appendChild(el('b', null, c[0])); d.appendChild(el('span', null, c[1])); box.appendChild(d); });
    var d = el('div'), ul = el('ul');
    d.appendChild(el('span', null, 'Exports on the ChartCore global'));
    ul.appendChild(el('li', null, Object.keys(CC).length + ' exports, e.g. ' + Object.keys(CC).slice(0, 6).join(', ') + '…'));
    d.appendChild(ul);
    box.appendChild(d);
  }
  if (document.readyState === 'complete') showDeps();
  else window.addEventListener('load', showDeps);
})();
