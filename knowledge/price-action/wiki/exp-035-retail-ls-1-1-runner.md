---
title: E035 retail_ls@1.1.0 under the risk engine
type: experiment
summary: Under the risk engine retail_ls@1.1.0 made +0.081 R a trade (CI +0.018 to +0.147), halves +0.098 / +0.068, Sharpe 1.13, and passed the pre-registered replacement test against retail_ls@1.0.0 on the same snapshot (+0.029 R, Sharpe 0.37); gate fails only on DSR (0.72, or 0.53 with the across-version variance, at N 27). The rule was found in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- runner
codability: codable
evidence: 'promising: net R 0.0808, halves 0.0888 / 0.0746, gate fail'
sources:
- exp
updated: '2026-12-09'
id: E035
rule: 'E033 as a family version (retail_ls@1.1.0): z of the day before <= -1 and a close above the prior 3 days'' high -> long; z >= +1 and a close below their low -> short; 3 ATR(20) stop, exit after 7 days; runner backtest with the paper desk''s risk config'
hypothesis: E033's edge survives the desk's own data path (hourly-sample positioning block, perp_core, fills, costs, funding) and the risk engine, and beats retail_ls@1.0.0 on the same snapshot
idea_from:
- exp-033-retail-crowd-break
- exp-003-retail-contrarian
- trapped-traders
stage: backtest
status: done
verdict: promising
family: retail_ls
trials: 0
registered: '2026-12-09'
metrics:
  n: 705
  net_r: 0.0808
  gross_r: 0.0939
  cost_r: 0.0131
  ci_lo: 0.018
  ci_hi: 0.1469
  placebo_pctile: 99.8
  placebo_mean_r: 0.0217
  sharpe_annual: 1.13
  dsr: 0.716
  dsr_trials: 27
  gate: fail
  first_half: 0.0888
  second_half: 0.0746
  split: '2024-08-13'
  period: 2022-03-01 to 2026-12-04
run: data/research/backtests/retail_ls_1.1.0_2022-03-01_2026-12-04_2026-12-09T091540
---

# E035 retail_ls@1.1.0 under the risk engine

