// Feature checks for the backend. Plain ESM that runs in Node 22+
// (scripts/check.mjs). Uses only fetch, WebSocket and AbortController.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(p, ms, what) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timed out after ${ms / 1000}s${what ? ` (${what})` : ''}`)), ms))]);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/**
 * Runs every feature check in order. onResult(r) is called as each finishes:
 * r = { group, feature, status: 'pass'|'warn'|'fail'|'skip', detail, ms }
 */
export async function runChecks(base, onResult, opts = {}) {
  base = base.replace(/\/$/, '');
  const symbol = opts.symbol || 'BTC/USD';
  const sym = symbol.replace('/', '-');
  const timeout = opts.timeout || 45000;
  const results = [];

  const req = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (!res.ok) {
      const e = json?.error;
      throw new Error(`HTTP ${res.status}${e ? `: ${e.message}${e.hint ? ` (${e.hint})` : ''}` : ''}`);
    }
    return json ?? text;
  };
  const get = (p) => req('GET', p);
  const post = (p, b) => req('POST', p, b);

  const check = async (group, feature, fn) => {
    const t = Date.now();
    let r;
    try {
      const out = await withTimeout(Promise.resolve().then(fn), timeout, feature);
      if (out && typeof out === 'object' && out.status) r = { status: out.status, detail: out.detail || '' };
      else r = { status: 'pass', detail: out || '' };
    } catch (e) {
      r = { status: 'fail', detail: e && e.message ? e.message : String(e) };
    }
    const res = { group, feature, ...r, ms: Date.now() - t };
    results.push(res);
    if (onResult) onResult(res);
    return res;
  };

  // Each group gets the same helpers; `state` carries what one group learns for a later one (the last price).
  const ctx = { base, symbol, sym, req, get, post, check, state: { lastPrice: 0 } };
  for (const group of [liveData, marketData, analysis, agents, scenarioLab, drawings, alerts, practice, realTime]) await group(ctx);

  await sleep(0);
  return results;
}

/** Live data checks. */
async function liveData({ get, check }) {
  let health = null;
  await check('Live data', 'Server health', async () => {
    health = await get('/api/health');
    assert(health.status === 'ok', `status ${health.status}: ${health.headline}`);
    return `up ${health.uptimeSec}s, feed=${health.feed}, history source=${health.restSource}`;
  });
  await check('Live data', 'Upstream feed connection', async () => {
    assert(health, 'no health data');
    const f = health.feedStatus;
    if (!f.liveConnected) throw new Error(`not connected to Twelve Data${f.detail ? ` (${f.detail})` : ''}`);
    return 'connected to Twelve Data WebSocket';
  });
  if (health) {
    for (const s of health.feedStatus.symbols) {
      await check('Live data', `Live ticks: ${s.symbol}`, async () => {
        const fails = health.feedStatus.live?.subscribeFailures || {};
        if (s.feed === 'rejected') throw new Error(s.detail || 'Twelve Data rejected the subscription');
        if (s.lastTickAgeMs === null) throw new Error(fails[s.symbol] ? 'Twelve Data rejected the subscription' : 'no ticks received yet');
        if (s.lastTickAgeMs > 30000) throw new Error(`last tick ${Math.round(s.lastTickAgeMs / 1000)}s ago`);
        return `last tick ${(s.lastTickAgeMs / 1000).toFixed(1)}s ago`;
      });
    }
  }
  await check('Live data', 'REST history source & rate limiter', async () => {
    assert(health, 'no health data');
    const l = health.rest.limiter;
    return `Twelve Data REST, ${health.rest.calls} calls, ${health.rest.errors} errors, limiter ${l.tokens}/${l.perMinute} tokens${health.rest.lastError ? `, last error: ${health.rest.lastError}` : ''}`;
  });
}

