// Onboarding tour: dims and blurs the page, cuts a rounded spotlight around one element at a time,
// and floats a card next to it with Next / Back / Skip and a progress bar.
//
// How it stays smooth: a requestAnimationFrame loop measures the target every frame and eases the
// spotlight towards it, writing straight to the DOM (no React render per frame). So the spotlight
// glides between steps and follows the target through scrolling, resizing and layout animations.
import { IconArrowLeft, IconArrowRight, IconCheck, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { navigate } from '../../lib/router';
import { save } from '../../lib/storage';
import { useMarket } from '../../store/useMarket';
import { useUi } from '../../store/useUi';
import { TOUR_STEPS, useTourState, type Placement, type TourStep } from './steps';
import { TourLive } from './TourLive';

export const TOUR_DONE_KEY = 'plainchart.tour-done.v1';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

const GAP = 14; // between spotlight and card
const EDGE = 12; // min distance from the viewport edge
const RADIUS = 18;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Is the app on this page (path or hash routing)? */
function onPath(path: string): boolean {
  return window.location.pathname.endsWith(path) || window.location.hash === `#${path}`;
}

function findTarget(step: TourStep | undefined): HTMLElement | null {
  return findEl(step?.target);
}

/** What to spotlight right now: wherever the running example pointed, else the step's own target. */
function currentTarget(step: TourStep | undefined): HTMLElement | null {
  const focus = useTourState.getState().focus;
  return (focus && findEl(focus)) || findTarget(step);
}

function findEl(target: string | HTMLElement | null | undefined): HTMLElement | null {
  if (!target) return null;
  if (typeof target !== 'string') return target.isConnected && target.getBoundingClientRect().width > 0 ? target : null;
  for (const sel of target.split(',')) {
    const el = document.querySelector<HTMLElement>(sel.trim());
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && !el.closest('[hidden]')) return el;
  }
  return null;
}

/** A centred, zero-size hole: centred cards shrink the spotlight to nothing. */
const centreBox = (): Box => ({ x: window.innerWidth / 2, y: window.innerHeight / 2, w: 0, h: 0, r: 0 });

function boxOf(el: HTMLElement | null, pad: number): Box {
  if (!el) return centreBox();
  const r = el.getBoundingClientRect();
  const radius = Math.min(RADIUS, parseFloat(getComputedStyle(el).borderTopLeftRadius) + pad || RADIUS);
  return { x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, r: radius };
}

