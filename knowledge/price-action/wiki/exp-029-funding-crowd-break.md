---
title: E029 Funding crowd caught by a 3-day break
type: experiment
summary: 'The funding crowd caught by a 3-day break has no price edge: gross +0.008 R against +0.008 for random entries and below a plain 3-day break; its +0.020 R net is funding collected, and against-trend and washed-out signals lose in both halves.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- trapped-traders
- context-map
codability: proxy
evidence: 'fails: net R 0.020154998721873527, halves 0.02493361666276054 / 0.017689354001575595'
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
status: done
verdict: fails
family: funding_trap
trials: 21
registered: '2026-12-09'
metrics:
  n: 2847
  net_r: 0.020154998721873527
  gross_r: 0.008022379641471296
  placebo_gross_r: 0.007572987903015051
  edge_vs_placebo: 0.00044939173845624444
  cost_r: -0.01213261908040223
  ci_lo: -0.012810882265593035
  ci_hi: 0.05439264719634511
  t: 1.54202319335071
  first_half: 0.02493361666276054
  second_half: 0.017689354001575595
  split: '2024-01-04'
  period: 2021-02-02 to 2026-12-05
  advance: false
  capped_n: 1448
  capped_net_r: 0.0432
  capped_dsr: 0.619
run: data/evaluation/edge-research/E029.json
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
context_map:
  side=long:
    n: 1023
    h1: 0.1121
    h2: 0.0468
    status: wins in both halves
  side=short:
    n: 1824
    h1: -0.0253
    h2: 0.0016
    status: mixed
  breadth200=washed_out:
    n: 235
    h1: -0.0317
    h2: -0.1286
    status: loses in both halves
  breadth200=middle:
    n: 2072
    h1: 0.0492
    h2: 0.0192
    status: wins in both halves
  breadth200=crowded:
    n: 481
    h1: -0.0702
    h2: 0.039
    status: mixed
  coin ATR percentile (180 d)=low:
    n: 1650
    h1: 0.0227
    h2: 0.0191
    status: wins in both halves
  coin ATR percentile (180 d)=high:
    n: 737
    h1: 0.0074
    h2: -0.02
    status: mixed
  volatility regime (BB width percentile)=contraction:
    n: 1282
    h1: 0.0219
    h2: 0.0147
    status: wins in both halves
  volatility regime (BB width percentile)=expansion:
    n: 1094
    h1: 0.0118
    h2: -0.0011
    status: mixed
  daily swing trend vs trade side=with:
    n: 847
    h1: 0.0527
    h2: 0.0698
    status: wins in both halves
  daily swing trend vs trade side=against:
    n: 507
    h1: -0.0645
    h2: -0.0353
    status: loses in both halves
  daily swing trend vs trade side=range:
    n: 1491
    h1: 0.043
    h2: 0.0041
    status: wins in both halves
  retail long/short z vs trade side=with_trapped:
    n: 105
    h1: 0.3761
    h2: 0.0579
    status: wins in both halves
  retail long/short z vs trade side=neutral:
    n: 182
    h1: 0.0194
    h2: -0.0078
    status: mixed
  retail long/short z vs trade side=with_us:
    n: 23
    h1: -0.276
    h2: 0.1637
    status: too few
  size band (30 d quote volume rank)=top10:
    n: 267
    h1: 0.0683
    h2: 0.0964
    status: wins in both halves
  size band (30 d quote volume rank)=rest:
    n: 2563
    h1: 0.0187
    h2: 0.0108
    status: wins in both halves
  listing age=under_1y:
    n: 861
    h1: 0.04
    h2: 0.0449
    status: wins in both halves
  listing age=over_1y:
    n: 1986
    h1: 0.0193
    h2: 0.005
    status: wins in both halves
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
Research check (`edgecheck`), 2021-02-02 to 2026-12-05, result file `data/evaluation/edge-research/E029.json`.

