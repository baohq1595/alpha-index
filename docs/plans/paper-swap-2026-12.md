# Paper swap: trend@1.2.0 and retail_ls@1.1.0 (done 10 Dec 2026)

Written 9 Dec 2026. Nothing here has run yet. The restart, the file copy into `data/backtests` and the status moves are
the owner's call; each step below waits for a go.

The swap replaces trend@1.1.0 with trend@1.2.0 and retail_ls@1.0.0 with retail_ls@1.1.0 on the paper desk.

## Why

Both runs below use the risk-engine runner on the research copy (`data/research`).

| | trades | net R / trade | total R | 1st half / 2nd half | daily Sharpe (yearly) |
|---|---|---|---|---|---|
| trend@1.1.0, Mar 2021 to Dec 2026 | 592 | +0.181 | +107 | +0.188 / +0.174 | 0.57 |
| trend@1.2.0 | 545 | +0.226 | +123 | +0.253 / +0.200 | 0.68 |
| retail_ls@1.0.0, Mar 2022 to Dec 2026 | 893 | +0.029 | +26 | n/a | 0.37 |
| retail_ls@1.1.0 | 705 | +0.081 | +57 | +0.098 / +0.068 | 1.13 |

- **What changes in trend@1.2.0:** it takes no shorts when fewer than 5% of the core coins are above their 200-day
  average. Sellers are already spent then, and late shorts are the trapped side (E024, E038).
- **What changes in retail_ls@1.1.0:**
  - it uses yesterday's crowd reading;
  - it waits for a 3-day break that traps the crowd;
  - it adds the short side (E033 to E035).
- **The pair together (E038):**
  - Sharpe 0.90 against 0.67 today, better in both halves (0.70 / 1.10 against 0.59 / 0.76);
  - +140 R against +107 R;
  - worst drawdown −34 R against −36 R.
- **Status:** both versions were found in-sample, so they are "promising" at best. Paper is the out-of-sample test.
- **Live is out of reach:** the promotion gate fails on DSR (0.38 for trend at N=21; 0.72 for retail_ls at N=27,
  against a 0.95 bar).

## The desk today (read from the API on 9 Dec 2026)

- **Code:** the desk runs commit 1041dda and the repo is at ba735e6. The restart brings two changes, and nothing else
  in `apps/` or `packages/`:
  - the two new families;
  - one new field in the snapshot's positioning block (`globalLsZ90dPrev`, which reads one more day of data).
    `globalLsZ90d` is computed as before, so retail_ls@1.0.0 behaves the same after a rollback.
- **Paper statuses:**
  - trend@1.1.0 is on paper, with no closed trades yet;
  - retail_ls@1.0.0 is on paper, with 5 closed trades averaging −0.11 R and a kill warning that paper only shows;
  - trend@1.0.0 is paused.
- **Open trades:** one, a MANTRAUSDT long from a ticket (event setup). It belongs to neither family being swapped.
- **The Mac:** it runs on battery, kept awake only by `caffeinate`. Closing the lid sleeps it, which brings stale
  feeds and missed daily closes, so paper results from the Mac are not a fair sample yet.

## How the desk handles the swap (checked in the code)

- **Signals:** the scanner runs only versions on paper, live_half or live (`packages/signals/src/types.ts:107`). A
  paused version makes no new signals.
- **New trades:** the paper desk opens trades only for versions on paper (`packages/plan/src/desk.ts:420`).
- **Exits:** the trail and the 7-day time stop run for every open trade by its own version, whatever that version's
  status (`packages/plan/src/exits.ts:31`, with every family passed in). A paused version's open trades are managed to
  their exits.
- **One position per coin, across all versions** (`packages/risk/src/check.ts:77`). A coin still held by an old
  version's trade blocks the new version on that coin until the trade closes.
- **Scan order:** trend scans before retail_ls (`ALL_FAMILIES`), so trend keeps a coin both want. The order stays the
  same after the swap and matches the desk test.
- **Kill rules:** they act only on live and live_half (`packages/plan/src/ledger-job.ts:45`). On paper they are only
  shown.
- **Backtest reference:** the kill rules compare a version with the latest run of that version under `data/backtests`
  (`apps/server/src/runtime.ts:1032`). The new versions' runs sit only under `data/research/backtests`, so step 3
  copies them across.
- **Trial counts:** the restart registers both new versions at `research` and adds their design trials. trend goes
  from 2 to 21 trials and retail_ls from 4 to 27. The DSR shown for every version of the two families drops; that
  feeds only the promotion gate, never the kill rules.
- **Why the order of the status moves matters:** with old and new on paper at the same daily close, both would trade.
  trend@1.1.0 would take every coin trend@1.2.0 wants, because 1.2.0 is 1.1.0 minus some shorts. The two retail
  versions would double the retail exposure. So pause the old version first, then move the new one to paper, in one
  sitting, away from the 00:00 UTC (07:00 ICT) close.
- **Why `paused` and not `killed`:** `paused` keeps rollback to one move (paused → paper). `killed` is final.

## Steps (each waits for the owner's go)

0. **Decide where the desk runs.** Either plug the Mac in and run `sudo pmset -a disablesleep 1` (needs your password;
   a system change), or move to the VPS first (`docs/plans/deploy-vps.md`). Without one of these, paper results
   include missed closes.

