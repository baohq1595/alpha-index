---
title: E038 trend@1.2.0 under the risk engine
type: experiment
summary: Under the risk engine trend@1.2.0 made +0.226 R a trade (CI +0.074 to +0.380), halves +0.253 / +0.200, Sharpe 0.68, and passed the pre-registered replacement test against trend@1.1.0 on the same setup (+0.181 R, Sharpe 0.57); with retail_ls@1.1.0 the desk view goes from Sharpe 0.67 and 107 R to 0.90 and 140 R; gate fails on DSR (0.38 at N 21). The gate was found in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- trend
- breadth
- runner
codability: codable
evidence: 'promising: net R 0.2257, halves 0.2528 / 0.2001, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E038
rule: 'E024 as a family version (trend@1.2.0): trend@1.1.0 with no new short when breadth200 < 0.05; runner backtest with the paper desk''s risk config'
hypothesis: Dropping washed-out shorts adds net R to trend under the risk engine, where the freed heat goes to other trades, and the desk of trend@1.2.0 plus retail_ls@1.1.0 beats today's paper pair
idea_from:
- exp-024-washed-out-shorts
- exp-002-crowded-gate
- trapped-traders
stage: backtest
status: done
verdict: promising
family: trend
trials: 0
registered: '2026-12-09'
metrics:
  n: 545
  net_r: 0.2257
  gross_r: 0.2217
  cost_r: -0.004
  ci_lo: 0.0739
  ci_hi: 0.3803
  placebo_pctile: 100
  placebo_mean_r: -0.0075
  sharpe_annual: 0.676
  dsr: 0.38
  dsr_trials: 21
  gate: fail
  first_half: 0.2528
  second_half: 0.2001
  split: '2024-01-21'
  period: 2021-03-01 to 2026-12-04
run: data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605
---

# E038 trend@1.2.0 under the risk engine

