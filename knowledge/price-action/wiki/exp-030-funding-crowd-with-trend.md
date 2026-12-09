---
title: E030 Funding crowd break, not against the daily trend
type: experiment
summary: Skipping traps against the daily swing trend (book p.223) dropped 520 signals that lost -0.047 / -0.034 R and lifted the signal to +0.034 R (t 2.37), halves +0.047 / +0.028, +0.053 R with portfolio limits; in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- trend
- round-1
codability: codable
evidence: 'promising: net R 0.03436254292643476, halves 0.047429260366416204 / 0.027772723081703372'
sources:
- exp
updated: '2026-12-09'
id: E030
rule: E029, but skip signals that run against the daily swing trend (short in a swing uptrend, long in a swing downtrend)
hypothesis: 'A crowd that sits with a steady trend is not trapped by a 3-day break against it: trend buyers absorb the pullback, so the forced exits never come'
idea_from:
- trapped-traders
- setup-bof
- exp-029-funding-crowd-break
stage: research
status: done
verdict: promising
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 2437
  net_r: 0.03436254292643476
  gross_r: 0.020975296823046594
  placebo_gross_r: 0.005681882745355331
  edge_vs_placebo: 0.015293414077691261
  cost_r: -0.013387246103388165
  ci_lo: -0.001054529055125553
  ci_hi: 0.07040434433661774
  t: 2.373946441837067
  first_half: 0.047429260366416204
  second_half: 0.027772723081703372
  split: '2024-01-04'
  period: 2021-02-02 to 2026-12-05
  advance: true
  base_net_r: 0.020154998721873527
  dropped_n: 520
  dropped_net_r: -0.03854470893780288
  capped_n: 1326
  capped_net_r: 0.0533
  capped_dsr: 0.739
run: data/evaluation/edge-research/E030.json
---

# E030 Funding crowd break, not against the daily trend

**A crowd that sits with a steady trend is not trapped by a 3-day break against it: trend buyers absorb the pullback, so the forced exits never come**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A crowd that sits with a steady trend is not trapped by a 3-day break against it: trend buyers absorb the pullback, so the forced exits never come
- Idea from: [trapped-traders](trapped-traders.md), [setup-bof](setup-bof.md), [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E029](exp-029-funding-crowd-break.md)
loop.

**Attribution (E029, both halves).** No edge over the placebo (+0.013 / −0.005 R) and no better than the same 3-day
break without a crowd (comparator +0.025 / +0.009). Net R is +0.020 only because the trades collect funding (costs
−0.012 R). In the registered map, signals against the daily swing trend lose in both halves (−0.064 / −0.035 R, n 507),
the largest losing bucket; longs win (+0.112 / +0.047), shorts are flat.

**Root cause (market reason).** A crowd that sits with a steady trend (crowded longs in a swing uptrend, crowded shorts
in a swing downtrend) is not trapped by a 3-day break against it. Trend buyers absorb the pullback, the crowd holds,
and the forced exits never come. The book says to skip a trap that runs against a strong trend
([trapped traders](trapped-traders.md), p.223); our BOF test routed the same way ([setup BOF](setup-bof.md)).

**The one change.** Skip a signal when the daily swing trend is against it (`trend_rel == against`, E025's definition:
2-bar pivots usable 2 bars late). No new number. Everything else as E029.

**Judging (filter check, 1 trial; the bucket itself was already counted in E029's map).** Base = E029's signals; kept =
without the against-trend ones; dropped = those alone. Progress = dropped net R < 0 in both halves and kept > base in
both halves. Capped replica next to it.

## Test

- Stage: research. Family line `funding_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_rounds.py E030`, then
  `edge.py record E030 --check data/evaluation/edge-research/E030.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-02-02 to 2026-12-05, result file `data/evaluation/edge-research/E030.json`.

- Filter check. Without the filter: net +0.020 (halves +0.025 / +0.018). Dropped signals traded alone: n 520, net -0.039 (t -1.56; halves -0.047 / -0.034). The lines below are the kept signals.
- Signals 2437; gross R +0.021 vs placebo +0.006: edge before costs +0.015 R.
- Costs -0.013 R; net R +0.034 (t 2.37); 95% CI -0.001 to +0.070.
- Halves (split 2024-01-04): net +0.047 / +0.028; edge vs placebo +0.037 / +0.005.
- Advance to a family backtest: **yes** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1326, net +0.053 (halves +0.039 / +0.061), annual Sharpe 1.02, DSR 0.739 at N 22. Without limits: annual Sharpe 0.72, DSR 0.427.
<!-- results:end -->

## Verdict

**promising.** Skipping traps against the daily swing trend (book p.223) dropped 520 signals that lost -0.047 / -0.034 R and lifted the signal to +0.034 R (t 2.37), halves +0.047 / +0.028, +0.053 R with portfolio limits; in-sample.

## What it teaches

- **The book's trend filter for traps works on a measured crowd.** Signals that ran against the daily swing trend lost
  −0.047 / −0.034 R traded alone; dropping them turned the edge over the placebo positive in both halves
  (+0.037 / +0.005) and net R to +0.034 (t 2.37). A crowd that sits with a steady trend is not trapped by a 3-day break.
- Pages updated: [trapped traders](trapped-traders.md), [setup BOF](setup-bof.md).

## Next

- Round 2: [E031](exp-031-funding-crowd-no-washed-shorts.md).

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [setup-bof](setup-bof.md): where the idea came from.
- [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
