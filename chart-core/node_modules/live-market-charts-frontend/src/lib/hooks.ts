import { useEffect, useRef, type RefObject } from 'react';

/** Calls handler on pointerdown outside any of the refs, and on Escape. */
export function useDismiss(refs: RefObject<HTMLElement | null>[], handler: () => void, active = true) {
  const h = useRef(handler);
  h.current = handler;
  const r = useRef(refs);
  r.current = refs;
  useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (r.current.some((x) => x.current && t && x.current.contains(t))) return;
      h.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') h.current();
    };
    // defer so the click that opened the popover doesn't close it
    const id = setTimeout(() => {
      document.addEventListener('pointerdown', onDown, true);
      document.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [active]);
}

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
