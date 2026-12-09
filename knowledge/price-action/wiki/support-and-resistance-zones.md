---
title: Support and resistance zones
type: concept
summary: S/R are price areas where a past order-flow imbalance makes traders act again; draw them as zones from higher-timeframe swings, keep the levels price left fastest, and expect broken levels to flip roles.
chapter: "3"
pages: "p.64-78, p.84-85, p.90-96"
tags: [structure, support, resistance, zones, polarity, higher-timeframe]
codability: proxy
evidence: "Level quality barely mattered for 4h rejection signals; 1w levels best for longs, +0.129 ATR, CI crosses zero (fg §11.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Support and resistance zones

**Support and resistance are areas, not lines: places where traders remember a past imbalance and act on it again, and the best ones are where price left in a hurry.**

## What the book says

**What S/R is**
- S/R are barriers to price. Support is a floor that limits falls; resistance is a ceiling that limits rallies (p.64).
- Support is an area where demand overcomes supply; resistance is an area where supply overcomes demand (p.70).
- A rally stops at resistance for one or both of two reasons (p.65):
  - buyers lose their urgency at higher prices;
  - higher prices attract sellers: longs take profit and new shorts enter.
- The mirror holds at support: sellers lose urgency, and lower prices attract short covering and new longs (p.65).

**Why the same area works again: regret and trapped traders** (p.66-68)
- Longs who saw a sharp fall from a high regret not selling there. They resolve to sell if price ever returns, which caps the next rally near that high (p.66-67).
- Late longs who bought the break above the old high and then sat in drawdown want out at breakeven. Each return to their entry gives them that chance, and their selling builds resistance in one area (p.67).
- Shorts riding a fall remember where buyers last stepped in fast. They cover as price nears that low, and new longs join them, so support appears there (p.68).
- Expectation alone also does it: if everyone sees an obvious level, buyers hold back at resistance and sellers press, which creates the resistance they expected (p.70).
- In short, traders compare price with past areas that caused a strong emotion: regret at a missed move, or pain from a losing position (p.70). See [trapped traders](trapped-traders.md).

**Polarity flip** (p.69-70)
- When support breaks, three groups want to sell if price comes back to the break point:
  - longs who held through the break and now want to get out near breakeven;
  - shorts who missed the breakdown and want a second chance;
  - breakout shorts who took profit at the stall and want to re-enter at a better price.
- Their selling shows as upper tails rejecting the old support: old support now acts as resistance (p.70).
- Broken resistance becomes support by the same logic in reverse (p.70).

**Where S/R comes from**
- Mostly from swing highs and lows, the market's turning points (p.71). See [swing points](swing-points.md).
- Other sources, if your market shows them:
  - gaps, which matter in index futures but rarely in FX (p.74-75);
  - the edges of congestion, especially a congestion that price left with a strong breakout (p.78, p.90, p.92);
  - widely watched session ranges, such as the Asian-session range in FX (p.95);
  - round numbers, used to snap a level (p.76).
- S/R found on the higher timeframe is called support or resistance; turning points on the trading timeframe are just swing highs and lows (p.84). He dropped the old "major/minor" names because they wrongly suggest one kind is always stronger (p.85). See [multiple timeframe analysis](multiple-timeframe-analysis.md).

**How to draw the zone** (p.75-78)
- He may draw one line, but he thinks of an area. In his words, "S/R is an AREA in which traders make decisions" (p.75).
- Price may turn before the line, and a poke through the line is not necessarily a break of the area (p.75).
- The usual line sits at the high of the swing-high candle (low of the swing-low candle). He moves it to a round number when the swing pierced that number by a few pips (p.76).
- The area he pictures is the wick plus the body of the swing candle (p.76).
- A small swing candle: use its whole range (p.76).
- A swing candle too large to define the area: look at nearby structure or at a lower timeframe for a tighter region (p.76). One worked case uses the span from the top of a big swing high down to the point where price had earlier broken out above an older high (p.78).
- With long tails at a low, he may keep only the part of the tails that broke out of a nearby congestion (p.78).
- The edges cannot be exact. Being a few pips out does not matter (p.77).
- His example zones on a 30-min GBP chart are 10 to 20 pips wide; one support area stretches up to where momentum exploded (p.92).

**Which levels are best** (p.90-91)
- The best levels are those where the supply/demand imbalance was greatest when price last left: the bulls' and bears' urgency differed most, so price moved fast.
- On a chart: a swing that reversed rapidly, or a congestion that broke out suddenly with good follow-through. Never leave these out.

**Age** (p.96)
- Look back as far as you need to.
- The longer since price was last at a level, the less it usually matters, because S/R comes from traders' memories and actions.
- Clear daily-chart levels can matter for months; historic lows can matter for years.

**S/R is a place to watch, not an order** (p.77, p.95)
- He does not assume a level will hold. He watches how price behaves there, then decides between a test that holds, a breakout, or a breakout that fails.

## Why it works

- A level is a memory of a past fight that one side won by a wide margin. The losers of that fight, and those who missed it, have orders waiting there.
- At a broken level the waiting orders all point the same way: trapped holders want out at breakeven, and those who missed the move want in. Both push price away from the level. This is the order flow behind the flip, and the reason [breakout pullback](setup-bpb.md) and [breakout failure](setup-bof.md) setups sit at these places.
- Fast departure means one side was desperate. Desperate traders who missed it, or were caught by it, are the ones most likely to act on a return. See [order flow and urgency](order-flow-and-urgency.md).

