# Open items, batch E: AR-5 collectors, announcements witness, unlock provider

Branch `oi-e`, cut from `main` at 59de2b0, 8 Dec 2026. Three items, one commit each. `docs/PROGRESS.md` was not edited;
the lines it needs are at the end of this file.

## 1. AR-5 collectors (attention radar §7)

**What changed**

- **Liquidations.** The USDT-M all-market stream `!forceOrder@arr` (checked live: it arrives on the `/market` route;
  `/public` sends nothing) is summed per instrument per **5-minute bucket** (the plan's §7 grain; an hour is 12
  buckets) and stored append-only in `liquidations_5m` (long and short count and USD). Each bucket also gets a
  `liquidation_coverage` row per venue: how long the stream was connected in it. A window is **known** only when every
  bucket in it was connected for all but 5 s; otherwise it is **unknown**, never zero. A restart leaves no rows for
  the gap (unknown). The venue sends at most one print per symbol per second, so the sums are lower bounds; the rows
  carry `sampling = latest_per_symbol_per_1s`.
- **Radar wiring.** `RadarJobOptions.liquidations` gives the job the long and short USD of the hour before the close
  (plan §2 `liq_1h`, also on 1d closes). Frames and events store `liq_long_1h_usd` and `liq_short_1h_usd`. The Flush
  label (`attention@1.0.0`, rule unchanged) now reads real data: a covered hour with no long liquidations is not a
  flush; an uncovered hour stays unknown and does not block the label, as before. The web "Why it's on the radar"
  panel shows the line (or "unknown").
- **Alpha token list snapshots** (open item 28). Every 15 minutes (`ALPHA_SNAPSHOT_MIN`) the Alpha watch's own token
  list read is stored in `alpha_snapshots`: price, 24 h volume, 24 h trades (`count24h`), liquidity, market cap,
  holders, `listingCex`, the spot flag. Live, non-stock tokens only (~300 rows a slot). No extra request.

**Decisions**

- 5-minute buckets, not hourly rows: the plan says 5-minute sums, and the hour is a sum over them.
- Coverage rows instead of "no row = zero": the only way to tell a quiet coin from a dropped stream.
- Liquidation market data is always mainnet (the demo venue has no real liquidations).
- Kept `attention@1.0.0`: the Flush rule's text already required long liquidations; only the input became known.
  If the coordinator prefers, a version bump is a one-line change in `packages/radar/src/config.ts`.
- The radar's read flushes closed buckets first, so the close processed 10 s after the hour sees the last bucket.
- Alpha snapshots piggyback on the Alpha watch poll, so they need `ALPHA_WATCH=true`; a broken list (the watch's
  health rule) stores no snapshot.

**Files**

- New: `packages/core/src/ports/liquidations.ts`, `adapters/venue-binance/src/liquidations.ts`,
  `packages/db/migrations/market/0008_collectors.sql`, `packages/db/src/collector-repo.ts`,
  `packages/marketdata/src/liquidations.ts`, `packages/marketdata/src/alpha-snapshots.ts`, `apps/server/src/collectors.ts`.
- Tests: `adapters/venue-binance/test/liquidations.test.ts` (+ fixture `usdm-forceOrder-arr.json`, 30 messages recorded
  live), `packages/marketdata/test/collectors.test.ts`, `apps/server/test/collectors.test.ts`, additions to
  `packages/radar/test/job.test.ts`, `rules.test.ts`, `adapters/venue-binance/test/alpha.test.ts`.

**Shared files touched:** `packages/core/src/config.ts` (`LIQUIDATIONS`, `ALPHA_SNAPSHOT_MIN`),
`packages/core/src/ports/index.ts`, `packages/core/src/ports/alpha.ts` (optional `trades24h`, `listingCex`),
`adapters/venue-binance/src/alpha.ts` (maps them), `adapters/venue-binance/src/index.ts`, `packages/db/src/index.ts`,
`packages/marketdata/src/index.ts`, `packages/radar/src/job.ts`, `packages/radar/src/rules.ts` (`liqShort1hUsd?`),
`apps/server/src/runtime.ts` (build, pass `liquidations` to the radar job, snapshot call in `alphaTick`, start/stop),
`apps/web/src/components/RadarFacts.tsx` (one row).

**Jobs:** `liquidations:binance-usdm` every 30 s: fails while the stream is down, and after a gapped bucket until a full
one is written (the partial first bucket after a start does not count). `alpha-snapshot` per Alpha watch poll.

**Left:** the Coinalyze intraday archive (§7 row 4) needs `COINALYZE_API_KEY` (not used, by rule); the event study
(AR-8) can read `liquidations_5m` once a few weeks exist; spot-only and Alpha radar rows still wait (the snapshots are
their history).

## 2. Announcements witness (open items 15 and 28, spike S5)

Findings: `docs/spikes/S5.md`. The public endpoints answered from this machine with no key; the build uses them, and
the tests use responses recorded on 8 Dec 2026.

**What changed**

