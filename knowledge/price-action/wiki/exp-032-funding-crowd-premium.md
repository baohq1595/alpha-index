---
title: E032 Funding crowd break, longs must pay a premium
type: experiment
summary: 'Requiring crowded longs to pay above the default funding failed its drop test: the dropped shorts made -0.069 / +0.005 R; the kept set rose to +0.065 R (Sharpe 1.19 capped) by shedding flat trades, not losers; not adopted.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- round-3
codability: codable
evidence: 'inconclusive: net R 0.06466782313522507, halves 0.1117219547336872 / 0.04286224995544992'
sources:
- exp
updated: '2026-12-09'
id: E032
rule: E031, but a crowded-long (short) signal also needs 3-day funding above the exchange default (f3d > 9 x 0.01% = 0.0009)
hypothesis: 'A coin at Binance''s default funding rate has no long premium: its top-decile rank only means the rest of the market paid less, so there is no leveraged crowd to trap'
idea_from:
- trapped-traders
- crypto-adaptation
- exp-031-funding-crowd-no-washed-shorts
stage: research
status: done
verdict: inconclusive
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 1680
  net_r: 0.06466782313522507
  gross_r: 0.04254596098800322
  placebo_gross_r: 0.004710450126801394
  edge_vs_placebo: 0.03783551086120183
  cost_r: -0.022121862147221834
  ci_lo: 0.020206260652816836
  ci_hi: 0.11113036900283195
  t: 3.2817548739332
  first_half: 0.1117219547336872
  second_half: 0.04286224995544992
  split: '2024-01-04'
  period: 2021-02-02 to 2026-12-05
  advance: false
  base_net_r: 0.04166518188072243
  dropped_n: 615
  dropped_net_r: -0.01595318978508557
  capped_n: 1103
  capped_net_r: 0.0732
  capped_dsr: 0.855
run: data/evaluation/edge-research/E032.json
---

# E032 Funding crowd break, longs must pay a premium

**A coin at Binance's default funding rate has no long premium: its top-decile rank only means the rest of the market paid less, so there is no leveraged crowd to trap**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A coin at Binance's default funding rate has no long premium: its top-decile rank only means the rest of the market paid less, so there is no leveraged crowd to trap
- Idea from: [trapped-traders](trapped-traders.md), [crypto-adaptation](crypto-adaptation.md), [exp-031-funding-crowd-no-washed-shorts](exp-031-funding-crowd-no-washed-shorts.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 3 of the [E029](exp-029-funding-crowd-break.md)
loop, on top of [E031](exp-031-funding-crowd-no-washed-shorts.md).

**Attribution (E031 kept, both halves).** Longs +0.138 / +0.081 R; shorts +0.013 / +0.005. The shorts' largest losing
bucket in both halves is the lowest quintile of 3-day funding (−0.095 / −0.080 R, n 288, t −3.3). 43% of the short
signals have f3d at or below 0.0009, which is Binance's default rate (0.01% per 8 h, the interest component) over 3 days.

**Root cause (market reason).** The crowd test is a cross-sectional rank. On days when most coins pay less than the
default, a coin sitting at the default rate lands in the top decile with no long premium at all: nobody is paying up to
be long, so there is no leveraged crowd to trap. The crowded-short side needs no change (f3d < 0 already means shorts pay).

**The one change.** A short (crowded longs) also needs f3d > 0.0009 = 9 settlements x 0.01%. The number is the exchange's
default interest component, not fitted ([crypto adaptation](crypto-adaptation.md): funding in R). Everything else as E031.

**Judging (filter check, 1 trial).** Base = E031's kept signals; kept = without the no-premium shorts; dropped = those
alone. Progress = dropped net R < 0 in both halves and kept > base in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `funding_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_rounds.py E032`, then
  `edge.py record E032 --check data/evaluation/edge-research/E032.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-02-02 to 2026-12-05, result file `data/evaluation/edge-research/E032.json`.

- Filter check. Without the filter: net +0.042 (halves +0.065 / +0.031). Dropped signals traded alone: n 615, net -0.016 (t -0.91; halves -0.069 / +0.005). The lines below are the kept signals.
- Signals 1680; gross R +0.043 vs placebo +0.005: edge before costs +0.038 R.
- Costs -0.022 R; net R +0.065 (t 3.28); 95% CI +0.020 to +0.111.
- Halves (split 2024-01-04): net +0.112 / +0.043; edge vs placebo +0.075 / +0.020.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1103, net +0.073 (halves +0.078 / +0.066), annual Sharpe 1.19, DSR 0.855 at N 24. Without limits: annual Sharpe 1.14, DSR 0.799.
<!-- results:end -->

## Verdict

**inconclusive.** Requiring crowded longs to pay above the default funding failed its drop test: the dropped shorts made -0.069 / +0.005 R; the kept set rose to +0.065 R (Sharpe 1.19 capped) by shedding flat trades, not losers; not adopted.

## What it teaches

- **A top-decile funding rank is not a crowd when the coin pays only the default rate.** 43% of E031's short signals had
  3-day funding at or below 9 x 0.01%. Dropping them shed trades that lost in the first half (−0.069 R) and were flat in
  the second (+0.005), so the pre-registered drop test failed. The kept set rose to +0.065 R (t 3.28) and to Sharpe
  1.19 with portfolio limits because flat trades left, not losers.
- Pages updated: [crypto adaptation](crypto-adaptation.md).

## Next

- Not adopted. Worth checking on forward data before anything is built on it.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [exp-031-funding-crowd-no-washed-shorts](exp-031-funding-crowd-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
