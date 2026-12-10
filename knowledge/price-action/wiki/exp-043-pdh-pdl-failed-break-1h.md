---
title: E043 Prior-day high or low failed break on 1h
type: experiment
summary: 'Registered 2026-12-10: Breakout traders buy the first trade above yesterday''s high and shorts'' stops sit there; when the hour closes back below, the breakout buyers are trapped above the level and their exits push price back into the range (the book''s BOF at a higher-timeframe level, triggered on the lower timeframe)'
chapter: ''
pages: n/a
tags:
- experiment
- intraday
- 1h
- bof
- prior-day-levels
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-10'
id: E043
rule: '1h, 28 top-30 coins: short at the next open when the day''s first 1h bar to trade above the prior UTC day''s high closes back below it; long on the mirror at the prior day''s low; 2 ATR(14) stop, exit at the 24th close'
hypothesis: Breakout traders buy the first trade above yesterday's high and shorts' stops sit there; when the hour closes back below, the breakout buyers are trapped above the level and their exits push price back into the range (the book's BOF at a higher-timeframe level, triggered on the lower timeframe)
idea_from:
- setup-bof
- trapped-traders
- multiple-timeframe-analysis
- lower-timeframe-triggers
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

# E043 Prior-day high or low failed break on 1h

**Breakout traders buy the first trade above yesterday's high and shorts' stops sit there; when the hour closes back below, the breakout buyers are trapped above the level and their exits push price back into the range (the book's BOF at a higher-timeframe level, triggered on the lower timeframe)**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: Breakout traders buy the first trade above yesterday's high and shorts' stops sit there; when the hour closes back below, the breakout buyers are trapped above the level and their exits push price back into the range (the book's BOF at a higher-timeframe level, triggered on the lower timeframe)
- Idea from: [setup-bof](setup-bof.md), [trapped-traders](trapped-traders.md), [multiple-timeframe-analysis](multiple-timeframe-analysis.md), [lower-timeframe-triggers](lower-timeframe-triggers.md), [other-markets-and-timeframes](other-markets-and-timeframes.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-10, before any result was seen. A changed number is a new experiment. First test of the
owner's request to research 15m and 1h trading; 1h first, because 15m history is not in the snapshot.

**Why.** This is the book's own way of trading: the level comes from the higher timeframe and the entry from the
lower one ([multiple-timeframe analysis](multiple-timeframe-analysis.md),
[lower-timeframe triggers](lower-timeframe-triggers.md)). A breakout failure (BOF) traps the traders who bought the
break ([setup BOF](setup-bof.md), p.228-232). The prior day's high and low are the most watched daily levels in
crypto, and on the daily chart our BOF tests were small (fg §12.3); 1h is where the book would trigger them.

- **Levels:** PDH and PDL = the high and low of the previous UTC day's 1d candle.
- **Short:** on day D, take the first 1h bar whose high is above PDH. If that bar closes below PDH (the break failed
  inside its hour), short at the next open. If it closes above, there is no short that day.
- **Long:** the mirror at PDL. At most one long and one short per coin per day.
- **Numbers:** none beyond the shared exit; "first trade through, back inside within the hour" is **our choice** of
  a codable BOF (the book reads weakness beyond the level, p.229).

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

- [setup-bof](setup-bof.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [multiple-timeframe-analysis](multiple-timeframe-analysis.md): where the idea came from.
- [lower-timeframe-triggers](lower-timeframe-triggers.md): where the idea came from.
- [other-markets-and-timeframes](other-markets-and-timeframes.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
