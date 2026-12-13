// Latency bookkeeping for the speed badge. Plain module state: never goes through React per tick.
import { median } from './throttle';

interface Sample {
  total: number;
  upstream: number;
  network: number;
  draw: number;
}

const MAX = 50;
const samples: Sample[] = [];

/** Server clock minus client clock (ms), from ping/pong. Best (lowest-RTT) estimate wins. */
let clockOffset = 0;
let bestRtt = Infinity;
let lastRtt: number | null = null;

export function recordPong(clientTs: number, serverTs: number, now = Date.now()) {
  const rtt = now - clientTs;
  if (rtt < 0 || rtt > 30_000) return;
  lastRtt = rtt;
  // Re-anchor slowly so an old lucky sample doesn't stick forever.
  if (rtt <= bestRtt * 1.2) {
    bestRtt = Math.min(bestRtt, rtt);
    clockOffset = serverTs - (clientTs + rtt / 2);
  }
}

export function serverNow(now = Date.now()): number {
  return now + clockOffset;
}

export interface PendingTick {
  ts: number;
  receivedAt: number;
  arrivedAt: number;
}

let pending: PendingTick | null = null;

/** Called when a tick for the chart's symbol arrives. `soft` samples (from candle messages) never replace a tick. */
export function notePendingTick(t: PendingTick, soft = false) {
  if (soft && pending) return;
  pending = t;
}

/** Called inside the rAF callback that paints the chart. */
export function notePainted(now = Date.now()) {
  const t = pending;
  if (!t) return;
  pending = null;
  const paintedServer = serverNow(now);
  const total = Math.max(0, paintedServer - t.ts);
  const upstream = Math.max(0, t.receivedAt - t.ts);
  const network = Math.max(0, serverNow(t.arrivedAt) - t.receivedAt);
  const draw = Math.max(0, now - t.arrivedAt);
  samples.push({ total, upstream, network, draw });
  if (samples.length > MAX) samples.shift();
}

export function latencyStats() {
  if (!samples.length) return null;
  return {
    total: median(samples.map((s) => s.total)) ?? 0,
    /** The part this app controls: our server receiving the tick → pixels on screen. */
    ours: median(samples.map((s) => s.network + s.draw)) ?? 0,
    upstream: median(samples.map((s) => s.upstream)) ?? 0,
    network: median(samples.map((s) => s.network)) ?? 0,
    draw: median(samples.map((s) => s.draw)) ?? 0,
    rtt: lastRtt,
    n: samples.length,
  };
}

export function resetLatency() {
  samples.length = 0;
  pending = null;
}
