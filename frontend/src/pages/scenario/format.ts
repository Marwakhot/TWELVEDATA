// Small formatting helpers for the Scenario Lab: time labels, percentages, signed money.
import { formatMoney } from '../../shared/analysis/format';

export function relLabel(ms: number): string {
  const m = ms / 60000;
  if (m < 1) return 'Now';
  if (m < 90) return `+${Math.round(m)} min`;
  const h = m / 60;
  if (h < 36) return `+${Math.round(h)} h`;
  const d = Math.round(h / 24);
  return `+${d} day${d === 1 ? '' : 's'}`;
}

export function afterLabel(ms: number): string {
  const m = ms / 60000;
  if (m < 1) return 'Right now';
  if (m < 90) return `After ${Math.round(m)} minutes`;
  const h = m / 60;
  if (h < 36) {
    const r = Math.round(h);
    return `After ${r} hour${r === 1 ? '' : 's'}`;
  }
  const d = Math.round(h / 24);
  return `After ${d} day${d === 1 ? '' : 's'}`;
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;

export function signedMoney(diff: number, currency: string): string {
  return `${diff >= 0 ? '+' : '−'}${formatMoney(Math.abs(diff), currency)}`;
}

/** Smoothly counts from the previous value to the next. */

export function bumpyWord(v: number): string {
  if (v < 0.8) return 'Calmer than usual';
  if (v > 1.25) return 'Wilder than usual';
  return 'As it has been';
}

export function afterMove(amt: number, movePct: number, stop: number | null): { value: number; capped: boolean } {
  if (stop !== null && movePct < -stop) return { value: amt * (1 - stop / 100), capped: true };
  return { value: amt * (1 + movePct / 100), capped: false };
}

export const sgn = (x: number) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(0)}%`;
