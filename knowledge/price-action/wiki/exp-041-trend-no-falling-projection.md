---
title: E041 Trend without breakouts after a falling projection
type: experiment
summary: 'Registered 2026-12-10: When each push in the trade''s direction gets less far past the last extreme, that side is losing urgency; a breakout from a weakening trend draws late entrants who are trapped when the next pullback goes deep, and their exits hit the trail'
chapter: ''
pages: n/a
tags:
- experiment
- trend
- projection
- strength-and-weakness
codability: codable
evidence: pending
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
status: planned
verdict: pending
family: trend
trials: 1
registered: '2026-12-10'
metrics: {}
run: ''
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
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

- [strength-and-weakness](strength-and-weakness.md): where the idea came from.
- [trapped-traders](trapped-traders.md): where the idea came from.
- [signal-builder-guide](signal-builder-guide.md): where the idea came from.
- [swing-points](swing-points.md): where the idea came from.
- [Rulebook](rulebook.md): every rule tested so far.