1. **Checks (read-only, I can run these):**
   - `pnpm check` passes on HEAD;
   - `/api/health` is ok with the feeds connected;
   - `/api/desk` shows which trades are open. An open trend@1.1.0 or retail_ls@1.0.0 trade is fine (it is managed to
     its exit); note it.

2. **Pick a time:** at least 2 hours away from 00:00 UTC (07:00 ICT), for example 10:00 to 22:00 ICT.

3. **Give the kill rules a reference.** These are files, not databases. The ledger job reads them at its next run.
   ```bash
   cd ~/workspace/alpha-index
   ```
   ```bash
   cp -R data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605 data/backtests/
   ```
   ```bash
   cp -R data/research/backtests/retail_ls_1.1.0_2022-03-01_2026-12-04_2026-12-09T091540 data/backtests/
   ```

4. **Restart the desk** with the usual procedure:
   - send `kill -TERM` to the PID listening on :8790;
   - wait for it to exit (about 50 s);
   - start it once with `nohup caffeinate -i node --import tsx apps/server/src/main.ts >> data/logs/server-local.log 2>&1 &`.

   Prices are not watched for the minute the process is down. Open trades are kept, because they live in `paper.db`.
   Then check `/api/ledger/families`:
   - trend@1.2.0 and retail_ls@1.1.0 are listed at `research`;
   - n_trials is 21 for trend and 27 for retail_ls;
   - the old versions are still on paper;
   - `/api/health` is ok.

5. **Status moves, back to back.** Use the Ledger screen in the web app or the API. First load the token:
   ```bash
   T=$(grep ^ADMIN_TOKEN= .env | cut -d= -f2-)
   ```
   ```bash
   curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"to":"paused","reason":"replaced by trend@1.2.0 (E038)"}' localhost:8790/api/ledger/families/trend@1.1.0/status
   ```
   ```bash
   curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"to":"paper","reason":"replaces trend@1.1.0 (E038)"}' localhost:8790/api/ledger/families/trend@1.2.0/status
   ```
   ```bash
   curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"to":"paused","reason":"replaced by retail_ls@1.1.0 (E035)"}' localhost:8790/api/ledger/families/retail_ls@1.0.0/status
   ```
   ```bash
   curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' -d '{"to":"paper","reason":"replaces retail_ls@1.0.0 (E035)"}' localhost:8790/api/ledger/families/retail_ls@1.1.0/status
   ```
   Then `GET /api/ledger/families` should show both new versions on paper and both old versions paused.

6. **After the next daily close:**
   - the `signal scan` log line for `1d` lists trend@1.2.0 and retail_ls@1.1.0 and not the old versions;
   - retail_ls@1.1.0 is not skipped for missing positioning data;
   - the next ledger job reads the copied runs as its reference.

## Rollback

Reverse the four moves: each new version goes from paper to paused, and each old version from paused to paper. No
restart is needed. The new versions' open trades are managed to their exits.

## What to watch

- **Trade rate.** In the backtest, trend@1.2.0 made about 8 trades a month and retail_ls@1.1.0 about 12. The desk will
  make fewer: the heat cap and the one-coin rule are shared across families, and trend comes first.
- **21 Dec 2026, after two weeks: check the plumbing, not the edge.**
  - Signals match the rule.
  - Cost per trade is near the backtest's.
  - No daily close was missed.
  - Ten-odd trades say nothing about the edge.
- **Shorts, separately.**
  - retail_ls@1.1.0 is the first retail version that shorts; about half its backtest trades are shorts.
  - trend@1.2.0 differs from 1.1.0 only on shorts in washed-out markets.
  - Report the net R of longs and shorts apart.
- **When to judge.** Each version needs 50 trades before anyone judges it; fewer is "too few". At the backtest rate
  that takes about 4 to 6 months for retail_ls and longer for trend. On paper, kill warnings are shown but not acted
  on, so read them by hand.
- **Live.** Nothing goes live from this: the gate fails on DSR.

## Not in this plan

- No risk-config change.
- No change to any other family's status.
- No push.
- The desk-wide washed-out-short rule (no new shorts from any family below 5% breadth) is a separate risk-engine
  change for the owner to decide.

## Done, 10 Dec 2026

- **The close came first.** The 00:00 UTC daily scan, the 00:05 brief and the 00:10 ledger job all ran on the old
  versions. retail_ls@1.0.0 opened 5 longs: AVAX, BNB, DOGE, ETH and FIL.
- **Step 3:** both run folders were copied into `data/backtests`; `diff` shows them identical to the research copies.
- **Step 4:** at 02:44 UTC the old server (PID 94829) stopped about 5 s after SIGTERM, and the new one started (PID
  17646). The new versions registered at `research`, with n_trials 21 for trend and 27 for retail_ls.
- **Step 5:** all four moves returned ok.
  - On paper: trend@1.2.0 and retail_ls@1.1.0.
  - Paused: trend@1.1.0, retail_ls@1.0.0 and trend@1.0.0.
- **After the swap:** health is ok and both feeds are connected. The 5 retail_ls@1.0.0 longs are still open on their
  own stops and 7-day exits (heat 2.48%). They block the new versions on those 5 coins until they close.
- **Still open:** step 0. The Mac was still on battery with sleep on at the swap, so until
  `sudo pmset -a disablesleep 1` runs on AC power, closing the lid can spoil the paper sample.
- **Step 6** runs at the 11 Dec 00:00 UTC close.
