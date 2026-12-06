import { join, resolve } from 'node:path';
import { createLogger, systemClock, type VenueCapabilities } from '@alpha/core';
import { MarketRepo, openDb } from '@alpha/db';
import { perpCoreUniverse } from '@alpha/marketdata';
import { BinanceArchive, BinanceVenueData, binanceVenueCapabilities, VENUE_ID, type BinanceKind } from '@alpha/adapter-venue-binance';
import { HyperliquidVenueData, hyperliquidCapabilities } from '@alpha/adapter-venue-hyperliquid';
import { parseCli } from './args.ts';
import { runBackfill } from './backfill.ts';
import { formatGapReport, gapReport } from './gaps.ts';

/** The composition root of the tool: venue id -> adapter. */
const ADAPTERS: Record<string, { kind: BinanceKind | 'hyperliquid'; adapter: string; caps: VenueCapabilities }> = {
  [VENUE_ID.usdm]: { kind: 'usdm', adapter: '@alpha/adapter-venue-binance', caps: binanceVenueCapabilities.usdm },
  [VENUE_ID.spot]: { kind: 'spot', adapter: '@alpha/adapter-venue-binance', caps: binanceVenueCapabilities.spot },
  // R5: only the latest 5,000 candles of each timeframe exist there; perps settle in USDC (--quote USDC)
  hyperliquid: { kind: 'hyperliquid', adapter: '@alpha/adapter-venue-hyperliquid', caps: hyperliquidCapabilities },
};

async function main(): Promise<void> {
  const args = parseCli(process.argv.slice(2));
  const wiring = ADAPTERS[args.venue];
  if (!wiring) throw new Error(`unknown venue ${args.venue}; known: ${Object.keys(ADAPTERS).join(', ')}`);
  const logger = createLogger({ name: 'backfill', level: process.env.LOG_LEVEL ?? 'info' });
  const clock = systemClock;
  const kind = wiring.kind;
  // market data reads the live venue; --testnet applies to Binance only (Hyperliquid testnet prices are not real)
  const venue = kind === 'hyperliquid'
    ? new HyperliquidVenueData({ clock, logger })
    : new BinanceVenueData({ kind, testnet: args.testnet, clock, logger, onBanned: (e) => logger.error(e, 'venue banned this IP') });
  const dbPath = resolve(join(args.dataDir, 'market.db'));
  const repo = new MarketRepo(openDb(dbPath, 'market'));
  // perps delisted before mid-2022 exist only in the bulk archive; spot has no archive wiring yet
  const archive = kind === 'usdm' && args.archive && !args.testnet ? new BinanceArchive({ clock, logger }) : undefined;
  logger.info({ db: dbPath, venue: args.venue, tfs: args.tfs, since: new Date(args.since).toISOString(), symbols: args.symbols ?? `all ${args.quote}` }, 'backfill start');

  const t0 = Date.now();
  const res = await runBackfill({
    venue, repo, clock, tfs: args.tfs, since: args.since, quote: args.quote, adapter: wiring.adapter, capabilities: wiring.caps,
    concurrency: args.concurrency, universe: args.universe, logger, ...(archive ? { archive } : {}),
    ...(args.symbols ? { symbols: args.symbols } : {}),
  });
  const now = clock.now();
  const selected = repo.instruments(venue.venue).filter((i) => (args.symbols ? args.symbols.includes(i.venueSymbol.toUpperCase()) : i.quote === args.quote));
  const coreIds = new Set<string>(
    (repo.db.prepare('SELECT DISTINCT instrument_id FROM universe_members WHERE universe=?').all(perpCoreUniverse(venue.venue)) as Array<{ instrument_id: string }>)
      .map((r) => r.instrument_id),
  );
  const rows = gapReport(repo, selected, args.tfs, args.since, now);
  const lim = venue instanceof BinanceVenueData ? venue.limiter.snapshot() : null;
  console.log(`\nbackfill ${args.venue} done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`instruments ${res.instruments} (archived ${res.archived}, selected ${res.selected}), candles written ${res.candles}, funding rows ${res.funding}, listing events ${res.listings}, perp_core weeks ${res.universeWeeks}`);
  if (lim) console.log(`rate limiter: peak ${(lim.peakUsage * 100).toFixed(1)}% of ${lim.weightLimit} weight/min`);
  if (res.failed.length) console.log(`failures (${res.failed.length}):\n${res.failed.slice(0, 20).map((f) => `  ${f.instrument} ${f.step}: ${f.error}`).join('\n')}`);
  console.log(`\ngap report (sorted by missing %):\n${formatGapReport(rows, { limit: args.report, coreIds })}`);
  if (kind === 'usdm' && !archive) console.log('\nnote: archive off; perps delisted before mid-2022 are missing (survivorship bias).');
  venue.close();
  repo.db.close();
}

main().catch((err: unknown) => {
  console.error((err as Error).message ?? err);
  process.exit(1);
});
