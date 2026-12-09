---
title: Candle classification (nine types)
type: concept
summary: Every bar is one of nine types from its close position (thirds of its range) and its close against the prior bar's range; read it for sentiment in context, never as a signal alone.
chapter: "3"
pages: "p.179-188"
tags: [concept, candle, sentiment, ongoing-analysis]
codability: codable
evidence: "Nine types untested; related candle-at-level signals carry ~0 edge on 4h/1d perps, daily engulfing a faint lead overlapping trend (fg §11.3-11.4)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Candle classification (nine types)

**Two cheap facts about each bar, where it closed in its own range and where it closed against the prior bar,
give a sentiment reading on every bar; the reading means something only in context.**

## What the book says

- Ongoing analysis questions every candle on the trading timeframe. The first step is the sentiment of the latest
  candle pattern (p.179-180).
- Each candle gets one of nine types from two attributes (p.180-181):

**Close Position** (one candle on its own, p.181-183):
- *High Close*: close in the upper third of the candle's high-low range. Bullish for that bar.
- *Mid Close*: close in the middle third. Neutral; price went both ways.
- *Low Close*: close in the lower third. Bearish.
- Within each class the path inside the bar changes the degree. A bar that fell from its open before closing high
  is a bit less bullish than one that rose straight from its open; a narrow low-close bar is less bearish than a
  wide one (p.182-183).

**Close Comparison** (two candles, p.183-184):
- *Bull candle*: closes above the previous bar's high. Bullish.
- *Range candle*: closes inside the previous bar's range. Neutral.
- *Bear candle*: closes below the previous bar's low. Bearish.

**Combining them** (p.185-186):
- Start from the close comparison: bull, range or bear sets the direction of the 2-candle pattern.
- The close position then grades it:
  - High Close Bull = strongly bullish; Mid Close Bull = less so; Low Close Bull = weak bullish (higher prices were
    rejected).
  - Low Close Bear = strongly bearish; Mid Close Bear = less so; High Close Bear = weak bearish (lower prices
    rejected).
  - Range candles are neutral, but the grade depends on the prior bar. His example: a high-close range bar that only
    retraces about half of a strong low-close bar sits slightly on the bearish side of neutral; a low-close range bar
    in the mirror case sits slightly bullish; a mid-close range bar is plain neutral (p.185-186).

**Why not classic candlestick patterns** (p.186-187):
- Reversal patterns are fine if you like them, but they show up only now and then. The nine types give a read after
  *every* bar, which is the point (p.186).
- The classification takes a couple of seconds (p.187).

**Context decides the meaning** (p.187-188):
- The same type can mean different things. A low-close range candle after a weakening rally that poked into
  resistance and was rejected is fairly bearish (trapped longs exit below it). The same type in the middle of narrow
  congestion means nothing (p.187-188).
- No fixed rule maps a pattern at a given place to a fixed meaning; every occurrence is unique (p.188).
- Classic patterns appear later in the book only as lower-timeframe entry triggers inside a setup area; see
  [lower-timeframe triggers](lower-timeframe-triggers.md).

## Why it works

- The close is where the bar's fight ended. A close near the extreme shows one side still pushing at the bell; a
  close beyond the prior bar shows the push carried past the last area of agreement
  ([order flow and urgency](order-flow-and-urgency.md)).
- Disagreement between the two parts (bull candle, low close) shows the push met opposing orders (p.185), which is
  where [trapped traders](trapped-traders.md) can form.

## As a rule (for signal builders)

