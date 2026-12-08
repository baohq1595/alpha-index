# Open items, batch B (branch `oi-b`): handover

Four items from `docs/PROGRESS.md` "Open items and known issues" (10, 11, 12) and backlog 5. One commit per item on
`oi-b`. `docs/PROGRESS.md` is not edited here; the coordinator folds these notes in at merge.

## 1. `live → live_half` transition (open item 11)

What changed

- `packages/signals/src/registry.ts`: `KILL_RULE_TRANSITIONS` (`live: ['live_half']`), `transitionAllowed(from, to,
  killRule)`, `applyKillRuleStatus()` (actor `KILL_RULE_ACTOR` = `'ledger'`). `changeFamilyStatus()` (owner moves)
  is unchanged and still refuses `live → live_half`.
- `packages/plan/src/ledger-job.ts`: `killAction(status, flag)` maps a flag to a move: kill → `killed`, pause →
  `paused` (on `live` or `live_half`), half → `live_half` on `live` only. The job applies it with
  `applyKillRuleStatus` (the audit row carries from, to and the reasons), logs it, and calls the new `notify` option.
- `apps/server/src/runtime.ts`: the ledger job gets `notify: (m) => void alerts?.push(m)` (severity high, key
  `family_status:<version>:<to>`).

Decisions where the design is silent

- `live → live_half` is a kill-rule move only. The design lists it as "risk halved" by the kill rules; an owner who
  wants a live family smaller moves it to `paper` or `paused`. Owner moves keep the old table.
- A `half` flag on a `live_half` family does nothing more (it already trades at the family multiplier, 0.5).
- Alerts go through an optional sync `notify` callback so `runLedgerJob` stays synchronous.

Tests: `packages/signals/test/registry.test.ts` (kill-rule move allowed, owner move refused, audit actor and detail);
`packages/plan/test/ledger-job.test.ts` (a live family at 0.40× the backtest Sharpe moves to `live_half`, is audited
and alerted once; the next run does nothing more; `killAction` table).

Left: `live_half → live` "if kill rules stay clear" after 30 trades is still an owner move (the job does not promote).

## 2. Kill rules: implementation shortfall and V[SR] across trials (open item 11)

### Implementation shortfall

- Definition (Perold; the design names the rule but not the formula): per trade, what execution cost against the
  decision prices, in R = (fee in + fee out + slippage in + slippage out) / risk + the journal's `delay_cost_r` (the
  move while the owner's tap was pending; 0 for auto paper trades). Slippage is already fill VWAP vs the mid at
  decision and gross PnL is mid to mid, so this is exactly gross R − net R − funding R plus the delay. Funding is a
  holding cost the backtest charges the same way, so it is not execution.
- Gross edge = the reference backtest's mean gross R per trade (`trades.csv` column `gross_r`).
- Rule: with at least `MIN_IS_TRADES` (10) trades and a positive gross edge, median shortfall > `IS_EDGE_SHARE` (0.5)
  × gross edge → `pause`. Why this reading: the promotion gate's 2× cost check (mean net R > 0 at 2× costs) holds
  exactly when costs are under half the gross edge, so the kill rule applies the gate's own bar to the median live
  trade. Without a backtest gross edge, or with a non-positive one, the rule does not run (the CI rule covers it).
- Files: `packages/ledger/src/kill.ts` (rule, `shortfallMedianR`, `shortfallLimitR` in `KillResult`),
  `packages/ledger/src/report.ts` (`ReportTrade.shortfallR?`), `packages/ledger/src/trades.ts` (`ledgerTrades` fills
  it from the stored columns), `packages/plan/src/ledger-job.ts` (`reportTrade` fills it; `BacktestReference.grossEdgeR`;
  kept in `detail_json.reference`), `apps/server/src/runtime.ts` (`backtestReference` reads the mean `gross_r`).

### V[SR] across trials (deflated Sharpe)

