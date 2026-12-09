---
title: Ongoing market analysis
type: process
summary: The bar-by-bar loop (classify the candle, place it in context, ask whether it supports the premise, repeat) that keeps the expected path current.
chapter: "3"
pages: "p.179-212"
tags: [process, analysis, premise, candle, context]
codability: judgement
evidence: untested
sources: [ytc, fg]
updated: 2026-12-09
---

# Ongoing market analysis

**You already expect a path; after each bar, ask whether the new bar supports it, and if not, wait or rebuild the
premise.**

## What the book says

### Why every bar

- The [initial analysis](initial-market-analysis.md) gives a first premise. New bars then arrive one at a time; most
  add nothing, a few change the read (p.179).
- Skip the bars and you become reactive: surprised by moves and chasing entries after they are obvious to the crowd.
  Watching each bar keeps you ahead of price and of other traders' decisions (p.179).
- Main focus is the trading timeframe; every candle gets questioned (p.180).

### The four steps (p.193-194), restated

1. **Candle sentiment.** Classify the bar into one of the nine types and note its sentiment
   ([candle classification](candle-classification.md)) (p.180-187).
2. **Context.** Place the bar against the background: where it is relative to S/R, where it is in the trend, and
   where it is relative to key swing highs and lows (p.187-191).
3. **Premise check.** Does this bar fit the expected path? (p.191)
   - Yes: wait for the next bar.
   - No: decide whether to give it one more bar or to redo the initial analysis.
   - Unsure: wait; another bar is coming.
4. **Repeat** on every new bar (p.194).

### Context, in more detail (p.187-191)

- Context is subjective; it raises questions rather than giving answers, and every occurrence is unique (p.188-189).
- **S/R**: Was the approach strong or weak? Does this bar continue that or change it? Are there tails rejecting the
  level? If the level was breached, is price accepting the new area or rejecting it? (p.189)
- **Trend**: Is the bar on an extension or a pullback? Early or late and stretched? Did the extension pass the prior
  swing? Is the pullback deeper than expected, or part of a multi-swing correction? Or is price in a range? (p.189)
- **Swings**: In an uptrend, pullbacks to prior swing-low support are watched hardest; they should hold. Pullbacks to
  prior swing highs matter less. Extensions should break the prior high; if they cannot, watch for more weakness and
  a complex correction or reversal. A downtrend mirrors this. In a range, watch the boundary tests the same way as S/R
  (p.190-191).

### Surprise vs invalidation (p.191-192)

- You will know when something is off because price surprises you: a strong close through resistance you expected
  price to crawl into, a second failure at a level you expected to break, an extension that stalls at the prior high
  (p.191).
- A surprise does not by itself cancel the premise. It puts you on high alert (p.191).
- Invalidation is when the bar and its context clearly contradict the plan, such as a strong bear bar off resistance
  that breaks and holds below the recent swing low when you expected a break up. Then revise (p.192).
- The short version: you have an expected path; is the latest action supporting it or not (p.195, p.206)?
- It should take 10-15 seconds a bar; longer means hunting for certainty that is not there (p.195).

### Worked examples, in brief

- **Example 1** continues the initial analysis (downtrend, expected path to support) (p.196-202):
  - The open brought a strong bull bar. More bullish than wanted, but open volatility was expected and the swing high
    held, so: high alert, premise kept (p.198).
  - Following bars stalled (failure to continue up), then a strong bear bar made a new low and trapped longs: premise
    confirmed (p.198).
  - Later a strong bull bar reversed a bear bar: a surprise. Follow-through would force a rethink; instead the next
    bars failed to go higher, and price resumed to support (p.200).
  - Near support the premise had played out, so he re-ran the principles: a weak approach meant expect a test that
    holds. It held, a bull bar broke the small congestion, the retest was weak, and a new premise (rally toward
    resistance) took over until the trend turned up (p.200-202).
- **Example 2** shows a premise failing (p.203-205):
  - Premise: a weak pullback, then a second push to resistance. Tails on the pullback bars supported it (p.204-205).
  - The rally bar was weak and the next bar closed below it: not as expected. He downgraded to a complex pullback
    (principle 2) with a clear invalidation, the pullback low (p.205).
  - Price broke that low: no premise, wait for more data. One bar later the trend turned down and a new premise
    formed (p.205).

### Practice and journal (p.207-208)

- Practise by following live price with no trades: set a premise, then update it bar by bar (p.207).
- Keep a market structure journal: annotated chart printouts of how your market behaves at recurring spots (session
  opens, daily highs and lows, retests of climaxes, pre-news ranges), plus a lessons-learnt sheet (p.208). See
  [trader development](trader-development.md).

