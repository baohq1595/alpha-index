import { barOpen, TF_MS, type Instrument, type InstrumentId, type Tf } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export interface GapRow {
  instrument: InstrumentId;
  tf: Tf;
  status: Instrument['status'];
  from: number | null;
  to: number | null;
  expected: number;
  have: number;
  missingPct: number;
}

const alignUp = (tf: Tf, t: number) => (barOpen(tf, t) === t ? t : barOpen(tf, t) + TF_MS[tf]);

/**
 * Missing bars per instrument and timeframe. The window starts at max(since, listing) and ends at the last closed bar
 * (or the last stored bar for delisted instruments). Without a listing date the first stored bar starts the window.
 */
export function gapReport(repo: MarketRepo, instruments: Instrument[], tfs: Tf[], since: number, now: number): GapRow[] {
  const count = repo.db.prepare('SELECT count(DISTINCT open_time) c FROM candles WHERE instrument_id=? AND tf=? AND open_time BETWEEN ? AND ?');
  const rows: GapRow[] = [];
  for (const i of instruments) {
    for (const tf of tfs) {
      const range = repo.candleRange(i.id, tf);
      const startCandidates = [alignUp(tf, since)];
      if (i.onboardAt) startCandidates.push(alignUp(tf, i.onboardAt));
      else if (range) startCandidates.push(range.first);
      const from = Math.max(...startCandidates);
      const to = i.status === 'delisted' ? (range?.last ?? from - TF_MS[tf]) : barOpen(tf, now) - TF_MS[tf];
      const expected = to >= from ? Math.floor((to - from) / TF_MS[tf]) + 1 : 0;
      const have = expected ? (count.get(i.id, tf, from, to) as { c: number }).c : 0;
      rows.push({
        instrument: i.id, tf, status: i.status, from: expected ? from : null, to: expected ? to : null, expected, have,
        missingPct: expected ? (100 * (expected - have)) / expected : 0,
      });
    }
  }
  return rows.sort((a, b) => b.missingPct - a.missingPct || a.instrument.localeCompare(b.instrument) || a.tf.localeCompare(b.tf));
}

export function summarize(rows: GapRow[]): { expected: number; have: number; missingPct: number } {
  const expected = rows.reduce((s, r) => s + r.expected, 0);
  const have = rows.reduce((s, r) => s + r.have, 0);
  return { expected, have, missingPct: expected ? (100 * (expected - have)) / expected : 0 };
}

const day = (t: number | null) => (t === null ? '-' : new Date(t).toISOString().slice(0, 16).replace('T', ' '));

export function formatGapReport(rows: GapRow[], opts: { limit?: number; coreIds?: Set<string> } = {}): string {
  const lines = ['instrument                               tf   status     from              to                expected     have  missing%'];
  for (const r of rows.slice(0, opts.limit ?? 50)) {
    lines.push(`${r.instrument.padEnd(40)} ${r.tf.padEnd(4)} ${r.status.padEnd(10)} ${day(r.from).padEnd(17)} ${day(r.to).padEnd(17)} ${String(r.expected).padStart(8)} ${String(r.have).padStart(8)} ${r.missingPct.toFixed(3).padStart(9)}`);
  }
  if (rows.length > (opts.limit ?? 50)) lines.push(`... ${rows.length - (opts.limit ?? 50)} more rows`);
  const all = summarize(rows);
  lines.push(`total: ${all.have}/${all.expected} bars, ${all.missingPct.toFixed(4)}% missing`);
  if (opts.coreIds?.size) {
    const core = summarize(rows.filter((r) => opts.coreIds!.has(r.instrument)));
    lines.push(`perp_core members (${opts.coreIds.size}): ${core.have}/${core.expected} bars, ${core.missingPct.toFixed(4)}% missing`);
  }
  return lines.join('\n');
}
