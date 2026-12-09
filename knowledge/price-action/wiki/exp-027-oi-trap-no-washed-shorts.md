---
title: E027 OI-build trap, no shorts in a washed-out market
type: experiment
summary: 'Round 2 of E025: E026 without shorts when breadth200 < 0.05, the washed-out-market rule from E024 applied to the OI-build trap.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- breadth
- round-2
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E027
rule: E026, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05, E024's rule)
hypothesis: When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-026-oi-trap-build-extreme
stage: research
status: planned
verdict: pending
family: oi_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E027 OI-build trap, no shorts in a washed-out market

**When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When almost every coin is already below its EMA 200 the shorts are the crowded, late side; shorting a failed long build there joins the trapped crowd instead of fading it
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 2 of the [E025](exp-025-oi-build-trap.md) loop,
on top of [E026](exp-026-oi-trap-build-extreme.md).

**Attribution (E026, both halves).** The losing bucket with the same sign in both halves and a market story: shorts when
breadth200 is in its bottom quintile (< 0.1): −0.098 / −0.088 R, n 126, t −2.4. Longs in breadth 0.33-0.57 also lose in
both halves (−0.157 / −0.219, n 74) but have no market reason we can name: not acted on.

**Root cause (market reason).** In a washed-out market (almost no coin above its EMA 200) the crowded side is the
shorts. A long build that fails there is a small group of bottom-fishers; our short joins the much larger crowd that
is already short and paying for it, the late, trapped side ([E024](exp-024-washed-out-shorts.md),
[trapped traders](trapped-traders.md) crypto notes).

**The one change.** No new short when breadth200 < 0.05 (E024's rule and cut; no new number). Everything else as E026.

**Judging (filter check, as E024, 1 trial).** Base = E026's signals; kept = without the washed-out shorts; dropped =
those shorts alone. Progress = dropped net R < 0 in both halves and kept net R > base net R in both halves. No context
map for this round (it would add trials); the kept set gets the capped portfolio replica next to the relaxed result.

## Test

- Stage: research. Family line `oi_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e025_rounds.py E027`, then
  `edge.py record E027 --check data/evaluation/edge-research/E027.json`.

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
- [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
