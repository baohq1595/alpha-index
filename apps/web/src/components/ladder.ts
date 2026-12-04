// The levels table as a price ladder: levels above the price, the price, levels below.
import type { Level } from '../api/types';

/** One row: levels at the same price (within 0.05%) are one place on the ladder. */
export interface Row { price: string; distPct: number; items: Level[] }

const NEAREST = 6; // rows shown on each side of the price until "show all"

export function groupRows(levels: Level[]): Row[] {
  const sorted = [...levels].sort((a, b) => Number(b.price) - Number(a.price));
  const rows: Row[] = [];
  for (const l of sorted) {
    const r = rows.at(-1);
    if (r && Math.abs(Number(r.price) - Number(l.price)) <= Math.abs(Number(r.price)) * 0.0005) r.items.push(l);
    else rows.push({ price: l.price, distPct: l.distPct, items: [l] });
  }
  return rows;
}

/** Above the price nearest-last (so the closest sits next to the price row), below nearest-first. */
export function ladder(levels: Level[], all: boolean): { above: Row[]; below: Row[]; hidden: number } {
  const rows = groupRows(levels);
  const above = rows.filter((r) => r.distPct >= 0);
  const below = rows.filter((r) => r.distPct < 0);
  const a = all ? above : above.slice(-NEAREST);
  const b = all ? below : below.slice(0, NEAREST);
  return { above: a, below: b, hidden: above.length - a.length + below.length - b.length };
}