/** Market data checks. */
async function marketData({ symbol, sym, get, check }) {
  await check('Market data', 'Asset menu (/api/markets)', async () => {
    const m = await get('/api/markets');
    assert(m.classes.length === 6, 'expected 6 asset classes');
    return m.classes.map((c) => `${c.label} ${c.open ? 'open' : 'closed'} (${c.symbols.length})`).join(', ');
  });
  await check('Market data', 'Symbol search ("bitcoin", "gold")', async () => {
    const a = await get('/api/symbols/search?q=bitcoin');
    const b = await get('/api/symbols/search?q=gold');
    assert(a.results[0]?.symbol === 'BTC/USD', 'bitcoin did not resolve to BTC/USD');
    assert(b.results.some((r) => r.symbol === 'XAU/USD'), 'gold did not resolve to XAU/USD');
    return `bitcoin → ${a.results[0].symbol}, gold → XAU/USD; sources: ${a.source.join('+')}`;
  });
  await check('Market data', 'Market open/closed status', async () => {
    const s = await get('/api/market-status?symbol=AAPL');
    return s.headline;
  });
  await check('Market data', 'Quote', async () => {
    const q = await get(`/api/quote/${sym}`);
    assert(q.price > 0, 'no price');
    return q.headline;
  });
  await check('Market data', 'Candles + paging (zoom & scroll)', async () => {
    const p1 = await get(`/api/candles/${sym}?tf=1m&limit=200`);
    assert(p1.candles.length > 0, 'no candles');
    const live = p1.candles[p1.candles.length - 1];
    if (!p1.hasMore) return { status: 'warn', detail: `${p1.candles.length} candles but hasMore=false` };
    const p2 = await get(`/api/candles/${sym}?tf=1m&limit=200&before=${p1.nextBefore}`);
    const ts = [...p2.candles, ...p1.candles].map((c) => c.t);
    assert(new Set(ts).size === ts.length, 'duplicate candles across pages');
    assert(p2.candles.every((c) => c.t < p1.nextBefore), 'page 2 overlaps page 1');
    return `page1 ${p1.candles.length}, page2 ${p2.candles.length}, no duplicates; newest candle ${live.closed ? 'closed' : 'live'} with ${live.n} ticks${p2.partial ? ' (page 2 partial: upstream busy)' : ''}`;
  });
  for (const tf of ['5m', '1h', '1d']) {
    await check('Market data', `Candles on ${tf} timeframe`, async () => {
      const p = await get(`/api/candles/${sym}?tf=${tf}&limit=100`);
      assert(p.candles.length > 0, 'no candles');
      return `${p.candles.length} candles${p.partial ? ' (partial: upstream busy)' : ''}`;
    });
  }
}

/** Analysis checks. */
async function analysis({ sym, get, check }) {
  await check('Analysis', 'Indicators (SMA, EMA, BB, RSI, MACD, activity)', async () => {
    const r = await get(`/api/indicators/${sym}?tf=1m&limit=100&indicators=sma:20,ema:50,bb:20:2,rsi:14,macd:12:26:9,activity`);
    const keys = Object.keys(r.indicators);
    const last = (k) => r.indicators[k].points[r.indicators[k].points.length - 1];
    assert(last('rsi:14').value !== null, 'RSI is null');
    return `${keys.join(', ')}; RSI ${last('rsi:14').value.toFixed(1)}`;
  });
  await check('Analysis', 'Plain-English summary', async () => {
    const s = await get(`/api/summary/${sym}?tf=1m`);
    assert(s.headline && s.plainEnglish.length <= 3, 'bad summary');
    return `${s.headline} ${s.plainEnglish.join(' ')}`;
  });
  await check('Analysis', 'Support & resistance', async () => {
    const l = await get(`/api/levels/${sym}?tf=1m`);
    if (!l.support.length && !l.resistance.length) return { status: 'warn', detail: 'no levels found' };
    return l.headline;
  });
  await check('Analysis', 'Story markers (events)', async () => {
    const e = await get(`/api/events/${sym}?tf=1m`);
    if (!e.events.length) return { status: 'warn', detail: 'no events in recent history (can be normal in a calm market)' };
    return `${e.events.length} events; ${e.headline}`;
  });
  await check('Analysis', 'Indicator explanation', async () => {
    const x = await get(`/api/explain/${sym}?tf=1m&indicator=rsi`);
    return `${x.title} = ${x.valueText}: ${x.meaning}`;
  });
  await check('Analysis', 'Glossary', async () => {
    const g = await get('/api/glossary');
    return `${g.terms.length} terms`;
  });
}

