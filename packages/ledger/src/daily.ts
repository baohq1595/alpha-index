// Daily returns of a family from its trades, marked to market at each daily close (input to Sharpe, DSR and alpha).
export const DAY = 86_400_000;

/** what the daily series needs from a closed trade (a BacktestTrade or a ledger trade row fits) */
export interface MarkedTrade {
  instrument: string;
  side: 'long' | 'short';
  openedAt: number;
  closedAt: number;
  /** average fill prices, slippage included */
  entry: number;
  exit: number;
  qty: number;
  riskAmount: number;
  netR: number;
  costR: { funding: number };
}

export interface DailySeries {
  /** UTC day starts, every calendar day of the window (days with no position included as 0) */
  days: number[];
  /** sum of the open trades' R made that day */
  r: number[];
  /** the family's return on equity that day: riskPct/100 × r (each trade risks riskPct of equity) */
  ret: number[];
}

/**
 * Each trade's net R spread over the days it was open: the move from the fill to each daily close, then to the exit,
 * in R (qty × Δprice / risk); funding spread evenly over the days held; fees and anything left (the gap between the
 * cash result and the price path) half on the entry day and half on the exit day. A trade's days sum to its net R
 * exactly. A day without a close for the symbol carries the last price, so its move lands on the next close.
 * An exit a few ms after a close (an exit at that close) belongs to the day of the close.
 */
export function dailySeries(
  trades: readonly MarkedTrade[],
  closeAt: (instrument: string, dayCloseTime: number) => number | undefined,
  o: { from: number; to: number; riskPct: number },
): DailySeries {
  const first = Math.floor(o.from / DAY);
  const last = Math.floor(o.to / DAY);
  const r = new Array<number>(last - first + 1).fill(0);
  const add = (day: number, v: number) => {
    const k = day - first;
    if (k >= 0 && k < r.length) r[k]! += v;
  };
  for (const t of trades) {
    const s = t.side === 'long' ? 1 : -1;
    const d0 = Math.floor(t.openedAt / DAY);
    const d1 = Math.max(d0, Math.floor((t.closedAt - 60_000) / DAY));
    const k = (t.qty * s) / t.riskAmount;
    let prev = t.entry;
    let raw = 0;
    for (let d = d0; d < d1; d++) {
      const c = closeAt(t.instrument, (d + 1) * DAY - 1);
      if (c === undefined) continue;
      add(d, k * (c - prev));
      raw += k * (c - prev);
      prev = c;
    }
    add(d1, k * (t.exit - prev));
    raw += k * (t.exit - prev);
    const held = d1 - d0 + 1;
    for (let d = d0; d <= d1; d++) add(d, -t.costR.funding / held);
    const rest = t.netR - raw + t.costR.funding;
    add(d0, rest / 2);
    add(d1, rest / 2);
  }
  return { days: r.map((_, i) => (first + i) * DAY), r, ret: r.map((v) => (v * o.riskPct) / 100) };
}

/** close-to-close returns of a benchmark on the same days (0 when either close is missing) */
export function benchmarkReturns(days: readonly number[], closeAt: (dayCloseTime: number) => number | undefined): number[] {
  return days.map((d) => {
    const c = closeAt(d + DAY - 1);
    const p = closeAt(d - 1);
    return c !== undefined && p !== undefined && p > 0 ? c / p - 1 : 0;
  });
}
