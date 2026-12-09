// The fade check on the web (guardian fade.ts): a badge per open trade and a count for the Trade tab.
import type { OpenTrade, TradeFade } from '../api/types';

export interface FadeBadge {
  label: string;
  className: string;
  /** every reason, one per line, for the tooltip */
  title: string;
}

export function fadeBadge(f: TradeFade | null | undefined): FadeBadge | null {
  if (!f || f.status === 'ok') return null;
  const title = [`${f.status === 'fading' ? 'Fading' : 'Weakening'} (${f.score} points, ${f.version})`, ...f.reasons].join('\n');
  return f.status === 'fading'
    ? { label: 'Fading: consider closing', className: 'bg-red-900/70 text-red-200', title }
    : { label: 'Weakening', className: 'bg-amber-900/60 text-amber-200', title };
}

/** the Trade tab's label: open trades, and how many are fading */
export function tradeTabLabel(trades: OpenTrade[] | undefined): string {
  if (!trades?.length) return 'Trade';
  const fading = trades.filter((t) => t.fade?.status === 'fading').length;
  return `Trade (${trades.length} open${fading ? ` · ${fading} fading` : ''})`;
}
