---
title: E034 Retail crowd break, no shorts in high volatility
type: experiment
summary: 'Round 1 of E033: shorts only on coins whose volatility is in the bottom half of their 180 days.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- volatility
- round-1
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E034
rule: E033, but no short when the coin's worker atrPctile180 >= 50
hypothesis: When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin
idea_from:
- trapped-traders
- order-flow-and-urgency
- exp-025-oi-build-trap
- exp-033-retail-crowd-break
stage: research
status: planned
verdict: pending
family: retail_ls
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E034 Retail crowd break, no shorts in high volatility

**When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When a coin's volatility is already in the top half of its 180 days, the long crowd's forced selling has mostly happened in that expansion; a 3-day breakdown then comes late and meets short covering, so shorts need a quiet coin
- Idea from: [trapped-traders](trapped-traders.md), [order-flow-and-urgency](order-flow-and-urgency.md), [exp-025-oi-build-trap](exp-025-oi-build-trap.md), [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E033](exp-033-retail-crowd-break.md)
loop.

**Attribution (E033, both halves).** Both sides win (longs +0.155 / +0.073 R, shorts +0.044 / +0.047). Shorts split on
the coin's volatility at the registered cut: atrPctile180 below 50 +0.093 / +0.081 R (n 379); 50 and above −0.030 /
−0.002 (n 314); the top fifth −0.119 / −0.115 (t −3.2). Longs do the opposite (high ATR +0.198 / +0.169). Washed-out
shorts are mixed (+0.038 / −0.308), so E024's rule is not the cause here.

**Root cause (market reason).** A coin's ATR is high because it has just had its move: for a breakdown, the leveraged long
crowd has mostly been flushed in that expansion already. A 3-day low broken then is late, the forced selling is spent, and
the short meets short covering in a coin that can bounce hard. In a quiet coin the retail longs are still all on board,
so the break starts their exits ([order flow and urgency](order-flow-and-urgency.md); E025: traps from contraction won).
Squeezes of trapped shorts need volatility, which is why longs do not share it.

**The one change.** No short when the worker's atrPctile180 >= 50 (the map's registered cut; no new number). Longs and
everything else as E033.

**Judging (filter check, 1 trial).** Base = E033's signals; kept = without the high-volatility shorts; dropped = those
alone. Progress = dropped net R < 0 in both halves and kept > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `retail_ls`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e033_rounds.py E034`, then
  `edge.py record E034 --check data/evaluation/edge-research/E034.json`.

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
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [exp-025-oi-build-trap](exp-025-oi-build-trap.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
