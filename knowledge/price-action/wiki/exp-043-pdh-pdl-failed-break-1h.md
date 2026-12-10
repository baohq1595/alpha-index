---
title: E043 Prior-day high or low failed break on 1h
type: experiment
summary: 'Fading the first failed hourly break of the prior day''s high or low lost everywhere: -0.135 R a trade (t -13.6), gross R below random entries, both sides and every breadth regime negative in both halves, and -0.042 R even with limit orders in and out'
chapter: ''
pages: n/a
tags:
- experiment
- intraday
- 1h
- bof
- prior-day-levels
codability: codable
evidence: 'fails: net R -0.1349469484748038, halves -0.1043084099270543 / -0.1585096120692624'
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
status: done
verdict: fails
family: intraday
trials: 6
registered: '2026-12-10'
metrics:
  n: 18384
  net_r: -0.1349469484748038
  gross_r: -0.023656216274182577
  placebo_gross_r: 0.009502682047727046
  edge_vs_placebo: -0.03315889832190962
  cost_r: 0.11129073220062122
  ci_lo: -0.16578655580265053
  ci_hi: -0.10431684459356148
  t: -13.6285477569384
  first_half: -0.1043084099270543
  second_half: -0.1585096120692624
  split: '2024-01-19'
  period: 2021-03-01 to 2026-12-09
  advance: false
  capped_n: 10665
  capped_net_r: -0.1396
  capped_dsr: 0.0
run: data/evaluation/edge-research/E043.json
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
    n: 9396
    h1: -0.1362
    h2: -0.1592
    status: loses in both halves
  side=short:
    n: 8988
    h1: -0.0719
    h2: -0.1578
    status: loses in both halves
  breadth200 (previous day)=washed_out:
    n: 1152
    h1: -0.1703
    h2: -0.1422
    status: loses in both halves
  breadth200 (previous day)=middle:
    n: 12189
    h1: -0.0983
    h2: -0.1792
    status: loses in both halves
  breadth200 (previous day)=crowded:
    n: 4031
    h1: -0.1244
    h2: -0.1015
    status: loses in both halves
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
Research check (`edgecheck`), 2021-03-01 to 2026-12-09, result file `data/evaluation/edge-research/E043.json`.

- Signals 18384; gross R -0.024 vs placebo +0.010: edge before costs -0.033 R.
- Costs 0.111 R; net R -0.135 (t -13.63); 95% CI -0.166 to -0.104.
- Halves (split 2024-01-19): net -0.104 / -0.159; edge vs placebo -0.002 / -0.057.
- Advance to a family backtest: **no** (n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 10665, net -0.140 (halves -0.124 / -0.152), annual Sharpe -3.63, DSR 0.000 at N 12. Without limits: annual Sharpe -3.48, DSR 0.000.
<!-- results:end -->

## Context map

<!-- context:start -->
Context map of the research check `data/evaluation/edge-research/E043.json`: every signal traded (no portfolio caps), 18384 trades, halves split 2024-01-19. Buckets were fixed at registration; a bucket counts only with n >= 50 and the same sign in both halves. 5 buckets tested, each a trial.

| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |
|---|---|---|---|---|---|---|---|
| side | long | 9396 (4025 / 5371) | -0.149 | -0.136 / -0.159 | -0.037 | -10.56 | loses in both halves |
| side | short | 8988 (3967 / 5021) | -0.120 | -0.072 / -0.158 | -0.010 | -8.66 | loses in both halves |
| breadth200 (previous day) | washed_out | 1152 (901 / 251) | -0.164 | -0.170 / -0.142 | -0.073 | -4.72 | loses in both halves |
| breadth200 (previous day) | middle | 12189 (4598 / 7591) | -0.149 | -0.098 / -0.179 | -0.028 | -12.30 | loses in both halves |
| breadth200 (previous day) | crowded | 4031 (1493 / 2538) | -0.110 | -0.124 / -0.101 | -0.010 | -4.99 | loses in both halves |
| breadth200 (previous day) | missing | 1012 (1000 / 12) | -0.035 | -0.042 / +0.535 | +0.023 | -0.82 | not tested (missing data) |
<!-- context:end -->

## Verdict

**fails.** Fading the first failed hourly break of the prior day's high or low lost everywhere: -0.135 R a trade (t -13.6), gross R below random entries, both sides and every breadth regime negative in both halves, and -0.042 R even with limit orders in and out

## What it teaches

- **A failed hourly break of yesterday's high or low is not a trap on crypto perps.** Fading it lost −0.135 R a trade
  (t −13.6, n 18,384), with gross R below random entries (−0.024 against +0.010). Both sides and every breadth regime
  lost in both halves.
- **Costs make it worse, but they are not the cause:** the gross edge itself was negative; with limit orders in and
  out it still lost −0.042 R.
- **The book's higher-timeframe level plus lower-timeframe trigger did not transfer** to the most watched daily
  levels at 1h. On perps the first rejection at yesterday's extreme is more often a pause before the break than a
  failure; the trapped side is the fader.
- Pages updated: [setup BOF](setup-bof.md), [lower-timeframe triggers](lower-timeframe-triggers.md),
  [multiple-timeframe analysis](multiple-timeframe-analysis.md), [other markets and timeframes](other-markets-and-timeframes.md),
  [trapped traders](trapped-traders.md).

## Next

- Closed. The mirror (buy the break after the failed hour) has gross ≈ +0.02 R, below the 0.11 R cost; not proposed.

## Related

- [setup-bof](setup-bof.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [multiple-timeframe-analysis](multiple-timeframe-analysis.md): where the idea came from.
- [lower-timeframe-triggers](lower-timeframe-triggers.md): where the idea came from.
- [other-markets-and-timeframes](other-markets-and-timeframes.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