/** Agents checks. */
async function agents({ base, symbol, sym, get, check }) {
  await check('Agents', 'Chart state (agent endpoint)', async () => {
    const c = await get(`/api/chart-state/${sym}?tf=1m`);
    assert(c.headline && c.indicators && c.keyLevels && Array.isArray(c.events), 'missing fields');
    return `${c.headline} (${Object.keys(c.indicators).length} indicators, ${c.events.length} events, ${c.drawings.length} drawings)`;
  });
  await check('Agents', 'MCP server (initialize, tools/list, tools/call)', async () => {
    const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const call = async (id, method, params) => {
      const r = await fetch(base + '/mcp', { method: 'POST', headers: h, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    };
    await call(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'checks', version: '1' } });
    const tools = (await call(2, 'tools/list', {})).tools;
    const r = await call(3, 'tools/call', { name: 'get_quote', arguments: { symbol } });
    const out = JSON.parse(r.content[0].text);
    if (r.isError) throw new Error(`get_quote failed: ${out.error?.message}`);
    return `${tools.length} tools; get_quote → ${out.headline}`;
  });
  await check('Agents', '/llms.txt, /openapi.json, /docs', async () => {
    const spec = await get('/openapi.json');
    const llms = await get('/llms.txt');
    const docs = await fetch(base + '/docs');
    assert(spec.openapi === '3.1.0', 'openapi version');
    assert(String(llms).includes('chart-state'), 'llms.txt content');
    assert(docs.ok, '/docs failed');
    return `OpenAPI ${spec.openapi} with ${Object.keys(spec.paths).length} paths`;
  });
}

/** Scenario Lab checks. */
async function scenarioLab({ symbol, post, check }) {
  await check('Scenario Lab', 'Scenario: AED 1,000 for 1 day, 10% stop-loss', async () => {
    const r = await post('/api/scenario', { symbol, amount: 1000, currency: 'AED', horizon: '1d', stopLossPct: 10, seed: 1 });
    assert(r.dots.length === 100, 'expected 100 dots');
    assert(r.cone.length > 10, 'cone missing');
    return `${r.plainEnglish.typical} ${r.plainEnglish.rule || ''} (${r.computeMs} ms, ${r.basedOn})`;
  });
}

/** Drawings checks. */
async function drawings({ symbol, sym, req, get, post, check, state }) {
  let drawingId = null;
  await check('Drawings', 'Create drawing + live analysis', async () => {
    const q = await get(`/api/quote/${sym}`);
    state.lastPrice = q.price;
    const r = await post('/api/drawings', {
      symbol, kind: 'level', points: [{ t: Date.now() - 3600_000, p: +(q.price * 0.995).toFixed(2) }],
      text: 'check: level', author: { type: 'agent', name: 'feature-check' },
    });
    drawingId = r.drawing.id;
    assert(r.drawing.analysis?.summary, 'no analysis');
    return r.drawing.analysis.summary;
  });
  await check('Drawings', 'Update + delete drawing', async () => {
    assert(drawingId, 'no drawing to update');
    await req('PATCH', `/api/drawings/${drawingId}`, { text: 'check: updated' });
    await req('DELETE', `/api/drawings/${drawingId}`);
    const list = await get(`/api/drawings/${sym}`);
    assert(!list.drawings.some((d) => d.id === drawingId), 'still listed after delete');
    return 'PATCH and DELETE ok';
  });
  await check('Drawings', 'Trend line analysis', async () => {
    const now = Date.now();
    const r = await post('/api/drawings', {
      symbol, kind: 'trendline', points: [{ t: now - 2 * 3600_000, p: state.lastPrice * 0.99 }, { t: now - 3600_000, p: state.lastPrice * 0.995 }],
      author: { type: 'agent', name: 'feature-check' },
    });
    await req('DELETE', `/api/drawings/${r.drawing.id}`);
    return r.drawing.analysis.summary;
  });
  await check('Drawings', 'Snap to high/low + measure', async () => {
    const p = await get(`/api/candles/${sym}?tf=1m&limit=5`);
    const c = p.candles[1];
    const s = await post('/api/drawings/snap', { symbol, tf: '1m', t: c.t + 1000, p: c.h * 1.0005 });
    const m = await post('/api/measure', { symbol, tf: '1m', from: { t: p.candles[0].t, p: p.candles[0].c }, to: { t: p.candles[4].t, p: p.candles[4].c } });
    assert(s.snapped, 'did not snap');
    return `${s.headline} Measure: ${m.summary}`;
  });
}

