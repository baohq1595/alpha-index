---
title: E024 No trend shorts in a washed-out market
type: experiment
summary: 'Registered 2026-12-09: When almost every coin is already below its EMA 200, the sellers are spent: late breakdown shorts are the trapped side and get squeezed'
chapter: ''
pages: n/a
tags:
- experiment
codability: codable
evidence: pending
sources:
- exp
updated: '2026-12-09'
id: E024
rule: trend@1.1.0, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05)
hypothesis: 'When almost every coin is already below its EMA 200, the sellers are spent: late breakdown shorts are the trapped side and get squeezed'
idea_from:
- crypto-backtest-evidence
- trapped-traders
- strength-and-weakness
stage: research
status: planned
verdict: pending
family: trend@1.2.0
trials: 1
registered: '2026-12-09'
metrics: {}
run: ''
---

# E024 No trend shorts in a washed-out market

**When almost every coin is already below its EMA 200, the sellers are spent: late breakdown shorts are the trapped side and get squeezed**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When almost every coin is already below its EMA 200, the sellers are spent: late breakdown shorts are the trapped side and get squeezed
- Idea from: [crypto-backtest-evidence](crypto-backtest-evidence.md), [trapped-traders](trapped-traders.md), [strength-and-weakness](strength-and-weakness.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result was seen. A changed number is a new experiment.

- Rule: trend@1.1.0, but no new SHORT when fewer than 5% of perp_core members close above their EMA 200 (breadth200 < 0.05)
- Base: trend@1.1.0 as frozen (daily close beyond the 50-day Donchian channel, 3 ATR(20) stop and trail, crowded-long
  gate at 60%). Its stored signals in `data/backtests/trend_1.1.0_2021-03-01_2026-12-05_2026-12-07T091651`.
- Filter: drop a SHORT signal when `breadth200` (share of perp_core members closing above their EMA 200, already a
  signal feature) is below **0.05**: **our choice**, the edge of the losing bucket found by `edge.py attribute`
  (bucket −0.001..0.033, rounded up to a round number before any further look). Longs unchanged.
- Book link: no page number. The book says to judge strength and weakness before the setup (`strength-and-weakness`)
  and to ask who is trapped (`trapped-traders`); a market with almost every coin below its EMA 200 is extended
  weakness, where late sellers are the trapped side.
- Period 2021-03-01 to 2026-12-05; halves split at the midpoint of the signal times.
- Pass (to advance to a family backtest): the dropped shorts lose net in both halves, and the kept signals' net R is
  above the unfiltered net R in both halves.
- Caveat fixed now: the bucket was found on this same data (attribution of trend@1.1.0), so the best possible
  verdict from this check is **promising**.

## Test

- Stage: research. Family: `trend@1.2.0`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E024 --check <json>`.
- Backtest: `pnpm backtest -- --family trend@1.2.0 --from <date> --to <date>` → `edge.py record E024 --run <folder>`.

## Results

<!-- results:start -->
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

Run the research check (stage research), then decide whether trend@1.2.0 is worth a family backtest.

## Related

- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
