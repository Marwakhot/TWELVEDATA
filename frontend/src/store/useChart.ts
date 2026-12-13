// Chart UI state: summary, events, levels, drawings, indicators, tools.
// Live candles never go through here: store/chartFeed.ts routes socket data straight into the ChartController.
import { create } from 'zustand';
import { socket } from '../api/socket';
import type { ChartSummary, Levels, MarketEvent } from '../api/types';
import type { IndicatorDef, PaneInfo } from '../components/Chart/controller';
import { load, save } from '../lib/storage';
import { type IndicatorKind, makeSpec } from '../shared/analysis/indicators';
import type { Drawing, DrawingKind } from '../shared/types';
import { ensureNotificationPermission, useAlerts } from './useAlerts';

export interface Selected {
  id: string;
  x: number;
  y: number;
  editing?: boolean;
}

interface ChartState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  summary: ChartSummary | null;
  events: MarketEvent[];
  levels: Levels | null;
  drawings: Drawing[];
  indicators: IndicatorDef[];
  tool: DrawingKind | null;
  selected: Selected | null;
  eventPop: { event: MarketEvent; x: number; y: number } | null;
  atLiveEdge: boolean;
  showLevels: boolean;
  showMarkers: boolean;
  /** Log price axis: equal % moves take equal height. Saved across visits. */
  logScale: boolean;
  price: number | null;
  changePct: number | null;
  /** which period changePct covers ('24h' or '1h'), or null when unknown */
  changePeriod: '24h' | '1h' | null;
  panes: PaneInfo[];
  historyLoading: boolean;
  hasMore: boolean;
  livePulse: number;
  introRunning: boolean;
  loadMs: number | null;

  setTool: (t: DrawingKind | null) => void;
  select: (s: Selected | null) => void;
  setEventPop: (p: ChartState['eventPop']) => void;
  setShowLevels: (v: boolean) => void;
  setShowMarkers: (v: boolean) => void;
  setLogScale: (v: boolean) => void;
  addIndicator: (kind: IndicatorKind, params?: number[]) => string | null;
  updateIndicator: (id: string, params: number[]) => string | null;
  removeIndicator: (id: string) => void;
  updateDrawingText: (id: string, text: string) => void;
  setDrawingAlert: (id: string, enabled: boolean) => void;
  deleteDrawing: (id: string) => void;
  clearDrawings: () => void;
}

export const OVERLAY_COLORS = ['#f59e0b', '#0ea5e9', '#a855f7', '#14b8a6', '#ec4899', '#64748b'];
const PANE_COLORS: Partial<Record<IndicatorKind, string>> = { rsi: '#7c3aed', macd: '#0ea5e9', volume: '#64748b', activity: '#64748b', atr: '#0f766e' };

function pickColor(kind: IndicatorKind, used: IndicatorDef[]): string {
  if (PANE_COLORS[kind] && kind !== 'sma' && kind !== 'ema' && kind !== 'bb') return PANE_COLORS[kind]!;
  const taken = new Set(used.map((d) => d.color));
  return OVERLAY_COLORS.find((c) => !taken.has(c)) ?? OVERLAY_COLORS[used.length % OVERLAY_COLORS.length];
}

function defsFromKeys(keys: string[]): IndicatorDef[] {
  const out: IndicatorDef[] = [];
  for (const k of keys) {
    try {
      const [name, ...rest] = k.split(':');
      const spec = makeSpec(name as IndicatorKind, rest.map(Number));
      if (out.some((d) => d.id === spec.key)) continue;
      out.push({ id: spec.key, spec, color: pickColor(spec.kind, out) });
    } catch {
      // skip invalid stored entries
    }
  }
  return out;
}

const PANE_KINDS: IndicatorKind[] = ['rsi', 'macd', 'volume', 'activity', 'atr'];

