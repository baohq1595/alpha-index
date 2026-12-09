// Thesis replay in shadow mode (docs/evaluation/thesis-2026-12): every backtest trade of each family is replayed hour
// by hour through the same evalThesis the guardian runs. For each check's first firing before the real exit, the
// paired question is: exiting at the next 1h open instead of holding to the stop, trail or time exit, how many R
// does that save, net of costs? Two controls:
//   - matched random exits: other trades of the same family still open at the same hour offset, exited there;
//     the check must beat that distribution, not only zero (shorter holding may simply have paid);
//   - the 2024-2026 split (the regime after the funding sign flip and the Oct 2025 liquidity loss).
// It also writes the conditional curve for time budgets: among trades not yet "working" by bar k, the mean R still
// to come. A budget is justified only where that is below zero.
//
// Read-only: market.db opened read-only, backtest folders read as files.
//   DATA_DIR=~/workspace/alpha-index/data pnpm exec tsx apps/server/scripts/thesis-shadow.ts [--family trend] [--out dir]
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evalThesis, FAMILY_THESES, lookbackHours, OWNER_SETUPS, type Bar, type CheckId, type ThesisTemplate } from '@alpha/guardian';

const DATA = process.env.DATA_DIR ?? 'data';
const RUNS: Record<string, string> = {
  trend: 'trend_1.1.0_2021-03-01_2026-12-05_2026-12-07T091651',
  dow: 'dow_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846',
  htf_candle: 'htf_candle_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846',
  confluence: 'confluence_1.0.0_2021-01-01_2026-12-04_2026-12-05T101508',
  pattern_4h: 'pattern_4h_1.0.0_2021-01-01_2026-12-04_2026-12-05T120001',
  retail_ls: 'retail_ls_1.0.0_2022-03-01_2026-12-05_2026-12-07T085217',
};
const CHECKS: CheckId[] = ['origin_lost', 'not_working', 'swing_broken', 'gave_back', 'trend_turned'];
const H = 3_600_000;
const SPLIT = Date.UTC(2024, 0, 1);
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const only = arg('--family');
const OUT = arg('--out') ?? 'docs/evaluation/thesis-2026-12/tables';
const RAW = join(DATA, 'evaluation', 'thesis-2026-12');
mkdirSync(OUT, { recursive: true });
mkdirSync(RAW, { recursive: true });

const db = new DatabaseSync(join(DATA, 'market.db'), { readOnly: true });
const barsQ = db.prepare(`SELECT open_time o, close_time c, open, high, low, close FROM candles WHERE instrument_id=? AND tf='1h' AND open_time>=? AND open_time<=? ORDER BY open_time, ingested_at`);
function loadBars(inst: string, from: number, to: number): Bar[] {
  const out: Bar[] = [];
  for (const r of barsQ.all(inst, from, to) as Array<Record<string, string | number>>) {
    const b: Bar = { openTime: Number(r.o), closeTime: Number(r.c), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close) };
    if (out.length && out.at(-1)!.openTime === b.openTime) out[out.length - 1] = b; // the latest ingest wins
    else out.push(b);
  }
  return out;
}

interface Trade { inst: string; side: 'long' | 'short'; opened: number; closed: number; entry: number; rpu: number; grossR: number; netR: number; costR: number; fundR: number }
function readTrades(run: string): Trade[] {
  const [head, ...rows] = readFileSync(join(DATA, 'backtests', run, 'trades.csv'), 'utf8').trim().split('\n');
  const cols = head!.split(',');
  const ix = (k: string) => cols.indexOf(k);
  return rows.map((l) => l.split(',')).map((v) => ({
    inst: v[ix('instrument')]!, side: v[ix('side')] as 'long' | 'short', opened: Date.parse(v[ix('opened_at')]!), closed: Date.parse(v[ix('closed_at')]!),
    entry: Number(v[ix('entry')]), rpu: Number(v[ix('risk_amount')]) / Number(v[ix('qty')]), grossR: Number(v[ix('gross_r')]), netR: Number(v[ix('net_r')]),
    costR: Number(v[ix('fee_r')]) + Number(v[ix('slip_r')]), fundR: Number(v[ix('funding_r')]),
  })).filter((t) => Number.isFinite(t.rpu) && t.rpu > 0 && t.closed > t.opened);
}