- Signals 2847; gross R +0.008 vs placebo +0.008: edge before costs +0.000 R.
- Costs -0.012 R; net R +0.020 (t 1.54); 95% CI -0.013 to +0.054.
- Halves (split 2024-01-04): net +0.025 / +0.018; edge vs placebo +0.013 / -0.005.
- Advance to a family backtest: **no** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves; and edge over the placebo above the comparator's in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1448, net +0.043 (halves +0.032 / +0.048), annual Sharpe 0.89, DSR 0.619 at N 21. Without limits: annual Sharpe 0.48, DSR 0.222.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E029.json`: every signal traded (no portfolio caps), 2847 trades, halves split 2024-01-04. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 19 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 1023 (354 / 669) | +0.069 | +0.112 / +0.047 | +0.033 | 2.28 | wins in both halves |
| side | short | 1824 (615 / 1209) | -0.007 | -0.025 / +0.002 | -0.006 | -0.67 | mixed |
| breadth200 | washed_out | 235 (168 / 67) | -0.059 | -0.032 / -0.129 | -0.062 | -1.98 | loses in both halves |
| breadth200 | middle | 2072 (618 / 1454) | +0.028 | +0.049 / +0.019 | +0.013 | 1.81 | wins in both halves |
| breadth200 | crowded | 481 (124 / 357) | +0.011 | -0.070 / +0.039 | +0.005 | 0.34 | mixed |
| breadth200 | missing | 59 (59 / 0) | +0.132 | +0.132 / — | +0.133 | 1.13 | not tested (missing data) |
| coin ATR percentile (180 d) | low | 1650 (549 / 1101) | +0.020 | +0.023 / +0.019 | +0.016 | 1.24 | wins in both halves |
| coin ATR percentile (180 d) | high | 737 (251 / 486) | -0.011 | +0.007 / -0.020 | -0.037 | -0.38 | mixed |
| coin ATR percentile (180 d) | missing | 460 (169 / 291) | +0.069 | +0.058 / +0.075 | +0.051 | 2.08 | not tested (missing data) |
| volatility regime (BB width percentile) | contraction | 1282 (448 / 834) | +0.017 | +0.022 / +0.015 | +0.016 | 1.02 | wins in both halves |
| volatility regime (BB width percentile) | expansion | 1094 (351 / 743) | +0.003 | +0.012 / -0.001 | -0.020 | 0.13 | mixed |
| volatility regime (BB width percentile) | missing | 471 (170 / 301) | +0.068 | +0.060 / +0.072 | +0.050 | 2.08 | not tested (missing data) |
| daily swing trend vs trade side | with | 847 (264 / 583) | +0.064 | +0.053 / +0.070 | +0.044 | 2.54 | wins in both halves |
| daily swing trend vs trade side | against | 507 (182 / 325) | -0.046 | -0.064 / -0.035 | -0.050 | -1.83 | loses in both halves |
| daily swing trend vs trade side | range | 1491 (522 / 969) | +0.018 | +0.043 / +0.004 | +0.008 | 0.96 | wins in both halves |
| daily swing trend vs trade side | missing | 2 (1 / 1) | -0.238 | -0.494 / +0.019 | -0.237 | — | not tested (missing data) |
| retail long/short z vs trade side | with_trapped | 105 (38 / 67) | +0.173 | +0.376 / +0.058 | +0.172 | 2.22 | wins in both halves |
| retail long/short z vs trade side | neutral | 182 (62 / 120) | +0.001 | +0.019 / -0.008 | +0.009 | 0.03 | mixed |
| retail long/short z vs trade side | with_us | 23 (4 / 19) | +0.087 | -0.276 / +0.164 | +0.105 | 0.49 | too few |
| retail long/short z vs trade side | missing | 2537 (865 / 1672) | +0.015 | +0.011 / +0.016 | +0.000 | 1.06 | not tested (missing data) |
| size band (30 d quote volume rank) | top10 | 267 (143 / 124) | +0.081 | +0.068 / +0.096 | +0.038 | 1.94 | wins in both halves |
| size band (30 d quote volume rank) | rest | 2563 (820 / 1743) | +0.013 | +0.019 / +0.011 | +0.004 | 0.96 | wins in both halves |
| size band (30 d quote volume rank) | missing | 17 (6 / 11) | +0.088 | -0.163 / +0.225 | +0.087 | 1.01 | not tested (missing data) |
| listing age | under_1y | 861 (263 / 598) | +0.043 | +0.040 / +0.045 | +0.026 | 1.91 | wins in both halves |
| listing age | over_1y | 1986 (706 / 1280) | +0.010 | +0.019 / +0.005 | +0.000 | 0.63 | wins in both halves |
<!-- context:end -->

## Verdict

**fails.** The funding crowd caught by a 3-day break has no price edge: gross +0.008 R against +0.008 for random entries and below a plain 3-day break; its +0.020 R net is funding collected, and against-trend and washed-out signals lose in both halves.

## What it teaches

- **Funding names a crowd but, even with price proof, adds no price edge.** Gross R +0.008 against +0.008 for random
  entries, and below the same 3-day break with no funding condition (comparator edge +0.025 / +0.009 against
  +0.013 / −0.005). E027's lesson ("positioning plus a price that makes the crowd wrong") did not carry over to funding.
- **The money was carry.** Net R +0.020 came from collecting the crowd's funding (costs −0.012 R). Longs, which fade
  shorts paying negative funding, collected about 0.045 R a trade and won in both halves (+0.112 / +0.047, t 2.28).
- **Context map (19 buckets).** Wins in both halves: longs, trades with the daily swing trend (+0.053 / +0.070), retail
  leaning with the trapped side (+0.376 / +0.058, n 105), top-10 liquidity (+0.068 / +0.096), coins under a year old.
  Loses in both halves: trades against the daily swing trend (−0.064 / −0.035, n 507) and the washed-out market
  (−0.032 / −0.129). Shorts are flat. Worker frames were missing for 460 trades (coins without 1d ta_frames).
- Pages updated: [trapped traders](trapped-traders.md), [order flow and urgency](order-flow-and-urgency.md),
  [crypto adaptation](crypto-adaptation.md), [strength and weakness](strength-and-weakness.md),
  [crypto backtest evidence](crypto-backtest-evidence.md), [setup BOF](setup-bof.md), [E020](exp-020-funding-fade.md).

## Next

- Improvement loop (stopped after round 3): [E030](exp-030-funding-crowd-with-trend.md) not against the daily trend
  (promising), [E031](exp-031-funding-crowd-no-washed-shorts.md) no washed-out shorts (promising, the version to keep),
  [E032](exp-032-funding-crowd-premium.md) crowded longs must pay a premium (inconclusive, not adopted).
- Stopped because round 3 failed its own test and the next candidate (longs only) is already known to fail a drop test
  (E031's shorts made +0.013 / +0.005 R).

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [exp-020-funding-fade](exp-020-funding-fade.md): where the idea came from.
- [exp-027-oi-trap-no-washed-shorts](exp-027-oi-trap-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
