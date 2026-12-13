import type { FastifyBaseLogger } from 'fastify';
import type { Bus } from './bus.js';
import type { Config } from './config.js';
import type { FeedManager } from './feed/FeedManager.js';
import type { CandleEngine } from './market/CandleEngine.js';
import type { ChartService } from './market/ChartService.js';
import type { HistoryService } from './market/HistoryService.js';
import type { InsightService } from './market/InsightService.js';
import type { RestClient } from './market/RestClient.js';
import type { ScenarioAsk } from './market/ScenarioAsk.js';
import type { ScenarioService } from './market/ScenarioService.js';
import type { SymbolService } from './market/SymbolService.js';
import type { ClientHub } from './realtime/ClientHub.js';
import type { SseHub } from './realtime/sse.js';
import type { AlertStore } from './state/AlertStore.js';
import type { DrawingStore } from './state/DrawingStore.js';
import type { PracticeStore } from './state/PracticeStore.js';

/** Every service, wired once in app.ts and handed to routes, realtime and MCP. */
export interface AppContext {
  config: Config;
  log: FastifyBaseLogger;
  bus: Bus;
  rest: RestClient;
  symbols: SymbolService;
  engine: CandleEngine;
  history: HistoryService;
  feed: FeedManager;
  insight: InsightService;
  chart: ChartService;
  scenario: ScenarioService;
  ask: ScenarioAsk;
  drawings: DrawingStore;
  alerts: AlertStore;
  practice: PracticeStore;
  hub: ClientHub;
  sse: SseHub;
  startedAt: number;
}
