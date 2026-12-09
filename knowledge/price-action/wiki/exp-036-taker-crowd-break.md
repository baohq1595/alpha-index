---
title: E036 Aggressive takers caught by a 3-day break
type: experiment
summary: 'Aggressive taker volume with price proof adds nothing over a plain 3-day break: net -0.015 / +0.018 R, edge over random entries -0.000 / +0.026 against the plain break''s +0.020 / +0.005; -0.019 R and Sharpe -0.38 with portfolio limits.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- order-flow
- taker
- trapped-traders
codability: codable
evidence: 'fails: net R 0.0064700656997674945, halves -0.015466743940221909 / 0.018054406859545916'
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
status: done
verdict: fails
family: taker_trap
trials: 23
registered: '2026-12-09'
metrics:
  n: 4245
  net_r: 0.0064700656997674945
  gross_r: 0.020891596442418166
  placebo_gross_r: 0.004146889913625542
  edge_vs_placebo: 0.016744706528792626
  cost_r: 0.014421530742650674
  ci_lo: -0.03755609008407341
  ci_hi: 0.05164462512334621
  t: 0.6380353415070676
  first_half: -0.015466743940221909
  second_half: 0.018054406859545916
  split: '2024-02-04'
  period: 2021-04-05 to 2026-12-05
  advance: false
  capped_n: 1344
  capped_net_r: -0.0188
  capped_dsr: 0.002
run: data/evaluation/edge-research/E036.json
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
context_map:
  side=long:
    n: 1937
    h1: 0.0055
    h2: -0.0141
    status: mixed
  side=short:
    n: 2308
    h1: -0.0385
    h2: 0.0414
    status: mixed
  breadth200=washed_out:
    n: 329
    h1: -0.0894
    h2: -0.117
    status: loses in both halves
  breadth200=middle:
    n: 2845
    h1: 0.0364
    h2: 0.0172
    status: wins in both halves
  breadth200=crowded:
    n: 956
    h1: -0.068
    h2: 0.0603
    status: mixed
  coin ATR percentile (180 d)=low:
    n: 2753
    h1: 0.0123
    h2: -0.0033
    status: mixed
  coin ATR percentile (180 d)=high:
    n: 1238
    h1: -0.0456
    h2: 0.0736
    status: mixed
  volatility regime (BB width percentile)=contraction:
    n: 2199
    h1: 0.0075
    h2: -0.0162
    status: mixed
  volatility regime (BB width percentile)=expansion:
    n: 1777
    h1: -0.0304
    h2: 0.0643
    status: mixed
  daily swing trend vs trade side=with:
    n: 1710
    h1: 0.0383
    h2: 0.028
    status: wins in both halves
  daily swing trend vs trade side=against:
    n: 587
    h1: -0.0598
    h2: -0.0087
    status: loses in both halves
  daily swing trend vs trade side=range:
    n: 1948
    h1: -0.0517
    h2: 0.0174
    status: mixed
  retail long/short z vs trade side=with_trapped:
    n: 106
    h1: 0.0991
    h2: 0.2649
    status: wins in both halves
  retail long/short z vs trade side=neutral:
    n: 441
    h1: 0.0088
    h2: 0.0267
    status: wins in both halves
  retail long/short z vs trade side=with_us:
    n: 131
    h1: -0.1357
    h2: -0.0243
    status: loses in both halves
  funding paid by the trapped side=yes:
    n: 1356
    h1: -0.0707
    h2: 0.0349
    status: mixed
  funding paid by the trapped side=no:
    n: 2888
    h1: 0.0106
    h2: 0.0091
    status: wins in both halves
  size band (30 d quote volume rank)=top10:
    n: 330
    h1: -0.0368
    h2: -0.0217
    status: loses in both halves
  size band (30 d quote volume rank)=rest:
    n: 3915
    h1: -0.0125
    h2: 0.0203
    status: mixed
  listing age=under_1y:
    n: 569
    h1: -0.0383
    h2: -0.0175
    status: loses in both halves
  listing age=over_1y:
    n: 3676
    h1: -0.0109
    h2: 0.0227
    status: mixed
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
Research check (`edgecheck`), 2021-04-05 to 2026-12-05, result file `data/evaluation/edge-research/E036.json`.

