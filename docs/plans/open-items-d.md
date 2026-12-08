# Open items, batch D: handover notes

Branch `oi-d`, cut from `main` at `59de2b0`. One commit per item. `docs/PROGRESS.md` is not edited here; the
coordinator moves what matters into it at merge.

## Item 1: backup job

**Rule (design, Observability and operations).** Hourly `VACUUM INTO` snapshots, 48 hourly and 30 daily kept, a
nightly encrypted copy off the machine, a restore check, health in `job_runs`, an alert on failure.

**How.**
- `packages/db/src/backup.ts` (exported from `@alpha/db`):
  - `snapshotDb()` runs `VACUUM INTO` from a read-only connection in a worker thread (a multi-GB `market.db` never
    holds the server's event loop). The copy is written as `<name>-YYYYMMDDTHHMMZ.db.tmp`, checked, then renamed, so
    a file with the snapshot name has always passed its check. A live WAL database is fine: the copy is one read
    transaction and leaves out a write still open (tested).
  - `checkSnapshot()` is the restore check: open read-only, `PRAGMA integrity_check` (`quick_check` for market),
    `user_version` (the schema it restores to) and the table count. A file too damaged to open is `ok: false`.
  - `retained()` / `pruneSnapshots()`: the newest N, plus the first snapshot of each of the newest D UTC days that
    have one (a gap of missing days does not eat history). `.db.tmp` leftovers older than an hour are deleted.
    Files the job did not name (`paper-pre-r5.db`, other databases) are never touched.
- `apps/server/src/backup.ts`, `BackupJob`, ticked every minute from `runtime.ts`:
  - each target has a slot (hourly at :30, daily at 02:30 UTC, away from the bar closes); when the newest file on
    disk is older than the current slot start, it takes a snapshot. A restart reads the slot from the files, so
    there is no extra state. The first tick after a start takes one at once if the slot has none.
  - targets: the trading DB this process writes (`${MODE}.db`) every hour with the full check, 48 + 30 kept;
    `market.db` once a day with the quick check, `BACKUP_MARKET_KEEP` kept (default 1, 0 = not backed up).
  - each run is a `job_runs` row (`backup:paper`, `backup:market`, `backup-offsite`), shown by `/status` and
    `/api/health`. A failure is a `high` owner alert (key `backup:<db>`, "Backup failed") and a retry after 15 min,
    not every minute.
  - off-machine step: once a UTC day after `BACKUP_OFFSITE_HOUR_UTC`, the newest snapshot of each nightly target
    (and market's on Sundays when `BACKUP_OFFSITE_MARKET=true`). "Done today" is the `backup-offsite` row's last ok,
    so a restart does not ship twice. Failure: alert "Off-machine backup failed" (key `backup-offsite`), retry 15 min.
- `adapters/backup-command` (new package `@alpha/adapter-backup-command`, child processes stay in `adapters/`):
  `CommandOffsite` runs `BACKUP_OFFSITE_ENCRYPT_CMD` then `BACKUP_OFFSITE_UPLOAD_CMD` with `execFile` (no shell),
  filling `{in}`, `{out}`, `{name}`. It refuses at startup a template without its placeholders or with a key written
  into it (`AGE-SECRET-KEY`, `-pass pass:`/`env:`, a bare `-pass`, `-k`, `--passphrase`). The encrypted file goes to
  `<BACKUP_DIR>/offsite-tmp/` and is deleted after the upload either way. Errors carry the step, exit code and the
  stderr tail. Off unless both commands are set; the config refuses one without the other.
- Config (`packages/core/src/config.ts`, `.env.example`): `BACKUP` (default on), `BACKUP_DIR` (empty =
  `DATA_DIR/backups`), `BACKUP_HOURLY_KEEP` 48, `BACKUP_DAILY_KEEP` 30, `BACKUP_MARKET_KEEP` 1,
  `BACKUP_OFFSITE_ENCRYPT_CMD`, `BACKUP_OFFSITE_UPLOAD_CMD`, `BACKUP_OFFSITE_HOUR_UTC` 1, `BACKUP_OFFSITE_MARKET` false.
- `pnpm backup` (new `tools/backup`): `list`, `check <file> [--quick]`, `snapshot [--db x]` with the same folders
  and names as the job. Used by `docs/runbooks/restore-from-backup.md`.

**Decisions.**
- `market.db` daily, keep 1, not hourly: it is several GB (6.4 GB on the Mac) and is rebuilt from the venues if lost.
  Its first snapshot runs right after the first start with this code: a full copy plus a quick check, in a worker,
  needing that much free disk. Set `BACKUP_MARKET_KEEP=0` where disk is short.
- Only the trading DB of the running mode is backed up by the job. The other mode's DB (e.g. `paper.db` on a live
  server) is not written by this process; `pnpm backup snapshot --db paper` copies it by hand.
- The restore check runs on every snapshot before it counts (full for the trading DB, quick for market), not in a
  separate job.
- A key never goes in config: the encrypt command reads it from a file (age recipients file, `openssl -pass file:`).

**Tests.** `packages/db/test/backup.test.ts` (6: names, WAL copy without the open write and the check, `BACKUP_EXISTS`
and `BACKUP_MISSING`, a damaged copy and a non-database fail the check, 48 + 30 pruning over 40 days, day gaps and
`.tmp` cleanup, keep 1). `apps/server/test/backup.test.ts` (8, fake clock, temp DBs: slots, one snapshot per slot and a
restart, pruning across three days of hourly runs, failure → job error + alert + 15 min retry, market daily keep 1,
off-machine once a day / weekly on Sunday / no double ship after a restart, off-machine failure and retry, foreign
files ignored). `adapters/backup-command/test/command.test.ts` (5: parsing, refused templates, encrypt + upload with no
local copy left, failure messages, a real openssl round trip with a key file).

**Smoke (scratch server, empty temp `DATA_DIR`, port 8794, `NOTIFIERS=`, no keys).** "backups on" logged; snapshots
`backups/paper/paper-20261208T0340Z.db` (check ok, schema 7) and `backups/market/market-…` within a second of start;
`/api/health` jobs `backup:paper` and `backup:market` ok with no error.

**Shared files changed.** `apps/server/src/runtime.ts` (targets, job, timer), `packages/core/src/config.ts`,
`.env.example`, `packages/db/src/index.ts`, `apps/server/package.json` (new dependency), root `package.json` (`backup`
script), `pnpm-lock.yaml`.

**Left.** No `pre-<commit>` snapshot before an update (the deploy plan's update step can call `pnpm backup snapshot`).
The design's alert table has no backup rows. Restoring is by hand (runbook), not a command.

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

## Item 4: runbooks

**Changed.** New `docs/runbooks/` with an index (`README.md`: common commands, trading states, where alerts and logs
are) and 12 runbooks:

- from the R3 exit list: `restart.md`, `stuck-order.md`, `stale-stream.md`, `exchange-outage.md`,
  `key-rotation.md`, `panic.md`;
- from the design's list: `server-down-open-positions.md`, `binance-api-change.md`, `unknown-position.md`,
  `llm-outage.md`;
- `restore-from-backup.md` (item 1's `pnpm backup` commands, off-machine decrypt, schema rule, what a restored live
  DB does not know);
- `clock-skew.md` (item 2's alert points at the time sync; added because the alert needs a procedure).

**How they were written.** Every command, endpoint, alert, job name, log message, env key and table was taken from
the code: the command router (`/status`, `/pos`, `/pnl`, `/halt`, `/resume`, `/panic`), `http.ts` (`/api/health`,
`/api/command`, `/api/panic`, `/api/trades/:id/close`, `/api/testnet/run`), the reconciler and broker alert codes
(`RECON_*`, `EXTERNAL_POSITION`, `ORDER_UNKNOWN`, `STOP_DEAD`, `STOP_CANCELLED_OUTSIDE`, `CLOSE_REJECTED`), the
runtime's alerts and job names, the live guard's failure texts, the freshness limits, `config/llm.models.json`,
`pnpm testnet-suite` / `tools/testnet-nightly/run.sh` / `pnpm ledger-check` / `pnpm backfill` as PROGRESS runs
them, and the start/stop lines from PROGRESS "How to run". The systemd form (`alpha-desk`) is named only as the deploy
plan's unit, once installed.

**Gap found while writing.** A position closed by hand in the exchange app (an order the desk did not place) leaves
the trade open in the DB with no position on the venue: `RECON_MISMATCH size:<instrument>`, a halt after 5 minutes,
and `/resume` refused, with no command to settle the trade. The runbooks say to close through the desk whenever it
runs and describe the gap (`server-down-open-positions.md`). A fix (for example an owner command that settles a trade
as closed outside, from the venue's fills) is not in this branch.

**Left.** The runbooks assume the start line from PROGRESS (`data/logs/server-local.log`); when the VPS unit lands,
the restart steps switch to `systemctl` and `journalctl -u alpha-desk`.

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

## Five consecutive `pnpm check` runs (item 5 proof)

On the final tree (`bf0213d`, all five items), 8 Dec 2026, back to back, with other agents' suites running on the
same machine (load average from `sysctl vm.loadavg`, 5-minute value at the end of each run):

| Run | Exit | Time | Load | Tests | `onTaskUpdate` timeouts |
|---|---|---|---|---|---|
| 1 | 0 | 73 s | 16 | 994 passed (112 files) | 0 |
| 2 | 0 | 107 s | 73 | 994 passed | 0 |
| 3 | 0 | 79 s | 38 | 994 passed | 0 |
| 4 | 0 | 75 s | 26 | 994 passed | 0 |
| 5 | 0 | 109 s | 60 | 994 passed | 0 |

Each run is typecheck, lint and the full vitest suite. The fix is judged on the cause (the longest event-loop hold
went from 60.7 s to 1.9 s, item 5); these runs show it holds under load.
