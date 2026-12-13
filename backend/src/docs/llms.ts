// /llms.txt: a short plain-text guide for LLM agents.
export function buildLlmsTxt(base: string): string {
  return `# Live Market Charts API

> Live market charts that explain themselves: plain English for people, JSON for agents.
> Crypto streams live 24/7 (stocks/forex show last known data when their market is closed).
> Every response has "asOf" (ms UTC) and "feed" ("live" | "closed" | "connecting" | "disconnected" | "rejected" ("history" for practice)). Not financial advice.

Base URL: ${base}
Symbols: BTC-USD (or BTC%2FUSD), ETH-USD, SOL-USD, AAPL, EUR-USD, XAU-USD ... Find more: /api/symbols/search?q=gold
Timeframes (tf): 1m 5m 15m 30m 1h 4h 1d 1w. Timestamps are ms since epoch (UTC). Percent values are in percent (2.1 = 2.1%).

## The 5 most useful calls

1. Understand a chart in one call (headline, plain-English lines, trend, RSI, levels, events, drawings):
   curl "${base}/api/chart-state/BTC-USD?tf=1m"
   Pass the range a person is looking at with &from=<ms>&to=<ms>. Add &verbose=true for the visible candles.

2. Raw candles, paged backward (scroll left with before=nextBefore):
   curl "${base}/api/candles/BTC-USD?tf=5m&limit=500"

3. "What if I invest?" (Monte Carlo ranges, not predictions):
   curl -X POST "${base}/api/scenario" -H "content-type: application/json" \\
     -d '{"symbol":"BTC/USD","amount":1000,"currency":"AED","horizon":"1w","stopLossPct":10}'

4. Draw on the person's live chart (appears within ~100 ms, with a robot badge):
   curl -X POST "${base}/api/drawings" -H "content-type: application/json" \\
     -d '{"symbol":"BTC/USD","kind":"level","points":[{"t":1765612340000,"p":96800}],"text":"Support","author":{"type":"agent","name":"my-agent"}}'
   Kinds: level/note/arrow (1 point), trendline/zone/measure (2 points). Each drawing gets live analysis ("touched 3 times, still holding").

5. Follow the market live (Server-Sent Events: snapshot, candle, summary, event, drawing, alert, status):
   curl -N "${base}/api/stream?symbols=BTC/USD&tf=1m&include=summary,events,drawings,alerts"

## More
- Alerts in plain words: POST /api/alerts {"text":"tell me if bitcoin drops below 95k"}
- Explain one indicator: GET /api/explain/BTC-USD?indicator=rsi
- Support/resistance: GET /api/levels/BTC-USD ; story markers: GET /api/events/BTC-USD
- Indicator series: GET /api/indicators/BTC-USD?indicators=ema:20,rsi:14,macd:12:26:9,bb:20:2
- MCP server (streamable HTTP): ${base}/mcp  (tools: get_chart_state, get_candles, run_scenario, draw_on_chart, create_alert, ...)
- Full spec: ${base}/openapi.json ; human docs: ${base}/docs
- Errors look like {"error":{"code","message","hint"}}. Rate limit: 120 requests/min per IP (HTTP 429).
- Send a stable x-client-id header so your drawings and alerts stay yours. Only the creator can change or delete a drawing (403 not_owner). Unknown symbols return 404 unknown_symbol. An alert whose condition is already true returns 409 already_true with the current value: use a "crosses" alert instead.
`;
}
