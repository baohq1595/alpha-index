import type { Snapshot } from './types.ts';

/**
 * Short printed references for level and event ids (render 7, open item 14).
 *
 * Stored ids stay as they are: 'L' + 10 hex for levels (packages/analysis), 'E' + 12 hex for structure events (the
 * worker). Shortening them at the source would change stored rows and the analysis output, so only the printed text
 * changes: an id prints as its letter + the first REF_HEX hex characters. When two ids in one snapshot share that
 * prefix, each of them prints just long enough to be unique. The LLM cites these refs; `resolveRef` maps one back to
 * the full id through the snapshot it was shown, so cards, memos and audits store full ids.
 */
export const REF_HEX = 6;
const HASH_ID = /^[LE][0-9a-f]{7,}$/;

const cache = new WeakMap<Snapshot, Map<string, string>>();

/** Every level and event id a snapshot can print. */
function snapshotIds(s: Snapshot): string[] {
  const ids = new Set<string>();
  for (const l of s.levels.items) ids.add(l.id);
  for (const e of s.structure.recent) ids.add(e.id);
  if (s.position) {
    ids.add(s.position.stopLevelId);
    for (const id of s.position.targetLevelIds) ids.add(id);
  }
  if (s.plan) ids.add(s.plan.levelId);
  return [...ids];
}

/**
 * Full id → printed ref for a set of ids. Ids that are not hash ids (test ids such as 'L1') print unchanged. The
 * result depends only on the set, not its order.
 */
export function refsFor(ids: Iterable<string>): Map<string, string> {
  const all = [...new Set(ids)].sort();
  const hashed = all.filter((id) => HASH_ID.test(id));
  const out = new Map<string, string>();
  for (const id of all) {
    if (!HASH_ID.test(id)) {
      out.set(id, id);
      continue;
    }
    let len = 1 + REF_HEX;
    while (len < id.length && hashed.some((o) => o !== id && o.startsWith(id.slice(0, len)))) len++;
    out.set(id, id.slice(0, len));
  }
  // a printed ref must never equal another id's ref, nor a full id it does not stand for
  const seen = new Set<string>();
  for (const ref of out.values()) {
    if (seen.has(ref)) throw new Error(`duplicate ref ${ref}`);
    seen.add(ref);
  }
  return out;
}

/** Full id → printed ref for everything this snapshot can print. */
export function refMap(s: Snapshot): Map<string, string> {
  let m = cache.get(s);
  if (!m) {
    m = refsFor(snapshotIds(s));
    cache.set(s, m);
  }
  return m;
}

/** The printed ref of an id (the id itself when the snapshot does not hold it). */
export const refOf = (s: Snapshot, id: string): string => refMap(s).get(id) ?? id;

/** The full id a printed ref (or a full id) stands for in this snapshot; undefined when it names nothing here. */
export function resolveRef(s: Snapshot, ref: string): string | undefined {
  for (const [id, r] of refMap(s)) if (r === ref || id === ref) return id;
  return undefined;
}
