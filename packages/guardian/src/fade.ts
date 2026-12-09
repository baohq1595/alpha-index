// Fade check (owner request, 9 Dec 2026): is an open trade losing its move before the target? A points table over the
// trade's own path since entry and the coin's closed 1h bars (4h bars are built from the 1h ones, so a coin outside
// the watch list, synced at 1h only, gets the same check). Every point is a reason the web and the alert show.
//
// It says "consider closing", never closes: the stop and targets stay the plan of record. Not validated yet: the
// replay over closed trades (apps/server/scripts/fade-replay.ts) is the first look, on few trades.
import type { Candle } from '@alpha/core';

export const FADE_VERSION = 'fade@1.0.0';

export type FadeStatus = 'ok' | 'weakening' | 'fading';

export interface FadeReason {
  pts: number;
  text: string;
}

export interface Fade {
  version: string;
  status: FadeStatus;
  score: number;
  /** biggest first */
  reasons: FadeReason[];
  /** best and current result in R of the initial risk, from the 1h bars since entry */
  bestR: number | null;
  nowR: number | null;
}

export interface FadeInput {
  side: 'long' | 'short';
  entry: number;
  /** price distance of 1 R: the initial risk per unit (risk amount / quantity) */
  rUnit: number;
  openedAt: number;
  now: number;
  /** the latest price (mark); the last 1h close when absent */
  price?: number | null;
  /** closed 1h bars in time order, at least the last 100 (for the 4h trend) */
  bars1h: Candle[];
  /** the radar's long-potential tier for the coin, when it is on the radar list */
  radar?: { tier: string; reason: string | null } | null;
  /** the status at the last check: a fading trade stays fading until its score drops two points (no hourly flicker) */
  prev?: FadeStatus | null;
}

export const FADE_CONFIG = {
  /** status from the points */
  weakening: 2,
  fading: 4,
  /** once fading, it stays fading down to this score */
  stayFading: 3,
} as const;

const H = 3_600_000;
const fmtR = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}R`;

function ema(xs: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  xs.forEach((x, i) => out.push(i === 0 ? x : x * k + out[i - 1]! * (1 - k)));
  return out;
}

/** 4h closes from 1h bars: the close of the 1h bar that ends each 4h bar (UTC-aligned), complete 4h bars only */
function closes4h(bars: Candle[]): number[] {
  const out: number[] = [];
  for (const b of bars) if ((b.closeTime + 1) % (4 * H) === 0) out.push(b.close.toNumber());
  return out;
}

export function fadeCheck(i: FadeInput): Fade {
  const s = i.side === 'long' ? 1 : -1;
  const out: FadeReason[] = [];
  const add = (pts: number, text: string) => void out.push({ pts, text });
  const since = i.bars1h.filter((b) => b.closeTime > i.openedAt);
  const last = i.bars1h.at(-1);
  const price = i.price ?? last?.close.toNumber() ?? null;
  const r = (p: number) => (s * (p - i.entry)) / i.rUnit;
  const nowR = price !== null && i.rUnit > 0 ? r(price) : null;
  const bestPx = since.length ? (s > 0 ? Math.max(...since.map((b) => b.high.toNumber())) : Math.min(...since.map((b) => b.low.toNumber()))) : null;
  const bestR = bestPx !== null && i.rUnit > 0 ? Math.max(0, r(bestPx), nowR ?? 0) : nowR;

  // the trade's own path: a gain given back
  if (bestR !== null && nowR !== null) {
    if (bestR >= 1 && nowR <= 0.4 * bestR) add(2, `Gave back most of the gain: best ${fmtR(bestR)}, now ${fmtR(nowR)}`);
    else if (bestR >= 0.5 && nowR <= 0) add(2, `Was ${fmtR(bestR)}, now back under the entry`);
  }

  // 1h momentum against the trade: price on the wrong side of a 20-EMA that turned
  const c1 = i.bars1h.map((b) => b.close.toNumber());
  if (c1.length >= 24) {
    const e = ema(c1, 20);
    const turned = s * (e.at(-1)! - e.at(-4)!) < 0;
    if (s * (c1.at(-1)! - e.at(-1)!) < 0 && turned) add(1, `1h momentum turned: ${i.side === 'long' ? 'under a falling' : 'over a rising'} 20-EMA`);
  }

  // 4h trend against the trade
  const c4 = closes4h(i.bars1h);
  if (c4.length >= 22) {
    const e = ema(c4, 20);
    if (s * (c4.at(-1)! - e.at(-1)!) < 0 && s * (e.at(-1)! - e.at(-3)!) < 0) add(2, `4h trend turned against the trade: ${i.side === 'long' ? 'under a falling' : 'over a rising'} 20-EMA`);
  }

  // going nowhere: time in the trade with little progress
  const heldH = (i.now - i.openedAt) / H;
  if (bestR !== null && bestR < 0.5) {
    if (heldH >= 72) add(2, `${Math.floor(heldH / 24)} days in and never past ${fmtR(bestR)}`);
    else if (heldH >= 24) add(1, `${Math.floor(heldH)}h in and never past ${fmtR(bestR)}`);
  }

  // the radar (long trades on coins it lists): the attention is late or gone bad
  if (i.side === 'long' && i.radar) {
    if (i.radar.tier === 'avoid') add(2, `Radar: avoid${i.radar.reason ? ` (${i.radar.reason})` : ''}`);
    else if (i.radar.tier === 'late') add(1, `Radar: late${i.radar.reason ? ` (${i.radar.reason})` : ''}`);
  }

  const score = out.reduce((a, x) => a + x.pts, 0);
  const fadingAt = i.prev === 'fading' ? FADE_CONFIG.stayFading : FADE_CONFIG.fading;
  const status: FadeStatus = score >= fadingAt ? 'fading' : score >= FADE_CONFIG.weakening ? 'weakening' : 'ok';
  return { version: FADE_VERSION, status, score, reasons: out.sort((a, b) => b.pts - a.pts), bestR, nowR };
}
