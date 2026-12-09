---
title: E028 OI-build trap, no longs on young coins
type: experiment
summary: 'Round 3 of E025: E027 without longs on coins listed under 730 days, where token supply overhang makes the short build informed rather than trapped.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- listing-age
- round-3
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E028
rule: E027, but no new LONG on a coin listed on Binance USD-M perps less than 730 days before the signal
hypothesis: Young tokens carry a supply overhang (unlock cliffs, vesting, airdrop and VC selling); a short build there is informed selling with the supply, not a crowd error, so fading it long fights the drift
idea_from:
- trapped-traders
- crypto-adaptation
- exp-027-oi-trap-no-washed-shorts
stage: research
status: planned
verdict: pending
family: oi_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E028 OI-build trap, no longs on young coins

**Young tokens carry a supply overhang (unlock cliffs, vesting, airdrop and VC selling); a short build there is informed selling with the supply, not a crowd error, so fading it long fights the drift**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Young tokens carry a supply overhang (unlock cliffs, vesting, airdrop and VC selling); a short build there is informed selling with the supply, not a crowd error, so fading it long fights the drift
- Idea from: [trapped-traders](trapped-traders.md), [crypto-adaptation](crypto-adaptation.md), [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 3 of the [E025](exp-025-oi-build-trap.md) loop,
on top of [E027](exp-027-oi-trap-no-washed-shorts.md).

**Attribution (E027 kept trades, both halves).** Shorts are steady (+0.063 / +0.074 R, t 3.2). Longs are not
(+0.106 / −0.018). The longs' losing bucket with the same sign in both halves and the largest loss is the youngest
listing-age quintile (25-752 days): −0.107 / −0.116 R, n 84. Shorts on the same young coins earn +0.150 / +0.097.

**Root cause (market reason).** Young tokens have a supply overhang: unlock cliffs (often at month 12) and vesting,
airdrop and early-investor selling. A short build on such a coin is often informed selling that follows the supply, not a
crowd leaning the wrong way, so a long that fades it fights a drift instead of a trapped crowd. The same drift explains
why our shorts on young coins work. The book has no listing-age idea; this is a crypto adaptation
([crypto adaptation](crypto-adaptation.md)).

**The one change.** No new long when the coin's Binance USD-M perp onboard date is less than 730 days before the signal.
**730 days is our choice and was picked after seeing the attribution** (the quintile edge was 752 days); the vesting
story suggests 1-3 years. A free parameter found in-sample: at best promising. Everything else as E027.

**Judging (filter check, 1 trial).** Base = E027's kept signals; kept = without young-coin longs; dropped = those longs.
Progress = dropped net R < 0 in both halves and kept net R > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `oi_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e025_rounds.py E028`, then
  `edge.py record E028 --check data/evaluation/edge-research/E028.json`.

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
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
