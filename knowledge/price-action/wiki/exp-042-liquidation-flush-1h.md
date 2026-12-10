---
title: E042 Liquidation flush fade on 1h
type: experiment
summary: Forced-flow fades had an edge over random entries only in the first half (+0.143 R, then -0.041); after 0.09 R of costs net R was +0.038 / -0.126, the limit-order bound also lost in the second half (-0.044), and no side or breadth context held in both halves
chapter: ''
pages: n/a
tags:
- experiment
- intraday
- 1h
- liquidation
- open-interest
codability: codable
evidence: 'fails: net R -0.03799895175102676, halves 0.0383553882026076 / -0.12587847509388891'
sources:
- exp
updated: '2026-12-10'
id: E042
rule: '1h, 28 top-30 coins: long at the next open when a 1h close is at least 2 ATR(14) below the previous close and the hour''s open-interest change is at least 3 SD below its last 720 hours; short on the mirror (2 ATR up, OI down); 2 ATR stop, exit at the 24th close'
hypothesis: A large hourly move while open interest falls is forced closing (liquidations and stop-outs), price-insensitive flow; once the forced side is flushed nobody is left to push, and price snaps back toward where they were forced out
idea_from:
- trapped-traders
- strength-and-weakness
- order-flow-and-urgency
- other-markets-and-timeframes
stage: research
status: done
verdict: fails
family: intraday
trials: 6
registered: '2026-12-10'
metrics:
  n: 1368
  net_r: -0.03799895175102676
  gross_r: 0.05208476232106199
  placebo_gross_r: -0.0023797084334789835
  edge_vs_placebo: 0.05446447075454097
  cost_r: 0.09008371407208872
  ci_lo: -0.13949064699999553
  ci_hi: 0.06835269888635802
  t: -1.2036743952940088
  first_half: 0.0383553882026076
  second_half: -0.12587847509388891
  split: '2024-06-16'
  period: 2021-12-28 to 2026-12-04
  advance: false
  capped_n: 1051
  capped_net_r: -0.058
  capped_dsr: 0.007
run: data/evaluation/edge-research/E042.json
contexts:
- name: side
  col: side
  values:
  - long
  - short
- name: breadth200 (previous day)
  col: breadth200
  cuts:
  - 0.05
  - 0.6
  labels:
  - washed_out
  - middle
  - crowded
context_map:
  side=long:
    n: 1088
    h1: 0.0238
    h2: -0.0788
    status: mixed
  side=short:
    n: 280
    h1: 0.1081
    h2: -0.2734
    status: mixed
  breadth200 (previous day)=washed_out:
    n: 76
    h1: -0.1805
    h2: 0.1588
    status: mixed
  breadth200 (previous day)=middle:
    n: 996
    h1: 0.071
    h2: -0.2024
    status: mixed
  breadth200 (previous day)=crowded:
    n: 296
    h1: -0.0118
    h2: 0.047
    status: mixed
---

# E042 Liquidation flush fade on 1h

**A large hourly move while open interest falls is forced closing (liquidations and stop-outs), price-insensitive flow; once the forced side is flushed nobody is left to push, and price snaps back toward where they were forced out**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A large hourly move while open interest falls is forced closing (liquidations and stop-outs), price-insensitive flow; once the forced side is flushed nobody is left to push, and price snaps back toward where they were forced out
- Idea from: [trapped-traders](trapped-traders.md), [strength-and-weakness](strength-and-weakness.md), [order-flow-and-urgency](order-flow-and-urgency.md), [other-markets-and-timeframes](other-markets-and-timeframes.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-10, before any result was seen. A changed number is a new experiment. First test of the
owner's request to research 15m and 1h trading; 1h first, because 15m history is not in the snapshot.

**Why.** The book's climax is the last emotional entry; a crypto perp adds a forced one. When an hour moves hard
and open interest falls at the same time, positions are being closed, not opened: liquidations and stop-outs.
Forced flow does not care about price, and once it is done the side that was forced out is gone
([trapped traders](trapped-traders.md), [order flow and urgency](order-flow-and-urgency.md)). It is the one 1h idea
whose crowd is measured rather than inferred, and it contrasts with [E039](exp-039-trend-no-climax.md), where a big
daily bar with rising interest was strength.

- **Signal bar h (1h):** move = close_h − close_(h−1), in units of ATR(14) at h−1 (known before the bar).
- **Open interest:** the fg `oi_1h` cache (Binance metrics archive), one value per hour taken at :55, so it is known
  at the bar's close. Change = oi_h / oi_(h−1) − 1; z = (change − mean) / SD over the 720 hours ending at h−1 (at
  least 500 values).
- **Long** when move <= −2 ATR and OI z <= −3 (longs forced out); **short** when move >= +2 ATR and OI z <= −3
  (shorts forced out).
- **Numbers:** 2 ATR is the climax size on [strength and weakness](strength-and-weakness.md); z −3 over 720 hours
  (30 days) is **our choice**.

