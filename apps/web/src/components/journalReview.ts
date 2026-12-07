// Review facts for the Journal page, worked out from the closed trades: the questions a trader asks after a run of
// trades (am I giving back winners, are my stops too tight, do costs eat the edge, do my own closes help), each in
// plain words with the trades behind it. Pure, so it is tested; the numbers come from the server's journal fields.
import type { JournalTrade } from '../api/types';

export interface Stats {
  trades: number;
  wins: number;
  winRate: number | null;
  avgWinR: number | null;
  avgLossR: number | null;
  /** mean net R per trade */
  expectancyR: number | null;
}

export interface ReviewFact {
  /** short headline */
  title: string;
  /** one sentence with the numbers */
  detail: string;
  /** the trades it is about, to highlight in the table */
  ids: string[];
  tone: 'good' | 'bad' | 'neutral';
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function stats(ts: readonly JournalTrade[]): Stats {
  const rs = ts.map((t) => t.netR).filter((x): x is number => x !== null);
  const wins = rs.filter((x) => x > 0);
  const losses = rs.filter((x) => x <= 0);
  return { trades: ts.length, wins: wins.length, winRate: rs.length ? wins.length / rs.length : null, avgWinR: mean(wins), avgLossR: mean(losses), expectancyR: mean(rs) };
}

/** what to look at, most useful first; only facts that apply */
export function review(ts: readonly JournalTrade[]): ReviewFact[] {
  const out: ReviewFact[] = [];
  if (!ts.length) return out;

  // winners given back: the trade was 1R or more in profit and still closed at a loss
  const gaveBack = ts.filter((t) => (t.mfeR ?? 0) >= 1 && (t.netR ?? 0) < 0);
  if (gaveBack.length) {
    out.push({
      title: 'Winners given back', tone: 'bad', ids: gaveBack.map((t) => t.id),
      detail: `${plural(gaveBack.length, 'trade')} reached +1R or more and still closed at a loss (best point ${r(mean(gaveBack.map((t) => t.mfeR!))!)} on average). A first target or a trailing stop would have kept part of it.`,
    });
  }

  // nearly stopped: winners that went 0.8R or more against first
  const won = ts.filter((t) => (t.netR ?? 0) > 0);
  const close = won.filter((t) => (t.maeR ?? 0) <= -0.8);
  if (close.length) {
    out.push({
      title: 'Winners that nearly stopped out', tone: 'neutral', ids: close.map((t) => t.id),
      detail: `${close.length} of ${won.length} winners went 0.8R or more against you first. If that is common, the stops sit where normal noise reaches.`,
    });
  }

  // left on the table: winners whose best point was far above the exit
  const left = won.filter((t) => t.mfeR !== null && t.netR !== null && t.mfeR - t.netR >= 1);
  if (left.length) {
    out.push({
      title: 'Profit left on the table', tone: 'neutral', ids: left.map((t) => t.id),
      detail: `${plural(left.length, 'winner')} closed 1R or more below their best point (on average ${r(mean(left.map((t) => t.mfeR! - t.netR!))!)} lower).`,
    });
  }

  // costs vs edge
  const gross = ts.reduce((a, t) => a + (t.grossR ?? 0), 0);
  const net = ts.reduce((a, t) => a + (t.netR ?? 0), 0);
  const cost = gross - net;
  if (ts.length >= 3 && cost > 0) {
    const eats = gross > 0 ? cost / gross : null;
    out.push({
      title: gross > 0 && net <= 0 ? 'Costs turn a profit into a loss' : 'What costs take', tone: gross > 0 && net <= 0 ? 'bad' : 'neutral', ids: [],
      detail: `Fees, slippage and funding took ${r(-cost)} (${r(-cost / ts.length)} per trade)${eats !== null ? `, ${Math.round(eats * 100)}% of the result before costs` : ''}. Fewer, wider-stop trades cost less in R.`,
    });
  }

  // own closes vs the plan
  const own = ts.filter((t) => t.followedPlan === false);
  const plan = ts.filter((t) => t.followedPlan === true);
  if (own.length) {
    const ownR = mean(own.map((t) => t.netR ?? 0))!;
    const planR = mean(plan.map((t) => t.netR ?? 0));
    out.push({
      title: 'Closed by hand', tone: planR !== null && ownR < planR ? 'bad' : 'neutral', ids: own.map((t) => t.id),
      detail: `${plural(own.length, 'trade')} closed outside the plan (by hand, panic or liquidation), ${r(ownR)} on average${planR !== null ? ` against ${r(planR)} for trades that ran to their stop or target` : ''}.`,
    });
  }

  // waiting cost
  const waited = ts.filter((t) => (t.delayCostR ?? 0) > 0.05);
  if (waited.length) {
    out.push({
      title: 'Waiting before approving', tone: 'neutral', ids: waited.map((t) => t.id),
      detail: `On ${plural(waited.length, 'trade')} the price moved against the card before you approved it, ${r(-waited.reduce((a, t) => a + (t.delayCostR ?? 0), 0))} in total.`,
    });
  }

  // concentration: the result depends on one trade
  const best = [...ts].sort((a, b) => (b.netR ?? 0) - (a.netR ?? 0))[0]!;
  if (ts.length >= 5 && net > 0 && (best.netR ?? 0) > net) {
    out.push({
      title: 'One trade carries the result', tone: 'neutral', ids: [best.id],
      detail: `Without the best trade (${r(best.netR ?? 0)}) the window is ${r(net - (best.netR ?? 0))}. Too few trades to call it an edge yet.`,
    });
  }
  return out;
}

/** exit reasons in plain words */
export const EXIT_WORDS: Record<string, string> = {
  stop: 'stop', target: 'target', trail: 'trailing stop', time: 'time stop', rule: 'risk rule', delisting: 'delisting',
  emergency: 'emergency', owner: 'closed by you', panic: 'panic', liquidation: 'liquidated', adl: 'auto-deleveraged', external: 'closed outside the desk',
};
