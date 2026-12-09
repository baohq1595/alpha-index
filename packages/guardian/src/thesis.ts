// Trade hypothesis (owner request, 9 Dec 2026; replaces the fade points table). Every open trade carries a small,
// checkable thesis: what it bets on, what "working" means and by when, and which closed candle proves it wrong.
// Research behind it: reports/Early trade exit and invalidation.md (da-falcon worktree) and docs/plans/trade-thesis.md.
//
// One pure function replays the trade bar by bar on its setup timeframe, using only bars closed by each step, so the
// live guardian and the history replay (apps/server/scripts/thesis-shadow.ts) run the same code. Each check is its own
// rule with its own once-key and its own record: a summed score hides which part carries information.
//
//   origin_lost   hard  a close (or a trade, for wick setups) beyond the base the trade started from
//   not_working   time  the best price never reached the working test within the time budget
//   swing_broken  soft  a close beyond the last swing the trade made in its favour (the higher low broke)
//   gave_back     soft  most of a +1R gain given back, or a +0.5R gain back under the entry
//   trend_turned  soft  the next timeframe up closed on the wrong side of a 20-EMA sloping against the trade
//   radar_late    soft  a long on a coin the radar now calls late or avoid (attention spikes fade: the base rate)
//
// A check in 'shadow' mode is computed and shown but changes nothing; 'alert' checks set the status. Nothing here
// closes a trade: the stop and targets stay the plan of record until a check earns 'act' on its replay.
import type { Candle } from '@alpha/core';

export const THESIS_VERSION = 'thesis@1.0.0';

export type ThesisTf = '1h' | '4h' | '1d';
export type SetupType = 'event' | 'breakout' | 'pullback' | 'reversal' | 'trend' | 'squeeze';
export type CheckId = 'origin_lost' | 'not_working' | 'swing_broken' | 'gave_back' | 'trend_turned' | 'radar_late';
export type CheckMode = 'alert' | 'shadow';
export type ThesisStatus = 'open' | 'working' | 'at_risk' | 'invalidated';

export interface ThesisTemplate {
  /** template id: a family id (trend, oi_spike...) or an owner setup (setup:event...) */
  id: string;
  setup: SetupType;
  tf: ThesisTf;
  /** what the trade bets on, in words */
  because: string;
  /** working = the best price reached minMfeR of the initial risk within byBars bars of tf (the entry bar counts) */
  working: { minMfeR: number; byBars: number };
  /** not working by then: 'hard' invalidates, 'soft' warns, null = no time budget */
  budget: 'hard' | 'soft' | null;
  /** the base: the extreme of this many tf bars before entry; 'close' = a tf close beyond it, 'wick' = any trade beyond it */
  origin: { bars: number; trigger: 'close' | 'wick' } | null;
  /** checks not in this map alert */
  modes?: Partial<Record<CheckId, CheckMode>>;
  /** a soft check that closes (hard) for this setup, when its replay tested closing */
  hard?: readonly CheckId[];
}

export interface Bar { openTime: number; closeTime: number; open: number; high: number; low: number; close: number }

export interface ThesisInput {
  template: ThesisTemplate;
  side: 'long' | 'short';
  entry: number;
  /** price distance of 1 R (risk amount / quantity) */
  rUnit: number;
  openedAt: number;
  now: number;
  /** the latest price (mark); the last 1h close when absent */
  price?: number | null;
  /** the working stop, for the tighten suggestion */
  stop?: number | null;
  /** closed 1h bars in time order, from before entry (lookbackHours) to now; higher timeframes are built from them */
  bars1h: readonly Bar[];
  /** free text from the card (the owner's or the model's words); replaces the template's `because` */
  because?: string | null;
  radar?: { tier: string; reason: string | null } | null;
}

export interface ThesisCheck {
  id: CheckId;
  severity: 'hard' | 'soft';
  mode: CheckMode;
  /** the rule in words: "4h close below 0.1234 (the low of the 3 bars before entry)" */
  rule: string;
  /** true when the rule holds now (hard checks and the time budget stay fired once they fire) */
  fired: boolean;
  /** close time of the first bar it fired on (null: never) */
  firstAt: number | null;
  /** what it saw when it fired */
  text: string | null;
}