## As a rule (for signal builders)

Inputs: closed higher-timeframe (HTF) bars; HTF ATR; confirmed swing points from [swing points](swing-points.md).

```
for each confirmed HTF swing high at bar i (usable from bar i+2, see swing-points):
    body_top = max(open[i], close[i])
    rng      = high[i] - low[i]
    if rng < a * ATR[i]:            zone = [low[i], high[i]]          # small candle: whole range
    elif rng > b * ATR[i]:          zone = [high[i] - c*ATR[i], high[i]]  # big candle: tighten
    else:                           zone = [body_top, high[i]]        # wick + body
    (mirror for swing lows: [low[i], min(open, close)])
    quality  = max favourable excursion away from the zone in the next m bars / ATR[i]
    usable_from = max(i + 2, i + m)     # quality needs m future bars
merge zones whose ranges overlap or sit within d * ATR; keep the max quality
weight   = quality * decay(bars since price last traded inside the zone)
keep the top N zones above price and the top N below
```

- **Our choices:** `a = 0.5`, `b = 1.5`, `c = 0.5`, `m = 3`, `d = 0.25`, `N = 3` (fg §11.6 suggests 3 to 5), and the decay curve. None of these numbers is in the book. Each is a free parameter and an overfitting risk.
- **Big-candle rule.** The book narrows a big candle using lower-timeframe structure. The `c * ATR` clip is a crude stand-in.
- **Quality = departure speed.** This is the book's best-level test made numeric. The book ranks levels by departure, not by how often they were touched (p.90). A touch count measures how often a level was tested, which is a different idea.
- **Age.** Measure age from the last visit to the zone, not from when it formed (p.96).
- **Congestion edges.** Optional second source: a run of at least `k` overlapping bars (our choice) left by a breakout bar of range above `x * ATR` (our choice). Zone = the congestion edge on the breakout side.
- **Round numbers.** Optional snap: move the zone edge to a round number within `e * ATR` (our choice).
- **Polarity.** A zone has no fixed side. It is support when price is above it and resistance when below. A zone is "broken" only on an accepted close beyond its far edge (see [trend definition](trend-definition.md) for acceptance). A wick through the line is not a break (p.75).
- **Lookahead traps:**
  - The swing itself is known only two bars after the pivot.
  - The quality score needs `m` bars after the pivot. Do not rank zones with future bars.
  - Merging and the "top N" cut must use only zones usable at the decision bar.
  - "Last visit" must be computed from bars up to the decision bar.
  - Never take a full-history touch count; later touches leak the future.
- **What to emit:** zone id, bounds, side relative to price, quality, age, whether it has flipped, and distance from price in trading-timeframe ATR. Setups and targets need these, not just a price.

## Crypto notes

- **Ranking mattered less than hoped.** Our 4h rejection signals at levels predicted nothing before costs, and level quality barely changed that. Weekly levels were the best for longs, +0.129 ATR one day later (n 1,001), but the confidence interval crossed zero (fg §11.3).
- **Too many levels is the cluttered chart the book warns about.** pattern_4h took 8 level kinds on 3 timeframes, unranked, and fired on 3.9 of every 100 4h bars (fg §11.2). The book's answer is fewer, hand-picked zones. Our proposed fair test keeps the top 3 to 5 daily zones ranked by departure speed (fg §11.6). It is untested.
- **Timeframe.** With 4h trading, zones come from 1d. With 1d trading, which costs pushed us towards, zones come from 1w (fg §12.1). See [crypto adaptation](crypto-adaptation.md).
- **Round numbers** exist in crypto (BTC at 10k steps, alts at 1.00, 0.10). Whether they act like FX round numbers is untested.
- **Session ranges** have no direct crypto equivalent. The daily 00:00 UTC open and the prior day or week high and low are the closest (our inference).
- **Wicks.** Liquidation wicks on alt perps can overshoot a zone by far more than a few pips. That argues for zone edges at the body and for close-based breaks (our inference).

## Pitfalls

- Treating a line as exact. A break of the line is not a break of the area (p.75).
- Placing orders at every level. The book watches levels; the trade comes from how price behaves there (p.95).
- Missing the best levels: rapid reversals and congestions left with a strong breakout (p.90).
- Marking every swing in a choppy market, which gives a level every few pips (p.89). See [market structure](market-structure.md).
- Giving old levels the same weight as recent ones (p.96).
- In our data: unranked levels from many sources, used as triggers, carry no information (fg §11.3).

## Related

- [swing points](swing-points.md): the turning points most zones come from.
- [market structure](market-structure.md): how the zones form the framework price moves within.
- [multiple timeframe analysis](multiple-timeframe-analysis.md): why zones come from the higher timeframe.
- [trapped traders](trapped-traders.md): the order-flow reason levels hold and flip.
- [setup-tst](setup-tst.md), [setup-bof](setup-bof.md), [setup-bpb](setup-bpb.md): the setups that trade at zones.
- [targets](targets.md): the next zone is the second target.
- [strength and weakness](strength-and-weakness.md): how the approach into a zone says whether it will hold.
