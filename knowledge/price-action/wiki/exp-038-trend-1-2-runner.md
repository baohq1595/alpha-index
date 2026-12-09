---
title: E038 trend@1.2.0 under the risk engine
type: experiment
summary: E024's washed-out-short gate built as trend@1.2.0 (research status) and backtested under the risk engine against trend@1.1.0, plus the desk before and after.
chapter: ''
pages: n/a
tags:
- experiment
- trend
- breadth
- runner
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: trend
trials: 0
registered: '2026-12-09'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-002-crowded-gate](exp-002-crowded-gate.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
