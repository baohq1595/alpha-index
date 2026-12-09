---
title: E024 No trend shorts in a washed-out market
type: experiment
summary: Dropping trend shorts in a washed-out market (breadth200 < 0.05) removed 192 losing trades (−0.137 / −0.370 R) and lifted trend@1.1.0 from +0.166 to +0.211 R in both halves; found on the same data, so promising, not proven.
chapter: ''
pages: n/a
tags:
- experiment
codability: codable
evidence: 'promising: net R 0.21086523413043076, halves 0.2238580300489547 / 0.19859617485458317'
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
status: done
verdict: promising
family: trend@1.2.0
trials: 1
registered: '2026-12-09'
metrics:
  n: 733
  net_r: 0.21086523413043076
  gross_r: 0.21763994109133764
  placebo_gross_r: 0.11125350729784844
  edge_vs_placebo: 0.1063864337934892
  cost_r: 0.006774706960906899
  ci_lo: 0.08813884278034768
  ci_hi: 0.3402817068921533
  t: 3.8043298933488012
  first_half: 0.2238580300489547
  second_half: 0.19859617485458317
  split: '2024-01-21'
  period: 2021-03-07 to 2026-12-04
  advance: true
  base_net_r: 0.16618545501678791
  dropped_n: 192
  dropped_net_r: -0.2337647452246805
run: data/evaluation/edge-research/E024.json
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
Research check (`edgecheck`), 2021-03-07 to 2026-12-04, result file `data/evaluation/edge-research/E024.json`.

- Filter check. Without the filter: net +0.166 (halves +0.163 / +0.170). Dropped signals traded alone: n 192, net -0.234 (t -4.83; halves -0.137 / -0.370). The lines below are the kept signals.
- Signals 733; gross R +0.218 vs placebo +0.111: edge before costs +0.106 R.
- Costs 0.007 R; net R +0.211 (t 3.80); 95% CI +0.088 to +0.340.
- Halves (split 2024-01-21): net +0.224 / +0.199; edge vs placebo +0.169 / +0.056.
- Advance to a family backtest: **yes** (pre-registered: dropped shorts net < 0 in both halves and kept net > base net in both halves).
<!-- results:end -->

## Verdict

**promising.** Dropping trend shorts in a washed-out market (breadth200 < 0.05) removed 192 losing trades (−0.137 / −0.370 R) and lifted trend@1.1.0 from +0.166 to +0.211 R in both halves; found on the same data, so promising, not proven.

## What it teaches

- **Crowding works on both sides.** The crowded gate (E002) stops late longs when more than 60% of the market is
  above its EMA 200. This is the mirror: late shorts when under 5% is above it lose −0.234 R a trade, worse in the
  second half. Market-wide extension, not the coin's own chart, decides whether a breakout still has fuel.
- **Attribution found it in one command.** `edge.py attribute` on trend@1.1.0 ranked this bucket first among losing
  buckets with the same sign in both halves. The loop should start there every time.
- Pages updated: [trapped-traders](trapped-traders.md) and [strength-and-weakness](strength-and-weakness.md) (Crypto
  notes, evidence), [crypto-backtest-evidence](crypto-backtest-evidence.md) (§6).

## Next

1. Build trend@1.2.0 (trend@1.1.0 plus this short gate, one more trial on the trend line) and run the family
   backtest on a market.db snapshot (`edge-research` step 5). Pass: the runner's own numbers repeat this check and
   the gate's DSR at the trend line's trial count does not get worse.
2. If it holds, it is the owner's call whether trend@1.2.0 replaces trend@1.1.0 on paper. Forward evidence is the
   only proof: the cut was chosen on this data.
3. Untested sibling: the same breadth cut for the retail_ls longs (do they fail when the market is washed out, or is
   that where they work best?).
- Replicated on a second signal: the OI-build trap's shorts opened when breadth200 < 0.05 lost −0.111 / −0.254 R
  (n 52); dropping them passed the same filter test ([E027](exp-027-oi-trap-no-washed-shorts.md)). Still in-sample
  data for both, but two unrelated entry rules now agree.
- Third replication: the funding-crowd trap's washed-out shorts lost −0.083 R in both halves
  ([E031](exp-031-funding-crowd-no-washed-shorts.md)). The rule now holds on three unrelated entry rules, all in-sample.
- Fourth and fifth replications ([E037](exp-037-taker-crowd-no-washed-shorts.md)): taker-trap shorts in a washed-out market
  lost −0.109 / −0.135 R (t −6.4); the same filter lifted a plain 3-day break in both halves. The rule now looks
  market-level rather than signal-specific (exception: the retail trap, E033). A desk-wide "no new shorts when
  breadth200 < 0.05" would be a risk-engine change and the owner's call.
- Built as trend@1.2.0 and run under the risk engine ([E038](exp-038-trend-1-2-runner.md)): +0.226 R a trade against
  +0.181 R for trend@1.1.0 on the same setup, Sharpe 0.68 against 0.57, better in both halves; promising.

## Related

- [crypto-backtest-evidence](crypto-backtest-evidence.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
