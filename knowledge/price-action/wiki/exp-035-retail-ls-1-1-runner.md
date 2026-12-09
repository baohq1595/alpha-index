---
title: E035 retail_ls@1.1.0 under the risk engine
type: experiment
summary: The E033 retail-crowd trap as family retail_ls@1.1.0 (research status), backtested under the risk engine against retail_ls@1.0.0 on the same snapshot.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- runner
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: retail_ls
trials: 0
registered: '2026-12-09'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-003-retail-contrarian](exp-003-retail-contrarian.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
