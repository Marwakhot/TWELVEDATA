// Public surface of chart-core.
// Most apps need only createChart(). The lower-level pieces are exported for custom hosts,
// tests, and as the reference for a port to another platform.

// High-level web API
export {
  createChart,
  INTERVALS,
  type ChartApi,
  type ChartOptions,
  type UpdatableOptions,
  type ChartEvents,
  type ChartStats,
  type CrosshairEvent,
  type ClickEvent,
} from './web/createChart.js';

// Built-in feature overlays
export { LevelsOverlay, type LevelsOverlayOptions } from './overlays/LevelsOverlay.js';
export { ScenarioOverlay, type ScenarioOverlayOptions } from './overlays/ScenarioOverlay.js';
export { GapOverlay } from './overlays/GapOverlay.js';
export { MovingAverageOverlay, type MovingAverageOptions } from './overlays/MovingAverageOverlay.js';
export type { Overlay, OverlayView, OverlayHost, BarSource } from './render/overlay.js';

// Platform-free core
export type { Bar, Range, PriceExtent, Rect, UpsertResult } from './core/types.js';
export { isValidBar } from './core/data/validate.js';
export { CandleStore, type LoadReport, type MergeReport } from './core/data/CandleStore.js';
export { ChartModel, DEFAULT_MAX_BARS, type ChartModelOptions, type CrosshairInfo } from './core/ChartModel.js';
export { TimeScale, type TimeScaleState, type TimeScaleOptions } from './core/scale/TimeScale.js';
export { PriceScale, type PriceScaleState, type PriceScaleOptions, type PriceScaleMode } from './core/scale/PriceScale.js';
export { priceTicks, logPriceTicks, niceStep, decimalsFor, formatPrice, type PriceTicks } from './core/scale/priceTicks.js';
export { timeTicks, formatDateTime, type TimeTick, type TickKind } from './core/scale/timeTicks.js';
export { computeFrame, computeLayout, visibleIndexRange, type Frame, type FrameOptions, type ChartLayout, type MeasureText } from './core/frame.js';
export { LiveSync, findGaps, isOlderSnapshot, type ApplyOptions, type LiveResult, type LiveStats, type Gap, type ApplyOutcome, type ResyncReport } from './core/live/LiveSync.js';
export { detectLevels, findPivots, atr, type Level, type Levels, type LevelOptions } from './core/analysis/levels.js';
export { simulateScenario, touchProbability, type Scenario, type ScenarioOptions, type ConeStep } from './core/analysis/scenario.js';
export { movingAverage, type MaKind } from './core/analysis/movingAverage.js';
export { wheelToAction, pinchStep, Inertia, VelocityTracker, type WheelAction, type Point } from './core/gestures.js';

// Web canvas backend
export { CanvasRenderer, type Scene, type SeriesStyle } from './render/CanvasRenderer.js';
export { darkTheme, lightTheme, type Theme } from './render/theme.js';
export { InputHandler, type InputTarget } from './web/input.js';
