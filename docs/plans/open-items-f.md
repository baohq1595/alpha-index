# Open items, batch F (branch `oi-f`): handover

Three items from `docs/PROGRESS.md` "Open items and known issues": 6 (shared-file clean-ups), 9 (cross-package test
imports) and 7 (Vela chart levels off-screen). One commit per item on `oi-f`. `docs/PROGRESS.md` is not edited here;
the coordinator folds these notes in at merge.

## 1. Shared-file clean-ups (open item 6)

### `Instrument.delistAt` from the delivery date

The field itself was already filled by the Binance USDT-M mapper (`deliveryDate`, WP-15); what was left is using it.
A `delisted` listing event is now recorded at the delivery date when the venue gave one that is already past, else at
the last traded bar (as before), else now.

- `packages/marketdata/src/listings.ts`: `delistedAt(instrument, now)` (exported); `recordListingEvents` prefers it
  over `lastTraded` for a status change to `delisted`.
- `tools/backfill/src/backfill.ts`: the backfill's own `delisted` record uses it too. The funding cut-off reads the
  `delisted` event, so funding now stops at the delivery time.
- The archive's instruments (perps delisted before mid-2022) have no delivery date and keep the last-traded-bar rule.

### `MarketRepo` helpers; `tools/backfill` has no raw SQL left

`packages/db/src/market-repo.ts`: `countCandles`, `lastTradedClose` (closeTime of the last bar with volume, finest
timeframe), `lastFundingTime`, `resetUniverseFrom` (now in one transaction), plus two the item did not list but the
backfill CLIs needed to drop their last SQL: `universeHistory(universe)` (every member ever, first `valid_from`) and
`frameCloseTimes(instrument, tf, version, from)`. Callers: `tools/backfill/src/{backfill,gaps,cli,analysis-cli}.ts`.

### `AnalysisEngine.spec()` on the port

- `packages/core/src/ports/analysis.ts`: `spec(): Promise<unknown>` is required.
- `packages/analysis/src/service.ts`: the `spec` option is gone; `init()` stores `engine.spec()`. The four callers
  that passed `spec: () => engine.spec()` drop it (`apps/server/src/analysis.ts`, `tools/backfill/src/analysis-cli.ts`,
  `tools/render-cost/src/cli.ts`, `tools/ta-fixtures/make_history.ts`).
- Fakes: `FakeEngine` (`{ engine: 'fake', swing: 3 }`), `LeakyEngine` (delegates), the literals in
  `packages/analysis/test/service.test.ts` and `packages/radar/test/job.test.ts`.
- `tools/contract-tests/src/analysis-engine.ts`: new case, spec and versions are stable JSON (runs on the real worker).

Decision: a fake engine without a spec used to get `{ version, window }` written for it; now every engine answers
for its own spec. The real worker's spec was already the one stored, so production rows do not change.

### Package dependencies

- `adapters/analysis-talib-py`: devDependencies `@alpha/analysis`, `@alpha/db`; `nofuture.test.ts` and
  `patterns.test.ts` import them by name (the analysis test helpers move to `@alpha/analysis/testing` in item 9).
- `adapters/notify-telegram`: dependency `@alpha/notify`; `scripts/smoke.ts` imports it by name.

### Trade levels on the trades table

- `packages/db/migrations/trading/0008_trade_levels.sql`: `initial_stop`, `stop_price`, `target_prices_json` (JSON
  array of decimal strings). Existing rows are filled from their `trade.open` audit row (stop of record = the card's
  stop, which is what the broker read before; moved stops already sit in the stop orders, which the broker reads
  first). Rows without an audit row stay NULL.
- `packages/broker/src/store.ts`: `TradeRow.initialStop / stopPrice / targetPrices`, `NewTrade.stopPrice /
  targetPrices`, `setTradeStop()`.
- `packages/broker/src/trade-broker.ts`: open and adopt write the levels; a stop move writes `stop_price` only once
  the venue confirmed it (modify ack working, atomic list confirmed, or new stop confirmed before the old is
  cancelled); a failed move keeps the old value. `cardOf` is now `levelsOf`: trade row first, the audit row only for
  a NULL column (old rows).

Decisions: `stop_price` is the stop of record, so after a move `levelsOf` returns the moved stop. That only matters in
`reprotect`'s fallback (no stop order with a trigger price), where the moved stop is the right one. `initial_stop` is
kept because the card's stop is the R basis and a move overwrites `stop_price`.

Tests: `packages/db/test/db.test.ts` (0008 on a 0007 copy: filled from the audit row, NULL without one; the six repo
helpers), `packages/broker/test/trade-broker.test.ts` (levels at open, after a place-then-cancel move and an in-place
modify; a row with NULL levels protects from the audit card), `packages/marketdata/test/listings.test.ts` (delivery
date wins; without one, last traded bar, else now), `tools/backfill/test/backfill.test.ts` (`delisted` at the delivery
date inside the last traded day; funding stops there), `packages/analysis/test/service.test.ts` (stored spec).

