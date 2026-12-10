---
title: E041 Trend without breakouts after a falling projection
type: experiment
summary: Breakouts after a falling projection were weaker but still profitable (+0.115 / +0.160 R, edge over random entries +0.038 against +0.126 for the rest), so skipping them cut net R in both halves (kept +0.201 / +0.178 against base +0.224 / +0.199) and with portfolio limits (+0.262 R, Sharpe 0.84, against +0.346 R, Sharpe 1.11)
chapter: ''
pages: n/a
tags:
- experiment
- trend
- projection
- strength-and-weakness
codability: codable
evidence: 'fails: net R 0.18933328766276178, halves 0.20095753471028407 / 0.17797025965001523'
sources:
- exp
updated: '2026-12-10'
id: E041
rule: 'trend@1.2.0, but no new trade when the last completed extension in the trade''s direction projected less than 0.8x the one before it (confirmed 2-bar swings): projection = (new extreme - previous extreme) / the extension''s length'
hypothesis: When each push in the trade's direction gets less far past the last extreme, that side is losing urgency; a breakout from a weakening trend draws late entrants who are trapped when the next pullback goes deep, and their exits hit the trail
idea_from:
- strength-and-weakness
- trapped-traders
- signal-builder-guide
- swing-points
stage: research
status: done
verdict: fails
family: trend
trials: 1
registered: '2026-12-10'
metrics:
  n: 528
  net_r: 0.18933328766276178
  gross_r: 0.206659768025392
  placebo_gross_r: 0.080647045970089
  edge_vs_placebo: 0.126012722055303
  cost_r: 0.017326480362630188
  ci_lo: 0.06572076592729953
  ci_hi: 0.32079092709473894
  t: 3.298028114484233
  first_half: 0.20095753471028407
  second_half: 0.17797025965001523
  split: '2024-01-20'
  period: 2021-03-08 to 2026-12-04
  advance: false
  base_net_r: 0.21086523413043076
  dropped_n: 360
  dropped_net_r: 0.1391018769221719
  capped_n: 230
  capped_net_r: 0.2619
  capped_dsr: 0.518
run: data/evaluation/edge-research/E041.json
---

# E041 Trend without breakouts after a falling projection

**When each push in the trade's direction gets less far past the last extreme, that side is losing urgency; a breakout from a weakening trend draws late entrants who are trapped when the next pullback goes deep, and their exits hit the trail**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: When each push in the trade's direction gets less far past the last extreme, that side is losing urgency; a breakout from a weakening trend draws late entrants who are trapped when the next pullback goes deep, and their exits hit the trail
- Idea from: [strength-and-weakness](strength-and-weakness.md), [trapped-traders](trapped-traders.md), [signal-builder-guide](signal-builder-guide.md), [swing-points](swing-points.md).
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on 2026-12-10, before any result was seen. A changed number is a new experiment. Candidate C of the
[signal builder guide](signal-builder-guide.md) in the form the guide names: skip breakouts whose last extension
projected less than the one before.

**Why.** The book reads trend strength from projection: how far each extension travels past the previous extreme,
compared with the extension before it. Falling projection is weakness (p.144-145), and weakness traps the late
entrants of a slowing trend (p.134). [E039](exp-039-trend-no-climax.md) found that strength on the breakout bar
itself is good; this tests the other half, weakness in the swings before it.

- **Base:** trend@1.2.0's 1,769 stored signals from its research runner backtest, as in E039 and E040.
- **Swings:** the wiki's definition ([swing points](swing-points.md), fg script 13): a swing high has two bars with
  lower highs on each side (mirror for lows), usable only 2 bars after it forms. At the signal bar q, only pivots at
  bar q−2 or earlier are known. The pivots are made alternating (high, low, high, ...): of two same-type pivots in a
  row, the more extreme one is kept, the earlier one on a tie (**our choice**, the usual zigzag clean-up).
- **Projection** of an up-extension from swing low L to swing high H, with H0 the swing high before H:
  `(H − H0) / (H − L)`. Mirror for a down-extension. A value ≤ 0 means the extension made no new extreme. This is
  the book's measure (p.145), as written on [strength and weakness](strength-and-weakness.md).
