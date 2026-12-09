---
title: E037 Taker crowd break, no washed-out shorts
type: experiment
summary: No shorts when breadth200 < 0.05 passed its drop test (the dropped shorts lost -0.109 / -0.135 R, t -6.4, a fourth replication of E024), but the kept set still lost in the first half (-0.007) and did no better than the plain 3-day break with the same filter; the taker measure adds nothing.
chapter: ''
pages: n/a
tags:
- experiment
- positioning
- taker
- breadth
- round-1
codability: codable
evidence: 'fails: net R 0.015409611545288466, halves -0.007231733744283009 / 0.026855255452616574'
sources:
- exp
updated: '2026-12-09'
id: E037
rule: E036, but no new SHORT when breadth200 < 0.05 (E024's rule)
hypothesis: In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are
idea_from:
- trapped-traders
- exp-024-washed-out-shorts
- exp-036-taker-crowd-break
stage: research
status: done
verdict: fails
family: taker_trap
trials: 1
registered: '2026-12-09'
metrics:
  n: 3955
  net_r: 0.015409611545288466
  gross_r: 0.03005293606495338
  placebo_gross_r: 0.005463746726607222
  edge_vs_placebo: 0.024589189338346158
  cost_r: 0.014643324519664913
  ci_lo: -0.030855819884702262
  ci_hi: 0.06262250044314642
  t: 1.432963371116247
  first_half: -0.007231733744283009
  second_half: 0.026855255452616574
  split: '2024-02-04'
  period: 2021-04-05 to 2026-12-05
  advance: true
  base_net_r: 0.0064700656997674945
  dropped_n: 349
  dropped_net_r: -0.1231618084706761
  capped_n: 1291
  capped_net_r: -0.0115
  capped_dsr: 0.006
run: data/evaluation/edge-research/E037.json
---

# E037 Taker crowd break, no washed-out shorts

**In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: In a washed-out market the shorts are the crowded, late side; a coin's aggressive buyers are not the trapped crowd there, the market's sellers are
- Idea from: [trapped-traders](trapped-traders.md), [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md), [exp-036-taker-crowd-break](exp-036-taker-crowd-break.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-09, before any result of this variant was seen. Round 1 of the [E036](exp-036-taker-crowd-break.md)
loop.

**Attribution (E036, both halves).** Net −0.015 / +0.018 R; no edge over random entries in the first half and below a
plain 3-day break there. The largest bucket losing in both halves is the washed-out market (−0.089 / −0.117 R, n 329,
t −4.7), and it is the shorts: −0.097 / −0.144 (n 304); the 25 washed-out longs are too few to read.

**Root cause (market reason).** As in [E024](exp-024-washed-out-shorts.md), [E027](exp-027-oi-trap-no-washed-shorts.md)
and [E031](exp-031-funding-crowd-no-washed-shorts.md): when almost every coin is below its EMA 200 the shorts are the
crowded, late side. A coin's aggressive buyers are not the trapped crowd there; the market's sellers are.

**The one change.** No new short when breadth200 < 0.05 (E024's cut, no new number). Everything else as E036.

**Judging (filter check, 1 trial).** Base = E036's signals; kept = without washed-out shorts; dropped = those alone.
Progress = dropped net R < 0 in both halves and kept > base in both halves. **Added check, fixed here:** the same filter on
the plain 3-day break (E036's comparator); the taker measure earns credit only if the kept set's edge over the placebo
beats the filtered plain break's in both halves. Capped replica next to it.

## Test

- Stage: research. Family line `taker_trap`. Trials added: 1.
- `ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e036_rounds.py E037`, then
  `edge.py record E037 --check data/evaluation/edge-research/E037.json`.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-04-05 to 2026-12-05, result file `data/evaluation/edge-research/E037.json`.

- Filter check. Without the filter: net +0.006 (halves -0.015 / +0.018). Dropped signals traded alone: n 349, net -0.123 (t -6.38; halves -0.109 / -0.135). The lines below are the kept signals.
- Signals 3955; gross R +0.030 vs placebo +0.005: edge before costs +0.025 R.
- Costs 0.015 R; net R +0.015 (t 1.43); 95% CI -0.031 to +0.063.
- Halves (split 2024-02-04): net -0.007 / +0.027; edge vs placebo +0.009 / +0.032.
- Advance to a family backtest: **yes** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 1291, net -0.011 (halves -0.036 / +0.006), annual Sharpe -0.22, DSR 0.006 at N 24. Without limits: annual Sharpe 0.22, DSR 0.074.
<!-- results:end -->

## Verdict

**fails.** No shorts when breadth200 < 0.05 passed its drop test (the dropped shorts lost -0.109 / -0.135 R, t -6.4, a fourth replication of E024), but the kept set still lost in the first half (-0.007) and did no better than the plain 3-day break with the same filter; the taker measure adds nothing.

## What it teaches

- **E024's washed-out rule held for a fourth signal, and for a plain 3-day break.** Taker-trap shorts opened when
  breadth200 < 0.05 lost −0.109 / −0.135 R (t −6.4, n 349). The same filter lifted the plain 3-day break on the same
  coin-days from +0.007 / +0.001 to +0.016 / +0.009 R (its shorts from −0.000 to +0.013 R).
- **The filter works; the signal does not.** Kept set −0.007 / +0.027 R, edge +0.009 / +0.032 against +0.032 / +0.010
  for the filtered plain break; −0.011 R with portfolio limits.
- Pages updated: [E024](exp-024-washed-out-shorts.md), [trapped traders](trapped-traders.md).

## Next

- Line `taker_trap` closed at 24 trials.

## Related

- [trapped-traders](trapped-traders.md): where the idea came from.
- [exp-024-washed-out-shorts](exp-024-washed-out-shorts.md): where the idea came from.
- [exp-036-taker-crowd-break](exp-036-taker-crowd-break.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