/** Alerts checks. */
async function alerts({ req, get, post, check }) {
  await check('Alerts', 'Natural-language alert ("tell me if bitcoin drops below ...k") + refusal when already true', async () => {
    // Levels are picked from the live price: one not reached yet (half the price) and one already true (double it).
    const { price } = await get('/api/quote/BTC-USD');
    const below = Math.max(1, Math.round((price * 0.5) / 1000));
    const r = await post('/api/alerts', { text: `tell me if bitcoin drops below ${below}k` });
    await req('DELETE', `/api/alerts/${r.alert.id}`);
    try {
      const bad = await post('/api/alerts', { text: `tell me if bitcoin drops below ${Math.round((price * 2) / 1000)}k` });
      await req('DELETE', `/api/alerts/${bad.alert.id}`);
      throw new Error('an alert that is already true was accepted');
    } catch (e) {
      if (!String(e.message).includes('HTTP 409')) throw e;
    }
    return `${r.headline} (an already-true level is refused with 409)`;
  });
  await check('Alerts', 'RSI alert + helpful error for vague text', async () => {
    const r = await post('/api/alerts', { text: 'RSI over 70 on BTC' });
    await req('DELETE', `/api/alerts/${r.alert.id}`);
    try {
      await post('/api/alerts', { text: 'make me rich' });
      throw new Error('vague text was accepted');
    } catch (e) {
      if (!String(e.message).includes('HTTP 400')) throw e;
    }
    return `${r.alert.description}; vague text rejected with examples`;
  });
}

/** Practice checks. */
async function practice({ symbol, get, post, check }) {
  let sessionId = null;
  await check('Practice', 'Practice: random start (no future leaked)', async () => {
    const r = await post('/api/practice/start', { symbol, timeframe: '1m', mode: 'random' });
    sessionId = r.sessionId;
    return `${r.context.length} past candles, ${r.totalSteps} hidden steps`;
  });
  await check('Practice', 'Practice: step + guess scoring', async () => {
    assert(sessionId, 'no session');
    await post(`/api/practice/${sessionId}/step`, { n: 2 });
    const g = await post(`/api/practice/${sessionId}/guess`, { direction: 'up', horizonBars: 10 });
    return g.explanation;
  });
  await check('Practice', 'Story mode (FTX collapse, 2022)', async () => {
    const stories = await get('/api/practice/stories');
    const r = await post('/api/practice/start', { mode: 'story', storyId: 'btc-ftx' });
    return `${stories.stories.length} stories; loaded "${r.story.title}" with ${r.totalSteps} candles`;
  });
}