- **Filter:** for a long, take the last two completed up-extensions known at q (projections p1 earlier, p2 later);
  mirror with down-extensions for a short. Drop the signal when p1 > 0 and p2 < 0.8 × p1 (falling projection,
  including a later push that made no new extreme). Keep it when p1 ≤ 0 (no projection to fall from), or when
  fewer than two extensions with a prior extreme are known.
- **Numbers:** the 0.8 dead band is the one already written on the strength-and-weakness page ("ratio outside
  [0.8, 1.25]"), **our choice**; the book only asks for obvious changes (p.146). The 2-bar pivot is the wiki's
  existing definition, **our choice**.
- **Trades, split, judging:** as in E039 and E040. Edgecheck, next open, trend's exits (3 ATR(20) stop, 3 ATR(20)
  trail), one position per coin, costs in, placebo entries; split at the midpoint of the signal times. Progress =
  dropped net R < 0 in both halves and kept net R > base net R in both halves; fewer than 50 dropped trades = too
  few, inconclusive. 1 trial: trend line 23 to 24. Capped replica (at most 4 open per side, 6 entries a day) for
  base and kept, DSR at N 24. The dropped set by side is reported as description only.

## Results

<!-- results:start -->
Research check (`edgecheck`), 2021-03-08 to 2026-12-04, result file `data/evaluation/edge-research/E041.json`.

- Filter check. Without the filter: net +0.211 (halves +0.224 / +0.199). Dropped signals traded alone: n 360, net +0.139 (t 1.68; halves +0.115 / +0.160). The lines below are the kept signals.
- Signals 528; gross R +0.207 vs placebo +0.081: edge before costs +0.126 R.
- Costs 0.017 R; net R +0.189 (t 3.30); 95% CI +0.066 to +0.321.
- Halves (split 2024-01-20): net +0.201 / +0.178; edge vs placebo +0.181 / +0.081.
- Advance to a family backtest: **no** (pre-registered: dropped net < 0 in both halves and kept net > base net in both halves; under 50 dropped = too few).
- With portfolio limits (at most 4 open per side, 6 entries a day; median of 20 tie-break orders): n 230, net +0.262 (halves +0.209 / +0.305), annual Sharpe 0.84, DSR 0.518 at N 24. Without limits: annual Sharpe 0.60, DSR 0.288.
<!-- results:end -->

## Verdict

**fails.** Breakouts after a falling projection were weaker but still profitable (+0.115 / +0.160 R, edge over random entries +0.038 against +0.126 for the rest), so skipping them cut net R in both halves (kept +0.201 / +0.178 against base +0.224 / +0.199) and with portfolio limits (+0.262 R, Sharpe 0.84, against +0.346 R, Sharpe 1.11)

## What it teaches

- **Falling projection is weakness, as the book says, but not enough weakness to skip a breakout.** Breakouts whose
  last push went less far past its previous extreme (662 of 1,769 signals, 360 trades) had a smaller edge over random
  entries than the rest (+0.038 R against +0.126 R) and still made +0.115 / +0.160 R. Skipping them cut net R in
  both halves.
- **With portfolio limits the filter hurt more:** +0.262 R (Sharpe 0.84) against +0.346 R (Sharpe 1.11). Freed
  slots did not find better trades.
- **42% of trend's breakouts come after a push that made no new extreme** (p1 ≤ 0: breakouts out of a range or a
  down-swing), so a projection rule on 50-day breakouts reads the range more often than a trend.
- **Three strength filters on trend, none adopted** (E039, E040, E041): trend's 50-day breakout already selects
  strength, and the weaker breakouts still earn. Filters that remove winners lose to trend's simple rule.
- Pages updated: [strength and weakness](strength-and-weakness.md), [swing points](swing-points.md),
  [trapped traders](trapped-traders.md), [signal builder guide](signal-builder-guide.md) (candidate C).

## Next

- Closed: the round made no progress in either half, so no further rounds.
- Candidate C is done for trend: climax (E039) and projection (E041) both remove winners. Depth is untested, but
  it reads the same swings and the same lesson applies; not proposed.
- If the desk's slot limit ever binds again (it is 10 on paper now), ranking breakouts by edge (projection rising
  first) would be a separate trial, judged under the risk engine.

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [swing-points](swing-points.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