/**
 * A proxy for the owner's radar trades (the 'event' setup), which have no backtest: hourly attention pops on every
 * perp since 2021. A pop = a 1h bar with quote volume ≥ 5× its 7-day hourly mean, up ≥ 4% open to close, closing
 * above the prior 24h high. Long at the next open, stop 3 × ATR(14, 1h) below, held to the stop or 72 hours (the
 * hold-to-barrier baseline). One trade per coin per 72h. Costs: 0.05% taker + 0.05% slippage per side; funding unknown.
 */
function eventTrades(): Trade[] {
  const insts = (db.prepare("SELECT DISTINCT instrument_id i FROM candles WHERE tf='1h'").all() as Array<{ i: string }>).map((r) => r.i);
  const q = db.prepare(`SELECT open_time o, close_time c, open, high, low, close, quote_volume v FROM candles WHERE instrument_id=? AND tf='1h' ORDER BY open_time, ingested_at`);
  const out: Trade[] = [];
  const HOLD = 72;
  for (const inst of insts) {
    const b: Array<Bar & { v: number }> = [];
    for (const r of q.all(inst) as Array<Record<string, string | number>>) {
      const x = { openTime: Number(r.o), closeTime: Number(r.c), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), v: Number(r.v) };
      if (b.length && b.at(-1)!.openTime === x.openTime) b[b.length - 1] = x; else b.push(x);
    }
    let next = 0;
    let vSum = 0;
    for (let k = 0; k < b.length; k++) {
      const prevMean = k >= 168 ? vSum / 168 : NaN; // bars k-168..k-1
      vSum += b[k]!.v - (k >= 168 ? b[k - 168]!.v : 0);
      if (k < 168 || k + 1 >= b.length || b[k]!.openTime < next) continue;
      const x = b[k]!;
      if (!(x.v >= 5 * prevMean && x.close >= x.open * 1.04)) continue;
      let hi24 = -Infinity;
      for (let j = k - 24; j < k; j++) hi24 = Math.max(hi24, b[j]!.high);
      if (x.close <= hi24) continue;
      let tr = 0;
      for (let j = k - 13; j <= k; j++) tr += Math.max(b[j]!.high - b[j]!.low, Math.abs(b[j]!.high - b[j - 1]!.close), Math.abs(b[j]!.low - b[j - 1]!.close));
      const atr = tr / 14;
      const en = b[k + 1]!;
      if (en.openTime !== x.closeTime + 1) continue;
      const entry = en.open;
      const stop = entry - 3 * atr;
      if (!(stop > 0) || !(atr > 0)) continue;
      let exit = NaN; let closed = NaN;
      for (let j = k + 1; j < b.length && j <= k + HOLD; j++) {
        if (b[j]!.low <= stop) { exit = Math.min(b[j]!.open, stop); closed = b[j]!.closeTime + 1; break; }
        if (j === k + HOLD || j + 1 === b.length) { exit = j + 1 < b.length ? b[j + 1]!.open : b[j]!.close; closed = b[j]!.closeTime + 1; }
      }
      if (!Number.isFinite(exit) || closed - en.openTime < 2 * H) continue;
      const rpu = entry - stop;
      const grossR = (exit - entry) / rpu;
      const costR = (0.002 * entry) / rpu;
      out.push({ inst, side: 'long', opened: en.openTime, closed, entry, rpu, grossR, netR: grossR - costR, costR, fundR: 0 });
      next = en.openTime + HOLD * H;
    }
  }
  process.stderr.write(`event proxy: ${out.length} pops\n`);
  return out;
}

/** seeded PRNG (mulberry32): the controls are reproducible */
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const WEEK = 7 * 24 * H;

/** 95% interval of the mean by a block bootstrap over calendar weeks (firings cluster on market-wide moves) */
function blockCi(rows: Array<{ t: number; d: number }>, rand: () => number, reps = 2000): [number, number] {
  const byWeek = new Map<number, number[]>();
  for (const r of rows) { const w = Math.floor(r.t / WEEK); byWeek.set(w, [...(byWeek.get(w) ?? []), r.d]); }
  const weeks = [...byWeek.values()];
  if (weeks.length < 5) return [NaN, NaN];
  const ms: number[] = [];
  for (let k = 0; k < reps; k++) {
    let s = 0; let n = 0;
    for (let q = 0; q < weeks.length; q++) { const w = weeks[Math.floor(rand() * weeks.length)]!; for (const d of w) { s += d; n++; } }
    ms.push(s / n);
  }
  ms.sort((a, b) => a - b);
  return [ms[Math.floor(0.025 * reps)]!, ms[Math.floor(0.975 * reps)]!];
}