- **Universe and data:** the top-30 coins of the fg open-interest cache less BTC and ETH, whose 1h history in the
  research snapshot starts only in Nov 2026: 28 coins, Binance USD-M perps, 1h candles from market.db
  (`data/research/market.db`), 2021-03-01 to 2026-12-04 (coins listed later join when they list).
- **ATR(14) on 1h** computed in the research script with TA-Lib's formula (`scripts/intraday.py`); it matches the
  worker's stored 1h `atr14` frames to within 1e-10 where both exist. A family would read the worker's 1h frames.
- **Trades:** edgecheck on 1h bars: entry at the next 1h open, 7 bps slippage and 0.05% taker fee each side, funding
  charged, stop 2 ATR(14) of the signal bar, exit at the close of the 24th bar (one day), no target, no trail, one
  position per coin, placebo entries on random 1h closes of the same coins. Stops fill on the same 1h bars.
- **Exit numbers, our choice:** a 2 ATR stop keeps a taker round trip near 0.10 R on 1h (0.20 R at 1 ATR; cost table
  in `data/evaluation/edge-research/intraday_costs.json`, the same as fg §12.1); one day is the horizon of an intraday
  idea. The book's stops are structural and its targets the next swing (p.228-232, p.283-298); both are set aside
  here so the two 1h candidates share one exit, and the test measures the entry.
- **Half split:** the midpoint of the signal times.
- **Judging (pre-registered):** edgecheck's rule with taker costs: n >= 100, net R > 0 in both halves and edge over
  the placebo > 0 in both halves. Also reported, as a bound: net R if both fills were limit orders (maker fee,
  no slippage). If taker costs fail and only that bound passes in both halves, the verdict is inconclusive at best:
  limit fills need a fill model with missed fills and adverse selection ([E017](exp-017-limit-entries.md)).
- **Context map (5 buckets, 5 trials):** side (long, short) and the previous day's breadth200 (washed out < 0.05,
  middle, crowded > 0.6; the day before the signal, so it is known). A bucket counts only with n >= 50 and the same
  sign in both halves. Capped replica (at most 4 open per side, 6 entries a day) next to it. Trials: 1 + 5 = 6, a new
  line `intraday`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-12-28 to 2026-12-04, result file `data/evaluation/edge-research/E042.json`.

- Signals 1368; gross R +0.052 vs placebo -0.002: edge before costs +0.054 R.
- Costs 0.090 R; net R -0.038 (t -1.20); 95% CI -0.139 to +0.068.
- Halves (split 2024-06-16): net +0.038 / -0.126; edge vs placebo +0.143 / -0.041.
- Advance to a family backtest: **no** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1051, net -0.058 (halves +0.015 / -0.129), annual Sharpe -0.53, DSR 0.007 at N 6. Without limits: annual Sharpe -0.33, DSR 0.021.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E042.json`: every signal traded (no portfolio caps), 1368 trades, halves split 2024-06-16. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 5 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 1088 (606 / 482) | -0.022 | +0.024 / -0.079 | +0.066 | -0.62 | mixed |
| side | short | 280 (126 / 154) | -0.102 | +0.108 / -0.273 | -0.001 | -1.39 | mixed |
| breadth200 (previous day) | washed_out | 76 (49 / 27) | -0.060 | -0.181 / +0.159 | +0.016 | -0.45 | mixed |
| breadth200 (previous day) | middle | 996 (543 / 453) | -0.053 | +0.071 / -0.202 | +0.041 | -1.45 | mixed |
| breadth200 (previous day) | crowded | 296 (140 / 156) | +0.019 | -0.012 / +0.047 | +0.099 | 0.28 | mixed |
<!-- context:end -->

## Verdict

**fails.** Forced-flow fades had an edge over random entries only in the first half (+0.143 R, then -0.041); after 0.09 R of costs net R was +0.038 / -0.126, the limit-order bound also lost in the second half (-0.044), and no side or breadth context held in both halves

## What it teaches

- **Forced flow had a 1h edge, and it faded.** A 2 ATR hour with open interest falling 3 SD made +0.143 R over random
  entries in the first half (2021 to mid-2024) and −0.041 R in the second. The market learned to fade liquidation
  cascades, or they got smaller relative to ATR.
- **Costs decided the rest.** 0.090 R a trade at a 2 ATR stop (taker): net +0.038 / −0.126 R. With limit orders in and
  out (no fill model) it would still have lost in the second half, −0.044 R.
- **Longs carried what edge there was** (gross +0.066 R; shorts −0.001 R). No context held in both halves.
- **Strength or forced?** In [E039](exp-039-trend-no-climax.md) a big daily bar with new money was strength; here a
  big hourly bar with money leaving rebounded, but only in the early years.
- Pages updated: [other markets and timeframes](other-markets-and-timeframes.md), [trapped traders](trapped-traders.md),
  [order flow and urgency](order-flow-and-urgency.md), [strength and weakness](strength-and-weakness.md).

## Next

- Closed: no context holds in both halves, so no rounds.
- A daily version (the day's OI flush after a large daily move) would face 0.02 R of costs instead of 0.09 R; it is
  a different experiment on the `oi_trap` line, which is already at 29 trials.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [other-markets-and-timeframes](other-markets-and-timeframes.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
