---
title: Market structure
type: concept
summary: Higher-timeframe S/R zones form a framework; price moves back and forth between them, and a break of one zone sends price to the next.
chapter: '3'
pages: p.61-63, p.86-98
tags:
- structure
- support
- resistance
- framework
- higher-timeframe
- subjectivity
codability: proxy
evidence: Unranked levels fired too often and predicted nothing (fg §11.2, §11.3); a ranked-zone framework is untested; a crowd-entry level from OI builds worked in-sample (E027)
sources:
- ytc
- fg
updated: '2026-12-09'
---

# Market structure

**Mark a few higher-timeframe S/R zones and you have the map price moves on: it travels between zones, and when one breaks it heads for the next.**

## What the book says

**Why analyse at all** (p.61-62)
- Market analysis comes before any thought of trading. It builds situational awareness and focus.
- It asks two questions: where has price been, and where is it likely to go? (p.61)
- The chapter's order (p.62):
  1. structure the market with S/R;
  2. read the trend as price moves inside that structure;
  3. judge strength and weakness and project the future path;
  4. update the bias bar by bar.
- Structure is step 1 of the [initial market analysis](initial-market-analysis.md).

**Subjective, on purpose** (p.62-63)
- Traders' decisions follow no fixed rules, so price does not either. A fixed-rule model of the market is an approximation that fails at critical moments (p.62).
- Adding special rules to cover the exceptions does not rescue it, because the exceptions keep changing (p.63).
- Forcing objective rules over your own pattern reading creates mental conflict, and conflict leads to poor execution (p.62).
- The danger in subjectivity is a fixed bias. A trader with a preset direction finds many signals that agree with it, and they keep failing (p.63).
- If a session goes against expectations, stop and check on a chart whether you were trading with the flow or against it (p.63).
- He applies this subjectivity mainly to the framework (which levels count) and to the trend (p.63). For why this matters to a mechanical system, see [effective vs ineffective strategies](effective-vs-ineffective-strategies.md).

**The two principles** (p.86)
1. Price moves within a framework of support and resistance.
2. When price breaks a framework level, it moves to the next area of the framework.

- The levels are barriers to the trading timeframe trend; together they mark out the ground the fight happens on (p.86).
- The barriers are not walls. They are decision areas, where price either turns or pushes through, depending on sentiment (p.86).

**Building the framework** (p.88-91)
- Open the higher timeframe chart and mark the S/R areas (p.88). See [support and resistance zones](support-and-resistance-zones.md) for how each zone is drawn.
- The swing rules are objective, but not every level gets marked (p.88):
  - in smooth, orderly flow, mark them all (p.88);
  - in choppy, overlapping flow, the strict rules give a line every 10-20 pips. Step back and keep only the turning points that stand out (p.89-90).
- His test for a level: "If it looks like a relevant S/R level, then it probably is" (p.90).
- Never leave out the best levels: those where price left with the greatest imbalance, through a rapid reversal or a strong breakout from congestion (p.90-91).

**Worked examples** (p.92-95)
- Example 1, 30-min GBP: one resistance and three supports marked before the UK session, each 10-20 pips wide. The UK open dipped into the first support, then broke it and went straight to the second (p.92-93). That is principle 2.
- Example 2: four resistances (two merged into one area) and two supports. At the UK open price went straight through the first support, stopped at the second, failed there, and rallied through the range. The second resistance slowed it; the first capped the rest of the day (p.94-95).
- He uses the same example to warn against standing orders at levels. Zones, including session-range edges that many traders watch, are only places to watch the trading and lower timeframes. The reaction there sets the bias: a test that holds, a breakout, or a breakout failure (p.95).

**Keeping it current** (p.96)
- His practice drill: start at a session open, mark the zones from the data on the left, then step forward bar by bar, adding new areas as they form and dropping areas that lose relevance.
- How far back: as far as needed, but older levels usually matter less. Clear daily levels can last months, historic levels years.

**Structure inside structure** (p.97-98)
- The same principles hold on every timeframe. Inside the higher timeframe framework, price moves between the trading timeframe's own S/R: its swing highs and lows (p.97).
- Those swings are referenced by other traders and can stop price too (p.98).
- In chop, select only the obvious swings, as on the higher timeframe (p.98). See [swing points](swing-points.md).

## Why it works

- Each zone holds orders from traders with a memory of it: trapped holders wanting breakeven, traders who missed the last move wanting a second chance, and profit takers. See [trapped traders](trapped-traders.md).
- Between zones there is little memory, so few orders stand in the way. Price crosses that space faster and stops at the next place where orders wait. This is principle 2.
- A break that holds converts the broken zone's defenders into trapped traders, whose exits add fuel toward the next zone.

