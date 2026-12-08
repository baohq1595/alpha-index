# Open items, batch D: handover notes

Branch `oi-d`, cut from `main` at `59de2b0`. One commit per item. `docs/PROGRESS.md` is not edited here; the
coordinator moves what matters into it at merge.

## Item 2: clock-skew refusal (500 ms)

**Rule.** In live mode, no new entry on an execution venue while the local clock is more than 500 ms off that
venue's server time, or before the offset has been measured. Exits, stop moves, `/panic` (flatten), protection and
reconciliation are never gated.

**How.**
- `ClockSkewGuard` (`packages/broker/src/clock-skew.ts`, exported from `@alpha/broker`): one state per venue
  (offset, round trip, measured at, blocked, reason). `watch(venue)` starts gating (refused until a measurement),
  `record(venue, offsetMs, rttMs)` takes a measurement, `entryBlock(venue)` gives the reason or null. A venue never
  watched is not gated. `onChange` fires when refusal starts (also on a bad first measurement) and when it clears;
  a good first measurement at startup is not reported.
- The measurement: `SignedClient` (Binance) takes `onOffset` and calls it at every `syncTime()`: startup, the
  10-minute `time-sync` upkeep, and the resync after a `-1021`. `liveExecution()` passes it through.
- Two gates, both fed by `entryBlock(venue)`:
  - risk check: new reject code `CLOCK_SKEW` (`RiskAccount.clockSkew`, filled from the new optional
    `ContextSources.clockSkew()`), so a card is drafted as rejected and an Approve is refused by its fresh check;
  - broker: new `TradeBrokerOptions.entryGuard`, checked inside `openTrade` when it runs; a refusal throws
    `ENTRY_REFUSED` before anything is written. No other broker method asks it.
- Runtime (`MODE=live`, Binance desks): `startLive` calls `skew.watch(venue)` before the first `syncTime`, so the
  desk starts with entries refused until a good measurement (startup refusal). While refused, a `clock-skew:<venue>`
  job measures again every 60 s, so the refusal clears within a minute of the clock coming back; the `time-sync` job
  also fails while refused, so `/status` and `/api/health` show it. Alerts: `high` "Clock skew" when refusal starts
  (says exits, stops and `/panic` still work, points at `chronyc tracking`), `info` "Clock skew cleared" when it ends;
  both logged.
- Web ticket: plain words for `CLOCK_SKEW` in `apps/web/src/components/ticket.ts`.

**Decisions.**
- Startup refusal means "entries refused until measured under 500 ms", not "the process exits". Exiting would also
  stop the reconciler and the re-creation of missing stops, which the design wants to run first after a restart.
  If the first measurement is over the limit, the desk starts, protects, reconciles and alerts, and refuses entries.
- Hyperliquid has no server-time endpoint and accepts nonces within days of its own time, so it is not watched (not
  gated). The design's rule names Binance `serverTime`.
- No staleness rule: if every time sync fails, the last measurement stands (the `time-sync` job error shows it).
- The offset is the midpoint estimate of one round trip; it can be off by half the round trip. The alert and the
  guard state carry `rttMs`.

**Tests (fake clock).** `packages/broker/test/clock-skew.test.ts` (guard: 500 ms limit, fail closed until measured,
first bad measurement alerts, refuse/keep/clear with exactly two change events, per venue; broker: open refused before
measurement and while skewed with nothing written, then allowed; stop move, close and `flattenAll('panic')` work while
refused). `adapters/venue-binance/test/signed-offset.test.ts` (offset reported at sync and after a `-1021` resync).
`packages/risk/test/check.test.ts` (a `CLOCK_SKEW` case; the property test lists it as a fixture-only code).
`packages/plan/test/desk.test.ts` (live desk: card rejected with `CLOCK_SKEW`; a pending card's Approve refused once
the skew starts).

**Shared files changed.** `adapters/venue-binance/src/signed.ts` (option + one call), `packages/broker/src/trade-broker.ts`
(option + guard in `openTrade`), `packages/broker/src/index.ts`, `packages/risk/src/types.ts` and `check.ts` (new code,
check 14), `packages/plan/src/context.ts` (optional source), `apps/server/src/live-desk.ts`, `apps/server/src/runtime.ts`
(guard, alerts, wiring in `startDesk`/`startLive`, recheck timer), `apps/web/src/components/ticket.ts`.

**Left.** No end-to-end test of the runtime wiring in live mode (it needs the live guard to pass). The design's alert
table has no clock-skew row.

