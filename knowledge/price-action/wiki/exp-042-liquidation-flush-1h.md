---
title: E042 Liquidation flush fade on 1h
type: experiment
summary: 'Registered 2026-12-10: A large hourly move while open interest falls is forced closing (liquidations and stop-outs), price-insensitive flow; once the forced side is flushed nobody is left to push, and price snaps back toward where they were forced out'
chapter: ''
pages: n/a
tags:
- experiment
- intraday
- 1h
- liquidation
- open-interest
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: intraday
trials: 6
registered: '2026-12-10'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [order-flow-and-urgency](order-flow-and-urgency.md): where the idea came from.
- [other-markets-and-timeframes](other-markets-and-timeframes.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