- `trialSharpeVariance(sharpes)`: sample variance (n − 1) of the trials' daily Sharpes, undefined with fewer than two.
- `deflatedSharpe`: V = the across-trial variance **floored at the estimator variance** (term / (T − 1)).
  `Dsr.trialVariance` keeps the offered value; `varianceSource` says which was used. Why the floor: `n_trials` counts
  every variant tried (retail_ls has designTrials 4), most with no stored Sharpe, while the observed versions are few
  and often near copies (trend@1.1.0 shares most of trend@1.0.0's trades). Two close Sharpes give V ≈ 0, SR₀ ≈ 0 and a
  DSR higher than with no trial data at all, which would loosen the gate. With the floor the deflation is never weaker
  than before; a real spread across trials deflates more.
- `familyReport({ trialSharpes: { sharpes, includeOwn } })`. Where the Sharpes come from:
  - `pnpm backtest`: the latest finished backtest (`summary.json` `stats.daily.sharpe`) of every other version of the
    family in `<data-dir>/backtests`, plus this run's own Sharpe (`includeOwn: true`). `summary.md` prints the count
    and the across-trial variance.
  - ledger job: the reference backtest Sharpe of every registered version of the family, this one included
    (`includeOwn: false`: the paper Sharpe being judged is not a trial). Stored in `detail_json.dsrVariance`.
  - `pnpm ledger-check`: `--trial-sharpes a,b` (the other versions) on both sides, plus the version's own Sharpe.
- Sidecar parity (`tools/ledger-sidecar`): `deflated_sharpe` has the same floor, `trial_sharpe_variance`, setting
  `trial_sharpes`, and the export gained `dsr_variance_source`, `dsr_trial_sharpes`, `dsr_trial_variance` on both
  sides (`tools/ledger-check/src/export.ts`, `cli.ts`).

Tests (hand-checked): `packages/ledger/test/kill.test.ts` (median 0.06 vs limit 0.06 passes; one costly fill moves the
median to 0.065 and pauses; under 10 trades or no edge the rule is off; kill still wins); `packages/ledger/test/stats.test.ts`
and `tools/ledger-sidecar/tests/test_stats.py` (V of [0.02, 0.04, 0.06] = 0.0004; SR 0.05, T 1001, N 2: trials
[0, 0.1] give SR₀ 0.036752 and DSR 0.66227; variance 0.0004 falls back to the estimator, DSR 0.85552 as with no
trial data); `packages/plan/test/ledger-job.test.ts` (a live family paying 0.024 R per trade is paused at a 0.04 R
gross edge and not at 0.06 R; two versions' backtest Sharpes feed the DSR); `tools/ledger-sidecar/tests/test_check.py`
(TS and Python agree with `--trial-sharpes 0.5,-0.4`, source `trials`).

Found: `placebo_mean_of_means` already failed the TS/Python parity (7e-6) before this branch: the TS placebo rounds the
trail to the tick since 21831c0 and the sidecar does not. Fixed with item 3.

Left: the trial Sharpes come from backtests on whatever window each was run on; a frozen common window (open item 11's
in-sample/out-of-sample split) would make them comparable.

## 3. Placebo for non-daily families (open items 10/11, backlog 5)

What changed

- `packages/ledger/src/placebo.ts`: `runPlacebo` takes the family's timeframe (`tf`: 1d, 4h, 1h; anything up to a
  day). Bars, ATR frames, `maxHoldBars` and the draw offsets are in that timeframe; stops are placed on the finer
  `pathTf` bars (default 1h, as the runner). The simulator itself (`simulateTrade`) was already timeframe-free.
- `packages/ledger/src/report.ts`: `placebo.tf` / `placebo.pathTf` pass through.
- The skips are gone: `tools/backtest/src/cli.ts` and `packages/plan/src/ledger-job.ts` run the placebo for every
  family with an ATR stop, on `timeframes[0]`. `tools/ledger-check/src/export.ts` passes the version's timeframe.
- Sidecar (`tools/ledger-sidecar/src/ledger_sidecar/placebo.py`, `report.py`): the same timeframe handling, plus two
  rules the TS simulator had and the sidecar lacked: `maxHoldBars` (retail_ls) and the trail rounded to the tick toward
  the market in Decimal (since 21831c0). That second gap was why `placebo_mean_of_means` failed the parity check on
  `main` (7e-6); it passes again.

Decisions where the design is silent

- The draw window stays in days whatever the timeframe: 1-30 days after the signal (`placeboAfterBars`: 30 bars on 1d,
  180 on 4h, 720 on 1h), the design's ±30 days with the existing "after only" deviation. `before`/`after` in bars
  still override it.
- Level-stop families (`stop: 'level'`) still get no placebo: the simulator has no levels (item 4 adds level stops to
  the runner, not to the placebo).

Tests

- `packages/ledger/test/placebo.test.ts`: a 4h trend (test family `trend4hFamily()` in `packages/signals/test/helpers.ts`)
  backtested by the runner on BTC 1h bars resampled to 4h (1h path bars kept) and the ETH 4h recording; the simulator
  replays every trade to the same exit reason, exit time within 60 s, exit price and net R within 0.001 R (the daily
  test's tolerance), stops inside a 4h bar included. Same for a 4h `maxHoldBars: 6` template. The 4h placebo draws
  nearly every trade and a one-bar window gives one mean.
- `tools/ledger-sidecar/tests/test_check.py`: a 4h fixture (`build-fixture.ts --tf 4h`) passes all 59 TS/Python
  checks, placebo included.

Left: none for the item. Backlog 5 (a valid placebo for pattern_4h, an ATR-stop 4h family) now needs only a rerun of
its backtest in the evaluation session; the gate's placebo check then has a value.

## 4. Backtest runner sized through the risk engine (open items 10, 12)

What changed

- `packages/backtest/src/runner.ts`: new option `sizing: 'risk' | 'fixed'` (default `'risk'`).
  - Both modes build the card the paper desk would build: `@alpha/plan` `buildDraft` on the family's exit template
    (ATR or level stop, `r` or level targets, the levels the scanner saw at the signal close).
  - `'risk'`: the draft goes through `@alpha/risk` `checkDraft` with the paper desk's risk config (`riskConfig`
    option; the CLI reads it from paper.db). Heat cap, one position per instrument, daily/weekly loss limits, the
    entry cap, minimum stop, volatility/drawdown/family multipliers and leverage all apply. A refused card is skipped
    as `risk_<first code>`; every code is counted in `riskRejections`.
  - `'fixed'`: the old sizing (`riskPct` of equity, no caps) and the old unrounded ATR stop, so earlier reports can be
    reproduced.
  - Targets: tp1 and tp2 rest as the paper broker places them (tp1 floor(qty/2), tp2 the rest). Inside a bar the
    runner walks the finer path bars; a target fills when a bar trades through it, at the target price (maker).
  - `BacktestTrade` gains `targets`, `stopLevel`, `riskPct`, `leverage`; `BacktestResult` gains `sizing`,
    `riskConfigVersion`, `riskRejections`.
- `tools/backtest/src/cli.ts`: `--sizing risk|fixed` (default risk). `summary.json` records `sizing`,
  `riskConfigVersion`, `riskConfigSource`, `riskRejections`; `summary.md` has a Sizing line; `trades.csv` gains
  `targets`, `risk_pct`, `leverage`. The daily-return series uses `baseRiskPct` in risk mode.
- `packages/ledger/src/placebo.ts`: `PlaceboTemplate.roundStop` rounds the initial stop to the tick away from the entry
  (as `buildDraft`), so the placebo replays risk-sized trades. Used by the CLI in risk mode and by the ledger job.
- Placebo is skipped when the template has targets (the simulator has none): `tools/backtest/src/cli.ts`,
  `packages/plan/src/ledger-job.ts`, `tools/ledger-check/src/export.ts`, sidecar `report.py` (parity).
- `packages/backtest/package.json`: depends on `@alpha/risk`, `@alpha/plan`, `@alpha/snapshot` (lockfile updated).

Decisions where the design is silent

- Risk mode uses `buildDraft`'s tick-rounded stop (what the desk trades); fixed mode keeps the unrounded stop.
- No historic order book: the liquidity/book-share check sees an unlimited book. Listing age falls back to the first
  stored bar. No radar facts. Family status is passed as `paper`.
- The account state is always `ACTIVE`: the REDUCING state is not simulated; the loss limits still apply through the
  account's realised loss today and this week (in R) and the drawdown from peak realised equity.
- Open loss for the account is marked at the bar's open; equity for sizing is realised equity.
- A stop and a target reachable in the same finer bar: the stop goes first (conservative). Without finer bars the
  daily bar is the finer bar.

Tests

- `packages/backtest/test/runner.test.ts` (risk mode): the first card by hand (tick-rounded 3 ATR stop, 0.5% × min(1,
  25/vol90) with vol90 recomputed from 90 log returns, qty floored to the step); heat cap at 0.75% stops any two
  same-direction trades overlapping while the default 3% lets them; one position per instrument; a 1R target fills at
  its own tick-rounded price with gross R = 1 up to a tick; two targets fill tp1 floor(qty/2) at 1R and tp2 the rest
  at 2R (checked against the broker's fills); level stops sit 0.1 ATR beyond the level, tick-rounded; a later bar never
  changes an earlier closed trade. The existing tests run with `sizing: 'fixed'` and still pass unchanged.
- `packages/ledger/test/placebo.test.ts`: the simulator with `roundStop` replays risk-sized runner trades to the same
  exits within 0.001 R.

Left

- REDUCING and depth are not simulated (above). The placebo has no targets or level stops, so families using either
  get no placebo value.
- Reports written before this change have no `sizing` field: read them as `fixed`.