export const useChart = create<ChartState>((set, get) => ({
  status: 'loading',
  error: null,
  summary: null,
  events: [],
  levels: null,
  drawings: [],
  indicators: defsFromKeys(load<string[]>('lmc.indicators', ['ema:20', 'volume'])),
  tool: null,
  selected: null,
  eventPop: null,
  atLiveEdge: true,
  showLevels: load<boolean>('lmc.levels', true),
  showMarkers: true,
  logScale: load<boolean>('lmc.log', false),
  price: null,
  changePct: null,
  changePeriod: null,
  panes: [],
  historyLoading: false,
  hasMore: true,
  livePulse: 0,
  introRunning: false,
  loadMs: null,

  setTool: (tool) => set({ tool, selected: null, eventPop: null }),
  select: (selected) => set({ selected, eventPop: null }),
  setEventPop: (eventPop) => set({ eventPop, selected: null }),
  setShowLevels: (showLevels) => {
    save('lmc.levels', showLevels);
    set({ showLevels });
  },
  setShowMarkers: (showMarkers) => set({ showMarkers }),
  setLogScale: (logScale) => {
    save('lmc.log', logScale);
    set({ logScale });
  },

  addIndicator: (kind, params) => {
    try {
      const spec = makeSpec(kind, params);
      const cur = get().indicators;
      if (cur.some((d) => d.id === spec.key)) return null;
      // one pane per pane-kind: replace an existing one of the same kind (e.g. RSI 14 → RSI 21)
      const base = PANE_KINDS.includes(kind) ? cur.filter((d) => d.spec.kind !== kind && !(kind === 'volume' && d.spec.kind === 'activity')) : cur;
      const next = [...base, { id: spec.key, spec, color: pickColor(kind, base) }];
      set({ indicators: next });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Invalid parameters';
    }
  },

  updateIndicator: (id, params) => {
    const cur = get().indicators;
    const old = cur.find((d) => d.id === id);
    if (!old) return null;
    try {
      const spec = makeSpec(old.spec.kind, params);
      if (spec.key === id) return null;
      if (cur.some((d) => d.id === spec.key)) return 'That indicator is already on the chart.';
      set({ indicators: cur.map((d) => (d.id === id ? { id: spec.key, spec, color: d.color } : d)) });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Invalid parameters';
    }
  },

  removeIndicator: (id) => set({ indicators: get().indicators.filter((d) => d.id !== id) }),

  updateDrawingText: (id, text) => {
    set({ drawings: get().drawings.map((d) => (d.id === id ? { ...d, text } : d)) });
    if (!isLocal(id)) socket.send({ type: 'drawing:upsert', drawing: { id, text } });
  },

  setDrawingAlert: (id, enabled) => {
    set({ drawings: get().drawings.map((d) => (d.id === id ? { ...d, alert: { enabled, direction: 'cross' } } : d)) });
    if (isLocal(id)) return;
    socket.send({ type: 'drawing:upsert', drawing: { id, alert: enabled ? { enabled: true, direction: 'cross' } : null } });
    if (enabled) {
      void ensureNotificationPermission();
      useAlerts.getState().pushToast({ kind: 'success', title: '🔔 Alert set', body: "We'll tell you when the price crosses this drawing." });
    }
  },

  deleteDrawing: (id) => {
    set({ drawings: get().drawings.filter((d) => d.id !== id), selected: get().selected?.id === id ? null : get().selected });
    if (!isLocal(id)) socket.send({ type: 'drawing:delete', id });
  },

  clearDrawings: () => {
    const all = get().drawings;
    set({ drawings: [], selected: null });
    for (const d of all) if (!isLocal(d.id)) socket.send({ type: 'drawing:delete', id: d.id });
    if (all.length) useAlerts.getState().pushToast({ kind: 'info', title: `Cleared ${all.length} drawing${all.length === 1 ? '' : 's'}` });
  },
}));

/** Drawings made locally (not yet saved on the server) have ids starting with local_. */
export const isLocal = (id: string) => id.startsWith('local_');
