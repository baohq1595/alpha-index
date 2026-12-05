// Which replay items an eval run sends (WP-28). The set is dominated by funding events (one per settlement), so a run
// takes a seeded sample per guardian class, balanced across the reference labels, and batches it into ticks.
import { REF_LABELS, type RefLabel } from './labels.ts';
import type { ReplayItem } from './replay-set.ts';

/** a small seeded PRNG (mulberry32): the same seed draws the same sample */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function shuffle<T>(xs: readonly T[], r: () => number): T[] {
  const a = [...xs];
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [a[k], a[j]] = [a[j]!, a[k]!];
  }
  return a;
}

/** an item's class: its rarest event kind in the set (most items hold one event) */
export function classOf(it: ReplayItem, freq: ReadonlyMap<string, number>): string {
  return [...new Set(it.events.map((e) => e.kind))].sort((a, b) => (freq.get(a) ?? 0) - (freq.get(b) ?? 0) || a.localeCompare(b))[0]!;
}

/**
 * Up to perClass items of each class, drawn round-robin across the four labels (a label with fewer items gives its
 * share to the others), at most one item per trade and class while other trades remain. Seeded; sorted by time.
 */
export function guardianSample(items: readonly ReplayItem[], o: { perClass: number; seed: number }): ReplayItem[] {
  const freq = new Map<string, number>();
  for (const it of items) for (const e of it.events) freq.set(e.kind, (freq.get(e.kind) ?? 0) + 1);
  const byClass = new Map<string, ReplayItem[]>();
  for (const it of items) {
    const c = classOf(it, freq);
    byClass.set(c, [...(byClass.get(c) ?? []), it]);
  }
  const r = rng(o.seed);
  const out: ReplayItem[] = [];
  for (const c of [...byClass.keys()].sort()) {
    const pools = new Map<RefLabel, ReplayItem[]>(REF_LABELS.map((l) => [l, spreadTrades(shuffle(byClass.get(c)!.filter((it) => it.label === l), r))]));
    const picked: ReplayItem[] = [];
    while (picked.length < o.perClass && [...pools.values()].some((p) => p.length)) {
      for (const l of REF_LABELS) {
        const p = pools.get(l)!;
        if (p.length && picked.length < o.perClass) picked.push(p.shift()!);
      }
    }
    out.push(...picked);
  }
  return out.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
}

/** reorder so each trade's first item comes before any trade's second item (keeps the shuffled order otherwise) */
function spreadTrades(xs: ReplayItem[]): ReplayItem[] {
  const round = new Map<string, number>();
  return xs.map((it) => {
    const k = round.get(it.tradeId) ?? 0;
    round.set(it.tradeId, k + 1);
    return { it, k };
  }).sort((a, b) => a.k - b.k).map((x) => x.it);
}

/** group items into ticks of up to `size` setups, in time order; one setup per trade in a tick */
export function batches(items: readonly ReplayItem[], size: number): ReplayItem[][] {
  const out: ReplayItem[][] = [];
  let cur: ReplayItem[] = [];
  for (const it of items) {
    if (cur.length >= size || cur.some((x) => x.tradeId === it.tradeId)) {
      out.push(cur);
      cur = [];
    }
    cur.push(it);
  }
  if (cur.length) out.push(cur);
  return out;
}