/** Full-screen rectangle with a rounded-rectangle hole (even-odd fill). */
function holePath(b: Box, W: number, H: number) {
  const r = Math.max(0, Math.min(b.r, b.w / 2, b.h / 2));
  const { x, y, w, h } = b;
  return (
    `M0 0H${W}V${H}H0Z` +
    `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
    `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

type Side = 'top' | 'bottom' | 'left' | 'right' | 'center';

/** Where the card goes: the preferred side if it fits, else the side with the most room. */
function placeCard(b: Box, cw: number, ch: number, pref: Placement, centred: boolean): { left: number; top: number; side: Side; arrow: number } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (centred) return { left: (W - cw) / 2, top: (H - ch) / 2, side: 'center', arrow: 0 };
  const room = { top: b.y - GAP - EDGE, bottom: H - (b.y + b.h) - GAP - EDGE, left: b.x - GAP - EDGE, right: W - (b.x + b.w) - GAP - EDGE };
  const fits = (s: Exclude<Side, 'center'>) => (s === 'top' || s === 'bottom' ? room[s] >= ch : room[s] >= cw);
  const order: Exclude<Side, 'center'>[] = ['bottom', 'top', 'right', 'left'];
  const side: Exclude<Side, 'center'> =
    pref !== 'auto' && fits(pref) ? pref : order.find(fits) ?? order.reduce((a, s) => (room[s] > room[a] ? s : a), 'bottom' as Exclude<Side, 'center'>);
  // A big target with no room anywhere: use the screen corner that covers the least of it.
  const inside = !fits(side);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  let left: number;
  let top: number;
  if (inside) {
    const topMin = Math.min(76, H - ch - EDGE); // below the top bar when there's room
    const corners = [
      { left: W - cw - EDGE, top: H - ch - EDGE },
      { left: EDGE, top: H - ch - EDGE },
      { left: W - cw - EDGE, top: topMin },
      { left: EDGE, top: topMin },
    ];
    const overlap = (c: { left: number; top: number }) =>
      Math.max(0, Math.min(c.left + cw, b.x + b.w) - Math.max(c.left, b.x)) * Math.max(0, Math.min(c.top + ch, b.y + b.h) - Math.max(c.top, b.y));
    const best = corners.reduce((a, c) => (overlap(c) < overlap(a) ? c : a));
    return { ...best, side: 'center', arrow: 0 };
  }
  if (side === 'top' || side === 'bottom') {
    left = clamp(b.x + b.w / 2 - cw / 2, EDGE, W - cw - EDGE);
    top = side === 'bottom' ? b.y + b.h + GAP : b.y - GAP - ch;
    return { left, top, side, arrow: clamp(b.x + b.w / 2 - left, 22, cw - 22) };
  }
  top = clamp(b.y + b.h / 2 - ch / 2, EDGE, H - ch - EDGE);
  left = side === 'right' ? b.x + b.w + GAP : b.x - GAP - cw;
  return { left, top, side, arrow: clamp(b.y + b.h / 2 - top, 22, ch - 22) };
}

export function Tour() {
  const setTourOpen = useUi((s) => s.setTourOpen);
  const [steps, setSteps] = useState<TourStep[] | null>(null);
  const [i, setI] = useState(0);
  const [leaving, setLeaving] = useState(false);

  const blurRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<SVGPathElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const anim = useRef<Box>(centreBox());
  const stepRef = useRef<TourStep | undefined>(undefined);
  const returnFocus = useRef<Element | null>(document.activeElement);
  /** The tour changes market, timeframe and mode to show them working; put them back afterwards. */
  const before = useRef((({ symbol, tf, mode }) => ({ symbol, tf, mode }))(useMarket.getState()));
  /** +1 going forward, -1 going back: the way to skip a step whose target never appears. */
  const dir = useRef(1);

  const step = steps?.[i];
  const caption = useTourState((st) => st.caption);
  stepRef.current = step;
  const last = !!steps && i === steps.length - 1;

  // 1. Load the steps. Each step goes to its own page (the first one is Home).
  useEffect(() => {
    const t = setTimeout(() => setSteps(TOUR_STEPS), 30);
    return () => clearTimeout(t);
    // Only on open: later route changes are blocked by the overlay anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(
    (done: boolean) => {
      if (done) save(TOUR_DONE_KEY, true);
      const m = useMarket.getState();
      const b = before.current;
      if (m.symbol !== b.symbol) m.setSymbol(b.symbol);
      if (m.tf !== b.tf) m.setTf(b.tf);
      if (m.mode !== b.mode) m.setMode(b.mode);
      if (!onPath('/app')) navigate('/app');
      useTourState.setState({ focus: null, caption: null, drawnId: null, gate: null });
      setLeaving(true);
      window.setTimeout(
        () => {
          setTourOpen(false);
          (returnFocus.current as HTMLElement | null)?.focus?.({ preventScroll: true });
        },
        reducedMotion() ? 0 : 220,
      );
    },
    [setTourOpen],
  );
  const next = useCallback(() => {
    // Inside a step, Next first moves its example on to the next action.
    const gate = useTourState.getState().gate;
    if (gate) return gate();
    dir.current = 1;
    if (last) close(true);
    else setI((n) => n + 1);
  }, [last, close]);
  const back = useCallback(() => {
    dir.current = -1;
    setI((n) => Math.max(0, n - 1));
  }, []);

  // 2. On each step: go to its page, run its live example, wait for the target to appear, bring it
  //    into view. A target that never appears (feature switched off on this server) skips the step.
  useEffect(() => {
    if (!step || !steps) return;
    let cancelled = false;
    let cleanup: (() => void) | void;
    const ctl = new AbortController();
    useTourState.setState({ focus: null, caption: null, drawnId: null, gate: null });
    if (step.route && !onPath(step.route)) navigate(step.route);
    nextRef.current?.focus({ preventScroll: true });
    void (async () => {
      await new Promise((r) => setTimeout(r, 120)); // let the page render first
      if (cancelled) return;
      try {
        const c = await step.run?.(ctl.signal);
        if (cancelled) c?.();
        else cleanup = c;
      } catch {
        // Aborted because the step closed, or the live example failed; the card's readout says what's missing.
      }
    })();
    const started = Date.now();
    const poll = setInterval(() => {
      if (!step.target) return clearInterval(poll);
      const el = findTarget(step);
      if (el) {
        clearInterval(poll);
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      } else if (Date.now() - started > 8000) {
        clearInterval(poll);
        setI((n) => Math.min(steps.length - 1, Math.max(0, n + dir.current)));
      }
    }, 100);
    return () => {
      cancelled = true;
      ctl.abort();
      clearInterval(poll);
      cleanup?.();
    };
  }, [step, steps]);

  // 3. The frame loop: measure, ease, paint.
  useLayoutEffect(() => {
    if (!steps) return;
    let raf = 0;
    let prev = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(64, now - prev);
      prev = now;
      const s = stepRef.current;
      const el = currentTarget(s);
      const goal = boxOf(el, s?.pad ?? 8);
      const a = anim.current;
      const k = reducedMotion() ? 1 : 1 - Math.exp(-dt / 70);
      a.x += (goal.x - a.x) * k;
      a.y += (goal.y - a.y) * k;
      a.w += (goal.w - a.w) * k;
      a.h += (goal.h - a.h) * k;
      a.r += (goal.r - a.r) * k;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const d = holePath(a, W, H);
      dimRef.current?.setAttribute('d', d);
      if (blurRef.current) blurRef.current.style.clipPath = `path(evenodd, '${d}')`;
      const ring = ringRef.current;
      if (ring) {
        ring.style.transform = `translate(${a.x}px, ${a.y}px)`;
        ring.style.width = `${a.w}px`;
        ring.style.height = `${a.h}px`;
        ring.style.borderRadius = `${a.r}px`;
        ring.style.opacity = el && a.w > 4 ? '1' : '0';
      }
      const card = cardRef.current;
      if (card) {
        const p = placeCard(a, card.offsetWidth, card.offsetHeight, s?.placement ?? 'auto', !el);
        card.style.transform = `translate(${Math.round(p.left)}px, ${Math.round(p.top)}px)`;
        card.dataset.side = p.side;
        card.style.setProperty('--arrow', `${p.arrow}px`);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [steps]);

  // 4. Keyboard, in the capture phase so the app's own shortcuts don't fire underneath.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        // Keep focus inside the card.
        const btns = [...(cardRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        if (!btns.length) return;
        const at = btns.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
        return;
      }
      e.stopImmediatePropagation();
      const onButton = (e.target as HTMLElement)?.tagName === 'BUTTON' && cardRef.current?.contains(e.target as Node);
      if (e.key === 'Escape') close(true);
      else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !onButton)) next();
      else if (e.key === 'ArrowLeft') back();
      else if (onButton && (e.key === 'Enter' || e.key === ' ')) return; // let the button click
      else e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [next, back, close]);

  const total = steps?.length ?? 0;
  const pct = total ? ((i + 1) / total) * 100 : 0;

  return (
    <div className={`tour${leaving ? ' leaving' : ''}`} role="presentation" onClick={(e) => e.stopPropagation()}>
      <div className="tour-blur" ref={blurRef} />
      <svg className="tour-dim" width="100%" height="100%" aria-hidden="true">
        <path ref={dimRef} fillRule="evenodd" />
      </svg>
      <div className="tour-ring" ref={ringRef} aria-hidden="true" />
      {step && (
        <div className="tour-card" ref={cardRef} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
          <div className="tour-progress" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="tour-top">
            <span className="tour-count">
              Step {i + 1} of {total}
            </span>
            <div className="tour-dots" aria-hidden="true">
              {steps!.map((s, n) => (
                <i key={s.id} className={n === i ? 'on' : n < i ? 'seen' : ''} />
              ))}
            </div>
            <button className="tour-x" onClick={() => close(true)} aria-label="Skip the tour">
              <IconX size={15} />
            </button>
          </div>
          <div className="tour-content" key={step.id}>
            <h2 id="tour-title">{step.title}</h2>
            <p id="tour-body">{step.body}</p>
            {caption && (
              <p className="tour-caption" key={caption}>
                {caption}
              </p>
            )}
            {step.live && <TourLive kind={step.live} />}
            {step.keys && (
              <div className="tour-keys">
                {step.keys.split('  ·  ').map((k) => (
                  <span key={k} className="kbd">
                    {k}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="tour-foot">
            <div className="tour-btns">
              {i === 0 ? (
                <button className="btn btn-sm btn-ghost" onClick={() => close(true)}>
                  Skip tour
                </button>
              ) : (
                <>
                  <button className="btn btn-sm btn-ghost tour-skip" onClick={() => close(true)}>
                    Skip
                  </button>
                  <button className="btn btn-sm" onClick={back}>
                    <IconArrowLeft size={14} aria-hidden="true" /> Back
                  </button>
                </>
              )}
              <button className="btn btn-sm btn-dark" ref={nextRef} onClick={next}>
                {last ? (
                  <>
                    Done <IconCheck size={14} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {i === 0 ? 'Start the tour' : 'Next'} <IconArrowRight size={14} aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
          <span className="tour-arrow" aria-hidden="true" />
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {step ? `Step ${i + 1} of ${total}: ${step.title}` : ''}
      </div>
    </div>
  );
}
