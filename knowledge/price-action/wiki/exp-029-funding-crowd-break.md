---
title: E029 Funding crowd caught by a 3-day break
type: experiment
summary: 'Registered 2026-12-09: the side paying the most funding is trapped once price closes beyond the last 3 days'' extreme against it; tests E027''s lesson that positioning needs price proof, on funding, which failed alone (E020).'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- trapped-traders
- context-map
codability: proxy
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E029
rule: Short when a coin's 3-day funding was in the market's top decile (and positive) at the previous close and it closes below the lowest low of the prior 3 days; long on the mirror (bottom decile, negative funding, close above the prior 3 days' highest high); 3 ATR(20) stop, exit at the 7th daily close
hypothesis: Traders paying the most funding are the market's most crowded, leveraged side; once price closes beyond the extreme of the last 3 days every position they opened in that window is losing while still paying carry, and their stop-outs and liquidations push price our way
idea_from:
- trapped-traders
- order-flow-and-urgency
- strength-and-weakness
- crypto-adaptation
- crypto-backtest-evidence
- exp-020-funding-fade
- exp-027-oi-trap-no-washed-shorts
stage: research
status: planned
verdict: pending
family: funding_trap
trials: 21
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

# E029 Funding crowd caught by a 3-day break

**Traders paying the most funding are the market's most crowded, leveraged side; once price closes beyond the extreme of the last 3 days every position they opened in that window is losing while still paying carry, and their stop-outs and liquidations push price our way**

## Hypothesis

- **Who is trapped.** The coins whose 3-day funding is in the market's top decile (positive) have the most crowded,
  leveraged longs; the bottom decile (negative) the most crowded shorts. They pay carry every 8 hours to hold.
- **Where they are wrong.** A daily close beyond the extreme of the prior 3 days, against them: every position opened
  in that window is losing ([trapped traders](trapped-traders.md): beyond the extreme of their entries, the part that
  carried E026/E027).
- **Why their exit moves price.** Losing and paying carry, they are the side that must exit; on perps the exchange
  liquidates the most leveraged for them ([order flow and urgency](order-flow-and-urgency.md): forced flow).
- **What is new against the rulebook.** E020 faded funding deciles with no price condition and found nothing
  (−0.002 R). E021: breakouts by top-third-funding longs earn about zero. E027's lesson is that positioning works as a
  trigger only with a price that makes the crowd wrong; this tests that lesson on funding, over ~160 coins instead of 30.
- Metric it should move: net R per trade after costs, gross R over the placebo, and gross R above the comparator.

## Pre-registered rule

Frozen on 2026-12-09, before any result was seen. Only signal counts were looked at (1,568 long and 2,813 short
candidate signals on 162 coins, every year 2021-26).

**Signal (daily bars, decided at the 00:00 UTC close q).**
- Crowd at the previous close q−1, from `funding_features.parquet` (fg script 16): f3d = funding settled in the 72 h to
  the close; pct = its percentile across the perp_core coins that day (days with >= 10 coins). Crowded longs: pct >= 0.9
  and f3d > 0; crowded shorts: pct <= 0.1 and f3d < 0. Decile and sign from E020 (no new number).
- Price proof at q: short when close_q < the lowest low of bars q−3 .. q−1; long when close_q > their highest high.
  3 bars as E025/E026 (no new number).
- Measured at q−1 so the crowd existed before the break; funding is settled and known at that close (no lag issue).

**Trade.** As E025 (all **our choice**, reused): entry at the next open at market, 3 ATR(20) stop, exit at the 7th daily
close, one position per coin, runner costs and funding. Deviations from [entry methods](entry-methods.md),
[stop placement](stop-placement.md) and [targets](targets.md) as noted on E025.

**Universe, data, period.** Every coin in `funding_features.parquet` (164 perp_core members over time) with daily and 1h
candles and ATR(20) in the snapshot `data/research/market.db`; signals 2021-02 to 2026-12-04; halves split at the
midpoint of the signal times.

**Comparator (1 trial).** The same price proof on every coin and day with no funding condition (5 placebo repeats, for
run time). The hypothesis predicts gross edge over the placebo above the comparator's in both halves; if not, the crowd
adds nothing and the signal is a 3-day breakout.

**Judging.** edgecheck advance rule (n >= 100, net R > 0 and edge over the placebo > 0 in both halves), plus the
comparator test; next to it the capped portfolio replica (K 4 per side, 6 entries a day, median of 20 orders) with DSR
at this line's N.

**Context map, fixed here** (19 buckets, each a trial; trials = rule + comparator + 19 = 21). Same definitions and cuts
as [E025](exp-025-oi-build-trap.md), minus the funding bucket (it is the trigger here): side; breadth200 < 0.05 /
0.05-0.60 / >= 0.60; worker atrPctile180 < 50 / >= 50; worker bbWidthPctile < 50 / >= 50; daily swing trend with / against /
range; retail long/short z with the trapped side / neutral / with us (top-30 coins only, others missing); size band top 10
by 30-day quote volume vs the rest; listing age under / over 365 days (first `listed` event in market.db `listings`).
BTC regime: not tested, data missing. n >= 50 and the same sign in both halves to count.

**Principles check.** Agrees: [trapped traders](trapped-traders.md) (crowd, the extreme of their entries, decide after the
proof); [order flow and urgency](order-flow-and-urgency.md) (forced exits; funding alone failed, so the price proof is the
named change); [strength and weakness](strength-and-weakness.md) (a close beyond the 3-day extreme is strength against
the crowd); [crypto adaptation](crypto-adaptation.md) (funding as carry pressure, 1d for costs). Conflicts:
[market structure](market-structure.md) asks for a swing level; the level here is the crowd's recent entry range, as in
E027.

## Test

- Stage: research. Family line `funding_trap`. Trials added: 21.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_funding_crowd.py`, then
  `edge.py record E029 --check data/evaluation/edge-research/E029.json` and
  `edge.py context E029 --check data/evaluation/edge-research/E029.json --features data/evaluation/edge-research/E029_features.parquet`.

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
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [exp-020-funding-fade](exp-020-funding-fade.md): where the idea came from.
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