## Item 3: snapshot reference price at a bar close (open item 8)

**Changed.** `GET /api/snapshot/:instrument` takes `at=close|now` (default `close`).

- `at=close`: `t` = the close of the latest closed 15m bar (`lastClosedBarClose('15m', now)`; every longer bar
  closes on a 15m close), `asOf` = now, and the snapshot sources **without the live mark**. So the reference price is
  that bar's close and the whole snapshot equals what a scan at that close builds (`snapshot(src, i, close,
  close + 15 s)` with the scanner's sources).
- `at=now`: the old read (`t` = now, live mark as the reference), for a caller that wants the price now.
- A bad `at` is a 400.

**Decisions.**
- The bar timeframe is fixed at 15m (`SNAPSHOT_BAR_TF` in `apps/server/src/http.ts`), the finest the desk analyses.
- Dropping the live mark is what "matches the scan" needs: the scanner's sources have no mark. The web desk already
  shows the live price from the SSE stream (`Desk.tsx` prefers `lastPrice` over `snap.pxRef`).
- Between a close and the candle sync (about 10 s), the bar is not stored yet, so the reference is the bar before,
  with `pxRefAt` showing it. A scan at that moment would skip the bar (`stale_candles`).

**Files.** `apps/server/src/http.ts`; new test `apps/server/test/snapshot-api.test.ts` (4 tests: before the bar is
stored, equal to the scan's snapshot once stored while the old `asOf = t` read gives the previous close, stays on the
close until the next one, `at=now` and the 400). The web client still calls `?view=plan` and gets the close view.

**Left.** PROGRESS open item 8 can be closed. The design's API table (`design.md`) lists the route without `at`.

## Item 5: flaky `pnpm test` (`Timeout calling "onTaskUpdate"`)

**Cause.** A vitest worker talks to the main process over an RPC (birpc) whose calls time out after 60 s
(`DEFAULT_TIMEOUT = 6e4` in vitest 3.2). The timer runs in the worker. When a test holds the worker's event loop for
longer than that, the overdue timer fires before the worker reads the reply, so the run ends with
`[vitest-worker]: Timeout calling "onTaskUpdate"` although every test passed. Holding the loop does not need
synchronous code: a chain of `await`s that resolve at once (SQLite reads, the paper broker, `FakeEngine`) runs as
microtasks and never reaches the I/O phase either.

Measured on 8 Dec with several agents' suites running at once (load average 50-146 on 11 cores):

| Test | Held the loop for (before) |
|---|---|
| `retail_ls.test.ts` "needs 90 full days of samples" (4 full-history runs) | 60.7 s |
| `trend_1_1.test.ts` "keeps longs at or below the 60% line" | 49.4 s |
| `placebo.test.ts` time-exit backtest | 41.9 s |
| `lookahead.test.ts` retail_ls@1.0.0 | 39.1 s |
| `runner.test.ts` "gives the same trades on the same data" | 25.6 s |

The same run also had three plain test timeouts (20 s) in the same tests and in `engine.test.ts`, whose first test
starts the Python worker.

**Fix.** Long loops wait one macrotask (`setImmediate`) now and then, so no stretch holds the loop for long:

- `packages/backtest/src/runner.ts`: every 25 bar closes of `runBacktest`.
- `packages/analysis/src/service.ts`: every 50 bars of `backfillAnalysis` (the `FakeEngine` answers at once).
- `packages/signals/src/lookahead.ts`: `checkNoLookahead` is now `async` and waits every 50 steps in both passes. Its
  only callers are the tests.
- `packages/signals/test/retail_ls.test.ts`, `trend_1_1.test.ts`: the per-close loops are async and wait every 100
  closes; the full-history reference run (`all`, `base`) is computed once in `beforeAll` instead of once per test.
- `vitest.config.ts`: `testTimeout` 20 s → 60 s and `hookTimeout` 10 s → 60 s, for the Python-worker tests that start
  `uv` under load and for the `beforeAll` hooks that build a history.

**Proof.** A temporary setup file (not committed) ran a 50 ms interval in every test file and recorded the longest
gap. After the fix, under load average 147, the longest gap in the whole suite was 1.9 s (lookahead retail_ls), then
1.8 s (trend_1_1), 1.6 s (runner): 30 times under the 60 s limit. The probe, to repeat the measurement: a
`setupFiles` entry whose `beforeAll` starts `setInterval(…, 50)` noting the largest gap between ticks and whose
`afterAll` appends it with the file name to a text file.

Five consecutive `pnpm check` runs: see the end of this file.
