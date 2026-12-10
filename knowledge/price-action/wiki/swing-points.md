---
title: Swing points
type: concept
summary: A swing high is a bar high with two lower highs on each side (a swing low mirrors it); it is known only two bars later, and in choppy markets only the obvious swings are kept.
chapter: "3"
pages: "p.71-74, p.88-90, p.97-98, p.115"
tags: [structure, swings, pivots, lookahead, trend]
codability: codable
evidence: "Used as 2-bar pivots, usable 2 bars later, in our setup tests; swing-based situation gave no edge (fg §12.2, §12.5); projection filter on trend removed winners (E041)"
sources: [ytc, fg]
updated: '2026-12-10'
---

# Swing points

**A swing high is a bar whose high beats the two bars before it and the two bars after it; it is the building block of S/R and trend, and it is only known two bars late.**

## What the book says

**Swing high** (p.71-72)
- A swing high (SH) is a turning point where rising price turns to falling price.
- His definition: a bar's high with two lower highs before it and two lower highs after it.
- Each of the four neighbours is compared only with the pivot bar. The two bars before need not be in any order between themselves, and nor do the two after (p.72).

**Swing low** (p.73-74)
- A swing low (SL) mirrors it: a bar's low with two higher lows before it and two higher lows after it, each compared only with the pivot.

**Equal highs and lows** (p.72, p.74)
- Several bars with the same high still form one swing high, as long as two bars with lower highs come before the group and two come after it.
- The same holds for a group of equal lows.

**What swings are for** (p.71, p.97-98)
- Most of his S/R comes from swing highs and lows (p.71, p.74). On the higher timeframe they become [support and resistance zones](support-and-resistance-zones.md).
- On the trading timeframe, swing highs and lows are the trading timeframe's own S/R. Other traders reference them, so they can stop later price (p.97-98).
- Trends are read from the sequence of swings. See [trend definition](trend-definition.md).
- He usually does not draw them on his chart, because they are visible by eye. He draws a line only when the swing has scrolled off the left of the screen. Learners may mark them until they see them without help (p.98).

**Pruning: keep the obvious ones** (p.88-90, p.98)
- In smooth, orderly price action every swing can be marked (p.88).
- More often price is choppy, with much bar overlap. Applying the definition strictly then gives a level every 10 to 20 pips, which is unworkable (p.89).
- His answer: step back mentally and keep only the turning points that stand out (p.89-90, p.98). If a swing looks significant, it probably is (p.98).
- So the rule is objective, but which swings count is a judgement.

**Significance can promote a swing** (p.115)
- In one example he marks a swing low because of how it formed: price fell, then reversed fast, which will have trapped shorts. That speed made it significant enough to define the trend (p.115).

## Why it works

- A swing point is the price where one side's urgency ran out and the other took over. Traders who saw it remember it and place orders near it: stops beyond it, entries at it.
- That is why price often reacts at old swings, and why a break of an important swing changes behaviour: the stops beyond it get filled and the traders who defended it are now trapped. See [trapped traders](trapped-traders.md).
- Pruning matters because only well-watched swings collect enough orders to matter. A tiny wiggle in chop has no audience.

## As a rule (for signal builders)

**Definition (book, `k = 2`)**

```
swing_high at bar i if:
    high[i-1] < high[i] and high[i-2] < high[i]      # two lower highs before
    high[i+1] < high[i] and high[i+2] < high[i]      # two lower highs after
plateau: bars j..i with equal highs H count as one swing high if
    the two bars before j and the two bars after i all have highs < H
swing_low: mirror with lows and ">"
```

- `k = 2` bars each side is the book's number. Larger `k` gives fewer, bigger swings: a mechanical form of pruning, and **our choice** if used.
- Pick one bar to stand for a plateau (first or last) and say which. The book does not.
- "Equal" needs a tolerance on real data: equal to the tick, or within `t * ATR` (**our choice**).
- An outside bar can be a swing high and a swing low at once. Decide how to order them (for example by which extreme came first on the lower timeframe) or drop one (**our choice**).

