// Local-time formatting for axis labels, tooltips and messages.
import type { Timeframe } from '../shared/types';

const pad = (n: number) => String(n).padStart(2, '0');

export function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function dayMonth(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function dayMonthYear(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Tooltip time for a candle at the given timeframe. */
export function candleTime(ms: number, tf: Timeframe): string {
  if (tf === '1d' || tf === '1w') return dayMonthYear(ms);
  const sameDay = new Date(ms).toDateString() === new Date().toDateString();
  return sameDay ? hhmm(ms) : `${dayMonth(ms)} ${hhmm(ms)}`;
}

/** "in that minute", "in those 5 minutes", "that hour", "that day" */
export function tfPeriodPhrase(tf: Timeframe): string {
  switch (tf) {
    case '1m': return 'in that minute';
    case '5m': return 'in those 5 minutes';
    case '15m': return 'in those 15 minutes';
    case '30m': return 'in those 30 minutes';
    case '1h': return 'in that hour';
    case '4h': return 'in those 4 hours';
    case '1d': return 'that day';
    case '1w': return 'that week';
  }
}

/** "Monday 13:30" (or "13:30" today, "tomorrow 13:30") in the user's local time. */
export function friendlyWhen(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const today = now.toDateString();
  const tomorrow = new Date(now.getTime() + 86_400_000).toDateString();
  if (d.toDateString() === today) return `today at ${hhmm(ms)}`;
  if (d.toDateString() === tomorrow) return `tomorrow at ${hhmm(ms)}`;
  return `${DAYS[d.getDay()]} at ${hhmm(ms)}`;
}

/** "UTC+4" for the user's zone. */
export function utcOffsetLabel(): string {
  const mins = -new Date().getTimezoneOffset();
  const sign = mins >= 0 ? '+' : '-';
  const h = Math.floor(Math.abs(mins) / 60);
  const m = Math.abs(mins) % 60;
  return `UTC${sign}${h}${m ? ':' + pad(m) : ''}`;
}

/** "3 hours", "12 minutes", "2 days" */
export function shortDuration(ms: number): string {
  const abs = Math.abs(ms);
  const m = Math.round(abs / 60_000);
  if (m < 90) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(abs / 3_600_000);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'}`;
  const d = Math.round(abs / 86_400_000);
  return `${d} day${d === 1 ? '' : 's'}`;
}
