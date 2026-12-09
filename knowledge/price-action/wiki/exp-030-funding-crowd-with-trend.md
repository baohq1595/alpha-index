---
title: E030 Funding crowd break, not against the daily trend
type: experiment
summary: 'Round 1 of E029: skip funding-crowd traps that run against the daily swing trend, the book''s own filter for trapped-trader setups.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- trend
- round-1
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [setup-bof](setup-bof.md): where the idea came from.
- [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