- Port `AnnouncementSource` (`packages/core/src/ports/announcements.ts`); adapter `BinanceAnnouncements`
  (`adapters/venue-binance/src/announcements.ts`): catalogs 48 (listings) and 161 (delistings), list path with
  `releaseDate`, detail path for the body, own rate limiter, parser per kind (perp listing and delisting, spot listing,
  spot coin delisting, spot pair removal, Alpha removal; margin, loans, earn, stocks, collateral, tags ignored).
- `runAnnouncements` / `applyAnnouncement` (`packages/marketdata/src/announcements.ts`): every article read is stored in
  `announcements` (market 0009) with its parse status; parsed notices go to `listings` with `announced_at` = publish
  time: `delist_notice` (unknown time → publish time), `listed` (only with a read time), `alpha_to_perp` /
  `alpha_to_spot` for a live Alpha token matched by symbol (unique match only).
- Server: `apps/server/src/announcements.ts`, job `announcements` every `ANNOUNCEMENTS_POLL_MIN` (5) minutes, 6 bodies
  a run at most, 30-day lookback. Alerts: delisting notice on a watched or held coin (key `delist:<id>`, the same as
  the exchange-info path), announced Alpha graduation (the Alpha watch's key, so no double alert), info alert for a
  delisting notice not fully read.
- Live smoke: `pnpm exec tsx adapters/venue-binance/scripts/announcements-smoke.ts`.

**Decisions**

- `announced_at` is the venue's publish time (public from then), not the fetch time; the fetch time is in the
  `announcements` row.
- A delisting with no readable time is still a notice (blocks entries) at its publish time, like the exchange-info
  path's `delisting` status without a date. A listing with no readable time writes nothing (a guessed open time could
  let the 30-day listing rule pass early).
- A spot coin delisting notices the coin's spot pairs only; perps need a futures notice (or the delivery date).
- An instrument that already has a `delist_notice` gets no second row.
- Alpha removals are stored but not written to `listings` (symbols are ambiguous on Alpha; the watch records removals).

**Files**

- New: `packages/core/src/ports/announcements.ts`, `adapters/venue-binance/src/announcements.ts`,
  `adapters/venue-binance/scripts/announcements-smoke.ts`, `packages/db/migrations/market/0009_announcements.sql`,
  `packages/db/src/announcement-repo.ts`, `packages/marketdata/src/announcements.ts`, `apps/server/src/announcements.ts`,
  `docs/spikes/S5.md`.
- Tests: `adapters/venue-binance/test/announcements.test.ts` (+ `fixtures/announcements/`: 2 lists, 14 details),
  `packages/marketdata/test/announcements.test.ts`, `apps/server/test/announcements.test.ts`.

**Shared files touched:** `packages/core/src/config.ts` (`ANNOUNCEMENTS`, `ANNOUNCEMENTS_POLL_MIN`),
`packages/core/src/ports/index.ts`, `adapters/venue-binance/src/index.ts`, `packages/db/src/index.ts`,
`packages/marketdata/src/index.ts`, `apps/server/src/runtime.ts` (build the watcher after `job`, start/stop).

**Left:** the signed push WebSocket (faster than polling) needs an API key; new title wordings will show up as
`unrecognised` / `failed` rows to review (`AnnouncementRepo.list(from, to, ['failed','partial','unrecognised'])`);
no web view of the stored announcements yet.

## 3. Unlock provider (open item 15, spike S6)

**Not built.** Findings and recommendation: `docs/spikes/S6.md`. DefiLlama emissions answers 402 (paid), Tokenomist
401 (key), Messari 402 (pay per call), CryptoRank 401/403; the only keyless answer is CoinMarketCap's undocumented
website backend, which gives only the next unlock per coin. Recommendation: keep the CSV import; a paid key
(Tokenomist API or DefiLlama Pro) is an owner decision; never feed the risk rule from the undocumented backend.

## Checked on a scratch server (8 Dec 2026)

Port 8795, empty temp `DATA_DIR`, `NOTIFIERS=`, `VENUES=binance-usdm`, `RADAR=false`, `ALPHA_SNAPSHOT_MIN=1`,
`ANNOUNCEMENTS_POLL_MIN=2`, 7.5 minutes: the liquidation stream connected; the first (partial) bucket was written with
`connected_ms` 231 s and 48 prints (21 instrument rows); 7 Alpha snapshot slots of 298 tokens; 23 announcements read
in two runs (20, then the 3 left over the body budget: 6 perp listings, 1 spot listing, 1 spot delisting, 1 pair
removal, 14 ignored), 23 listing rows written; jobs `liquidations:binance-usdm`, `announcements`, `alpha-snapshot`,
`alpha-watch` all ok. A full 5-minute bucket was not reached in that run (unit tests cover it).

## For PROGRESS.md (coordinator)

- Attention radar: AR-5 built on `oi-e` (liquidations with coverage, Alpha snapshots); Flush reads liquidations.
- Event risk: spot delistings and announced perp delistings now seen (S5 done); unlocks still CSV only (S6 done: no
  free provider).
- Open item 15: announcements part closed; unlock part stays open as an owner decision (paid key).
- Open item 28: announcements witness built; the week of token-list recordings now accumulates in `alpha_snapshots`
  on whichever host runs the server.
- Migrations: market `0008_collectors.sql`, `0009_announcements.sql` (renumber at merge if needed).