## As a rule (for signal builders)

**The framework as a data structure**, updated at each closed higher-timeframe (HTF) bar:

```
zones   = ranked, merged HTF zones usable at t    (support-and-resistance-zones)
above   = zones with lower edge > close[t], nearest first
below   = zones with upper edge < close[t], nearest first
inside  = zone containing close[t], if any
room_up   = (above[0].lower - close[t]) / ATR_ttf[t]
room_down = (close[t] - below[0].upper) / ATR_ttf[t]
```

- **Principle 1 as features:** `inside`, `room_up`, `room_down`, and the position between the two nearest zones (0 = at support, 1 = at resistance).
- **Principle 2 as a target rule:** after an accepted break of zone Z, the next target is the next zone beyond Z. See [targets](targets.md).
- **Acceptance** of a break: see [trend definition](trend-definition.md). A wick through a zone is not a break.
- **Pruning to a workable map:** keep the top `N` zones on each side of price by quality and age. `N = 3` is **our choice** (fg §11.6 proposes 3 to 5). The book's pruning is visual; any proxy is a free parameter.
- **Bar-by-bar update** mirrors his drill (p.96). Add zones at their `usable_from` time. Drop a zone when it decays below a weight floor or another zone absorbs it (**our choice**).

**A testable claim (principle 2).** The book shows examples, not statistics. One fair test:
- After an accepted close beyond zone Z, measure how often price reaches the next zone before it closes back beyond Z's far edge.
- Compare with the same distance measured from random bars of the same coin.
- That checks the framework itself, before any setup is layered on it.

**Lookahead traps**
- Zones are known only after their swing is confirmed and their quality is measured. See [swing points](swing-points.md).
- "Which zones were relevant" must not be chosen by looking at where price later stopped. A framework picked by eye on a past chart is in-sample by construction.
- The HTF bar in progress is not part of the framework at a trading timeframe close.

## Crypto notes

- **Too many levels is the cluttered chart the book warns about.** pattern_4h used 8 level kinds on 3 timeframes, unranked, and fired on 3.9 of every 100 4h bars (fg §11.2). Its signals carried no information before costs (fg §11.3). That is the opposite of a short list of obvious zones.
- **The fair test has not run.** Our plan keeps the top 3 to 5 daily zones ranked by departure speed and trades only test and breakout-failure setups at them (fg §11.6). A cheaper first check measures gross edge over a placebo before any family is built (fg §11.6).
- **Location alone did not route well.** Single-coin swing structure, used as the "situation" switch, did not help. Market breadth and open-position count did (fg §12.5). Structure may still matter for targets and room, which we have not tested.
- **Framework timeframe.** For 4h trading use 1d zones; for 1d trading (where costs pushed us, fg §12.1) use 1w zones. See [multiple timeframe analysis](multiple-timeframe-analysis.md).
- **No sessions.** His frameworks lean on session highs, lows and ranges (p.92-95). On crypto, the prior day and week extremes and the 00:00 UTC open are the nearest equivalents (our inference).
- **A measured crowd can stand in for a swing level.** The OI-build trap used no swing zone: its level is the
  extreme of the bars in which open interest built, where the crowd entered. It earned +0.058 R in both halves
  ([E027](exp-027-oi-trap-no-washed-shorts.md)), more than the price-only breakout failure at swing levels (+0.02 R,
  [E013](exp-013-setup-bof-range.md)). Our reading: a level is real when a known group is wrong beyond it; swings are one
  proxy for that, positioning data another. In-sample; promising.

## Pitfalls

- Marking every level the swing rule produces in a choppy market (p.89).
- Missing the fast-departure levels, which are the best ones (p.90).
- Treating zones as order points instead of places to watch (p.95).
- Building the analysis around a fixed directional bias (p.63).
- Choosing levels with hindsight in a backtest (our trap).
- Expecting the framework to give direction. It gives location and barriers; trend and strength give direction.

## Related

- [support and resistance zones](support-and-resistance-zones.md): how each zone is drawn and ranked.
- [swing points](swing-points.md): the turning points behind both timeframes' structure.
- [multiple timeframe analysis](multiple-timeframe-analysis.md): why the framework is built on the higher timeframe.
- [trend definition](trend-definition.md): how price moves within the framework.
- [six principles of future direction](six-principles-of-future-direction.md): what to expect at a framework level.
- [initial market analysis](initial-market-analysis.md): structure is step 1.
- [targets](targets.md): the next zone as a target.