export interface Thesis {
  version: string;
  template: string;
  setup: SetupType;
  tf: ThesisTf;
  because: string;
  /** "+1.0R by 10 Dec 08:00 UTC" as numbers: the web formats the time */
  working: { minMfeR: number; byBars: number; byTime: number; reachedAt: number | null };
  origin: number | null;
  status: ThesisStatus;
  action: 'hold' | 'tighten' | 'close';
  /** a stop at the last swing in the trade's favour, when it is tighter than the working stop and on the right side of the price */
  tightenTo: number | null;
  /** why the status is what it is, from the checks that fired (alert mode) */
  reasons: string[];
  checks: ThesisCheck[];
  bestR: number | null;
  nowR: number | null;
  /** setup-timeframe bars closed since entry */
  barsHeld: number;
}

const H = 3_600_000;
const TF_MS: Record<ThesisTf, number> = { '1h': H, '4h': 4 * H, '1d': 24 * H };
const NEXT_UP: Record<ThesisTf, ThesisTf> = { '1h': '4h', '4h': '1d', '1d': '1d' };
const SWING = 2; // a swing low: lower than the 2 bars on each side (fixed before any replay; never tuned)
const EMA_N = 20;

/** hours of 1h bars before entry the check needs (origin bars and the 20-EMA one timeframe up) */
export function lookbackHours(t: ThesisTemplate): number {
  const up = TF_MS[NEXT_UP[t.tf]] / H;
  return Math.max((t.origin?.bars ?? 0) * (TF_MS[t.tf] / H), (EMA_N + 6) * up) + 24;
}

export const toBar = (c: Candle): Bar => ({
  openTime: c.openTime, closeTime: c.closeTime, open: c.open.toNumber(), high: c.high.toNumber(), low: c.low.toNumber(), close: c.close.toNumber(),
});

/** complete UTC-aligned bars of tf from 1h bars (a group missing its first or last hour is dropped) */
export function resample(bars: readonly Bar[], tf: ThesisTf): Bar[] {
  if (tf === '1h') return [...bars];
  const len = TF_MS[tf];
  const out: Bar[] = [];
  let g: Bar[] = [];
  const flush = () => {
    if (!g.length) return;
    const start = Math.floor(g[0]!.openTime / len) * len;
    if (g[0]!.openTime === start && g.at(-1)!.closeTime + 1 === start + len) {
      out.push({ openTime: start, closeTime: start + len - 1, open: g[0]!.open, close: g.at(-1)!.close,
        high: Math.max(...g.map((b) => b.high)), low: Math.min(...g.map((b) => b.low)) });
    }
    g = [];
  };
  for (const b of bars) {
    if (g.length && Math.floor(b.openTime / len) !== Math.floor(g[0]!.openTime / len)) flush();
    g.push(b);
  }
  flush();
  return out;
}

function emaSeries(xs: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  xs.forEach((x, i) => out.push(i === 0 ? x : x * k + out[i - 1]! * (1 - k)));
  return out;
}