**E033's edge survives the desk's own data path (hourly-sample positioning block, perp_core, fills, costs, funding) and the risk engine, and beats retail_ls@1.0.0 on the same snapshot**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: E033's edge survives the desk's own data path (hourly-sample positioning block, perp_core, fills, costs, funding) and the risk engine, and beats retail_ls@1.0.0 on the same snapshot
- Idea from: [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md), [exp-003-retail-contrarian](exp-003-retail-contrarian.md), [trapped-traders](trapped-traders.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09 while both runs were in progress, before any result was seen. No new rule: this is
[E033](exp-033-retail-crowd-break.md) built as a family, so it adds no trial (the line stands at 27; the version's
designTrials 23 bring the registry's count to the same 27).

**Build** (`packages/signals/src/families/retail_ls_1_1.ts`, registered at status `research`; the paper desk is not
touched). The snapshot's positioning block gained `globalLsZ90dPrev`, the same 90-day z-score for the day before
(statistics of positioning samples, not an indicator). The 3-day extreme compares stored prices with each other, as
`weekFromDays` does. A test writes the rule out over raw samples and bars and gets the same signals on both sides.

**Differences from the research check**, named before the run: the desk's daily ratio is the mean of each hour's last
sample (fg used every 5-min sample); perp_core coins with long/short data (40 instruments) rather than the 29 top coins;
runner fills, costs and funding; the risk engine with a copy of the paper desk's risk config (`data/research/paper.db`):
heat cap, one position per instrument, multipliers, loss limits.

**Runs.** `pnpm backtest -- --family retail_ls@1.1.0 --from 2022-03-01 --to 2026-12-05 --data-dir ./data/research`, and the
same for retail_ls@1.0.0 on the same snapshot and window (E003's run read the live market.db on 7 Dec).

**Judging, fixed here.**
- Family stats and the promotion gate as the runner reports them (DSR at n_trials 27).
- **Replacement test:** 1.1.0 replaces 1.0.0 on the desk only if its net R per trade beats 1.0.0's in both halves of the
  window (split 2024-07-18, the window's midpoint), its annual Sharpe is higher, and its total net R is not lower.
- **Desk view:** daily marked-to-market R of each version next to trend@1.1.0's runner trades (its 7 Dec run), retail
  trades dropped when trend already holds the coin (trend is scanned first); correlation and combined Sharpe at equal risk
  per trade. The heat cap shared across families is not modelled.
- Promising stays the best verdict: the rule was found in-sample.

## Test

- Stage: backtest. Family line `retail_ls`. Trials added: 0 (E033's rule).
- Runs as above; logs in `data/research/backtest-retail_ls_1.*.log`, run folders in `data/research/backtests/`.
- Desk view: `$PY docs/evaluation/edge-research/scripts/e035_desk_view.py`.

## Results

<!-- results:start -->
Runner backtest `retail_ls@1.1.0`, 2022-03-01 to 2026-12-04, run folder `data/research/backtests/retail_ls_1.1.0_2022-03-01_2026-12-04_2026-12-09T091540`.

- Trades 705; net R per trade +0.081; gross +0.094; costs 0.0131.
- 95% CI of net R: 0.018 to 0.1469. Placebo: real mean at the 99.8th percentile (placebo mean 0.0217).
- Halves (split 2024-08-13): +0.089 / +0.075 net R per trade.
- Annual Sharpe 1.13; DSR 0.716 at 27 trials; gate **fail**.

| Check | Value | Needs | Pass |
|---|---|---|---|
| ci_low | 0.018 | 0 | yes |
| placebo | 99.800 | 95 | yes |
| alpha | 0.057 | 0 | yes |
| dsr | 0.716 | 0.95 | no |
| costs_2x | 0.064 | 0 | yes |
| sample_size | 705.000 | 304 | yes |

| Year | Trades | Sum net R | Net R / trade |
|---|---|---|---|
| 2022 | 102 | 5.44 | +0.053 |
| 2023 | 125 | 23.15 | +0.185 |
| 2024 | 134 | 4.49 | +0.034 |
| 2025 | 154 | 3.43 | +0.022 |
| 2026 | 190 | 20.44 | +0.108 |
**Against retail_ls@1.0.0 on the same snapshot, window and risk config** (`E035.json`, `e035_desk_view.py`; halves split
2024-07-18):

| | retail_ls@1.0.0 | retail_ls@1.1.0 |
|---|---|---|
| Trades | 893 (long only) | 705 (357 long, 348 short) |
| Net R per trade | +0.029 (CI −0.024 to +0.085) | +0.081 (CI +0.018 to +0.147) |
| Halves | +0.079 / +0.001 | +0.098 / +0.068 |
| Total net R | 26.0 | 57.0 |
| Annual Sharpe (halves) | 0.37 (0.88 / 0.04) | 1.13 (1.22 / 1.06) |
| 2025 / 2026 net R | −11.8 / −3.9 | +3.4 / +20.4 |
| Worst drawdown | −31.8 R | −9.7 R |
| DSR at N 27 | 0.05 (variance across both versions) | 0.72 (estimator); 0.53 on 1.0.0's basis |
| Correlation of daily R with trend@1.1.0 | 0.02 | 0.33 |
| Desk view: trend@1.1.0 + this version, Sharpe (halves) | 0.68 (0.50 / 0.90), 141.8 R | 0.73 (0.45 / 1.05), 151.2 R |

- **Replacement test (pre-registered): passes** on all three counts (per trade in both halves, Sharpe, total R).
- 1.1.0 by side: longs +0.131 / +0.009, shorts +0.067 / +0.132. The second half rests on the shorts.
- Risk engine refusals: 1.1.0 375 heat cap of 1,613 signals; 1.0.0 1,275 heat cap of 4,973.
- Desk view: 40% of 1.1.0's trades (43% of 1.0.0's) open while trend already holds the coin and are dropped; the
  shared heat cap is not modelled.
<!-- results:end -->

## Verdict

**promising.** Under the risk engine retail_ls@1.1.0 made +0.081 R a trade (CI +0.018 to +0.147), halves +0.098 / +0.068, Sharpe 1.13, and passed the pre-registered replacement test against retail_ls@1.0.0 on the same snapshot (+0.029 R, Sharpe 0.37); gate fails only on DSR (0.72, or 0.53 with the across-version variance, at N 27). The rule was found in-sample.

## What it teaches

- **The edge survived the desk's own data path and the risk engine.** +0.081 R a trade with the CI above zero, placebo
  at the 99.8th percentile, alpha t 2.2, beta about 0; the research replica said +0.105 R with portfolio limits, so the
  haircut was 0.024 R, close to E003's 0.03.
- **retail_ls@1.0.0 under today's risk config is weaker than its page said.** Re-run on the same snapshot with the
  paper desk's risk config v1: +0.029 R, Sharpe 0.37, negative in 2025 and 2026. E003's +0.045 R came from a 7 Dec run
  with no risk-engine refusals.
- **The price proof costs diversification.** 1.1.0 correlates 0.33 with trend (1.0.0: 0.02): its 3-day break and its
  shorts share trend's direction. Next to trend the desk gains less than the stand-alone numbers suggest: Sharpe 0.73
  against 0.68, and in the first half it is slightly worse (0.45 against 0.50).
- **Its second half rests on the new short side** (+0.132 R); its longs made +0.009, the same fade as 1.0.0.

## Next

- Paper is the owner's call. If 1.1.0 replaces 1.0.0 on paper, the desk needs a restart to load the new code, and the
  first review should look at the shorts separately: they carry the recent half and are the part never seen live.
- Promotion gate fails only on DSR. Only new data can lift it; the line is at 27 trials.

## Related

- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-003-retail-contrarian](exp-003-retail-contrarian.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