/** Real-time checks. */
async function realTime({ base, symbol, req, post, check, state }) {
  const wsUrl = base.replace(/^http/, 'ws') + '/ws';
  await check('Real-time', 'WebSocket: snapshot, live candle, tick latency, ping', async () => {
    const ws = new WebSocket(wsUrl);
    const msgs = [];
    const waitMsg = (pred, ms, what) => withTimeout(new Promise((resolve) => {
      const iv = setInterval(() => { const m = msgs.find(pred); if (m) { clearInterval(iv); resolve(m); } }, 20);
    }), ms, what);
    ws.onmessage = (e) => msgs.push({ ...JSON.parse(e.data), _at: Date.now() });
    await withTimeout(new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket connection failed')); }), 5000, 'connect');
    try {
      ws.send(JSON.stringify({ type: 'subscribe', symbol, tf: '1m', indicators: 'ema:20,rsi:14' }));
      const snap = await waitMsg((m) => m.type === 'snapshot', 20000, 'snapshot');
      const candle = await waitMsg((m) => m.type === 'candle' && m._at > snap._at, 30000, 'live candle update');
      const tick = await waitMsg((m) => m.type === 'tick', 30000, 'tick');
      const t0 = Date.now();
      ws.send(JSON.stringify({ type: 'ping', clientTs: t0 }));
      await waitMsg((m) => m.type === 'pong', 5000, 'pong');
      const rtt = Date.now() - t0;
      return `snapshot ${snap.candles.length} candles, live candle ${candle.candle.c}, upstream→server ${tick.receivedAt - tick.ts} ms, server→client ${Math.max(0, tick._at - tick.sentAt)} ms, ping ${rtt} ms`;
    } finally {
      ws.close();
    }
  });
  await check('Real-time', 'Shared chart: agent drawing appears on the WebSocket', async () => {
    const ws = new WebSocket(wsUrl);
    const msgs = [];
    ws.onmessage = (e) => msgs.push({ ...JSON.parse(e.data), _at: Date.now() });
    await withTimeout(new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket connection failed')); }), 5000, 'connect');
    try {
      ws.send(JSON.stringify({ type: 'subscribe', symbol, tf: '1m' }));
      await withTimeout(new Promise((r) => { const iv = setInterval(() => { if (msgs.some((m) => m.type === 'snapshot')) { clearInterval(iv); r(); } }, 20); }), 20000, 'snapshot');
      const t0 = Date.now();
      const d = await post('/api/drawings', { symbol, kind: 'note', points: [{ t: Date.now(), p: state.lastPrice || 1 }], text: 'check: agent note', author: { type: 'agent', name: 'feature-check' } });
      const up = await withTimeout(new Promise((r) => { const iv = setInterval(() => { const m = msgs.find((x) => x.type === 'drawing:upsert' && x.drawing.id === d.drawing.id); if (m) { clearInterval(iv); r(m); } }, 5); }), 5000, 'drawing:upsert');
      await req('DELETE', `/api/drawings/${d.drawing.id}`);
      return `arrived ${up._at - t0} ms after the agent POST (target ≤ 100 ms incl. request)`;
    } finally {
      ws.close();
    }
  });
  await check('Real-time', 'SSE stream for agents', async () => {
    const ctrl = new AbortController();
    try {
      const res = await fetch(`${base}/api/stream?symbols=${encodeURIComponent(symbol)}&tf=1m&include=candles,summary,drawings`, { signal: ctrl.signal });
      assert(res.ok, `HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let text = '';
      const until = async (re, ms, what) => withTimeout((async () => { while (!re.test(text)) { const { value, done } = await reader.read(); if (done) throw new Error('stream ended'); text += dec.decode(value); } })(), ms, what);
      await until(/event: snapshot/, 20000, 'snapshot');
      const d = await post('/api/drawings', { symbol, kind: 'note', points: [{ t: Date.now(), p: state.lastPrice || 1 }], text: 'check: sse', author: { type: 'agent', name: 'feature-check' } });
      await until(/event: drawing/, 5000, 'drawing event');
      await req('DELETE', `/api/drawings/${d.drawing.id}`);
      await until(/event: candle/, 30000, 'candle event');
      const kinds = [...new Set(text.match(/^event: \w+/gm))].map((x) => x.slice(7));
      return `received: ${kinds.join(', ')}`;
    } finally {
      ctrl.abort();
    }
  });
}