**Confirmation lag: the main lookahead trap**
- A swing high at bar `i` is only known at the close of bar `i + 2`. For a plateau ending at `i`, likewise at `i + 2`.
- Store two times per swing: `pivot_bar = i` (where the level is) and `final_at = i + 2` (when it may be used). Every rule reads swings by `final_at`.
- Labelling the pivot at bar `i` and using it at bar `i` is a future leak. A backtest with this bug looks great, because it "knows" every top.
- The lag in time: 6 minutes on his 3-min chart, 8 hours on 4h, 2 days on 1d, 2 weeks on 1w.
- The price lag is larger in fast markets. After a sharp top, price may be far from the swing high before the swing is confirmed. Entries and stops computed from a confirmed swing must use the price at `final_at`.
- In real time the human trader "sees" a turn earlier than `i + 2`. A code version cannot. That is a fair cost of being mechanical; do not shortcut it.

**Alternation**
- Raw pivots need not alternate: two swing highs can occur with no swing low between them under `k = 2`.
- For trend logic, collapse a run of same-type swings into the most extreme one (**our choice**), or insert the lowest low between two highs as an implied swing low (**our choice**). State which.

**Pruning proxies** (the book's step is visual; each proxy is **our choice**)
- Minimum swing size: drop a swing when the move from the previous opposite swing is below `s * ATR`.
- Higher order: take swing highs of the swing-high series (a "swing of swings").
- Significance: keep swings left fast, such as a move of `x * ATR` within `m` bars after the pivot. This matches the book's best-level idea (p.90).
- Keep a pruning rule simple and fixed before testing. Each variant is another trial.

**What to emit:** `pivot_bar`, `final_at`, `price`, `type`, the size of the move from the previous opposite swing in ATR, and the departure speed. Downstream rules need all of them.

## Crypto notes

- Our setup tests used the book's swing: 2 bars each side, usable 2 bars later (fg §12.2).
- Our `13_ytc_book.py` treats ties with a strict test on the left and a non-strict test on the right. That keeps one bar per plateau, but it accepts a plateau with only one lower bar after it, slightly looser than the book (our reading of the code).
- Our live analysis engine uses a different swing length (3, or 5 on 1d; see `docs/design/design.md`). That is not the book's swing; say so wherever it feeds a book-based rule.
- Single-coin swing structure, used to choose which setup to trade, did not add an edge (fg §12.5).
- **Wicks.** Crypto liquidation wicks create sharp, one-bar swing points that are visible to everyone. They often are the fast-departure levels the book prizes, but they also overshoot. A swing price at the wick and a zone at the body is a sensible split (our inference).
- Used for projection on trend's daily breakouts ([E041](exp-041-trend-no-falling-projection.md)): 2-bar pivots,
  known 2 bars late, cleaned to alternate highs and lows. 42% of 50-day breakouts came after a push that made no new
  extreme, so swing comparisons at a breakout often describe a range, not a trend.

## Pitfalls

- Using a swing before it is confirmed (our main trap; see above).
- Comparing neighbours with each other instead of with the pivot bar (p.72).
- Rejecting a valid swing because of equal highs or lows (p.72, p.74).
- Marking every swing in chop, which buries the few that matter (p.89).
- Tuning `k` and the pruning size together on the test period. Both are free parameters.

## Related

- [support and resistance zones](support-and-resistance-zones.md): higher-timeframe swings become zones.
- [trend definition](trend-definition.md): trend is read from the swing sequence.
- [market structure](market-structure.md): swings on two timeframes form the framework.
- [strength and weakness](strength-and-weakness.md): measured swing against swing.
- [stop placement](stop-placement.md): stops go beyond swings.
- [codability map](codability-map.md): which parts of the method rest on swings.
