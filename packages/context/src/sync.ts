import { AppError, MARKET_WIDE, type Clock, type ContextSource, type Logger } from '@alpha/core';
import type { MarketRepo } from '@alpha/db';

export interface ContextSyncOptions {
  sources: readonly ContextSource[];
  repo: MarketRepo;
  clock: Clock;
  log: Logger;
  /** the coins a `coin`-scope source is fetched for (the watch list's canonicals) */
  canonicals?: () => readonly string[];
  /** wait after a run where every fetch failed, capped at the source's refreshMs (5 min) */
  retryMs?: number;
}

export interface ContextRunResult {
  source: string;
  /** blocks stored for the first time */
  stored: number;
  /** blocks already stored with the same payload */
  same: number;
  /** a different payload for an as_of already stored (not stored; the first-seen value stays) */
  revised: number;
  /** fetches that returned no block */
  empty: number;
  failed: number;
}

const RETRY_MS = 5 * 60_000;

/**
 * Fetches each source on its own interval and stores its blocks in context_blocks, stamped with the fetch time as
 * ingested_at. A block that does not parse with its kind's schema is refused. The server runs `run` for each source
 * `due` returns, as job `context-sync:<id>`.
 */
export class ContextSync {
  private readonly next = new Map<string, number>();

  constructor(private readonly o: ContextSyncOptions) {}

  get sources(): readonly ContextSource[] {
    return this.o.sources;
  }

  /** Sources whose interval has passed; every source is due on the first call. */
  due(now = this.o.clock.now()): ContextSource[] {
    return this.o.sources.filter((s) => (this.next.get(s.id) ?? -Infinity) <= now);
  }

  /** Fetch and store one source now. Throws when every fetch failed, so the job records the error. */
  async run(src: ContextSource): Promise<ContextRunResult> {
    const keys = src.scope === 'market' ? [MARKET_WIDE] : [...new Set((this.o.canonicals?.() ?? []).map((c) => c.toUpperCase()))];
    const r: ContextRunResult = { source: src.id, stored: 0, same: 0, revised: 0, empty: 0, failed: 0 };
    let lastErr = '';
    for (const canonical of keys) {
      try {
        const b = await src.fetch(canonical, this.o.clock.now());
        if (!b) { r.empty++; continue; }
        const parsed = src.schema.safeParse(b);
        if (!parsed.success || !Number.isSafeInteger(b.asOf)) throw new AppError('CONTEXT_INVALID', `${src.id} ${canonical}: block does not match the ${src.block} schema`);
        const res = this.o.repo.insertContextBlock({ source: src.id, block: src.block, canonical, asOf: b.asOf, payload: parsed.data as object }, this.o.clock.now());
        if (res === 'new') r.stored++;
        else if (res === 'same') r.same++;
        else {
          r.revised++;
          this.o.log.warn({ source: src.id, canonical, as_of: b.asOf }, 'context: source revised a stored block; keeping the first-seen value');
        }
      } catch (err) {
        r.failed++;
        lastErr = (err as Error).message;
        this.o.log.warn({ source: src.id, canonical, err: lastErr }, 'context: fetch failed');
      }
    }
    const now = this.o.clock.now();
    const allFailed = r.failed > 0 && r.failed === keys.length;
    this.next.set(src.id, now + (allFailed ? Math.min(this.o.retryMs ?? RETRY_MS, src.refreshMs) : src.refreshMs));
    if (r.stored || r.revised || r.failed) this.o.log.info({ ...r }, 'context sync');
    if (allFailed) throw new AppError('CONTEXT_UNAVAILABLE', `${src.id}: ${lastErr}`);
    return r;
  }
}
