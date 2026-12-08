// Alpha token list snapshots (attention radar §7, open item 28): nothing archives Alpha trading activity, so every
// slot (15 minutes by default) the live tokens' price, 24 h volume and trades, liquidity, market cap and holders are
// stored. Tokenised stocks and tokens no longer trading on Alpha are left out. One row per token and slot; a slot
// already stored (a restart inside it) is not written again.
import { toCanonical, type AlphaToken } from '@alpha/core';
import type { AlphaSnapshotRow, CollectorRepo } from '@alpha/db';

export const ALPHA_SNAPSHOT_MS = 15 * 60_000;

export const snapshotSlot = (t: number, everyMs: number = ALPHA_SNAPSHOT_MS): number => Math.floor(t / everyMs) * everyMs;

export function alphaSnapshotRows(tokens: readonly AlphaToken[]): AlphaSnapshotRow[] {
  const s = (x: AlphaToken['priceUsd']) => (x ? toCanonical(x) : null);
  return tokens.filter((t) => t.live && !t.stock).map((t) => ({
    alphaId: t.alphaId, price: s(t.priceUsd), volume24h: s(t.volume24hUsd), trades24h: t.trades24h ?? null, liquidityUsd: s(t.liquidityUsd),
    mcapUsd: s(t.marketCapUsd), holders: t.holders, listingCex: t.listingCex ?? null, onCex: t.onCex,
  }));
}

/**
 * Store a snapshot for the slot `now` falls in, unless one is stored already. Returns the rows added (0 when the slot
 * was done). An empty list stores nothing: the Alpha watch already fails its job on a broken list.
 */
export function recordAlphaSnapshot(repo: CollectorRepo, tokens: readonly AlphaToken[], now: number, everyMs: number = ALPHA_SNAPSHOT_MS): number {
  const slot = snapshotSlot(now, everyMs);
  if ((repo.lastAlphaSnapshot() ?? -Infinity) >= slot) return 0;
  const rows = alphaSnapshotRows(tokens);
  return rows.length ? repo.insertAlphaSnapshots(slot, rows, now) : 0;
}
