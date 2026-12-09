---
title: E032 Funding crowd break, longs must pay a premium
type: experiment
summary: 'Round 3 of E029: shorts only when the crowded longs pay more than Binance''s default funding, so a crowd actually exists.'
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- funding
- round-3
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: funding_trap
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [exp-031-funding-crowd-no-washed-shorts](exp-031-funding-crowd-no-washed-shorts.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
