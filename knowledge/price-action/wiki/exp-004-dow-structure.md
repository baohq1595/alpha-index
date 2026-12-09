---
title: E004 Dow structure state change
type: experiment
summary: Net +0.016 R overall but the halves flip sign (+0.043 / −0.010); the heat cap makes it worse.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: proxy
evidence: 'inconclusive: net R 0.016, halves 0.043 / -0.0103, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E004
rule: Long on a daily Dow state move into intact uptrend, short on a move into bear; 2.5 ATR(20) stop, 3 ATR(20) trail (dow@1.0.0)
hypothesis: A new higher high / lower low confirms the side in control; traders on the other side exit
idea_from:
- market-structure
- swing-points
- trend-definition
stage: backtest
status: done
verdict: inconclusive
family: dow@1.0.0
trials: 2
registered: '2026-12-04'
metrics:
  n: 1299
  net_r: 0.016
  gross_r: 0.0437
  cost_r: 0.0277
  ci_lo: -0.0699
  ci_hi: 0.1096
  placebo_pctile: 99.9
  placebo_mean_r: -0.071
  sharpe_annual: 0.067
  dsr: 0.36
  dsr_trials: 2
  gate: fail
  first_half: 0.043
  second_half: -0.0103
  split: '2024-01-03'
  period: 2021-01-01 to 2026-12-04
run: data/backtests/dow_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846
---

# E004 Dow structure state change

**A new higher high / lower low confirms the side in control; traders on the other side exit**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A new higher high / lower low confirms the side in control; traders on the other side exit
- Idea from: [market-structure](market-structure.md), [swing-points](swing-points.md), [trend-definition](trend-definition.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-04); the rule is the family's frozen code.

- Rule: Long on a daily Dow state move into intact uptrend, short on a move into bear; 2.5 ATR(20) stop, 3 ATR(20) trail (dow@1.0.0)
- Family `dow@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `dow@1.0.0`. Trials added: 2.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E004 --check <json>`.
- Backtest: `pnpm backtest -- --family dow@1.0.0 --from <date> --to <date>` → `edge.py record E004 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `dow@1.0.0`, 2021-01-01 to 2026-12-04, run folder `data/backtests/dow_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846`.

- Trades 1299; net R per trade +0.016; gross +0.044; costs 0.0277.
- 95% CI of net R: -0.0699 to 0.1096. Placebo: real mean at the 99.9th percentile (placebo mean -0.071).
- Halves (split 2024-01-03): +0.043 / -0.010 net R per trade.
- Annual Sharpe 0.067; DSR 0.36 at 2 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.070 | 0 | no |
| placebo | 99.900 | 95 | yes |
| alpha | 0.011 | 0 | yes |
| dsr | 0.360 | 0.95 | no |
| costs_2x | -0.030 | 0 | no |
| sample_size | 1299.000 | 29646 | no |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 179 | 12.25 | +0.068 |
| 2022 | 213 | -16.58 | -0.078 |
| 2023 | 226 | 17.8 | +0.079 |
| 2024 | 266 | -49.81 | -0.187 |
| 2025 | 190 | -20.17 | -0.106 |
| 2026 | 225 | 77.23 | +0.343 |
<!-- results:end -->

## Verdict

**inconclusive.** Net +0.016 R overall but the halves flip sign (+0.043 / −0.010); the heat cap makes it worse.

## What it teaches

Swing-structure state alone is too slow and too common a signal on daily alts.

## Next

## Related

- [market-structure](market-structure.md): where the idea came from.
- [swing-points](swing-points.md): where the idea came from.
- [trend-definition](trend-definition.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