const fmtR = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}R`;
/** six significant digits, as the brief shows prices */
export const px = (x: number) => (Math.abs(x) >= 1 ? Number(x.toPrecision(6)).toString() : Number(x.toPrecision(4)).toString());

export function evalThesis(i: ThesisInput): Thesis {
  const t = i.template;
  const s = i.side === 'long' ? 1 : -1;
  const long = s > 0;
  const len = TF_MS[t.tf];
  const r = (p: number) => (i.rUnit > 0 ? (s * (p - i.entry)) / i.rUnit : 0);
  const mode = (id: CheckId): CheckMode => t.modes?.[id] ?? 'alert';
  const sev = (id: CheckId): 'hard' | 'soft' => (t.hard?.includes(id) ? 'hard' : 'soft');
  const bars1h = i.bars1h.filter((b) => b.closeTime <= i.now);
  const bars = resample(bars1h, t.tf);
  const up = NEXT_UP[t.tf] === t.tf ? bars : resample(bars1h, NEXT_UP[t.tf]);
  const upEma = emaSeries(up.map((b) => b.close), EMA_N);

  // the base the trade started from: the extreme of the last origin.bars tf bars closed by the entry
  const before = bars.filter((b) => b.closeTime < i.openedAt);
  const baseBars = t.origin ? before.slice(-t.origin.bars) : [];
  const origin = t.origin && baseBars.length === t.origin.bars
    ? (long ? Math.min(...baseBars.map((b) => b.low)) : Math.max(...baseBars.map((b) => b.high))) : null;

  const after = bars.filter((b) => b.closeTime > i.openedAt);
  const byTime = (Math.floor(i.openedAt / len) + t.working.byBars) * len; // close of the byBars-th bar, the entry bar first
  const word = long ? 'below' : 'above';
  const checks: Record<CheckId, ThesisCheck> = {
    origin_lost: { id: 'origin_lost', severity: 'hard', mode: mode('origin_lost'), fired: false, firstAt: null, text: null,
      rule: origin === null ? 'no base before the entry' : t.origin!.trigger === 'close'
        ? `${t.tf} close ${word} ${px(origin)} (the ${long ? 'low' : 'high'} of the ${t.origin!.bars} ${t.tf} bar${t.origin!.bars > 1 ? 's' : ''} before entry)`
        : `trades ${word} ${px(origin)} (the ${long ? 'low' : 'high'} of the ${t.origin!.bars > 1 ? `${t.origin!.bars} bars` : 'bar'} before entry)` },
    not_working: { id: 'not_working', severity: t.budget === 'hard' ? 'hard' : 'soft', mode: t.budget ? mode('not_working') : 'shadow', fired: false, firstAt: null, text: null,
      rule: `not ${fmtR(t.working.minMfeR)} within ${t.working.byBars} ${t.tf} bar${t.working.byBars > 1 ? 's' : ''}${t.budget ? '' : ' (recorded only)'}` },
    swing_broken: { id: 'swing_broken', severity: sev('swing_broken'), mode: mode('swing_broken'), fired: false, firstAt: null, text: null,
      rule: `${t.tf} close ${word} the last swing ${long ? 'low' : 'high'} made since entry` },
    gave_back: { id: 'gave_back', severity: sev('gave_back'), mode: mode('gave_back'), fired: false, firstAt: null, text: null,
      rule: 'gives back 60% of a +1R gain, or a +0.5R gain back under the entry' },
    trend_turned: { id: 'trend_turned', severity: sev('trend_turned'), mode: mode('trend_turned'), fired: false, firstAt: null, text: null,
      rule: `${NEXT_UP[t.tf]} close ${word} a ${long ? 'falling' : 'rising'} 20-EMA` },
    radar_late: { id: 'radar_late', severity: sev('radar_late'), mode: long ? mode('radar_late') : 'shadow', fired: false, firstAt: null, text: null,
      rule: long ? 'the radar calls the coin late or avoid' : 'longs only' },
  };
  const fire = (c: ThesisCheck, at: number, text: string) => {
    c.fired = true;
    c.text = text;
    if (c.firstAt === null) c.firstAt = at;
  };

  // replay: each tf bar closed since entry, with only what was known at its close
  const path = bars1h.filter((b) => b.closeTime > i.openedAt);
  let k1 = 0;
  let best = -Infinity;
  let reachedAt: number | null = null;
  let ku = -1;
  let swing: number | null = null; // the last confirmed swing in the trade's favour since entry
  for (let j = 0; j < after.length; j++) {
    const b = after[j]!;
    while (k1 < path.length && path[k1]!.closeTime <= b.closeTime) {
      const p = path[k1++]!;
      best = Math.max(best, r(long ? p.high : p.low));
    }
    const bestR = Math.max(0, best);
    const closeR = r(b.close);
    if (reachedAt === null && bestR >= t.working.minMfeR) reachedAt = b.closeTime;

    if (origin !== null && !checks.origin_lost.fired) {
      const hit = t.origin!.trigger === 'close' ? s * (b.close - origin) < 0 : long ? b.low < origin : b.high > origin;
      if (hit) fire(checks.origin_lost, b.closeTime, `${t.tf} ${t.origin!.trigger === 'close' ? 'closed' : 'traded'} at ${px(t.origin!.trigger === 'close' ? b.close : long ? b.low : b.high)}, ${word} the base ${px(origin)}`);
    }
    if (reachedAt === null && j + 1 >= t.working.byBars && !checks.not_working.fired) {
      fire(checks.not_working, b.closeTime, `${j + 1} ${t.tf} bars in and the best was ${fmtR(bestR)} (needed ${fmtR(t.working.minMfeR)})`);
    }

    // swings since entry: bar m is a swing low when lower than SWING bars on each side, confirmed SWING bars later
    const m = j - SWING;
    if (m >= SWING) {
      const w = after.slice(m - SWING, m + SWING + 1);
      const v = long ? after[m]!.low : after[m]!.high;
      if (w.every((x, q) => q === SWING || (long ? x.low > v : x.high < v))) swing = v;
    }
    const sw = swing !== null && s * (b.close - swing) < 0;
    checks.swing_broken.fired = sw;
    if (sw) fire(checks.swing_broken, b.closeTime, `${t.tf} closed at ${px(b.close)}, ${word} the swing ${long ? 'low' : 'high'} ${px(swing!)}`);

    const gb = (bestR >= 1 && closeR <= 0.4 * bestR) || (bestR >= 0.5 && closeR <= 0);
    checks.gave_back.fired = gb;
    if (gb) fire(checks.gave_back, b.closeTime, bestR >= 1 && closeR <= 0.4 * bestR ? `best ${fmtR(bestR)}, closed at ${fmtR(closeR)}` : `was ${fmtR(bestR)}, closed back under the entry`);

    while (ku + 1 < up.length && up[ku + 1]!.closeTime <= b.closeTime) ku++;
    const tt = ku >= EMA_N + 2 && s * (up[ku]!.close - upEma[ku]!) < 0 && s * (upEma[ku]! - upEma[ku - 2]!) < 0;
    checks.trend_turned.fired = tt;
    if (tt) fire(checks.trend_turned, b.closeTime, `${NEXT_UP[t.tf]} closed at ${px(up[ku]!.close)} ${word} its ${long ? 'falling' : 'rising'} 20-EMA ${px(upEma[ku]!)}`);
  }
  if (long && i.radar && (i.radar.tier === 'late' || i.radar.tier === 'avoid')) {
    fire(checks.radar_late, i.now, `radar: ${i.radar.tier}${i.radar.reason ? ` (${i.radar.reason})` : ''}`);
  }

  const price = i.price ?? bars1h.at(-1)?.close ?? null;
  const nowR = price !== null && i.rUnit > 0 ? r(price) : null;
  const bestR = Number.isFinite(best) || nowR !== null ? Math.max(0, best, nowR ?? 0) : null;
  const list = Object.values(checks);
  const live = list.filter((c) => c.fired && c.mode === 'alert');
  const hard = live.filter((c) => c.severity === 'hard');
  const soft = live.filter((c) => c.severity === 'soft');
  const status: ThesisStatus = hard.length ? 'invalidated' : soft.length ? 'at_risk' : reachedAt !== null ? 'working' : 'open';
  // tighten: the last swing in the trade's favour, when it sits between the stop and the price
  let tightenTo: number | null = null;
  if (status === 'at_risk' && swing !== null && price !== null && s * (price - swing) > 0 && (i.stop == null || s * (swing - i.stop) > 0)) tightenTo = swing;
  return {
    version: THESIS_VERSION, template: t.id, setup: t.setup, tf: t.tf, because: i.because?.trim() || t.because,
    working: { ...t.working, byTime, reachedAt }, origin, status,
    action: status === 'invalidated' ? 'close' : status === 'at_risk' ? 'tighten' : 'hold', tightenTo,
    reasons: [...hard, ...soft].map((c) => c.text!), checks: list, bestR, nowR, barsHeld: after.length,
  };
}
