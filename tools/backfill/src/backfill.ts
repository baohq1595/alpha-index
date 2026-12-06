import {
  barOpen, DAY_MS, TF_MS, type Candle, type Clock, type Instrument, type InstrumentId, type Logger, type Tf, type VenueArchive, type VenueCapabilities, type VenueData,
} from '@alpha/core';
import type { MarketRepo } from '@alpha/db';
import { buildPerpAll, buildPerpCore, forEachLimit, perpCoreUniverse, recordListingEvents, weeklyTimes } from '@alpha/marketdata';

/*
 * Survivorship (USDT-M perps): exchangeInfo keeps delisted perps as SETTLING only for delistings since mid-2022, so
 * perps delisted in 2021 and early 2022 are invisible to the live API. With `archive` set, the instruments the archive
 * holds but the venue no longer lists are added as status 'delisted' and their candles and funding come from the
 * archive; 'listed' is the first archived bar and 'delisted' the last bar with volume. They are history for backtests
 * only: the live monitor and scanner cover pairs that are still trading.
 *
 * Delisted perps that are still listed keep returning flat zero-volume klines after delivery; we stop at the last
 * bar with volume and record 'delisted' there.
 */

export interface BackfillOptions {
  venue: VenueData;
  repo: MarketRepo;
  clock: Clock;
  tfs: Tf[];
  since: number;
  symbols?: string[]; // venue symbols; default: every instrument quoted in `quote`
  quote?: string; // 'USDT'
  adapter: string; // adapter package name recorded in venues
  capabilities?: VenueCapabilities | Record<string, unknown>;
  concurrency?: number; // 4
  chunkBars?: number; // bars per candles() call (1000)
  universe?: boolean; // compute the weekly perp_core (needs 1d bars); default true
  /** bulk archive for instruments the venue no longer lists (removes survivorship bias); perps only */
  archive?: VenueArchive;
  logger?: Logger;
}

export interface BackfillResult {
  instruments: number;
  selected: number;
  /** instruments added from the archive (delisted, unknown to the live API) */
  archived: number;
  candles: number;
  funding: number;
  listings: number;
  universeWeeks: number;
  failed: Array<{ instrument: InstrumentId; step: string; error: string }>;
}

const alignUp = (tf: Tf, t: number) => (barOpen(tf, t) === t ? t : barOpen(tf, t) + TF_MS[tf]);

export async function runBackfill(o: BackfillOptions): Promise<BackfillResult> {
  const { venue, repo, clock } = o;
  const log = o.logger;
  const now = clock.now();
  const res: BackfillResult = { instruments: 0, selected: 0, archived: 0, candles: 0, funding: 0, listings: 0, universeWeeks: 0, failed: [] };
  const listingSource = `${venue.venue}:backfill`;

  // 1. instruments (all statuses), venue row, status diff
  const live = await venue.instruments();
  repo.upsertVenue(venue.venue, o.adapter, o.capabilities ?? {}, now);
  const diff = repo.upsertInstruments(live, now);
  const quote = o.quote ?? 'USDT';
  // case-insensitive: venue symbols can be mixed case (Hyperliquid kPEPE)
  const wanted = o.symbols ? new Set(o.symbols.map((s) => s.toUpperCase())) : null;

  // 1b. instruments only the archive still has (old delisted perps)
  let archived: Instrument[] = [];
  if (o.archive && live.some((i) => i.market === 'perp')) {
    try {
      archived = (await o.archive.missingInstruments(new Set(live.map((i) => i.venueSymbol)), quote, o.since))
        .filter((i) => !wanted || wanted.has(i.venueSymbol.toUpperCase()));
      repo.upsertInstruments(archived, now);
    } catch (err) {
      res.failed.push({ instrument: `${venue.venue}:*` as InstrumentId, step: 'archive instruments', error: (err as Error).message });
    }
  }
  res.archived = archived.length;
  const fromArchive = new Set(archived.map((i) => i.id));
  const source = (i: Instrument): Pick<VenueData, 'candles' | 'funding'> => (fromArchive.has(i.id) ? o.archive! : venue);
  const list = [...live, ...archived];
  res.instruments = list.length;
  const selected = list.filter((i) => (wanted ? wanted.has(i.venueSymbol.toUpperCase()) : i.quote === quote) && (i.onboardAt ?? 0) <= now);
  res.selected = selected.length;
  log?.info({ venue: venue.venue, instruments: list.length, archived: archived.length, selected: selected.length, added: diff.added.length }, 'instruments loaded');

  // 2. klines, resumable from the last stored bar
  const jobs = selected.flatMap((i) => o.tfs.map((tf) => ({ i, tf })));
  let done = 0;
  await forEachLimit(jobs, o.concurrency ?? 4, async ({ i, tf }) => {
    try {
      const n = await backfillCandles(o, source(i), i, tf, now); // not `res.candles += await ...`: that loses concurrent updates
      res.candles += n;
    } catch (err) {
      res.failed.push({ instrument: i.id, step: `candles ${tf}`, error: (err as Error).message });
      log?.warn({ instrument: i.id, tf, err: (err as Error).message }, 'candles failed');
    }
    if (++done % 50 === 0 || done === jobs.length) log?.info({ done, of: jobs.length, candles: res.candles }, 'klines progress');
  });

  // 3. listings: 'listed' at onboard (or first bar after `since`), status changes, 'delisted' at the last traded bar
  res.listings = recordListings(o, list, selected, diff.statusChanged, now, listingSource);

  // 4. funding history (perps). A delisted perp keeps returning placeholder rates after delivery: stop at the delist.
  await forEachLimit(selected.filter((i) => i.market === 'perp'), o.concurrency ?? 4, async (i) => {
    try {
      const delistedAt = repo.listingEvents(i.id, Number.MAX_SAFE_INTEGER).find((e) => e.event === 'delisted')?.eventAt;
      if (i.status === 'delisted' && delistedAt === undefined) return; // no traded bars in the window
      const to = Math.min(now, delistedAt ?? now);
      const last = (repo.db.prepare('SELECT max(funding_time) m FROM funding_rates WHERE instrument_id=?').get(i.id) as { m: number | null }).m;
      const from = last != null ? last + 1 : Math.max(o.since, i.onboardAt ?? 0);
      if (from > to) return;
      const rows = await source(i).funding(i.id, from, to);
      repo.insertFunding(rows, now);
      res.funding += rows.length;
    } catch (err) {
      res.failed.push({ instrument: i.id, step: 'funding', error: (err as Error).message });
    }
  });

  // 5. point-in-time perp_core, weekly, and perp_all now
  if ((o.universe ?? true) && list.some((i) => i.market === 'perp')) {
    if (!o.tfs.includes('1d') && !hasDaily(repo, selected)) log?.warn('perp_core needs 1d bars; skipped');
    else {
      // Derived data: recompute the whole weekly series of the window, so symbols added by a later run count from week one.
      const start = weeklyTimes(o.since + 30 * DAY_MS, now)[0];
      if (start !== undefined) {
        resetUniverseFrom(repo, perpCoreUniverse(venue.venue), start);
        for (const t of weeklyTimes(start, now)) {
          buildPerpCore(repo, venue.venue, t, { settle: quote }); // perps settle in their quote asset (USDT, USDC)
          res.universeWeeks++;
        }
      }
      buildPerpAll(repo, venue.venue, now);
    }
  }
  return res;
}

