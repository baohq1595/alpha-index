---
title: E002 Crowded-market gate on trend longs
type: experiment
summary: The crowded gate lifts trend to +0.163 / +0.185 R with the CI above zero; alone it fails only DSR (0.805). With the heat cap it passes (E018). On paper since 7 Dec.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R 0.1737, halves 0.1632 / 0.1848, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E002
rule: trend@1.0.0, but no new long when more than 60% of perp_core closes above its EMA 200 (trend@1.1.0)
hypothesis: When most coins are already extended, late longs are the trapped side; breadth is the market-wide strength the book reads before a setup
idea_from:
- strength-and-weakness
- initial-market-analysis
- crypto-backtest-evidence
stage: backtest
status: done
verdict: promising
family: trend@1.1.0
trials: 1
registered: '2026-12-07'
metrics:
  n: 813
  net_r: 0.1737
  gross_r: 0.1816
  cost_r: 0.0079
  ci_lo: 0.0582
  ci_hi: 0.2981
  placebo_pctile: 100
  placebo_mean_r: 0.0227
  sharpe_annual: 0.575
  dsr: 0.805
  dsr_trials: 2
  gate: fail
  first_half: 0.1632
  second_half: 0.1848
  split: '2024-01-21'
  period: 2021-03-01 to 2026-12-05
run: data/backtests/trend_1.1.0_2021-03-01_2026-12-05_2026-12-07T091651
---

# E002 Crowded-market gate on trend longs

**When most coins are already extended, late longs are the trapped side; breadth is the market-wide strength the book reads before a setup**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When most coins are already extended, late longs are the trapped side; breadth is the market-wide strength the book reads before a setup
- Idea from: [strength-and-weakness](strength-and-weakness.md), [initial-market-analysis](initial-market-analysis.md), [crypto-backtest-evidence](crypto-backtest-evidence.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-07); the rule is the family's frozen code.

- Rule: trend@1.0.0, but no new long when more than 60% of perp_core closes above its EMA 200 (trend@1.1.0)
- Family `trend@1.1.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `trend@1.1.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E002 --check <json>`.
- Backtest: `pnpm backtest -- --family trend@1.1.0 --from <date> --to <date>` → `edge.py record E002 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `trend@1.1.0`, 2021-03-01 to 2026-12-05, run folder `data/backtests/trend_1.1.0_2021-03-01_2026-12-05_2026-12-07T091651`.

- Trades 813; net R per trade +0.174; gross +0.182; costs 0.0079.
- 95% CI of net R: 0.0582 to 0.2981. Placebo: real mean at the 100th percentile (placebo mean 0.0227).
- Halves (split 2024-01-21): +0.163 / +0.185 net R per trade.
- Annual Sharpe 0.575; DSR 0.805 at 2 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | 0.058 | 0 | yes |
| placebo | 100.000 | 95 | yes |
| alpha | 0.095 | 0 | yes |
| dsr | 0.805 | 0.95 | no |
| costs_2x | 0.134 | 0 | yes |
| sample_size | 813.000 | 281 | yes |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 93 | 26.37 | +0.284 |
| 2022 | 154 | -0.58 | -0.004 |
| 2023 | 168 | 32.62 | +0.194 |
| 2024 | 98 | -10.12 | -0.103 |
| 2025 | 110 | 6.54 | +0.059 |
| 2026 | 190 | 86.38 | +0.455 |
<!-- results:end -->

## Verdict

**promising.** The crowded gate lifts trend to +0.163 / +0.185 R with the CI above zero; alone it fails only DSR (0.805). With the heat cap it passes (E018). On paper since 7 Dec.

## What it teaches

Market-wide breadth is the book's 'strength and weakness' read at the market level, and it worked.

## Next

- [E038](exp-038-trend-1-2-runner.md): under today's risk config trend@1.1.0 makes +0.181 R on 592 trades (Sharpe 0.57);
  adding the washed-out-short gate (trend@1.2.0) makes +0.226 R, Sharpe 0.68.
- A coin-level crowding gate on trend from retail's long/short ratio ([E040](exp-040-trend-no-retail-crowd.md)) had too
  little to remove: retail was crowded with only 8% of breakouts. Market breadth stays the crowding gate that works.

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [initial-market-analysis](initial-market-analysis.md): where the idea came from.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
