// Practice (replay game): random moments or famous stories; play/step/guess; score and streak.
import { create } from 'zustand';
import { api, friendlyError } from '../api/rest';
import { socket } from '../api/socket';
import type { PracticeGuess, Story } from '../api/types';
import type { Candle, Timeframe } from '../shared/types';
import { chartFeed } from './chartFeed';
import { useMarket } from './useMarket';

export type Speed = 1 | 5 | 20;

interface Session {
  id: string;
  symbol: string;
  tf: Timeframe;
  mode: 'random' | 'story';
  story?: { id: string; title: string; caption: string };
  totalSteps: number;
}

interface PracticeState {
  stories: Story[];
  active: boolean;
  starting: boolean;
  session: Session | null;
  playing: boolean;
  speed: Speed;
  cursor: number;
  remaining: number;
  done: boolean;
  score: number;
  streak: number;
  bestStreak: number;
  accuracy: number | null;
  guessing: boolean;
  revealing: boolean;
  lastResult: PracticeGuess | null;
  error: string | null;

  loadStories: () => Promise<void>;
  start: (mode: 'random' | 'story', storyId?: string) => Promise<void>;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setSpeed: (s: Speed) => void;
  step: () => Promise<void>;
  guess: (dir: 'up' | 'down') => Promise<void>;
  dismissResult: () => void;
  exit: () => void;
}

const PRACTICE_TFS: Timeframe[] = ['1m', '5m', '15m', '1h'];
let revealTimer: ReturnType<typeof setInterval> | null = null;

function stopReveal() {
  if (revealTimer) clearInterval(revealTimer);
  revealTimer = null;
}

export const usePractice = create<PracticeState>((set, get) => ({
  stories: [],
  active: false,
  starting: false,
  session: null,
  playing: false,
  speed: 1,
  cursor: 0,
  remaining: 0,
  done: false,
  score: 0,
  streak: 0,
  bestStreak: 0,
  accuracy: null,
  guessing: false,
  revealing: false,
  lastResult: null,
  error: null,

  loadStories: async () => {
    if (get().stories.length) return;
    try {
      const r = await api.stories();
      set({ stories: r.stories });
    } catch {
      // the dropdown just stays empty
    }
  },

  start: async (mode, storyId) => {
    if (get().starting) return;
    get().pause();
    stopReveal();
    set({ starting: true, error: null });
    const { symbol, tf } = useMarket.getState();
    try {
      const r = await api.practiceStart(
        mode === 'story'
          ? { mode, storyId }
          : { mode, symbol, timeframe: PRACTICE_TFS.includes(tf) ? tf : '1h' },
      );
      set({
        starting: false,
        active: true,
        session: {
          id: r.sessionId,
          symbol: r.symbol,
          tf: r.timeframe,
          mode: r.mode,
          story: r.story ? { id: r.story.id, title: r.story.title, caption: r.story.caption } : undefined,
          totalSteps: r.totalSteps,
        },
        playing: false,
        cursor: 0,
        remaining: r.totalSteps,
        done: r.totalSteps === 0,
        score: 0,
        streak: 0,
        bestStreak: 0,
        accuracy: null,
        lastResult: null,
      });
      chartFeed.enterPractice(r.symbol, r.timeframe, r.context);
    } catch (e) {
      set({ starting: false, error: friendlyError(e, "Couldn't start practice. Try again.") });
    }
  },

  play: () => {
    const s = get();
    if (!s.session || s.done || s.guessing || s.revealing) return;
    socket.send({ type: 'practice:play', sessionId: s.session.id, speed: s.speed });
    set({ playing: true, lastResult: null });
  },

  pause: () => {
    const s = get();
    if (s.session && s.playing) socket.send({ type: 'practice:pause', sessionId: s.session.id });
    if (s.playing) set({ playing: false });
  },

  togglePlay: () => (get().playing ? get().pause() : get().play()),

  setSpeed: (speed) => {
    set({ speed });
    const s = get();
    if (s.playing && s.session) socket.send({ type: 'practice:play', sessionId: s.session.id, speed });
  },

  step: async () => {
    const s = get();
    if (!s.session || s.done || s.guessing || s.revealing) return;
    s.pause();
    try {
      const r = await api.practiceStep(s.session.id, 1);
      if (get().session?.id !== r.sessionId) return;
      for (const c of r.candles) chartFeed.practiceBar(c);
      set({ cursor: r.cursor, remaining: r.remaining, done: r.done, lastResult: null });
    } catch (e) {
      set({ error: friendlyError(e, "Couldn't load the next candle.") });
    }
  },

  guess: async (dir) => {
    const s = get();
    if (!s.session || s.done || s.guessing || s.revealing) return;
    s.pause();
    set({ guessing: true, error: null, lastResult: null });
    try {
      const r = await api.practiceGuess(s.session.id, dir, 10);
      if (get().session?.id !== r.sessionId) return;
      set({ guessing: false, revealing: true });
      // Animate the revealed bars in quickly, then show the result card.
      const queue: Candle[] = [...r.revealed];
      stopReveal();
      revealTimer = setInterval(() => {
        const c = queue.shift();
        if (c) chartFeed.practiceBar(c);
        if (!queue.length) {
          stopReveal();
          set({
            revealing: false,
            lastResult: r,
            score: r.score,
            streak: r.streak,
            bestStreak: r.bestStreak,
            accuracy: r.accuracy,
            cursor: r.cursor,
            remaining: r.remaining,
            done: r.done,
          });
        }
      }, 70);
    } catch (e) {
      set({ guessing: false, error: friendlyError(e, "Couldn't check your guess. Try again.") });
    }
  },

  dismissResult: () => set({ lastResult: null }),

  exit: () => {
    get().pause();
    stopReveal();
    set({ active: false, session: null, playing: false, lastResult: null, guessing: false, revealing: false, error: null });
    chartFeed.exitPractice();
  },
}));

/** Practice candles streamed by `practice:play`. Returns cleanup. */
export function startPracticeFeed(): () => void {
  const off = socket.on('practice:candle', (m) => {
    const s = usePractice.getState();
    if (!s.active || s.session?.id !== m.sessionId) return;
    chartFeed.practiceBar(m.candle);
    usePractice.setState({ cursor: m.cursor, remaining: m.remaining, done: m.done, ...(m.done ? { playing: false } : {}) });
  });
  const offStatus = socket.onStatus((connected) => {
    // play timers live in the server-side socket session: a reconnect stops them
    if (!connected && usePractice.getState().playing) usePractice.setState({ playing: false });
  });
  return () => {
    off();
    offStatus();
  };
}