async function backfillCandles(o: BackfillOptions, src: Pick<VenueData, 'candles'>, i: Instrument, tf: Tf, now: number): Promise<number> {
  const step = TF_MS[tf];
  const range = o.repo.candleRange(i.id, tf);
  const start = range ? range.last + step : alignUp(tf, Math.max(o.since, i.onboardAt ? barOpen(tf, i.onboardAt) : 0));
  const end = barOpen(tf, now) - step;
  const chunk = (o.chunkBars ?? 1000) * step;
  let written = 0;
  let seen = range !== null;
  for (let from = start; from <= end; from += chunk) {
    let cs: Candle[] = await src.candles(i.id, tf, from, Math.min(end, from + chunk - step));
    if (i.status === 'delisted') {
      // keep bars up to the last one with volume; flat placeholders follow the delist
      let k = cs.length;
      while (k > 0 && cs[k - 1]!.volume.isZero()) k--;
      const ended = k < cs.length || (seen && cs.length === 0);
      cs = cs.slice(0, k);
      written += o.repo.insertCandles(cs, now);
      if (ended && (seen || k > 0)) break;
    } else written += o.repo.insertCandles(cs, now);
    if (cs.length) seen = true;
  }
  return written;
}

function recordListings(o: BackfillOptions, list: Instrument[], selected: Instrument[], changed: Array<{ id: InstrumentId; from: string; to: string }>, now: number, source: string): number {
  const { repo } = o;
  let n = 0;
  const add = (id: InstrumentId, ev: 'listed' | 'delist_notice' | 'delisted', at: number) => {
    const before = repo.listingEvents(id, Number.MAX_SAFE_INTEGER).length;
    repo.addListing(id, ev, at, source);
    n += repo.listingEvents(id, Number.MAX_SAFE_INTEGER).length - before;
  };
  const lastTraded = (id: InstrumentId): number | null => {
    // the finest timeframe bounds the delist time best (a daily bar closes at midnight after a morning delist)
    const r = repo.db.prepare(`SELECT min(m) m FROM (SELECT max(close_time) m FROM candles WHERE instrument_id=? AND volume != '0' GROUP BY tf)`).get(id) as { m: number | null };
    return r.m != null ? r.m + 1 : null;
  };
  // listed, delist notices and status changes: the same recorder the live server runs on every exchange-info sync
  n += recordListingEvents(repo, { instruments: list, changed, now, source, lastTraded }).added;
  for (const i of selected) {
    const has = (ev: string) => repo.listingEvents(i.id, Number.MAX_SAFE_INTEGER).some((e) => e.event === ev);
    if (!i.onboardAt && !has('listed')) {
      const first = o.tfs.map((tf) => repo.candleRange(i.id, tf)?.first).filter((x): x is number => x !== undefined);
      // only a listing if the first bar is clearly after the start of the backfill window
      if (first.length && Math.min(...first) > o.since + 7 * DAY_MS) add(i.id, 'listed', Math.min(...first));
    }
    if (i.status === 'delisted' && !has('delisted')) {
      const at = lastTraded(i.id);
      if (at !== null) add(i.id, 'delisted', at);
    }
  }
  return n;
}

/** Forget universe membership from t on (rows that start at or after t; rows closed at or after t reopen). */
function resetUniverseFrom(repo: MarketRepo, universe: string, t: number): void {
  repo.db.prepare('DELETE FROM universe_members WHERE universe=? AND valid_from>=?').run(universe, t);
  repo.db.prepare('UPDATE universe_members SET valid_to=NULL WHERE universe=? AND valid_to>=?').run(universe, t);
}

function hasDaily(repo: MarketRepo, selected: Instrument[]): boolean {
  return selected.some((i) => repo.candleRange(i.id, '1d') !== null);
}