**Dropping washed-out shorts adds net R to trend under the risk engine, where the freed heat goes to other trades, and the desk of trend@1.2.0 plus retail_ls@1.1.0 beats today's paper pair**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Dropping washed-out shorts adds net R to trend under the risk engine, where the freed heat goes to other trades, and the desk of trend@1.2.0 plus retail_ls@1.1.0 beats today's paper pair
- Idea from: [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-002-crowded-gate](exp-002-crowded-gate.md), [trapped-traders](trapped-traders.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09 while both runs were in progress, before any result was seen. No new rule: this is
[E024](exp-024-washed-out-shorts.md) built as a family, so it adds no trial. The version's designTrials 19 bring the
registry's trend count from 2 to 21, the wiki ledger's number (E017, E018, E019, E021, E023, E024 were never registered).

**Build** (`packages/signals/src/families/trend_1_2.ts`, registered at status `research`; the paper desk is not
touched). trend@1.1.0's rule, exits, crowded-long gate and shadow fields, plus: no new short when the stored breadth
read (share of perp_core members with ema200DistAtr > 0, at least 10 members) is below 0.05. Tests: identical to 1.1.0
when breadth is unknown; shorts dropped and longs kept at 0%; shorts kept at 7.7%; crowded longs still dropped.

**Runs.** `pnpm backtest -- --family trend@1.2.0 --from 2021-03-01 --to 2026-12-05 --data-dir ./data/research`, and the
same for trend@1.1.0 (its 7 Dec run had no risk-engine refusals, so it is re-run under the risk engine for a fair pair).

**Judging, fixed here.**
- Family stats and the promotion gate as the runner reports them (n_trials 21 on the research copy).
- **Replacement test:** 1.2.0 replaces 1.1.0 only if its net R per trade beats 1.1.0's in both halves of the window
  (split 2024-01-17, the midpoint), its annual Sharpe is higher, and its total net R is not lower.
- **Desk view** (daily marked-to-market R, common window 2022-03-01 to 2026-12-04, retail trades dropped when trend
  already holds the coin; the shared heat cap not modelled): today's paper pair (trend@1.1.0 + retail_ls@1.0.0) against
  the proposed pair (trend@1.2.0 + retail_ls@1.1.0, the latter from [E035](exp-035-retail-ls-1-1-runner.md)). Reported:
  Sharpe in each half, total R, worst drawdown.
- Promising stays the best verdict: the gate was found in-sample.

## Test

- Stage: backtest. Family line `trend`. Trials added: 0 (E024's rule).
- Runs as above; logs in `data/research/backtest-trend_1.*.log`, run folders in `data/research/backtests/`.
- Desk view: `$PY docs/evaluation/edge-research/scripts/e038_desk_view.py`.

## Results

<!-- results:start -->
Runner backtest `trend@1.2.0`, 2021-03-01 to 2026-12-04, run folder `data/research/backtests/trend_1.2.0_2021-03-01_2026-12-04_2026-12-09T135605`.

- Trades 545; net R per trade +0.226; gross +0.222; costs -0.004.
- 95% CI of net R: 0.0739 to 0.3803. Placebo: real mean at the 100th percentile (placebo mean -0.0075).
- Halves (split 2024-01-21): +0.253 / +0.200 net R per trade.
- Annual Sharpe 0.676; DSR 0.38 at 21 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | 0.074 | 0 | yes |
| placebo | 100.000 | 95 | yes |
| alpha | 0.091 | 0 | yes |
| dsr | 0.380 | 0.95 | no |
| costs_2x | 0.187 | 0 | yes |
| sample_size | 545.000 | 190 | yes |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 59 | 28.11 | +0.476 |
| 2022 | 100 | -1.23 | -0.012 |
| 2023 | 105 | 38.27 | +0.364 |
| 2024 | 70 | -4.09 | -0.058 |
| 2025 | 82 | 3.22 | +0.039 |
| 2026 | 129 | 58.74 | +0.455 |
**Against trend@1.1.0 on the same snapshot, window and risk config** (`E038.json`, `e038_desk_view.py`; halves split
2024-01-17):

| | trend@1.1.0 (on paper) | trend@1.2.0 (research) |
|---|---|---|
| Trades | 592 (296 long, 296 short) | 545 (298 long, 247 short) |
| Net R per trade (CI) | +0.181 (+0.045 to +0.331) | +0.226 (+0.074 to +0.380) |
| Halves | +0.188 / +0.174 | +0.253 / +0.200 |
| Shorts, halves | +0.021 / +0.205 | +0.136 / +0.259 |
| Total net R | 107.3 | 123.0 |
| Annual Sharpe (halves) | 0.57 (0.54 / 0.63) | 0.68 (0.66 / 0.70) |
| 2022 / 2024 net R | −7.1 / −8.7 | −1.2 / −4.1 |
| Worst drawdown (runner) | −25.1 R | −19.4 R |
| DSR at N 21 | 0.29 | 0.38 |

- **Replacement test (pre-registered): passes** on all three counts. Longs are identical in the second half; the gain is
  the shorts, mostly in 2022 and 2024.
- The 7 Dec trend@1.1.0 run (813 trades, +0.174 R) had no risk-engine refusals; under today's risk config 1.1.0 makes
  +0.181 R on 592 trades.

**The desk before and after** (daily marked-to-market R, 2022-03-01 to 2026-12-04, halves split 2024-07-18; retail
trades dropped when trend holds the coin; shared heat cap not modelled):

| Desk | Sharpe (halves) | Total R | Worst drawdown | Corr. trend/retail |
|---|---|---|---|---|
| Today: trend@1.1.0 + retail_ls@1.0.0 | 0.67 (0.59 / 0.76) | 107.1 | −35.7 R | 0.04 |
| trend@1.2.0 + retail_ls@1.0.0 | 0.81 (0.77 / 0.85) | 125.2 | −33.7 R | 0.06 |
| trend@1.1.0 + retail_ls@1.1.0 | 0.78 (0.57 / 1.01) | 125.1 | −36.0 R | 0.19 |
| Proposed: trend@1.2.0 + retail_ls@1.1.0 | **0.90 (0.70 / 1.10)** | **140.2** | −34.0 R | 0.21 |
<!-- results:end -->

## Verdict

**promising.** Under the risk engine trend@1.2.0 made +0.226 R a trade (CI +0.074 to +0.380), halves +0.253 / +0.200, Sharpe 0.68, and passed the pre-registered replacement test against trend@1.1.0 on the same setup (+0.181 R, Sharpe 0.57); with retail_ls@1.1.0 the desk view goes from Sharpe 0.67 and 107 R to 0.90 and 140 R; gate fails on DSR (0.38 at N 21). The gate was found in-sample.

## What it teaches

- **The washed-out-short gate survives the risk engine.** +0.045 R a trade over 1.1.0 in both halves, Sharpe 0.68 against
  0.57, smaller worst drawdown; the freed heat did not go to worse trades.
- **Each change adds about 18 R to the desk over 2022-26, and they stack.** Swapping both versions takes the desk view from
  Sharpe 0.67 and 107 R to 0.90 and 140 R. In the first half the trend swap alone is better (0.77 against 0.70), because
  retail_ls@1.1.0 correlates more with trend.
- **Today's paper families earn less under today's risk config than their pages said.** trend@1.1.0: +0.181 R on 592
  trades (the 7 Dec uncapped run: +0.174 R on 813); retail_ls@1.0.0: +0.029 R ([E035](exp-035-retail-ls-1-1-runner.md)).

## Next

- Paper is the owner's call: trend@1.2.0 for trend@1.1.0, and retail_ls@1.1.0 for retail_ls@1.0.0. Either swap needs a
  desk restart to load the new code. Registering the new versions raises the registry's trial counts to the wiki's (trend
  21, retail_ls 27), which lowers the DSR the scorecard shows for the versions on paper; the kill rules do not read it.
- Promotion gate fails on DSR only (0.38). Only new data can lift it.

## Related

- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-002-crowded-gate](exp-002-crowded-gate.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