Left: nothing for item 6. The instruments table still has no `delist_at` column (the notice lives in `listings`;
nothing reads the field back from the repo), so `MarketRepo.instrument()` returns no `delistAt`.

## 2. Cross-package test imports by package name (open item 9)

What changed

- `testing` subpath exports: `@alpha/analysis/testing` and `@alpha/signals/testing` and `@alpha/broker/testing`
  (each `./test/helpers.ts`), `@alpha/adapter-venue-binance/testing` (`./test/fake-spot.ts`).
- Every relative import of another package's test helpers now imports by name: `packages/signals/test/helpers.ts`
  (`FakeEngine`, `marketRepo`, `loadBars`), `packages/{backtest,guardian,ledger,plan}/test/*`,
  `adapters/analysis-talib-py/test/{nofuture,patterns}.test.ts`, `apps/server/test/spot-desk.test.ts`,
  `tools/ledger-check/test/build-fixture.ts`, `tools/replay-eval/test/replay-set.test.ts`. No package.json needed a
  new dependency: each consumer already listed the package (as a dependency or devDependency).
- `eslint.config.js`: `src/` files may not import `@alpha/*/testing` (`@typescript-eslint/no-restricted-imports`, a
  different rule from the per-area `no-restricted-imports`, so those stay untouched; `chat.ts`'s own config for that
  rule carries the pattern too). Checked with a probe file in `packages/plan/src` and `apps/server/src` (both refused).

Decisions: a subpath export of the existing helper files rather than a new test-utils package. The helpers already
live next to the code they fake, and a package per helper set would add four manifests for no gain.

Left, on purpose (not imports of test code):

- Fixture data read by path across packages: `tools/ta-fixtures/fixtures/` (analysis, signals and talib-py helpers),
  `adapters/llm-gemini/test/fixtures` (`packages/llm/test/llm.test.ts`), `adapters/ctx-fear-greed/test/fixtures`
  (`apps/server/test/context.test.ts`), `packages/snapshot/test/golden` (`packages/llm` tests, `tools/replay-eval`).
- Source imports by path in tools: `tools/ta-fixtures/*.ts` (not a pnpm package, says so in the file),
  `tools/render-cost/src/cli.ts` and `tools/replay-eval/src/run.ts` and `tools/vision-smoke/src/cli.ts` import
  `apps/server/src/*` (the server package exports only its index). Worth its own item if wanted.

Tests: the whole suite runs through the new names (`pnpm check`: 113 files, 1,052 tests passed).

## 3. Vela chart: level lines off-screen (open item 7)

What changed

- `apps/web/src/chart/scale.ts` (new): `scaleHint(levels, bars, opts)` picks the price span the scale keeps in view
  besides the candles; `widenAutoscale` merges it into a lightweight-charts autoscale result; `sameSpan`.
- `apps/web/src/chart/types.ts`: `LevelLine.plan?` marks a plan's own line. Set by `toLevelLines` for overlay levels
  of kind `entry` / `stop` / `target` (`bars.ts`), and on the open trade's lines (`Desk.tsx`) and the ticket's lines
  (`TradeTicket.tsx`).
- `apps/web/src/chart/velaAdapter.ts`: Vela's `hline` drawings never widen the scale, so a custom drawing type
  `alpha.scale-hint` (registered once with `defineDrawing`: no toolbar entry, paints nothing, `autoscale: true`,
  `timeExtent: 'all'`) is placed with two points at the span's min and max and locked. It is redrawn with the levels,
  on a refresh, and on live ticks only when the span changes (the nearest levels change as the price moves).
- `apps/web/src/chart/lightweightAdapter.ts`: the candle series' `autoscaleInfoProvider` widens the candles' range
  to the same span (the adapter now keeps its own copy of the bars and the levels).

Rules (decided here; the item suggested "nearest N levels or a % band")

- Reference price: the newest bar's close.
- Plan lines always count, unless further than 50% from the price (a mistyped target must not flatten the chart).
- Other levels: the nearest 2 above and the nearest 2 below the price, and only within `reach` (1) times the recent
  candles' high-low range beyond them (the last 150 bars, as `labelGap`). So the window grows to at most about three
  times the candles' height, on any timeframe; a % band would be too wide on 15m and too tight on 1d.
- Autoscale only: once the owner drags the price axis (manual scale), both libraries leave the scale alone.

Checked in a browser: a temporary harness page (not committed) drew both adapters on synthetic bars (candles 97.6 to
102.4, a plan target at 110, levels at 104, 95 and 130). Both scales showed 94 to 110 with the target and the two
near levels on screen and the far level (130) left out; without the plan line, 95 to 104.

Tests: `apps/web/src/chart/scale.test.ts` (9: nearest per side, reach, plan lines and their band, plan lines do not
use the nearest slots, nulls, lookback, `toLevelLines` plan flag, `widenAutoscale`, `sameSpan`). Web: 8 files, 49
tests. No change to `vitest.config*`.

Left: the numbers (2 levels a side, reach 1, plan band 50%) are defaults in `scaleHint`'s options; tune by eye on
the desk if they feel tight or loose. The open trade's entry is drawn as a plan line too (it is the trade's own level).
