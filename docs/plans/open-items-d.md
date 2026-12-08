# Open items, batch D: handover notes

Branch `oi-d`, cut from `main` at `59de2b0`. One commit per item. `docs/PROGRESS.md` is not edited here; the
coordinator moves what matters into it at merge.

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
