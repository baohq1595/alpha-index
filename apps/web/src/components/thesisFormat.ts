// The trade hypothesis on the web (guardian thesis.ts): a status chip per open trade, its lines, and the Trade tab count.
import type { OpenTrade, TradeThesis } from '../api/types';
import { formatPrice } from '../chart/names';

export interface ThesisChip {
  label: string;
  className: string;
}

const SETUP: Record<TradeThesis['setup'], string> = {
  event: 'event run', breakout: 'breakout', pullback: 'pullback', reversal: 'level rejection', trend: 'trend', squeeze: 'squeeze',
};

/** a local time like "10 Dec 08:00" */
export const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const r = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}R`;

export function thesisChip(th: TradeThesis | null | undefined): ThesisChip | null {
  if (!th) return null;
  switch (th.status) {
    case 'invalidated': return { label: 'Hypothesis broken: close', className: 'bg-red-900/70 text-red-200' };
    case 'at_risk': return { label: th.tightenTo !== null ? `At risk: tighten to ${formatPrice(th.tightenTo)}` : 'At risk: tighten', className: 'bg-amber-900/60 text-amber-200' };
    case 'working': return { label: 'Working', className: 'bg-emerald-900/50 text-emerald-200' };
    default: return { label: 'On plan', className: 'bg-zinc-800 text-zinc-300' };
  }
}

/** the hypothesis in lines: why, when it counts as working, what proves it wrong, and what fired */
export function thesisLines(th: TradeThesis): { setup: string; because: string; working: string; wrong: string[]; fired: string[]; recorded: string[] } {
  const alert = th.checks.filter((c) => c.mode === 'alert');
  return {
    setup: `${SETUP[th.setup]} · ${th.tf}`,
    because: th.because,
    working: th.working.reachedAt !== null
      ? `Working: reached ${r(th.working.minMfeR)} at ${when(th.working.reachedAt)}`
      : `Working if ${r(th.working.minMfeR)} by ${when(th.working.byTime)} (best so far ${th.bestR !== null ? r(th.bestR) : '—'})`,
    wrong: alert.filter((c) => !c.fired).map((c) => c.rule),
    fired: alert.filter((c) => c.fired).map((c) => `${c.text ?? c.rule}${c.firstAt ? ` (${when(c.firstAt)})` : ''}`),
    recorded: th.checks.filter((c) => c.mode === 'shadow' && c.fired).map((c) => c.text ?? c.rule),
  };
}

/** trades whose hypothesis says close */
export const brokenCount = (trades: OpenTrade[] | undefined) => trades?.filter((t) => t.thesis?.status === 'invalidated').length ?? 0;

/** the Trade tab's label: open trades, and how many have a broken hypothesis */
export function tradeTabLabel(trades: OpenTrade[] | undefined): string {
  if (!trades?.length) return 'Trade';
  const broken = brokenCount(trades);
  return `Trade (${trades.length} open${broken ? ` · ${broken} to close` : ''})`;
}