- Signals 4245; gross R +0.021 vs placebo +0.004: edge before costs +0.017 R.
- Costs 0.014 R; net R +0.006 (t 0.64); 95% CI -0.038 to +0.052.
- Halves (split 2024-02-04): net -0.015 / +0.018; edge vs placebo -0.000 / +0.026.
- Advance to a family backtest: **no** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves; and edge over the placebo above the plain 3-day break's in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1344, net -0.019 (halves -0.043 / +0.003), annual Sharpe -0.38, DSR 0.002 at N 23. Without limits: annual Sharpe 0.11, DSR 0.044.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E036.json`: every signal traded (no portfolio caps), 4245 trades, halves split 2024-02-04. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 21 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 1937 (769 / 1168) | -0.006 | +0.005 / -0.014 | +0.014 | -0.34 | mixed |
| side | short | 2308 (698 / 1610) | +0.017 | -0.039 / +0.041 | +0.027 | 1.67 | mixed |
| breadth200 | washed_out | 329 (160 / 169) | -0.104 | -0.089 / -0.117 | -0.092 | -4.68 | loses in both halves |
| breadth200 | middle | 2845 (819 / 2026) | +0.023 | +0.036 / +0.017 | +0.034 | 1.94 | wins in both halves |
| breadth200 | crowded | 956 (373 / 583) | +0.010 | -0.068 / +0.060 | +0.035 | 0.38 | mixed |
| breadth200 | missing | 115 (115 / 0) | -0.112 | -0.112 / — | -0.097 | -3.00 | not tested (missing data) |
| coin ATR percentile (180 d) | low | 2753 (875 / 1878) | +0.002 | +0.012 / -0.003 | +0.015 | 0.13 | mixed |
| coin ATR percentile (180 d) | high | 1238 (441 / 797) | +0.031 | -0.046 / +0.074 | +0.049 | 1.58 | mixed |
| coin ATR percentile (180 d) | missing | 254 (151 / 103) | -0.062 | -0.089 / -0.022 | -0.048 | -1.84 | not tested (missing data) |
| volatility regime (BB width percentile) | contraction | 2199 (720 / 1479) | -0.008 | +0.007 / -0.016 | +0.006 | -0.60 | mixed |
| volatility regime (BB width percentile) | expansion | 1777 (585 / 1192) | +0.033 | -0.030 / +0.064 | +0.048 | 2.07 | mixed |
| volatility regime (BB width percentile) | missing | 269 (162 / 107) | -0.048 | -0.064 / -0.023 | -0.034 | -1.43 | not tested (missing data) |
| daily swing trend vs trade side | with | 1710 (610 / 1100) | +0.032 | +0.038 / +0.028 | +0.045 | 1.94 | wins in both halves |
| daily swing trend vs trade side | against | 587 (211 / 376) | -0.027 | -0.060 / -0.009 | -0.012 | -1.09 | loses in both halves |
| daily swing trend vs trade side | range | 1948 (646 / 1302) | -0.006 | -0.052 / +0.017 | +0.010 | -0.37 | mixed |
| retail long/short z vs trade side | with_trapped | 106 (26 / 80) | +0.224 | +0.099 / +0.265 | +0.243 | 2.73 | wins in both halves |
| retail long/short z vs trade side | neutral | 441 (144 / 297) | +0.021 | +0.009 / +0.027 | +0.039 | 0.68 | wins in both halves |
| retail long/short z vs trade side | with_us | 131 (41 / 90) | -0.059 | -0.136 / -0.024 | -0.034 | -0.91 | loses in both halves |
| retail long/short z vs trade side | missing | 3567 (1256 / 2311) | +0.001 | -0.017 / +0.010 | +0.014 | 0.06 | not tested (missing data) |
| funding paid by the trapped side | yes | 1356 (470 / 886) | -0.002 | -0.071 / +0.035 | +0.005 | -0.09 | mixed |
| funding paid by the trapped side | no | 2888 (997 / 1891) | +0.010 | +0.011 / +0.009 | +0.028 | 0.80 | wins in both halves |
| funding paid by the trapped side | missing | 1 (0 / 1) | +1.979 | — / +1.979 | +2.087 | — | not tested (missing data) |
| size band (30 d quote volume rank) | top10 | 330 (181 / 149) | -0.030 | -0.037 / -0.022 | -0.011 | -0.79 | loses in both halves |
| size band (30 d quote volume rank) | rest | 3915 (1286 / 2629) | +0.010 | -0.012 / +0.020 | +0.024 | 0.91 | mixed |
| listing age | under_1y | 569 (245 / 324) | -0.026 | -0.038 / -0.017 | -0.011 | -0.87 | loses in both halves |
| listing age | over_1y | 3676 (1222 / 2454) | +0.012 | -0.011 / +0.023 | +0.026 | 1.08 | mixed |
<!-- context:end -->

## Verdict

**fails.** Aggressive taker volume with price proof adds nothing over a plain 3-day break: net -0.015 / +0.018 R, edge over random entries -0.000 / +0.026 against the plain break's +0.020 / +0.005; -0.019 R and Sharpe -0.38 with portfolio limits.

## What it teaches

- **Aggressor volume does not locate a trapped crowd, even at the stressed location.** Gross edge over random entries
  −0.000 / +0.026 R against +0.020 / +0.005 for the same 3-day break with no taker condition; net −0.015 / +0.018 R.
  The wiki's "aggressor data alone is mixed" (fg §14.3) holds with price proof too.
- Ranking of crowd measures with the same 3-day proof: retail long/short (E033, works under the risk engine, E035) > OI
  build (E027) > funding (E029, carry only) = taker volume (E036, nothing).
- **Context map (21 buckets).** Loses in both halves: the washed-out market (−0.089 / −0.117, all of it shorts), trades
  against the daily swing trend, top-10 coins, coins under a year old, retail leaning with us. Wins in both halves:
  retail leaning with the trapped side (+0.099 / +0.265, n 106) again, trades with the daily trend, the middle breadth
  band. Signals overlap E033's on 10% of top-30 cases: a different crowd, and a worse one.
- Pages updated: [order flow and urgency](order-flow-and-urgency.md), [trapped traders](trapped-traders.md),
  [crypto backtest evidence](crypto-backtest-evidence.md), [signal-builder guide](signal-builder-guide.md).

## Next

- Round 1: [E037](exp-037-taker-crowd-no-washed-shorts.md), no washed-out shorts (fails). Loop stopped: the taker measure
  does no better than a plain 3-day break before or after the filter, so no filter round can give it an edge of its own.

## Related

- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [exp-033-retail-crowd-break](exp-033-retail-crowd-break.md): where the idea came from.
- [exp-029-funding-crowd-break](exp-029-funding-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
