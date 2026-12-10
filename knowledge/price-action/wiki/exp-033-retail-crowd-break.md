---
title: E033 Retail crowd caught by a 3-day break
type: experiment
summary: Fading the retail crowd only after a close beyond the prior 3 days' extreme made +0.077 R (t 3.5), +0.098 / +0.061 in both halves, beat a plain 3-day break and the paper family's own entries (longs +0.155 / +0.073 vs +0.099 / +0.059); +0.105 R, Sharpe 1.57, DSR 0.95 at N 26 with portfolio limits; in-sample.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- trapped-traders
codability: codable
evidence: 'promising: net R 0.07730233852760673, halves 0.09785629147906767 / 0.060688109218796554'
sources:
- exp
updated: '2026-12-09'
id: E033
rule: Long when a coin's all-account long/short z was <= -1 at the previous close and it closes above the highest high of the prior 3 days; short on the mirror (z >= +1, close below the prior 3 days' lowest low); 3 ATR(20) stop, exit at the 7th daily close
hypothesis: Retail accounts that are unusually short (long) opened those positions in the last few days' range; a close beyond that range's extreme puts all of them under water, and their buy-backs (sell-outs) push price our way. retail_ls enters before any proof; waiting for it should skip the squeezes that never start
idea_from:
- trapped-traders
- exp-003-retail-contrarian
- exp-026-oi-trap-build-extreme
- wholesale-vs-retail-entries
- strength-and-weakness
stage: research
status: done
verdict: promising
family: retail_ls
trials: 22
registered: '2026-12-09'
metrics:
  n: 1434
  net_r: 0.07730233852760673
  gross_r: 0.09191614799815162
  placebo_gross_r: 0.011883776748377803
  edge_vs_placebo: 0.08003237124977382
  cost_r: 0.014613809470544881
  ci_lo: 0.023746203697019186
  ci_hi: 0.13373086100749504
  t: 3.525594440539553
  first_half: 0.09785629147906767
  second_half: 0.060688109218796554
  split: '2024-08-12'
  period: 2022-04-21 to 2026-12-04
  advance: true
  capped_n: 865
  capped_net_r: 0.1046
  capped_dsr: 0.949
run: data/evaluation/edge-research/E033.json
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
- name: funding paid by the trapped side
  col: funding_trapped
  values:
  - 'yes'
  - 'no'
- name: OI build over 3 days (>= +5%)
  col: oi_chg3
  cuts:
  - 0.04879
  labels:
  - no_build
  - build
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
    n: 721
    h1: 0.1551
    h2: 0.0735
    status: wins in both halves
  side=short:
    n: 713
    h1: 0.0439
    h2: 0.047
    status: wins in both halves
  breadth200=washed_out:
    n: 125
    h1: -0.022
    h2: -0.2603
    status: loses in both halves
  breadth200=middle:
    n: 1000
    h1: 0.0882
    h2: 0.0703
    status: wins in both halves
  breadth200=crowded:
    n: 309
    h1: 0.2307
    h2: 0.0593
    status: wins in both halves
  coin ATR percentile (180 d)=low:
    n: 839
    h1: 0.1161
    h2: 0.058
    status: wins in both halves
  coin ATR percentile (180 d)=high:
    n: 562
    h1: 0.0751
    h2: 0.0705
    status: wins in both halves
  volatility regime (BB width percentile)=contraction:
    n: 765
    h1: 0.0605
    h2: 0.0686
    status: wins in both halves
  volatility regime (BB width percentile)=expansion:
    n: 635
    h1: 0.1464
    h2: 0.0552
    status: wins in both halves
  daily swing trend vs trade side=with:
    n: 412
    h1: 0.0446
    h2: 0.1121
    status: wins in both halves
  daily swing trend vs trade side=against:
    n: 241
    h1: 0.1247
    h2: 0.034
    status: wins in both halves
  daily swing trend vs trade side=range:
    n: 781
    h1: 0.1223
    h2: 0.0455
    status: wins in both halves
  funding paid by the trapped side=yes:
    n: 340
    h1: 0.1009
    h2: 0.0486
    status: wins in both halves
  funding paid by the trapped side=no:
    n: 1060
    h1: 0.0968
    h2: 0.0627
    status: wins in both halves
  OI build over 3 days (>= +5%)=no_build:
    n: 920
    h1: 0.1115
    h2: 0.0163
    status: wins in both halves
  OI build over 3 days (>= +5%)=build:
    n: 514
    h1: 0.077
    h2: 0.1517
    status: wins in both halves
  size band (30 d quote volume rank)=top10:
    n: 504
    h1: 0.0922
    h2: 0.0547
    status: wins in both halves
  size band (30 d quote volume rank)=rest:
    n: 930
    h1: 0.1006
    h2: 0.0643
    status: wins in both halves
  listing age=under_1y:
    n: 59
    h1: 0.5921
    h2: -0.1136
    status: mixed
  listing age=over_1y:
    n: 1375
    h1: 0.0795
    h2: 0.069
    status: wins in both halves
