---
title: E003 Retail positioning contrarian
type: experiment
summary: Positive in both halves (+0.068 / +0.031 R), placebo beaten, alpha t 2.2, but the CI touches zero and the edge faded in 2025-26. On paper since 7 Dec.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'promising: net R 0.0446, halves 0.0676 / 0.0308, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E003
rule: Long when the all-account long/short ratio is >= 1 SD below its 90-day mean at the daily close; 3 ATR(20) stop; exit after 7 days (retail_ls@1.0.0)
hypothesis: Retail accounts that are unusually short get squeezed; their buy-backs lift price. The book's trapped traders, measured from positioning instead of candles
idea_from:
- trapped-traders
- order-flow-and-urgency
- crypto-adaptation
stage: backtest
status: done
verdict: promising
family: retail_ls@1.0.0
trials: 4
registered: '2026-12-07'
metrics:
  n: 1219
  net_r: 0.0446
  gross_r: 0.0587
  cost_r: 0.0142
  ci_lo: -0.004
  ci_hi: 0.0937
  placebo_pctile: 100
  placebo_mean_r: -0.0109
  sharpe_annual: 0.571
  dsr: 0.584
  dsr_trials: 4
  gate: fail
  first_half: 0.0676
  second_half: 0.0308
  split: '2024-08-12'
  period: 2022-03-01 to 2026-12-05
run: data/backtests/retail_ls_1.0.0_2022-03-01_2026-12-05_2026-12-07T085217
---

# E003 Retail positioning contrarian

**Retail accounts that are unusually short get squeezed; their buy-backs lift price. The book's trapped traders, measured from positioning instead of candles**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Retail accounts that are unusually short get squeezed; their buy-backs lift price. The book's trapped traders, measured from positioning instead of candles
- Idea from: [trapped-traders](trapped-traders.md), [order-flow-and-urgency](order-flow-and-urgency.md), [crypto-adaptation](crypto-adaptation.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: run as a family before the wiki existed (2026-12-07); the rule is the family's frozen code.

- Rule: Long when the all-account long/short ratio is >= 1 SD below its 90-day mean at the daily close; 3 ATR(20) stop; exit after 7 days (retail_ls@1.0.0)
- Family `retail_ls@1.0.0` in `packages/signals/src/families/`; universe and period as in the run folder; halves split at the period's midpoint.

## Test

- Stage: backtest. Family: `retail_ls@1.0.0`. Trials added: 4.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E003 --check <json>`.
- Backtest: `pnpm backtest -- --family retail_ls@1.0.0 --from <date> --to <date>` → `edge.py record E003 --run <folder>`.

## Results

<!-- results:start -->
Runner backtest `retail_ls@1.0.0`, 2022-03-01 to 2026-12-05, run folder `data/backtests/retail_ls_1.0.0_2022-03-01_2026-12-05_2026-12-07T085217`.

- Trades 1219; net R per trade +0.045; gross +0.059; costs 0.0142.
- 95% CI of net R: -0.004 to 0.0937. Placebo: real mean at the 100th percentile (placebo mean -0.0109).
- Halves (split 2024-08-12): +0.068 / +0.031 net R per trade.
- Annual Sharpe 0.571; DSR 0.584 at 4 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | -0.004 | 0 | no |
| placebo | 100.000 | 95 | yes |
| alpha | 0.097 | 0 | yes |
| dsr | 0.584 | 0.95 | no |
| costs_2x | 0.027 | 0 | yes |
| sample_size | 1219.000 | 1060 | yes |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2022 | 154 | -6.51 | -0.042 |
| 2023 | 177 | 37.54 | +0.212 |
| 2024 | 185 | 19.84 | +0.107 |
| 2025 | 328 | -4.27 | -0.013 |
| 2026 | 375 | 7.71 | +0.021 |
<!-- results:end -->

## Verdict

**promising.** Positive in both halves (+0.068 / +0.031 R), placebo beaten, alpha t 2.2, but the CI touches zero and the edge faded in 2025-26. On paper since 7 Dec.

## What it teaches

Measuring trapped traders from positioning data beat inferring them from candles.

## Next

- [E033](exp-033-retail-crowd-break.md): the same trigger with a 3-day price proof, plus the mirror short side, beat this
  family's entries in both halves under the same research engine (promising, in-sample). A candidate version, if the
  owner wants one tested under the risk engine.
- **Re-run under today's risk engine** ([E035](exp-035-retail-ls-1-1-runner.md), same snapshot, the paper desk's risk
  config v1, 2022-03 to 2026-12): 893 trades, +0.029 R a trade (CI −0.024 to +0.085), halves +0.079 / +0.001, Sharpe
  0.37, 2025 −11.8 R and 2026 −3.9 R. The +0.045 R above came from a run with no risk-engine refusals; the heat cap
  refused 1,275 of 4,973 signals here. retail_ls@1.1.0 made +0.081 R, Sharpe 1.13 on the same run setup.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
