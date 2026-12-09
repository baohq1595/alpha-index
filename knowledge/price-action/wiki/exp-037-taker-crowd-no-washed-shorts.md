---
title: E037 Taker crowd break, no washed-out shorts
type: experiment
summary: 'Round 1 of E036: no shorts when breadth200 < 0.05; a fourth test of E024''s rule, checked against the plain break with the same filter.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- taker
- breadth
- round-1
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E037
rule: E036, but no new SHORT when breadth200 < 0.05 (E024's rule)
hypothesis: In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-036-taker-crowd-break
stage: research
status: planned
verdict: pending
family: taker_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E037 Taker crowd break, no washed-out shorts

**In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-036-taker-crowd-break](exp-036-taker-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E036](exp-036-taker-crowd-break.md)
loop.

**Attribution (E036, both halves).** Net −0.015 / +0.018 R; no edge over random entries in the first half and below a
plain 3-day break there. The largest bucket losing in both halves is the washed-out market (−0.089 / −0.117 R, n 329,
t −4.7), and it is the shorts: −0.097 / −0.144 (n 304); the 25 washed-out longs are too few to read.

**Root cause (market reason).** As in [E024](exp-024-washed-out-shorts.md), [E027](exp-027-oi-trap-no-washed-shorts.md)
and [E031](exp-031-funding-crowd-no-washed-shorts.md): when almost every coin is below its EMA 200 the shorts are the
crowded, late side. A coin's aggressive buyers are not the trapped crowd there; the market's sellers are.

**The one change.** No new short when breadth200 < 0.05 (E024's cut, no new number). Everything else as E036.

**Judging (filter check, 1 trial).** Base = E036's signals; kept = without washed-out shorts; dropped = those alone.
Progress = dropped net R < 0 in both halves and kept > base in both halves. **Added check, fixed here:** the same filter on
the plain 3-day break (E036's comparator); the taker measure earns credit only if the kept set's edge over the placebo
beats the filtered plain break's in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `taker_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e036_rounds.py E037`, then
  `edge.py record E037 --check data/evaluation/edge-research/E037.json`.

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
- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-036-taker-crowd-break](exp-036-taker-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
