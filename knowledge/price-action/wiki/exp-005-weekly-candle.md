---
title: E005 Weekly candle breakout or reclaim
type: experiment
summary: Net +0.025 R overall but the halves flip sign (+0.064 / −0.018); every signal fires at the same Sunday close, so the heat cap hurts it badly.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: proxy
evidence: 'inconclusive: net R 0.025, halves 0.064 / -0.0177, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E005
rule: Closed weekly candle is green and closes above the previous week high, or reclaims the previous week low; 2 ATR(20) stop, 4 ATR(20) trail (htf_candle@1.0.0)
hypothesis: A strong higher-timeframe candle shows the side in control on the timeframe that matters
idea_from:
- candle-classification
- multiple-timeframe-analysis
stage: backtest
status: done
verdict: inconclusive
family: htf_candle@1.0.0
trials: 1
registered: '2026-12-04'
metrics:
  n: 1255
  net_r: 0.025
  gross_r: 0.0601
  cost_r: 0.0351
  ci_lo: -0.2299
  ci_hi: 0.3102
  placebo_pctile: 97.5
  placebo_mean_r: -0.0503
  sharpe_annual: 0.045
  dsr: 0.543
  dsr_trials: 1
  gate: fail
  first_half: 0.064
  second_half: -0.0177
  split: '2024-01-04'
  period: 2021-01-01 to 2026-12-04
run: data/backtests/htf_candle_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846
---

# E005 Weekly candle breakout or reclaim

**A strong higher-timeframe candle shows the side in control on the timeframe that matters**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A strong higher-timeframe candle shows the side in control on the timeframe that matters
- Idea from: [candle-classification](candle-classification.md), [multiple-timeframe-analysis](multiple-timeframe-analysis.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-04); the rule is the family's frozen code.

- Rule: Closed weekly candle is green and closes above the previous week high, or reclaims the previous week low; 2 ATR(20) stop, 4 ATR(20) trail (htf_candle@1.0.0)
- Family `htf_candle@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `htf_candle@1.0.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E005 --check <json>`.
- Backtest: `pnpm backtest -- --family htf_candle@1.0.0 --from <date> --to <date>` → `edge.py record E005 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `htf_candle@1.0.0`, 2021-01-01 to 2026-12-04, run folder `data/backtests/htf_candle_1.0.0_2021-01-01_2026-12-04_2026-12-05T034846`.

- Trades 1255; net R per trade +0.025; gross +0.060; costs 0.0351.
- 95% CI of net R: -0.2299 to 0.3102. Placebo: real mean at the 97.5th percentile (placebo mean -0.0503).
- Halves (split 2024-01-04): +0.064 / -0.018 net R per trade.
- Annual Sharpe 0.045; DSR 0.543 at 1 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.230 | 0 | no |
| placebo | 97.500 | 95 | yes |
| alpha | 0.091 | 0 | yes |
| dsr | 0.543 | 0.95 | no |
| costs_2x | -0.075 | 0 | no |
| sample_size | 1255.000 | 56021 | no |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 178 | 61.15 | +0.344 |
| 2022 | 240 | -153.71 | -0.640 |
| 2023 | 203 | -21 | -0.103 |
| 2024 | 269 | 100.67 | +0.374 |
| 2025 | 199 | 19.91 | +0.100 |
| 2026 | 166 | 24.34 | +0.147 |
<!-- results:end -->

## Verdict

**inconclusive.** Net +0.025 R overall but the halves flip sign (+0.064 / −0.018); every signal fires at the same Sunday close, so the heat cap hurts it badly.

## What it teaches

A higher-timeframe candle adds little over trend, and synchronised signals clash with a position cap.

## Next

## Related

- [candle-classification](candle-classification.md): where the idea came from.
- [multiple-timeframe-analysis](multiple-timeframe-analysis.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
