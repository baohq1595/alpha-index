---
title: E007 4h wick rejection at a level
type: experiment
summary: 'Net −0.033 R in both halves over 17,835 trades: gross +0.026 R does not cover 0.059 R of 4h costs.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: proxy
evidence: 'fails: net R -0.0329, halves -0.0348 / -0.0302, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E007
rule: 4h bar wicks through a 4h/1d/1w level and closes back beyond it, gated by the daily Dow state; 1.5 ATR(14) stop, 2 ATR(14) trail (pattern_4h@1.0.0)
hypothesis: A failed probe of a level traps the breakout traders (the book's BOF read on one candle)
idea_from:
- setup-bof
- candle-classification
- support-and-resistance-zones
stage: backtest
status: done
verdict: fails
family: pattern_4h@1.0.0
trials: 1
registered: '2026-12-05'
metrics:
  n: 17835
  net_r: -0.0329
  gross_r: 0.0258
  cost_r: 0.0587
  ci_lo: -0.0709
  ci_hi: 0.0076
  placebo_pctile: 0
  placebo_mean_r: 0.0107
  sharpe_annual: -0.461
  dsr: 0.136
  dsr_trials: 1
  gate: fail
  first_half: -0.0348
  second_half: -0.0302
  split: '2024-01-03'
  period: 2021-01-01 to 2026-12-04
run: data/backtests/pattern_4h_1.0.0_2021-01-01_2026-12-04_2026-12-05T120001
---

# E007 4h wick rejection at a level

**A failed probe of a level traps the breakout traders (the book's BOF read on one candle)**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A failed probe of a level traps the breakout traders (the book's BOF read on one candle)
- Idea from: [setup-bof](setup-bof.md), [candle-classification](candle-classification.md), [support-and-resistance-zones](support-and-resistance-zones.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-05); the rule is the family's frozen code.

- Rule: 4h bar wicks through a 4h/1d/1w level and closes back beyond it, gated by the daily Dow state; 1.5 ATR(14) stop, 2 ATR(14) trail (pattern_4h@1.0.0)
- Family `pattern_4h@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `pattern_4h@1.0.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E007 --check <json>`.
- Backtest: `pnpm backtest -- --family pattern_4h@1.0.0 --from <date> --to <date>` → `edge.py record E007 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `pattern_4h@1.0.0`, 2021-01-01 to 2026-12-04, run folder `data/backtests/pattern_4h_1.0.0_2021-01-01_2026-12-04_2026-12-05T120001`.

- Trades 17835; net R per trade -0.033; gross +0.026; costs 0.0587.
- 95% CI of net R: -0.0709 to 0.0076. Placebo: real mean at the 0th percentile (placebo mean 0.0107).
- Halves (split 2024-01-03): -0.035 / -0.030 net R per trade.
- Annual Sharpe -0.461; DSR 0.136 at 1 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.071 | 0 | no |
| placebo | 0.000 | 95 | no |
| alpha | -0.622 | 0 | no |
| dsr | 0.136 | 0.95 | no |
| costs_2x | -0.100 | 0 | no |
| sample_size | 17835.000 | None | no |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 3224 | -126.34 | -0.039 |
| 2022 | 3392 | 64.47 | +0.019 |
| 2023 | 3554 | -292 | -0.082 |
| 2024 | 3212 | -359.95 | -0.112 |
| 2025 | 2410 | 63.06 | +0.026 |
| 2026 | 2043 | 64.62 | +0.032 |
<!-- results:end -->

## Verdict

**fails.** Net −0.033 R in both halves over 17,835 trades: gross +0.026 R does not cover 0.059 R of 4h costs.

## What it teaches

Candle rejections at levels carry no information on 4h alts, and 4h costs need far more.

## Next

## Related

- [setup-bof](setup-bof.md): where the idea came from.
- [candle-classification](candle-classification.md): where the idea came from.
- [support-and-resistance-zones](support-and-resistance-zones.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
