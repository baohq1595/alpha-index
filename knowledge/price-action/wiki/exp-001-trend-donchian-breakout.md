---
title: E001 Donchian 50 breakout
type: experiment
summary: Positive in both halves (+0.092 / +0.104 R) and beats every placebo, but the CI touches zero and DSR fails without the heat cap.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R 0.0984, halves 0.0924 / 0.1044, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E001
rule: Daily close beyond the previous 50-day Donchian channel; 3 ATR(20) stop and trail from the best close (trend@1.0.0)
hypothesis: Breakouts to new 50-day extremes catch traders positioned for the range; their exits extend the move
idea_from:
- trend-definition
- setup-bpb
- trapped-traders
stage: backtest
status: done
verdict: promising
family: trend@1.0.0
trials: 1
registered: '2026-12-04'
metrics:
  n: 982
  net_r: 0.0984
  gross_r: 0.1139
  cost_r: 0.0155
  ci_lo: -0.0077
  ci_hi: 0.2086
  placebo_pctile: 100
  placebo_mean_r: -0.0353
  sharpe_annual: 0.341
  dsr: 0.795
  dsr_trials: 1
  gate: fail
  first_half: 0.0924
  second_half: 0.1044
  split: '2024-01-11'
  period: 2021-01-01 to 2026-12-04
run: data/backtests/trend_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846
---

# E001 Donchian 50 breakout

**Breakouts to new 50-day extremes catch traders positioned for the range; their exits extend the move**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Breakouts to new 50-day extremes catch traders positioned for the range; their exits extend the move
- Idea from: [trend-definition](trend-definition.md), [setup-bpb](setup-bpb.md), [trapped-traders](trapped-traders.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-04); the rule is the family's frozen code.

- Rule: Daily close beyond the previous 50-day Donchian channel; 3 ATR(20) stop and trail from the best close (trend@1.0.0)
- Family `trend@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `trend@1.0.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E001 --check <json>`.
- Backtest: `pnpm backtest -- --family trend@1.0.0 --from <date> --to <date>` → `edge.py record E001 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `trend@1.0.0`, 2021-01-01 to 2026-12-04, run folder `data/backtests/trend_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846`.

- Trades 982; net R per trade +0.098; gross +0.114; costs 0.0155.
- 95% CI of net R: -0.0077 to 0.2086. Placebo: real mean at the 100th percentile (placebo mean -0.0353).
- Halves (split 2024-01-11): +0.092 / +0.104 net R per trade.
- Annual Sharpe 0.341; DSR 0.795 at 1 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.008 | 0 | no |
| placebo | 100.000 | 95 | yes |
| alpha | 0.059 | 0 | yes |
| dsr | 0.795 | 0.95 | no |
| costs_2x | 0.054 | 0 | yes |
| sample_size | 982.000 | 908 | yes |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 138 | 4.79 | +0.035 |
| 2022 | 154 | -0.61 | -0.004 |
| 2023 | 182 | 22.75 | +0.125 |
| 2024 | 177 | -5.58 | -0.032 |
| 2025 | 131 | -0.93 | -0.007 |
| 2026 | 200 | 76.19 | +0.381 |
<!-- results:end -->

## Verdict

**promising.** Positive in both halves (+0.092 / +0.104 R) and beats every placebo, but the CI touches zero and DSR fails without the heat cap.

## What it teaches

The trend layer is the one place the book's price action pays on daily alts; it needs portfolio context to pass the gate.

## Next

## Related

- [trend-definition](trend-definition.md): where the idea came from.
- [setup-bpb](setup-bpb.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