Exact classification (the book's definitions; only the edge cases are **our choice**):

```python
def classify(o, h, l, c, prev_h, prev_l):
    rng = h - l
    if rng <= 0:                      # zero-range bar: our choice
        pos = "MID"
    else:
        x = (c - l) / rng             # 0 = closed on the low, 1 = on the high
        pos = "HIGH" if x > 2/3 else ("LOW" if x < 1/3 else "MID")   # boundary to MID: our choice
    if c > prev_h:
        cmp = "BULL"                  # strictly above prior high (p.183)
    elif c < prev_l:
        cmp = "BEAR"                  # strictly below prior low (p.183)
    else:
        cmp = "RANGE"                 # equal to prior high/low counts as inside: our choice
    return pos, cmp                   # 3 x 3 = nine types, e.g. ("LOW", "BULL") = Low Close Bull
```

Sentiment score (**our choice** of numbers; the book gives only the ordering, p.185-186):

| Type | Score | Type | Score | Type | Score |
|---|---|---|---|---|---|
| High Close Bull | +3 | High Close Range | see below | High Close Bear | -1 |
| Mid Close Bull | +2 | Mid Close Range | 0 | Mid Close Bear | -2 |
| Low Close Bull | +1 | Low Close Range | see below | Low Close Bear | -3 |

- Range candles: the book's grade follows the prior bar, not the close position alone. A simple proxy (**our
  choice**): score = +0.5 x sign of (close - prior bar midpoint) only when the prior bar is not a strong opposite bar
  (|prior score| < 3); otherwise 0. Or keep range candles at 0 and pass close position as a separate feature.
- Extra degree features from the within-bar path (p.182-183), all **our choice**: open position in the range,
  upper and lower tail as a share of range, range / ATR(14).

Using it:
- Use the type as a *context-conditioned feature*: sentiment at a zone, on a pullback, or at a key swing
  (see [ongoing market analysis](ongoing-market-analysis.md)). Never as a standalone entry trigger (p.188).
- A natural use is premise checking: in an expected weak pullback, a High Close Bull against it is a surprise; a
  run of Mid Close Range bars confirms the stall.

Lookahead traps:
- Classify only closed bars. `prev_h`, `prev_l` are the previous closed bar on the same timeframe.
- A 4h or 1d bar built from a different session cut (UTC vs exchange time) changes the type. Fix one cut.
- Intrabar path features need lower-timeframe data. Using the 4h open-high-low-close order guess is a leak if it
  assumes the high came before the low.

## Crypto notes

- We never tested the nine types as such. Nearby results on 4h/1d perps:
  - Our level-rejection candle signals had zero information before costs (+0.002 ATR excess after 1 day, CI -0.026
    to +0.030), and closing in the top quarter of the bar changed nothing (fg §11.3).
  - Textbook pin bars lost on both timeframes, worse than random on 1d (fg §11.4).
  - Daily engulfing was the one faint lead, +0.045 to +0.065 R net with CI touching zero, and partly trend drift
    (fg §11.4). A High Close Bull is close to that shape (a one-bar breakout), so expect the same overlap with trend.
- What moved results was context: trend side, crowded breadth, coin volatility (fg §6, §11.5). That matches the
  book: the candle is the last and least important layer.
- On 4h, costs (about 0.06-0.08 R) exceed what candle signals earn (0-0.03 R gross) (fg §11.4, §11.5).
- Our inference: alt wicks on thin books distort the thirds. Check whether last-price or mark-price bars give the
  same type before relying on close position.

## Pitfalls

- Using a type as a trade signal. The book says context sets the meaning (p.188), and our data agrees (fg §11.5).
- Treating every High Close as equally bullish. The within-bar path grades it (p.182).
- Forgetting the prior bar for range candles. The same close position can lean either way (p.185-186).
- Spending long on it. It is a seconds-long read that feeds the premise check (p.187).

## Related

- [Ongoing market analysis](ongoing-market-analysis.md): the bar-by-bar loop this feeds.
- [Lower-timeframe triggers](lower-timeframe-triggers.md): where classic candle patterns do appear in the book.
- [Effective vs ineffective strategies](effective-vs-ineffective-strategies.md): why pattern-only systems fail.
- [Crypto backtest evidence](crypto-backtest-evidence.md): the candle tests in full.