const summary: string[] = ['family,check,mode_now,trades,fired,fired_share,mean_dR,ci_lo,ci_hi,rand_mean_dR,rand_pct,winners_cut_share,mean_dR_2024_26,n_2024_26,mean_dR_2021_23,n_2021_23,verdict'];
const curve: string[] = ['family,bar,open_not_working,mean_R_to_come,mean_R_to_come_working'];
const fixed: string[] = ['family,exit_hour,trades,mean_net_R_hold,mean_dR_exit_at_hour,ci_lo,ci_hi'];

function study(fam: string, tpl: ThesisTemplate, trades: Trade[]) {
  const look = lookbackHours(tpl) * H;
  const tfMs = { '1h': H, '4h': 4 * H, '1d': 24 * H }[tpl.tf];
  // per trade: the gross R of an exit at each 1h open after entry (index h = hours after the entry hour), and the
  // first firing hour offset of each check (before the real exit)
  const paths: Float64Array[] = [];
  const fires: Array<Partial<Record<CheckId, number>>> = [];
  const workAt: Array<number | null> = [];
  const byInst = new Map<string, number[]>();
  trades.forEach((t, k) => byInst.set(t.inst, [...(byInst.get(t.inst) ?? []), k]));
  let done = 0;
  for (const [inst, ks] of byInst) {
    const from = Math.min(...ks.map((k) => trades[k]!.opened)) - look;
    const to = Math.max(...ks.map((k) => trades[k]!.closed));
    const all = loadBars(inst, from, to);
    for (const k of ks) {
      const t = trades[k]!;
      const s = t.side === 'long' ? 1 : -1;
      const lo = lowerBound(all, t.opened - look);
      const hi = lowerBound(all, t.closed + 1);
      const bars = all.slice(lo, hi);
      const after = bars.filter((b) => b.openTime >= t.opened && b.openTime < t.closed);
      paths[k] = Float64Array.from(after.map((b) => (s * (b.open - t.entry)) / t.rpu));
      // only bars closed before the exit: the trade is still open when a check reads them
      const th = evalThesis({ template: tpl, side: t.side, entry: t.entry, rUnit: t.rpu, openedAt: t.opened, now: t.closed - 1, bars1h: bars });
      const f: Partial<Record<CheckId, number>> = {};
      for (const c of th.checks) if (c.firstAt !== null && c.firstAt + 1 < t.closed) f[c.id] = Math.round((c.firstAt + 1 - t.opened) / H);
      fires[k] = f;
      workAt[k] = th.working.reachedAt;
      if (++done % 2000 === 0) process.stderr.write(`${fam}: ${done}/${trades.length}\n`);
    }
  }

  // ΔR of exiting trade k at hour offset h (the 1h open h hours after entry): net of the trade's own exit costs
  // (both exits are taker market orders, so exit costs cancel; the entry costs are the same) and the funding not paid
  const dR = (k: number, h: number): number | null => {
    const t = trades[k]!;
    const p = paths[k]!;
    if (h <= 0 || h >= p.length) return null;
    const holdFrac = (h * H) / (t.closed - t.opened);
    return p[h]! - t.grossR + t.fundR * (1 - holdFrac);
  };
  const rand = rng(42);
  const ready = trades.map((_, k) => k);
  for (const c of CHECKS) {
    const rows: Array<{ k: number; t: number; d: number; h: number }> = [];
    for (const k of ready) {
      const h = fires[k]?.[c];
      if (h === undefined) continue;
      const d = dR(k, h);
      if (d !== null) rows.push({ k, t: trades[k]!.opened + h * H, d, h });
    }
    if (!rows.length) { summary.push(`${fam},${c},${modeOf(tpl, c)},${trades.length},0,0,,,,,,,,,,,none`); continue; }
    const m = mean(rows.map((r) => r.d));
    const [lo, hi] = blockCi(rows, rand);
    // matched random exits: for each firing, a random other trade open at the same offset; 200 draws of the mean
    const byLen = ready.filter((k) => paths[k]!.length > 1);
    const draws: number[] = [];
    for (let q = 0; q < 200; q++) {
      const xs: number[] = [];
      for (const r of rows) {
        for (let tries = 0; tries < 20; tries++) {
          const j = byLen[Math.floor(rand() * byLen.length)]!;
          const d = j !== r.k ? dR(j, r.h) : null;
          if (d !== null) { xs.push(d); break; }
        }
      }
      draws.push(mean(xs));
    }
    const randMean = mean(draws);
    const pct = draws.filter((x) => x < m).length / draws.length;
    const winnersCut = rows.filter((r) => trades[r.k]!.netR > 0).length / rows.length;
    const late = rows.filter((r) => r.t >= SPLIT);
    const early = rows.filter((r) => r.t < SPLIT);
    const verdict = lo > 0 && pct >= 0.95 && mean(late.map((r) => r.d)) > 0 ? 'promote' : m > 0 && pct >= 0.95 ? 'promising' : 'shadow';
    summary.push([fam, c, modeOf(tpl, c), trades.length, rows.length, (rows.length / trades.length).toFixed(3), m.toFixed(4), lo.toFixed(4), hi.toFixed(4),
      randMean.toFixed(4), pct.toFixed(3), winnersCut.toFixed(3), mean(late.map((r) => r.d)).toFixed(4), late.length, mean(early.map((r) => r.d)).toFixed(4), early.length, verdict].join(','));
    writeFileSync(join(RAW, `${fam}_${c}.jsonl`), rows.map((r) => JSON.stringify({ ...trades[r.k], h: r.h, dR: r.d })).join('\n'));
  }

  // the time-budget curve: at the close of setup bar n, trades still open and not yet working: mean R still to come
  const barH = tfMs / H;
  for (const n of [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40]) {
    const h = n * barH;
    const notW: number[] = []; const w: number[] = [];
    for (const k of ready) {
      const p = paths[k]!;
      if (h >= p.length) continue;
      const toCome = trades[k]!.grossR - p[h]!;
      const wa = workAt[k];
      if (wa !== null && wa !== undefined && wa < trades[k]!.opened + h * H) w.push(toCome); else notW.push(toCome);
    }
    curve.push(`${fam},${n},${notW.length},${mean(notW).toFixed(4)},${mean(w).toFixed(4)}`);
  }
  // fixed holding periods: exit every trade at hour h (or its real exit if earlier), against holding to the real exit
  const base = mean(ready.map((k) => trades[k]!.netR));
  for (const hh of [1, 2, 4, 8, 12, 24, 48, 72, 120, 240]) {
    const d = ready.map((k) => dR(k, hh) ?? 0);
    const rows = ready.map((k, q) => ({ t: trades[k]!.opened, d: d[q]! }));
    const [lo, hi] = blockCi(rows, rand, 500);
    fixed.push(`${fam},${hh},${trades.length},${base.toFixed(4)},${mean(d).toFixed(4)},${lo.toFixed(4)},${hi.toFixed(4)}`);
  }
  process.stderr.write(`${fam}: done (${trades.length} trades)\n`);
}

for (const [fam, run] of Object.entries(RUNS)) {
  if (only && only !== fam) continue;
  study(fam, FAMILY_THESES[fam]!, readTrades(run));
}
if (!only || only === 'event') study('event', OWNER_SETUPS.event, eventTrades());

function lowerBound(a: Bar[], t: number): number {
  let lo = 0; let hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]!.openTime < t) lo = m + 1; else hi = m; }
  return lo;
}
function modeOf(t: ThesisTemplate, c: CheckId): string {
  if (c === 'not_working' && !t.budget) return 'shadow';
  return t.modes?.[c] ?? 'alert';
}

writeFileSync(join(OUT, only ? `checks_${only}.csv` : 'checks.csv'), summary.join('\n') + '\n');
writeFileSync(join(OUT, only ? `budget_curve_${only}.csv` : 'budget_curve.csv'), curve.join('\n') + '\n');
console.log(summary.join('\n'));
writeFileSync(join(OUT, only ? `fixed_exit_${only}.csv` : 'fixed_exit.csv'), fixed.join('\n') + '\n');
console.log(curve.join('\n'));
console.log(fixed.join('\n'));
