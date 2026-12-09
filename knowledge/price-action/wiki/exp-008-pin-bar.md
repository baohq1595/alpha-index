---
title: E008 Textbook pin bar
type: experiment
summary: 'Pin bars lost on 4h and 1d, worse than random entries on 1d: a wick at a 20-bar low more often starts a breakdown.'
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'fails: net R -0.059, halves — / —'
sources:
- exp
updated: '2026-12-09'
id: E008
rule: Pin bar at a 20-bar extreme; stop 0.1 ATR beyond the bar; 2 R target or time exit; market or stop-order entry; 4h and 1d
hypothesis: 'A long wick shows rejection: the traders who pushed through the level are trapped'
idea_from:
- candle-classification
- lower-timeframe-triggers
stage: research
status: done
verdict: fails
family: none
trials: 2
registered: '2026-12-07'
metrics:
  net_r: -0.059
  ci_lo: -0.095
  ci_hi: -0.024
run: docs/evaluation/family-gate-2026-12/report.md §11.4
---

# E008 Textbook pin bar

**A long wick shows rejection: the traders who pushed through the level are trapped**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: A long wick shows rejection: the traders who pushed through the level are trapped
- Idea from: [candle-classification](candle-classification.md), [lower-timeframe-triggers](lower-timeframe-triggers.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §11.4) before the wiki existed. The rule was fixed before that run.

- Rule: Pin bar at a 20-bar extreme; stop 0.1 ATR beyond the bar; 2 R target or time exit; market or stop-order entry; 4h and 1d
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `none`. Trials added: 2.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E008 --check <json>`.
- Backtest: `pnpm backtest -- --family none --from <date> --to <date>` → `edge.py record E008 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §11.4). Rule fixed before its run there; registered here after the fact.

- 4h, stop-order entry: net −0.059 R (95% CI −0.095 to −0.024).
- 1d, market entry: net −0.103 R (95% CI −0.176 to −0.022).
<!-- results:end -->

## Verdict

**fails.** Pin bars lost on 4h and 1d, worse than random entries on 1d: a wick at a 20-bar low more often starts a breakdown.

## What it teaches

A candle alone is the book's least important layer, and on crypto 4h/1d it carried no edge.

## Next

## Related

- [candle-classification](candle-classification.md): where the idea came from.
- [lower-timeframe-triggers](lower-timeframe-triggers.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