### Alternative questions (addendum, p.210-212)

He sometimes uses other question sets when he feels out of sync. In brief, eight angles:
- winners and losers: who drives this swing, are they right, where are their stops and targets, where would late
  entrants get stopped;
- trapped traders: where are the latest ones, where will they hope to exit, where will they give up
  ([trapped traders](trapped-traders.md));
- most likely move, a second and a third possibility, and what price must do first for each;
- what a bullish, bearish and neutral market would each do here;
- bulls vs bears: who controls, how firmly, is control shifting, what would hurt the controlling side most;
- professionals vs novices: where each entered or will enter, with their stops and targets;
- best and worst places to enter or add now ([wholesale vs retail entries](wholesale-vs-retail-entries.md));
- the day's open and price against yesterday's close, high and low.

## Why it works

- A premise is a model of who is positioned where. Each bar is new evidence about urgency on both sides. Updating
  every bar keeps the model aligned with order flow, so the trader enters where others are proven wrong instead of
  after them ([order flow and urgency](order-flow-and-urgency.md)).

## As a rule (for signal builders)

The book calls step 2 purely subjective (p.189), so a rule is a proxy. A sketch, with names ours:

Per closed bar on the trading timeframe:
1. `pos, cmp, score = classify(bar, prev_bar)` from [candle classification](candle-classification.md).
2. Context tags (thresholds **our choice**):
   - `at_zone`: bar overlaps a zone or is within 0.5 ATR of it; `breached`: close beyond the zone.
   - `leg`: extension or pullback, from the running leg relative to the trend; plus running `proj` and `depth`.
   - `at_key_swing`: within 0.5 ATR of the premise's `invalidate_level` or `trend_change_level`.
3. Premise check against the premise object from [initial analysis](initial-market-analysis.md):

| Result | Rule sketch |
|---|---|
| SUPPORT | bar score agrees with the expected direction, or a neutral bar during an expected pause |
| SURPRISE | score <= -2 against the expected direction (or +2 for a short premise), or a failure to continue where continuation was expected |
| INVALID | a close beyond `invalidate_level`, or two SURPRISE bars within 3 bars with follow-through |
| UNSURE | anything else |

4. State machine (**our choice** of all counts): NORMAL -> ALERT on SURPRISE; ALERT -> NORMAL if the next 1-2 bars
   fail to follow through; ALERT or NORMAL -> REBUILD on INVALID, which re-runs the initial analysis; REBUILD with no
   clear path -> NO_PREMISE until a new pivot confirms. The book's example 2 passes through all four states (p.205).
5. Log every state change. A setup layer should only arm in NORMAL or after a fresh premise.

Lookahead traps:
- The book's reader works intrabar, before the bar closes (p.197). A bar-close system reacts later; do not credit it
  with his timing.
- `invalidate_level` must be fixed when the premise is made, not moved after the fact.
- The re-run in REBUILD may use only pivots confirmed by that bar.

## Crypto notes

- On 4h this is six checks a day per coin; on 1d, one. Our inference: for many coins at once, run the loop on
  closes and alert only on SURPRISE and INVALID.
- 24/7 markets have no session opens, so the book's open-volatility allowance (p.198) maps, at most, to the daily
  close and funding times (our inference).
- The addendum's last question (today's open vs yesterday's range) maps to the 00:00 UTC daily bar (our inference).
- No part of this loop has been tested by us. Candle features alone gave no edge (fg §11.3-11.4); market-level
  context did more (fg §6, §12.5). Our inference: add market regime as a context tag, next to the book's three.

## Pitfalls

- Reading each bar alone. The type means little without location (p.188).
- Dropping the premise at the first surprise; a surprise means high alert, not invalidation (p.191).
- Holding a premise after its invalidation level breaks (p.192, p.205).
- Overthinking: seconds per bar, not minutes (p.195).
- Looking for setups during practice; the drill is reading price only (p.207).

## Related

- [Initial market analysis](initial-market-analysis.md): makes the premise this loop tests.
- [Candle classification](candle-classification.md): step 1.
- [Six principles of future direction](six-principles-of-future-direction.md): used again when a premise is rebuilt.
- [Strength and weakness](strength-and-weakness.md): the context questions on extensions and pullbacks.
- [Trade management](trade-management.md): premise invalidation is also an exit reason.
- [Trader development](trader-development.md): practice and the market structure journal.
