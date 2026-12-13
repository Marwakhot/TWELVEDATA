// Practice mode: replay from a past moment, guess up/down, score. The future is never sent before it's revealed.
import { randomUUID } from 'node:crypto';
import { assetName } from '../analysis/assets.js';
import { detectEvents } from '../analysis/events.js';
import { formatPct, pctChange } from '../analysis/format.js';
import { TF_MS } from '../analysis/time.js';
import { ApiError, notFound } from '../errors.js';
import type { HistoryService } from '../market/HistoryService.js';
import type { Candle, Timeframe } from '../types.js';
import { STORIES, type Story } from './stories.js';

export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;
const CONTEXT_BARS = 200;
const MIN_FUTURE_BARS = 300;

export interface PracticeSession {
  id: string;
  symbol: string;
  tf: Timeframe;
  mode: 'random' | 'story';
  story?: Story;
  context: Candle[];
  future: Candle[];
  cursor: number;
  score: number;
  streak: number;
  bestStreak: number;
  guesses: number;
  correct: number;
  lastActive: number;
}

export interface StartInput {
  symbol?: string;
  timeframe?: Timeframe;
  mode: 'random' | 'story';
  storyId?: string;
}

const clean = (c: Candle): Candle => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, n: c.n, closed: true });

export class PracticeStore {
  private sessions = new Map<string, PracticeSession>();
  private sweeper: NodeJS.Timeout | null = null;

  constructor(
    private readonly history: HistoryService,
    private readonly rand: () => number = Math.random,
  ) {}

  startSweeper() {
    this.sweeper = setInterval(() => this.sweep(), 5 * 60_000);
    this.sweeper.unref?.();
  }

  stop() {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
  }

  stories() {
    return STORIES.map((s) => ({ ...s }));
  }

  sweep(now = Date.now()) {
    for (const [id, s] of this.sessions) if (now - s.lastActive > SESSION_TTL_MS) this.sessions.delete(id);
  }

  size() {
    return this.sessions.size;
  }

  get(id: string): PracticeSession {
    const s = this.sessions.get(id);
    if (!s || Date.now() - s.lastActive > SESSION_TTL_MS) {
      if (s) this.sessions.delete(id);
      throw notFound(`Practice session ${id} not found or expired`, 'Start a new one with POST /api/practice/start');
    }
    s.lastActive = Date.now();
    return s;
  }

