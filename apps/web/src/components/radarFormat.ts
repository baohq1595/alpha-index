// Plain-words formatting for the radar: numbers as the owner reads them, and the label colours.
import type { PotentialTier, RadarPotential, RadarStatus } from '../api/types';

export const x1 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}×`);
export const pct0 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
export const signedPct = (v: number | null | undefined, dp = 0) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(dp)}%`);
export const fundingPct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(3)}%`);
export const atr = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)} ATR`);
export const bp = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v)} bp`);

/** $38.2M, $950k, $12k */
export function usdShort(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}k`;
  return `$${Math.round(v)}`;
}

export const symbolOf = (instrument: string) => instrument.split(':')[1] ?? instrument;

/** Long-potential tiers: name, chip colour, and what the tier means. */
export const TIER: Record<PotentialTier, { name: string; cls: string; help: string }> = {
  early: { name: 'Early', cls: 'bg-emerald-900/70 text-emerald-200 border-emerald-700', help: 'early, broad, uncrowded move in a rising daily trend' },
  building: { name: 'Building', cls: 'bg-teal-950 text-teal-300 border-teal-800', help: 'some early signs, not all' },
  neutral: { name: 'Neutral', cls: 'bg-zinc-900 text-zinc-400 border-zinc-700', help: 'nothing much either way' },
  late: { name: 'Late', cls: 'bg-amber-950 text-amber-300 border-amber-800', help: 'stretched, crowded, or the trend is turning' },
  avoid: { name: 'Avoid', cls: 'bg-red-950 text-red-300 border-red-800', help: 'rug, flush or pump signs, or a rule blocks longs' },
};

/** The score chip's tooltip: the tier, then every reason with its points. */
export function potentialTitle(p: RadarPotential): string {
  const lines = p.reasons.map((r) => `${r.pts > 0 ? '+' : ''}${r.pts}  ${r.text}`);
  return [`Long potential ${p.score} (${TIER[p.tier].name}: ${TIER[p.tier].help})`, ...lines, `${p.version}: a points table, not tested yet; it orders what to look at, it does not say a long will pay`].join('\n');
}

export const LABEL_CLASS: Record<string, string> = {
  blow_off: 'bg-red-900/60 text-red-200 border-red-800',
  pump_risk: 'bg-fuchsia-900/60 text-fuchsia-200 border-fuchsia-800',
  flush: 'bg-sky-900/60 text-sky-200 border-sky-800',
  breakout: 'bg-emerald-900/60 text-emerald-200 border-emerald-800',
  quiet_build: 'bg-amber-900/50 text-amber-200 border-amber-800',
  new_listing: 'bg-violet-900/60 text-violet-200 border-violet-800',
  unusual_volume: 'bg-zinc-800 text-zinc-300 border-zinc-700',
};

/** What each label means, for the tooltip (a label describes what happened; it is not a direction call). */
export const LABEL_HELP: Record<string, string> = {
  blow_off: 'Big up move on aggressive buying, open interest up, and hot funding or a long upper wick: a late crowd. Do not chase.',
  pump_risk: 'Big prints without more traders, or a spike on a coin nobody can short: thin and possibly manipulated. No buying.',
  flush: 'Open interest down 8% or more in 24 h with the price down: forced sellers out.',
  breakout: 'Close beyond the 20-bar range on heavy volume with many more traders and open interest up.',
  quiet_build: 'Open interest up 15% or more in 24 h while the price barely moves: positions loading.',
  new_listing: 'Listed under 30 days and trading far more than its size. Hot new listings tend to fade.',
  unusual_volume: 'Volume far above usual for this hour, without one of the patterns above.',
};

// times show in GMT+7 like the rest of the desk; data stays UTC
const TZ = 'Asia/Ho_Chi_Minh';
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dhm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short' });
/** 15:00 GMT+7 */
export const timeHm = (t: number) => `${hm.format(t)} GMT+7`;
/** 07 Dec 15:00 GMT+7 */
export const timeDhm = (t: number) => `${dhm.format(t).replace(',', '')} GMT+7`;
/** 07 Dec */
export const dayMonth = (t: number) => dm.format(t);

/** How long an attention run has lasted, from its 1h bar count: 'new' for the first 2 hours, then hours, then days. */
export function runAge(bars: number | null | undefined): string {
  if (bars === null || bars === undefined || bars <= 0) return '—';
  if (bars <= 2) return 'new';
  return bars < 48 ? `${bars}h` : `${Math.floor(bars / 24)}d`;
}

/** A price with 5 significant digits, no trailing zeros. */
export const price = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(Number(v.toPrecision(5))));

export function statusText(s: RadarStatus | undefined): string {
  if (!s) return '—';
  if (s.kind === 'candidate') return `Candidate · ${s.familyVersion} (${s.familyStatus})`;
  if (s.kind === 'blocked') return `Blocked${s.longsOnly ? ' (longs)' : ''}: ${s.reason}${s.until ? ` until ${timeHm(s.until)}` : ''}`;
  return 'Watch';
}

export const statusClass = (s: RadarStatus | undefined) =>
  !s ? 'text-zinc-500' : s.kind === 'candidate' ? 'text-emerald-300' : s.kind === 'blocked' ? 'text-red-300' : 'text-zinc-400';
