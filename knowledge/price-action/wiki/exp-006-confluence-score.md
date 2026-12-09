---
title: E006 Multi-timeframe confluence score
type: experiment
summary: Net −0.048 R, and −0.108 R in the second half; stacking more price-action conditions did not help.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: proxy
evidence: 'fails: net R -0.0483, halves 0.0077 / -0.1076, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E006
rule: Daily 0-100 score of Dow state, last weekly candle, 1d trend and momentum, 4h structure and a 4h level rejection; long at 70+; 2 ATR(20) stop, 3 ATR(20) trail (confluence@1.0.0)
hypothesis: When every timeframe agrees, the trade has the book's full stack of context behind it
idea_from:
- multiple-timeframe-analysis
- six-principles-of-future-direction
- setup-locations
stage: backtest
status: done
verdict: fails
family: confluence@1.0.0
trials: 1
registered: '2026-12-05'
metrics:
  n: 1215
  net_r: -0.0483
  gross_r: -0.0106
  cost_r: 0.0377
  ci_lo: -0.1783
  ci_hi: 0.0928
  placebo_pctile: 97.4
  placebo_mean_r: -0.119
  sharpe_annual: -0.12
  dsr: 0.385
  dsr_trials: 1
  gate: fail
  first_half: 0.0077
  second_half: -0.1076
  split: '2024-01-08'
  period: 2021-01-01 to 2026-12-04
run: data/backtests/confluence_1.0.0_2021-01-01_2026-12-04_2026-12-05T101508
---

# E006 Multi-timeframe confluence score

**When every timeframe agrees, the trade has the book's full stack of context behind it**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When every timeframe agrees, the trade has the book's full stack of context behind it
- Idea from: [multiple-timeframe-analysis](multiple-timeframe-analysis.md), [six-principles-of-future-direction](six-principles-of-future-direction.md), [setup-locations](setup-locations.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-05); the rule is the family's frozen code.

- Rule: Daily 0-100 score of Dow state, last weekly candle, 1d trend and momentum, 4h structure and a 4h level rejection; long at 70+; 2 ATR(20) stop, 3 ATR(20) trail (confluence@1.0.0)
- Family `confluence@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `confluence@1.0.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E006 --check <json>`.
- Backtest: `pnpm backtest -- --family confluence@1.0.0 --from <date> --to <date>` → `edge.py record E006 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `confluence@1.0.0`, 2021-01-01 to 2026-12-04, run folder `data/backtests/confluence_1.0.0_2021-01-01_2026-12-04_2026-12-05T101508`.

- Trades 1215; net R per trade -0.048; gross -0.011; costs 0.0377.
- 95% CI of net R: -0.1783 to 0.0928. Placebo: real mean at the 97.4th percentile (placebo mean -0.119).
- Halves (split 2024-01-08): +0.008 / -0.108 net R per trade.
- Annual Sharpe -0.12; DSR 0.385 at 1 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.178 | 0 | no |
| placebo | 97.400 | 95 | yes |
| alpha | -0.009 | 0 | no |
| dsr | 0.385 | 0.95 | no |
| costs_2x | -0.124 | 0 | no |
| sample_size | 1215.000 | None | no |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2021 | 232 | 17.31 | +0.075 |
| 2022 | 167 | -105.7 | -0.633 |
| 2023 | 194 | 53.68 | +0.277 |
| 2024 | 273 | -25.52 | -0.093 |
| 2025 | 172 | -27.7 | -0.161 |
| 2026 | 177 | 29.24 | +0.165 |
<!-- results:end -->

## Verdict

**fails.** Net −0.048 R, and −0.108 R in the second half; stacking more price-action conditions did not help.

## What it teaches

Agreement of many weak signals is still weak; a score adds parameters without information.

## Next

## Related

- [multiple-timeframe-analysis](multiple-timeframe-analysis.md): where the idea came from.
- [six-principles-of-future-direction](six-principles-of-future-direction.md): where the idea came from.
- [setup-locations](setup-locations.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
