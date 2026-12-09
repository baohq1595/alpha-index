---
title: E036 Aggressive takers caught by a 3-day break
type: experiment
summary: 'The E033 template on a fourth crowd measure: aggressive taker buying (selling) over 3 days, faded only after a close beyond those days'' far extreme.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- order-flow
- taker
- trapped-traders
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E036
rule: Short when a coin's 3-day taker-buy share of volume was >= 1 SD above its 90-day norm at the previous close and it closes below the lowest low of those 3 days; long on the mirror (share >= 1 SD below, close above their highest high); 3 ATR(20) stop, exit at the 7th daily close
hypothesis: Traders who crossed the spread to buy (sell) unusually hard over 3 days are short-horizon, often leveraged, with stops close by; a close beyond the far side of those 3 days puts every one of them under water and their exits push price our way. Urgency without follow-through is the trap
idea_from:
- order-flow-and-urgency
- trapped-traders
- strength-and-weakness
- exp-033-retail-crowd-break
- exp-029-funding-crowd-break
stage: research
status: planned
verdict: pending
family: taker_trap
trials: 23
registered: '2026-12-09'
metrics: {}
run: ''
contexts:
- name: side
  col: side
  values:
  - long
  - short
- name: breadth200
  col: breadth200
  cuts:
  - 0.05
  - 0.6
  labels:
  - washed_out
  - middle
  - crowded
- name: coin ATR percentile (180 d)
  col: atr_pctile
  cuts:
  - 50
  labels:
  - low
  - high
- name: volatility regime (BB width percentile)
  col: bbw_pctile
  cuts:
  - 50
  labels:
  - contraction
  - expansion
- name: daily swing trend vs trade side
  col: trend_rel
  values:
  - with
  - against
  - range
- name: retail long/short z vs trade side
  col: retail_rel
  values:
  - with_trapped
  - neutral
  - with_us
- name: funding paid by the trapped side
  col: funding_trapped
  values:
  - 'yes'
  - 'no'
- name: size band (30 d quote volume rank)
  col: size_band
  values:
  - top10
  - rest
- name: listing age
  col: age_days
  cuts:
  - 365
  labels:
  - under_1y
  - over_1y
---

# E036 Aggressive takers caught by a 3-day break

**Traders who crossed the spread to buy (sell) unusually hard over 3 days are short-horizon, often leveraged, with stops close by; a close beyond the far side of those 3 days puts every one of them under water and their exits push price our way. Urgency without follow-through is the trap**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Traders who crossed the spread to buy (sell) unusually hard over 3 days are short-horizon, often leveraged, with stops close by; a close beyond the far side of those 3 days puts every one of them under water and their exits push price our way. Urgency without follow-through is the trap
- Idea from: [order-flow-and-urgency](order-flow-and-urgency.md), [trapped-traders](trapped-traders.md), [strength-and-weakness](strength-and-weakness.md), [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md), [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result was seen. Only signal counts were looked at (2,511 long and 2,887 short
candidate signals on 160 coins, every year 2021-26; 64,238 coin-days with the share beyond 1 SD).

**Why this one.** Three crowd measures have now been tested with the same price proof: retail long/short worked best
(E033, and under the risk engine E035), OI builds next (E027), funding added no price edge (E029). The wiki's
[order flow and urgency](order-flow-and-urgency.md) names aggressor volume as an urgency proxy and says to tie it to a
place where a group is under stress; alone it gave mixed results (fg §14.3). This tests it at that place.

**Signal (daily bars, decided at the 00:00 UTC close q).**
- Crowd at the previous close q−1: s3 = taker-buy quote volume / quote volume over bars q−3 .. q−1 (stored 1d candles);
  z = s3 against its own 90 values ending q−1 (rolling mean and sample SD). Aggressive buyers: z >= +1; aggressive
  sellers: z <= −1. 90 days and 1 SD as retail_ls (no new number); the 3 bars are the price window below.
- Price proof at q: short when close_q < the lowest low of bars q−3 .. q−1 (the aggressive buyers' entry window);
  long when close_q > their highest high. 3 bars as E025/E029/E033 (no new number).
- The coin must be a perp_core member at q−1 (a row in fg `funding_features.parquet`, as E029).

**Trade.** E033's template: entry at the next open at market, 3 ATR(20) stop, exit at the 7th daily close, one position
per coin, runner costs and funding.

**Universe, data, period.** perp_core members over time (160 coins with candles and ATR in `data/research/market.db`);
signals 2021-04 to 2026-12-04; halves split at the midpoint of the signal times.

**Comparators.**
- Plain 3-day break on the same coin-days (z known, no z condition; 5 placebo repeats): 1 trial. Prediction: gross edge
  over the placebo above it in both halves; if not, aggressor volume adds nothing at this location either.
- Overlap with E033's signals on the top-30 coins (same coin, side and day): reported, 0 trials. If the two are one
  signal, this adds nothing to retail_ls@1.1.0.

**Judging.** edgecheck advance rule plus the plain-break test; the capped replica (K 4 per side, 6 entries a day, median
of 20 orders) with DSR at this line's N.

**Context map, fixed here** (21 buckets, each a trial; trials = rule + comparator + 21 = 23; new line `taker_trap`).
E029's definitions: side; breadth200 < 0.05 / 0.05-0.60 / >= 0.60; worker atrPctile180 < 50 / >= 50; worker
bbWidthPctile < 50 / >= 50; daily swing trend with / against / range; retail long/short z with the trapped side /
neutral / with us (top-30 coins only); funding paid by the trapped side yes / no (E025); size band top 10 by 30-day quote
volume vs the rest; listing age under / over 365 days. BTC regime: not tested, data missing. n >= 50 and the same sign
in both halves to count.

**Principles check.** Agrees: [order flow and urgency](order-flow-and-urgency.md) (aggressor volume as urgency, relative
to the coin's own history, tied to a stressed location; act the bar after); [trapped traders](trapped-traders.md) (wrong
beyond the extreme of their entries); [strength and weakness](strength-and-weakness.md) (urgency that fails to continue
is weakness, the book's failure to continue); [crypto adaptation](crypto-adaptation.md) (1d for costs). Conflicts: the
same page records aggressor data alone as mixed, and E029 showed a crowd measure can add nothing over a plain break,
which is why the comparator decides; [market structure](market-structure.md) asks for a swing level, the level here is
the crowd's 3-day entry range, as E027-E033.

## Test

- Stage: research. Family line `taker_trap`. Trials added: 23.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e036_taker_trap.py`, then
  `edge.py record E036 --check data/evaluation/edge-research/E036.json` and
  `edge.py context E036 --check data/evaluation/edge-research/E036.json --features data/evaluation/edge-research/E036_features.parquet`.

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

- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
