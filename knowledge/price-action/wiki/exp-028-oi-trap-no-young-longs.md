---
title: E028 OI-build trap, no longs on young coins
type: experiment
summary: 'No longs on coins listed under 730 days failed its pre-registered test: the dropped longs traded alone made +0.006 / -0.065 R, so the kept set''s rise to +0.072 R came from freed slots, not removed losers; not adopted.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- open-interest
- listing-age
- round-3
codability: codable
evidence: 'inconclusive: net R 0.07202309696096396, halves 0.10289470224591912 / 0.04490799231908963'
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
status: done
verdict: inconclusive
family: oi_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 849
  net_r: 0.07202309696096396
  gross_r: 0.08724238269372865
  placebo_gross_r: 0.005144147593846742
  edge_vs_placebo: 0.08209823509988191
  cost_r: 0.01521928573276468
  ci_lo: 0.0064841746237584135
  ci_hi: 0.15138000178726516
  t: 2.3161628564699708
  first_half: 0.10289470224591912
  second_half: 0.04490799231908963
  split: '2024-06-07'
  period: 2021-12-10 to 2026-12-04
  advance: false
  base_net_r: 0.057949960413522204
  dropped_n: 80
  dropped_net_r: -0.019579401835065992
  capped_n: 697
  capped_net_r: 0.0556
  capped_dsr: 0.455
run: data/evaluation/edge-research/E028.json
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
Research check (`edgecheck`), 2021-12-10 to 2026-12-04, result file `data/evaluation/edge-research/E028.json`.

- Filter check. Without the filter: net +0.058 (halves +0.084 / +0.034). Dropped signals traded alone: n 80, net -0.020 (t -0.28; halves +0.006 / -0.065). The lines below are the kept signals.
- Signals 849; gross R +0.087 vs placebo +0.005: edge before costs +0.082 R.
- Costs 0.015 R; net R +0.072 (t 2.32); 95% CI +0.006 to +0.151.
- Halves (split 2024-06-07): net +0.103 / +0.045; edge vs placebo +0.128 / +0.043.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 697, net +0.056 (halves +0.071 / +0.043), annual Sharpe 0.77, DSR 0.455 at N 29. Without limits: annual Sharpe 0.94, DSR 0.614.
<!-- results:end -->

## Verdict

**inconclusive.** No longs on coins listed under 730 days failed its pre-registered test: the dropped longs traded alone made +0.006 / -0.065 R, so the kept set's rise to +0.072 R came from freed slots, not removed losers; not adopted.

## What it teaches

- **A losing bucket in attribution is not a filter until it loses alone.** Young-coin longs lost −0.107 / −0.116 R
  inside E027's sequence, but traded on their own they made +0.006 / −0.065 R. The kept set improved (+0.072 R, t 2.32)
  only because removing them freed slots for other trades. The pre-registered drop test caught it.
- The supply-overhang story for young tokens stays a hypothesis: shorts on young coins earned +0.150 / +0.097 R in
  E027, longs did not hold up alone.
- Pages updated: [crypto adaptation](crypto-adaptation.md).

## Next

- Not adopted. A listing-age test needs a cut fixed before looking (E025's 365 days had too few trades) and more young
  coins than today's top 30.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
