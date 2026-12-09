---
title: E017 Wholesale limit entries on breakouts
type: experiment
summary: 'Limits fill when the breakout comes back, and those are the failures: filled signals lose, missed ones are the winners.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R -0.073, halves — / —'
sources:
- exp
updated: '2026-12-09'
id: E017
rule: trend@1.0.0 signals entered with a resting limit below the signal close (0.25 / 0.5 ATR for 1 day, or at the broken level for 3 days)
hypothesis: The book's wholesale entry (buy the pullback, not the break) improves price and R
idea_from:
- wholesale-vs-retail-entries
- entry-methods
stage: research
status: done
verdict: fails
family: trend
trials: 3
registered: '2026-12-07'
metrics:
  net_r: -0.073
run: docs/evaluation/family-gate-2026-12/report.md §13.1
---

# E017 Wholesale limit entries on breakouts

**The book's wholesale entry (buy the pullback, not the break) improves price and R**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: The book's wholesale entry (buy the pullback, not the break) improves price and R
- Idea from: [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md), [entry-methods](entry-methods.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §13.1) before the wiki existed. The rule was fixed before that run.

- Rule: trend@1.0.0 signals entered with a resting limit below the signal close (0.25 / 0.5 ATR for 1 day, or at the broken level for 3 days)
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `trend`. Trials added: 3.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E017 --check <json>`.
- Backtest: `pnpm backtest -- --family trend --from <date> --to <date>` → `edge.py record E017 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §13.1). Rule fixed before its run there; registered here after the fact.

- Limit at close − 0.25 ATR, 1 day: 71% fill; filled signals −0.073 R if entered at market, missed +0.197 R.
- Close − 0.5 ATR: 49% fill; −0.145 vs +0.154.
- At the broken level, 3 days: 67% fill; −0.180 vs +0.382.
<!-- results:end -->

## Verdict

**fails.** Limits fill when the breakout comes back, and those are the failures: filled signals lose, missed ones are the winners.

## What it teaches

Wholesale entries suit fading trapped traders, not breakouts.

## Next

## Related

- [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md): where the idea came from.
- [entry-methods](entry-methods.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
