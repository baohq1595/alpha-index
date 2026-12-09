---
title: E033 Retail crowd caught by a 3-day break
type: experiment
summary: 'retail_ls with a price proof: fade the retail crowd only after a close beyond the prior 3 days'' extreme; both sides, judged against the paper family''s own entries.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- retail
- trapped-traders
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: retail_ls
trials: 22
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-003-retail-contrarian](exp-003-retail-contrarian.md): where the idea came from.
- [exp-026-oi-trap-build-extreme](exp-026-oi-trap-build-extreme.md): where the idea came from.
- [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
