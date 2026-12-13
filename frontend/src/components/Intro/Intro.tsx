// Opening animation, ported from the HAVEN dashboard intro: a deck of section cards
// flips away to reveal the Openbell wordmark, with an optional Web Audio score.
// Plays once per browser session.
import { useEffect, useRef, useState } from 'react';
import './intro.css';

const SEEN_KEY = 'openbell-intro-seen';
const SOUND_KEY = 'openbell-sound';
const NAME = 'openbell';

const FILES = [
  { t: 'Home', s: 'Markets at a glance', bg: '#f6f4f1', fg: '#121212', b: ['#8db7e6', '#cfe0f2'], bar: ['openbell', '[ menu ]', 'home'] },
  { t: 'Charts', s: 'Live candles · draw & annotate', bg: '#f2c7d4', fg: '#2a1420', b: ['#f4a26b', '#fff'], bar: ['openbell', 'pro', 'charts'] },
  { t: 'Indicators', s: 'Overlays · panes · alerts', bg: '#141416', fg: '#f3f1ee', b: ['#a99cf2', '#f4a26b'], bar: ['openbell', 'studies', 'indicators'] },
  { t: 'Practice', s: 'Replay the tape · trade the past', bg: '#f5d22e', fg: '#1a1505', b: ['#f2542d', '#fff3b0'], bar: ['openbell', 'replay', 'practice'] },
  { t: 'Scenario Lab', s: 'Ask in a sentence', bg: '#f7dfb6', fg: '#2b1d0a', b: ['#efbd5a', '#ec8fae'], bar: ['openbell', 'lab', 'scenario'] },
  { t: 'Agents', s: 'Watchers that never sleep', bg: '#fbfaf8', fg: '#121212', b: ['#ec8fae', '#f4a26b'], bar: ['openbell', '[ menu ]', 'agents'] },
];

/* ---------- sound ---------- */
type Tone = { type?: OscillatorType; detune?: number; gain?: number; attack?: number; lp?: [number, number]; wet?: number };
class Score {
  ctx: AudioContext | null = null;
  master!: GainNode;
  verb!: ConvolverNode;
  init(muted: boolean) {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 3);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.verb.connect(wet);
    wet.connect(this.master);
    return ctx;
  }
  tone(f: number, t: number, dur: number, o: Tone = {}) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.value = f;
    if (o.detune) osc.detune.value = o.detune;
    const peak = o.gain ?? 0.08;
    const att = o.attack ?? 0.008;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (o.lp) {
      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.setValueAtTime(o.lp[0], t);
      f2.frequency.linearRampToValueAtTime(o.lp[1], t + dur * 0.6);
      osc.connect(f2);
      node = f2;
    }
    node.connect(g);
    g.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = o.wet ?? 0.6;
    g.connect(send);
    send.connect(this.verb);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
  whoosh(t: number, dur = 0.22, gain = 0.035) {
    const ctx = this.ctx!;
    const n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = b;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    const s = ctx.createGain();
    s.gain.value = 0.4;
    g.connect(s);
    s.connect(this.verb);
    src.start(t);
  }
  pad(t: number) {
    [73.42, 146.83, 220.0, 329.63, 369.99].forEach((f, i) =>
      this.tone(f, t, 4.2, { type: i ? 'triangle' : 'sine', gain: i ? 0.03 : 0.05, attack: 0.9, wet: 0.8, lp: [300, 2000], detune: i % 2 ? 4 : -4 }),
    );
  }
  tick(t: number, i: number) {
    const T = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
    this.tone(T[i % T.length], t, 0.7, { gain: 0.05, wet: 0.7 });
    this.tone(T[i % T.length] * 2, t, 0.25, { gain: 0.012, wet: 0.5 });
    this.whoosh(t - 0.04);
  }
  bell(t: number) {
    [440.0, 554.37, 659.25, 739.99, 880.0].forEach((f, i) => {
      this.tone(f, t + i * 0.07, 2.6, { gain: 0.045, wet: 0.9 });
      this.tone(f * 2.01, t + i * 0.07, 1.2, { gain: 0.008, wet: 0.9 });
    });
    this.tone(73.42, t, 2.4, { gain: 0.06, attack: 0.05, wet: 0.6 });
  }
  fadeOut() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(0, t + 2.2);
  }
}