  async start(input: StartInput) {
    this.sweep();
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].sort((a, b) => a.lastActive - b.lastActive)[0];
      if (oldest) this.sessions.delete(oldest.id);
    }
    let symbol = input.symbol ?? 'BTC/USD';
    let tf: Timeframe = input.timeframe ?? '1m';
    let context: Candle[];
    let future: Candle[];
    let story: Story | undefined;

    if (input.mode === 'story') {
      story = STORIES.find((s) => s.id === input.storyId) ?? (input.storyId ? undefined : STORIES[Math.floor(this.rand() * STORIES.length)]);
      if (!story) throw notFound(`Unknown story "${input.storyId}"`, `Use one of: ${STORIES.map((s) => s.id).join(', ')}`);
      symbol = story.symbol;
      tf = story.timeframe;
      const start = Date.parse(story.start);
      const end = Date.parse(story.end);
      const candles = (await this.history.getRange(symbol, tf, start - CONTEXT_BARS * TF_MS[tf], end)).filter((c) => c.closed);
      context = candles.filter((c) => c.t < start).slice(-CONTEXT_BARS);
      future = candles.filter((c) => c.t >= start);
      if (context.length < 20 || future.length < 10) {
        throw new ApiError(503, 'history_unavailable', `Not enough history for the story "${story.title}" right now.`, 'Try again in a minute, or use mode "random".');
      }
    } else {
      const page = await this.history.getCandles(symbol, tf, { limit: 1500 });
      const candles = page.candles.filter((c) => c.closed);
      if (candles.length < CONTEXT_BARS + MIN_FUTURE_BARS) {
        throw new ApiError(503, 'history_unavailable', `Not enough ${tf} history for ${symbol} (have ${candles.length}, need ${CONTEXT_BARS + MIN_FUTURE_BARS}).`, 'Try a different timeframe or symbol.');
      }
      const lo = CONTEXT_BARS;
      const hi = candles.length - MIN_FUTURE_BARS;
      const s = lo + Math.floor(this.rand() * (hi - lo + 1));
      context = candles.slice(s - CONTEXT_BARS, s);
      future = candles.slice(s);
    }

    const session: PracticeSession = {
      id: `p_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      symbol, tf, mode: input.mode, story,
      context: context.map(clean), future: future.map(clean),
      cursor: 0, score: 0, streak: 0, bestStreak: 0, guesses: 0, correct: 0,
      lastActive: Date.now(),
    };
    this.sessions.set(session.id, session);
    return {
      sessionId: session.id,
      symbol,
      timeframe: tf,
      mode: input.mode,
      story: story ? { id: story.id, title: story.title, caption: story.caption, start: story.start, end: story.end } : undefined,
      context: session.context,
      totalSteps: session.future.length,
      headline: story
        ? `Story mode: ${story.title}. ${story.caption}`
        : `Practice on ${assetName(symbol)} (${tf}): what happens next? Guess up or down.`,
    };
  }

  step(id: string, n = 1) {
    const s = this.get(id);
    const k = Math.max(1, Math.min(500, Math.floor(n)));
    const candles = s.future.slice(s.cursor, s.cursor + k);
    s.cursor += candles.length;
    return { sessionId: id, candles, cursor: s.cursor, remaining: s.future.length - s.cursor, done: s.cursor >= s.future.length };
  }

  guess(id: string, direction: 'up' | 'down', horizonBars = 10) {
    const s = this.get(id);
    const h = Math.max(1, Math.min(200, Math.floor(horizonBars)));
    if (s.cursor >= s.future.length) throw new ApiError(409, 'session_finished', 'This session has no more candles.', 'Start a new practice session.');
    const baseline = s.cursor === 0 ? s.context[s.context.length - 1].c : s.future[s.cursor - 1].c;
    const revealed = s.future.slice(s.cursor, s.cursor + h);
    const final = revealed[revealed.length - 1].c;
    const changePct = pctChange(baseline, final);
    const correct = direction === 'up' ? final > baseline : final < baseline;
    s.guesses++;
    let points = 0;
    if (correct) {
      s.correct++;
      s.streak++;
      points = 10 + 5 * (s.streak - 1);
      s.score += points;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
    } else {
      s.streak = 0;
    }
    s.cursor += revealed.length;

    const name = assetName(s.symbol);
    const seen = [...s.context, ...s.future.slice(0, s.cursor)];
    const events = detectEvents(s.symbol, s.tf, seen, { scanBars: revealed.length + 1 }).filter((e) => e.t >= revealed[0].t);
    const moved = changePct > 0 ? 'rose' : changePct < 0 ? 'fell' : 'ended flat';
    const amount = changePct === 0 ? '' : ` ${formatPct(Math.abs(changePct))}`;
    let explanation = `${name} ${moved}${amount} over the next ${revealed.length} candle${revealed.length === 1 ? '' : 's'}, so your "${direction}" guess was ${correct ? 'right' : 'wrong'}.`;
    explanation += events.length
      ? ` Along the way: ${events.slice(-3).map((e) => e.title.toLowerCase()).join('; ')}.`
      : ' No notable events were detected along the way.';

    return {
      sessionId: id,
      correct,
      direction,
      changePct: Math.round(changePct * 1000) / 1000,
      points,
      score: s.score,
      streak: s.streak,
      bestStreak: s.bestStreak,
      accuracy: Math.round((s.correct / s.guesses) * 1000) / 1000,
      revealed,
      events,
      cursor: s.cursor,
      remaining: s.future.length - s.cursor,
      done: s.cursor >= s.future.length,
      explanation,
    };
  }
}
