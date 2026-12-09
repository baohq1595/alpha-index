---
title: E018 Heat cap on correlated trend longs
type: experiment
summary: With the crowded gate, the cap takes trend from DSR 0.80 to a median 0.96 (84% of tie-break orders pass) and passes the gate at n_trials 2.
chapter: ''
pages: n/a
tags:
- experiment
- seed
codability: codable
evidence: 'works: net R 0.267, halves — / —'
sources:
- exp
updated: '2026-12-09'
id: E018
rule: 'trend under the risk engine: at most K 4 open positions per direction (3% heat at 0.5% risk, beta-weighted) and 6 entries a day'
hypothesis: The first breakouts of a market-wide move carry the edge; late entries in a cluster are the same bet repeated at worse prices
idea_from:
- money-management
- crypto-adaptation
stage: research
status: done
verdict: works
family: trend
trials: 1
registered: '2026-12-05'
metrics:
  n: 281
  net_r: 0.267
  sharpe_annual: 0.9
  dsr: 0.96
run: docs/evaluation/family-gate-2026-12/report.md §1, §5
---

# E018 Heat cap on correlated trend longs

**The first breakouts of a market-wide move carry the edge; late entries in a cluster are the same bet repeated at worse prices**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: The first breakouts of a market-wide move carry the edge; late entries in a cluster are the same bet repeated at worse prices
- Idea from: [money-management](money-management.md), [crypto-adaptation](crypto-adaptation.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Retro-registered: tested in the family-gate evaluation (fg §1, §5) before the wiki existed. The rule was fixed before that run.

- Rule: trend under the risk engine: at most K 4 open positions per direction (3% heat at 0.5% risk, beta-weighted) and 6 entries a day
- Universe: top-30 Binance USDT-M perps; halves 2021-23 and 2024-26 unless the result says otherwise.

## Test

- Stage: research. Family: `trend`. Trials added: 1.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record E018 --check <json>`.
- Backtest: `pnpm backtest -- --family trend --from <date> --to <date>` → `edge.py record E018 --run <folder>`.

## Results

<!-- results:start -->
From the family-gate evaluation ([source](source-alpha-index-family-gate-2026-12.md), fg §1, §5). Rule fixed before its run there; registered here after the fact.

- trend@1.0.0, K 4: +0.183 R a trade (was +0.098), Sharpe 0.34 → 0.67, DSR passes in 57% of orders.
- trend@1.1.0, K 4: +0.267 R a trade (n 281), Sharpe 0.90, DSR passes in 84% of orders (median 0.960).
- Longs entered with 0-3 trend positions open: +0.24 R; later ones about 0.
<!-- results:end -->

## Verdict

**works.** With the crowded gate, the cap takes trend from DSR 0.80 to a median 0.96 (84% of tie-break orders pass) and passes the gate at n_trials 2.

## What it teaches

Portfolio context (how many correlated bets are open) mattered more than any entry rule.

## Next

## Related

- [money-management](money-management.md): where the idea came from.
- [crypto-adaptation](crypto-adaptation.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