function seen() {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function Intro() {
  const [show, setShow] = useState(() => !seen());
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem(SOUND_KEY) === 'off';
    } catch {
      return false;
    }
  });
  const [gate, setGate] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const brand = useRef<HTMLDivElement>(null);
  const state = useRef({ running: false, finished: false, timers: [] as number[], score: new Score(), muted });
  state.current.muted = muted;

  const finish = () => {
    const s = state.current;
    if (s.finished) return;
    s.finished = true;
    s.timers.forEach(clearTimeout);
    s.timers = [];
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
    setGate(false);
    const cards = deck.current ? ([...deck.current.children] as HTMLElement[]) : [];
    const last = cards[cards.length - 1];
    if (last) {
      last.style.transition = 'transform 800ms cubic-bezier(.7,0,.2,1), opacity 700ms ease, filter 700ms ease';
      last.style.transform = 'translate3d(0,0,260px) scale(1.6)';
      last.style.opacity = '0';
      last.style.filter = 'blur(6px)';
    }
    if (root.current) {
      root.current.style.transition = 'opacity 700ms ease 150ms';
      root.current.style.opacity = '0';
    }
    s.score.fadeOut();
    window.setTimeout(() => setShow(false), 1000);
  };

  const run = () => {
    const s = state.current;
    if (s.running || !deck.current) return;
    s.running = true;
    setGate(false);
    const cards = [...deck.current.children] as HTMLElement[];
    const sc = s.score;
    const T = sc.ctx && !s.muted ? sc.ctx.currentTime + 0.05 : null;
    const at = (ms: number, fn: () => void) => s.timers.push(window.setTimeout(fn, ms));
    const slot = (i: number) => `translate3d(0, ${-i * 15}px, ${-i * 34}px) scale(${1 - i * 0.018})`;
    const place = (c: HTMLElement, i: number, ms = 450) => {
      c.style.transition = `transform ${ms}ms cubic-bezier(.2,.8,.2,1), opacity 400ms ease, filter 500ms ease`;
      c.style.transform = slot(i);
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cards.slice(0, -1).forEach((c) => (c.style.opacity = '0'));
      if (T !== null) sc.bell(T);
      at(50, () => brand.current?.classList.add('show'));
      at(1800, finish);
      return;
    }
    cards.forEach((c) => {
      c.style.transition = 'none';
      c.style.transform = 'translate3d(0, 75vh, 0) rotateX(-25deg)';
      c.style.opacity = '0';
    });
    void deck.current.offsetWidth;
    cards.forEach((c, i) => {
      const k = cards.length - 1 - i;
      c.style.transition = `transform 900ms cubic-bezier(.2,.8,.2,1) ${k * 55}ms, opacity 500ms ease ${k * 55}ms`;
      c.style.transform = slot(i);
      c.style.opacity = '1';
    });
    if (T !== null) sc.pad(T);
    const FLIP0 = 1050;
    const STEP = 240;
    FILES.forEach((_, f) => {
      at(FLIP0 + f * STEP, () => {
        const c = cards[f];
        c.style.transition = 'transform 520ms cubic-bezier(.55,.06,.68,.19), filter 520ms ease, opacity 400ms ease';
        c.style.transform = slot(0) + ' rotateX(-86deg)';
        c.style.filter = 'brightness(.8)';
        if (f > 0) cards[f - 1].style.opacity = '0';
        cards.slice(f + 1).forEach((cc, j) => place(cc, j, 420));
      });
      if (T !== null) sc.tick(T + (FLIP0 + f * STEP) / 1000, f);
    });
    const REVEAL = FLIP0 + FILES.length * STEP + 220;
    at(REVEAL, () => {
      cards[FILES.length - 1].style.opacity = '0';
      brand.current?.classList.add('show');
    });
    if (T !== null) sc.bell(T + REVEAL / 1000);
    at(REVEAL + 1250, finish);
  };

  // Start: play straight away if audio may run (or is muted), otherwise wait for a tap/key.
  useEffect(() => {
    if (!show) return;
    const s = state.current;
    const ctx = s.muted ? null : s.score.init(false);
    if (!ctx || ctx.state === 'running') {
      run();
      return;
    }
    setGate(true);
    const begin = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('.intro-foot')) return;
      off();
      ctx.resume().then(run, run);
    };
    const off = () => {
      window.removeEventListener('pointerdown', begin);
      window.removeEventListener('keydown', begin);
    };
    window.addEventListener('pointerdown', begin);
    window.addEventListener('keydown', begin);
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  useEffect(
    () => () => {
      state.current.timers.forEach(clearTimeout);
      state.current.timers = [];
      state.current.running = false; // lets StrictMode's remount replay it
    },
    [],
  );

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem(SOUND_KEY, next ? 'off' : 'on');
    } catch {
      /* ignore */
    }
    const sc = state.current.score;
    if (next) {
      if (sc.ctx) sc.master.gain.value = 0;
      if (!state.current.running) {
        state.current.muted = true;
        run();
      }
    } else {
      const c = sc.init(false);
      if (c) {
        void c.resume();
        sc.master.gain.value = 0.7;
      }
    }
  };

  if (!show) return null;
  const n = FILES.length + 1;
  return (
    <div id="intro" ref={root} aria-label="Welcome to Openbell">
      <div className={`gate${gate ? '' : ' hidden'}`} role="button" tabIndex={0}>
        <div className="gate-in">
          <div className="g-name">{NAME}</div>
          <div className="g-hint">Press any key or tap to begin</div>
        </div>
      </div>
      <div className="stage">
        <div className="deck" ref={deck}>
          {FILES.map((f, i) => (
            <div key={f.t} className="fc" style={{ background: f.bg, color: f.fg, zIndex: n - i, opacity: 0 }}>
              <div className="blob" style={{ width: '60%', height: '80%', right: '-8%', top: '-12%', background: f.b[0], opacity: 0.75 }} />
              <div className="blob" style={{ width: '40%', height: '50%', left: '20%', bottom: '-20%', background: f.b[1], opacity: 0.6 }} />
              <div className="fc-bar">
                {f.bar.map((b) => (
                  <span key={b}>{b}</span>
                ))}
              </div>
              <div className="fc-ring" />
              <div className="fc-lines">
                <i />
                <i style={{ width: '70%' }} />
                <i style={{ width: '85%' }} />
              </div>
              <div className="fc-title">
                <small>{f.s}</small>
                {f.t}
              </div>
              <div className="fc-num">
                0{i + 1} / 0{n}
              </div>
            </div>
          ))}
          <div className="fc brand" style={{ zIndex: 0, opacity: 0 }}>
            <div className="blob" style={{ width: '70%', height: '90%', left: '22%', top: 0, background: '#e98aac', opacity: 0.7 }} />
            <div className="blob" style={{ width: '45%', height: '60%', left: 0, top: '-10%', background: '#f7d2c4', opacity: 0.9 }} />
            <div className="blob" style={{ width: '40%', height: '50%', right: '-5%', bottom: '-10%', background: '#c9a3ee', opacity: 0.6 }} />
            <div className="fc-bar">
              <span>● ● {NAME}</span>
              <span>markets, live</span>
              <span>the bell is ringing</span>
            </div>
            <div className="fc-brand" ref={brand}>
              <div className="word">
                {NAME.split('').map((c, i) => (
                  <span key={i} style={{ ['--i' as string]: i }}>
                    {c}
                  </span>
                ))}
              </div>
              <div className="tag">charts, practice and scenarios in one place</div>
            </div>
            <div className="fc-mini">
              <small>FILES</small>0{n}
            </div>
            <div className="fc-sq">
              <i />
            </div>
          </div>
        </div>
      </div>
      <div className="intro-foot">
        <span>Openbell · live markets</span>
        <span className="r">
          <button type="button" onClick={toggleMute}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
          <button type="button" onClick={finish}>
            Skip ›
          </button>
        </span>
      </div>
    </div>
  );
}
