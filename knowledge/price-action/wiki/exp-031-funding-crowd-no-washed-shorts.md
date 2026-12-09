---
title: E031 Funding crowd break, no washed-out shorts
type: experiment
summary: 'Round 2 of E029: E030 without shorts when breadth200 < 0.05; a third test of E024''s washed-out rule on an unrelated signal.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- breadth
- round-2
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E031
rule: E030, but no new SHORT when breadth200 < 0.05 (E024's rule)
hypothesis: When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-027-oi-trap-no-washed-shorts
- exp-030-funding-crowd-with-trend
stage: research
status: planned
verdict: pending
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E031 Funding crowd break, no washed-out shorts

**When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When almost every coin is below its EMA 200 the shorts are the crowded, late side; shorting a top-funding coin's breakdown there joins them instead of fading anyone
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md), [exp-030-funding-crowd-with-trend](exp-030-funding-crowd-with-trend.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 2 of the [E029](exp-029-funding-crowd-break.md)
loop, on top of [E030](exp-030-funding-crowd-with-trend.md).

**Attribution (E030 kept, both halves).** Longs carry the signal (+0.138 / +0.081 R, t 2.79); shorts are flat
(−0.003 / +0.001, n 1,607). Among shorts, the washed-out market loses in both halves (−0.059 / −0.082 R, n 181), and the
bottom breadth quintile (< 0.1) too (−0.042 / −0.044, t −2.2).

**Root cause (market reason).** As in [E024](exp-024-washed-out-shorts.md) and [E027](exp-027-oi-trap-no-washed-shorts.md):
in a washed-out market the shorts are the crowded, late side, so a new short joins the trapped crowd. Even a coin
with top-decile funding is not the crowded side when the whole market has already sold off.

**The one change.** No new short when breadth200 < 0.05 (E024's rule and cut). Everything else as E030.

**Judging (filter check, 1 trial).** Base = E030's kept signals; kept = without washed-out shorts; dropped = those alone.
Progress = dropped net R < 0 in both halves and kept > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `funding_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_rounds.py E031`, then
  `edge.py record E031 --check data/evaluation/edge-research/E031.json`.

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
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [exp-030-funding-crowd-with-trend](exp-030-funding-crowd-with-trend.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