---

# E033 Retail crowd caught by a 3-day break

**Retail accounts that are unusually short (long) opened those positions in the last few days' range; a close beyond that range's extreme puts all of them under water, and their buy-backs (sell-outs) push price our way. retail_ls enters before any proof; waiting for it should skip the squeezes that never start**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Retail accounts that are unusually short (long) opened those positions in the last few days' range; a close beyond that range's extreme puts all of them under water, and their buy-backs (sell-outs) push price our way. retail_ls enters before any proof; waiting for it should skip the squeezes that never start
- Idea from: [trapped-traders](trapped-traders.md), [exp-003-retail-contrarian](exp-003-retail-contrarian.md), [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md), [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md), [strength-and-weakness](strength-and-weakness.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result was seen. Only signal counts were looked at (1,331 long and 1,236 short candidate
signals on 30 coins, every year 2022-26; 7,978 coin-days with z <= -1, the paper family's trigger).

**Why this one.** The paper family retail_ls@1.0.0 ([E003](exp-003-retail-contrarian.md)) buys as soon as retail is
unusually short, with no price proof; its edge faded to about zero in 2025-26. E026 showed a measured crowd is wrong only
once price goes beyond the extreme of their entries, and "retail with the trapped side" won in both halves in the E025 and
E029 maps. The named change to E003 is the price proof (and the mirror short side, which E003 never had).

**Signal (daily bars, decided at the 00:00 UTC close q).**
- Crowd at the previous close q−1: gls_z = the coin's all-account long/short ratio (daily mean of the 5-min ratio) as a
  z-score against its own 90 days, from `oi_daily.parquet` (fg script 18). Retail short: z <= −1; retail long: z >= +1.
  The 1 SD cut is retail_ls's (no new number).
- Price proof at q: long when close_q > the highest high of bars q−3 .. q−1; short when close_q < their lowest low.
  3 bars as E025/E029 (no new number).

**Trade.** Entry at the next open at market, 3 ATR(20) stop, exit at the 7th daily close, one position per coin, runner
costs and funding: the retail_ls@1.0.0 template, so the only difference from the paper family is the entry.

**Universe, data, period.** The 30 top-mcap coins of `oi_daily.parquet` (the Binance metrics archive; z exists from
2022-04) with daily candles and ATR(20) in `data/research/market.db`; signals 2022-04 to 2026-12-04; halves split at the
midpoint of the signal times, the same split for every comparator.

**Comparators.**
- Plain 3-day break on the same coins and days (z known, no z condition; 5 placebo repeats): 1 trial. The hypothesis
  predicts gross edge over the placebo above it in both halves; if not, this is a breakout, not a retail trap.
- The paper family's own entries (z <= −1 at the close, long next open), same engine and exit: a replica of E003, already
  counted, 0 trials.

**Judging.** edgecheck advance rule plus the plain-break test, with the capped replica (K 4 per side, 6 entries a day,
median of 20 orders) and DSR at this line's N. **Desk test, fixed here:** the trap's longs replace retail_ls only if their
net R per trade beats the replica's in both halves and their capped annual Sharpe beats the replica's capped Sharpe.
The overlap (trap longs that start while the replica already holds the coin) is reported. Shorts are new trades and are
judged by the map.

**Context map, fixed here** (20 buckets, each a trial; trials = rule + plain-break comparator + 20 = 22). E029's
definitions, with the retail bucket replaced (it is the trigger here) by: funding paid by the trapped side (E025: long
when funding pct <= 1/3, short when > 2/3) yes / no; OI change over 3 days >= +5% (E025's build) / below. Side;
breadth200 < 0.05 / 0.05-0.60 / >= 0.60; worker atrPctile180 < 50 / >= 50; worker bbWidthPctile < 50 / >= 50; daily swing
trend with / against / range; size band top 10 by 30-day quote volume (perp_core cross-section) vs the rest; listing age
under / over 365 days. BTC regime: not tested, data missing. n >= 50 and the same sign in both halves to count.

**Principles check.** Agrees: [trapped traders](trapped-traders.md) (a measured crowd, wrong beyond the extreme of their
entries, decide after the proof); [wholesale vs retail entries](wholesale-vs-retail-entries.md) (retail sells weakness
late and buys it back higher); [strength and weakness](strength-and-weakness.md) (a close beyond the 3-day extreme is
strength against the crowd); [crypto adaptation](crypto-adaptation.md) (1d for costs). Conflicts:
[market structure](market-structure.md) asks for a swing level, the level here is the crowd's recent entry range (as E027
and E029); E029 found a 3-day break alone carries a small edge, which is why the plain-break comparator is required.

## Test

- Stage: research. Family line `retail_ls`. Trials added: 22.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e033_retail_trap.py`, then
  `edge.py record E033 --check data/evaluation/edge-research/E033.json` and
  `edge.py context E033 --check data/evaluation/edge-research/E033.json --features data/evaluation/edge-research/E033_features.parquet`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2022-04-21 to 2026-12-04, result file `data/evaluation/edge-research/E033.json`.

- Signals 1434; gross R +0.092 vs placebo +0.012: edge before costs +0.080 R.
- Costs 0.015 R; net R +0.077 (t 3.53); 95% CI +0.024 to +0.134.
- Halves (split 2024-08-12): net +0.098 / +0.061; edge vs placebo +0.105 / +0.060.
- Advance to a family backtest: **yes** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves; and edge over the placebo above the plain 3-day break's in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 865, net +0.105 (halves +0.129 / +0.081), annual Sharpe 1.57, DSR 0.949 at N 26. Without limits: annual Sharpe 1.15, DSR 0.709.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E033.json`: every signal traded (no portfolio caps), 1434 trades, halves split 2024-08-12. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 20 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 721 (311 / 410) | +0.109 | +0.155 / +0.073 | +0.127 | 2.78 | wins in both halves |
| side | short | 713 (330 / 383) | +0.046 | +0.044 / +0.047 | +0.056 | 2.35 | wins in both halves |
| breadth200 | washed_out | 125 (108 / 17) | -0.054 | -0.022 / -0.260 | -0.046 | -1.35 | loses in both halves |
| breadth200 | middle | 1000 (406 / 594) | +0.078 | +0.088 / +0.070 | +0.094 | 3.18 | wins in both halves |
| breadth200 | crowded | 309 (127 / 182) | +0.130 | +0.231 / +0.059 | +0.142 | 2.09 | wins in both halves |
| coin ATR percentile (180 d) | low | 839 (395 / 444) | +0.085 | +0.116 / +0.058 | +0.101 | 3.34 | wins in both halves |
| coin ATR percentile (180 d) | high | 562 (238 / 324) | +0.072 | +0.075 / +0.070 | +0.085 | 1.79 | wins in both halves |
| coin ATR percentile (180 d) | missing | 33 (8 / 25) | -0.044 | -0.124 / -0.019 | -0.031 | -0.44 | not tested (missing data) |
| volatility regime (BB width percentile) | contraction | 765 (337 / 428) | +0.065 | +0.060 / +0.069 | +0.080 | 2.99 | wins in both halves |
| volatility regime (BB width percentile) | expansion | 635 (296 / 339) | +0.098 | +0.146 / +0.055 | +0.112 | 2.34 | wins in both halves |
| volatility regime (BB width percentile) | missing | 34 (8 / 26) | -0.028 | -0.124 / +0.002 | -0.015 | -0.28 | not tested (missing data) |
| daily swing trend vs trade side | with | 412 (204 / 208) | +0.079 | +0.045 / +0.112 | +0.093 | 2.12 | wins in both halves |
| daily swing trend vs trade side | against | 241 (82 / 159) | +0.065 | +0.125 / +0.034 | +0.077 | 1.43 | wins in both halves |
| daily swing trend vs trade side | range | 781 (355 / 426) | +0.080 | +0.122 / +0.046 | +0.096 | 2.49 | wins in both halves |
| funding paid by the trapped side | yes | 340 (166 / 174) | +0.074 | +0.101 / +0.049 | +0.085 | 1.67 | wins in both halves |
| funding paid by the trapped side | no | 1060 (475 / 585) | +0.078 | +0.097 / +0.063 | +0.094 | 3.01 | wins in both halves |
| funding paid by the trapped side | missing | 34 (0 / 34) | +0.088 | — / +0.088 | +0.106 | 0.94 | not tested (missing data) |
| OI build over 3 days (>= +5%) | no_build | 920 (387 / 533) | +0.056 | +0.112 / +0.016 | +0.070 | 2.53 | wins in both halves |
| OI build over 3 days (>= +5%) | build | 514 (254 / 260) | +0.115 | +0.077 / +0.152 | +0.131 | 2.48 | wins in both halves |
| size band (30 d quote volume rank) | top10 | 504 (208 / 296) | +0.070 | +0.092 / +0.055 | +0.084 | 2.22 | wins in both halves |
| size band (30 d quote volume rank) | rest | 930 (433 / 497) | +0.081 | +0.101 / +0.064 | +0.096 | 2.78 | wins in both halves |
| listing age | under_1y | 59 (23 / 36) | +0.162 | +0.592 / -0.114 | +0.177 | 0.70 | mixed |
| listing age | over_1y | 1375 (618 / 757) | +0.074 | +0.079 / +0.069 | +0.088 | 3.56 | wins in both halves |
<!-- context:end -->

## Verdict

**promising.** Fading the retail crowd only after a close beyond the prior 3 days' extreme made +0.077 R (t 3.5), +0.098 / +0.061 in both halves, beat a plain 3-day break and the paper family's own entries (longs +0.155 / +0.073 vs +0.099 / +0.059); +0.105 R, Sharpe 1.57, DSR 0.95 at N 26 with portfolio limits; in-sample.

## What it teaches

- **The price proof is what the retail measure was missing.** Waiting for a close beyond the prior 3 days' extreme made
  +0.077 R a trade (t 3.5, CI +0.024 to +0.134), +0.098 / +0.061 in both halves, with gross edge over the placebo
  +0.105 / +0.060. A plain 3-day break on the same coins had +0.055 / −0.002, so the crowd carries the edge.
- **Desk test passed (pre-registered).** The trap's longs beat the paper family's own entries per trade in both halves
  (+0.155 / +0.073 against +0.099 / +0.059) and with portfolio limits (Sharpe 1.25 against 0.97). 99% of them start
  while retail_ls already holds the coin, so they would replace its entries, not add to them.
- **Shorts work with proof** (+0.044 / +0.047, 70% of coins positive), where the retail-long quintile alone was
  inconsistent (fg §14.3). They carried 2025-26 (+0.082, +0.195 R) when the longs faded (−0.027, +0.041).
- **Context map (20 buckets): it wins nearly everywhere** (18 buckets in both halves). Loses in both halves: the
  washed-out market (−0.022 / −0.260, n 125). Listing age under a year is mixed (n 59). BTC regime not tested (data).
- **Concentration:** longs are positive on 56% of coins and three (BCH, 1000PEPE, ADA) made half the long R.
- Pages updated: [trapped traders](trapped-traders.md), [order flow and urgency](order-flow-and-urgency.md),
  [wholesale vs retail entries](wholesale-vs-retail-entries.md), [strength and weakness](strength-and-weakness.md),
  [crypto backtest evidence](crypto-backtest-evidence.md), [E003](exp-003-retail-contrarian.md).

## Next

- Round 1: [E034](exp-034-retail-crowd-quiet-shorts.md) no shorts on high-volatility coins (inconclusive, not adopted).
  Loop stopped: no progress in the second half and none on the capped number; the remaining losing buckets are small.
- E033 as registered is the version to keep. To judge it under the real risk engine it needs a family version
  (retail_ls with the 3-day break and the short side) and a runner backtest on the snapshot; E003's runner number was
  0.03 R below this kind of research replica, so expect less. Then its correlation with trend@1.1.0, then forward data.
- Done: [E035](exp-035-retail-ls-1-1-runner.md) built it as retail_ls@1.1.0 (research status) and ran it under the risk
  engine: +0.081 R a trade, Sharpe 1.13, CI above zero; it beat retail_ls@1.0.0 on the same snapshot.
- Used as a gate on trend's breakouts ([E040](exp-040-trend-no-retail-crowd.md)): inconclusive, too few. Retail was
  crowded with only 8% of trend@1.2.0's breakouts on the top-30 coins and against 46%.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-003-retail-contrarian](exp-003-retail-contrarian.md): where the idea came from.
- [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md): where the idea came from.
- [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
