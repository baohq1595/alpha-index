---
title: Codability map
type: synthesis
summary: Every element of the method sorted into codable, proxy (a rule stands in for judgement) or judgement (no rule reproduces it), with the page that holds the rule sketch.
chapter: "3, 4"
pages: "p.60-324"
tags: [codability, rules, signals, overfitting]
codability: n/a
evidence: "Proxied versions measured: fg §11-12"
sources: [ytc, fg]
updated: 2026-12-09
---

# Codability map

**The book gives some objective definitions (swings, candle types, expectancy, the R:R skip rule) and leaves the rest
to the trader's read. A signal builder must know which is which: every proxy carries parameters the book never
gave, and each one is a trial against the deflated-Sharpe gate.**

Three levels, used in every page's `codability` field:

- **codable**: the book's own definition can be written as a rule with no invented number.
- **proxy**: a rule can stand in, but its thresholds are **our choice**. Overfitting risk.
- **judgement**: the author says it is a read of the market; any rule is a different strategy.

## The map

| Element | Level | What the book fixes | What a rule must invent | Page |
|---|---|---|---|---|
| Swing high / low | codable | 2 lower highs each side of the pivot bar | Nothing, but it is usable only 2 bars later | [swing points](swing-points.md) |
| Nine candle types | codable | Close position in thirds; close vs prior range | Nothing; its *meaning* is judgement | [candle classification](candle-classification.md) |
| Trend end | codable | Uptrend ends when the swing low before the highest high breaks | Acceptance filter (N closes beyond) | [trend definition](trend-definition.md) |
| Sideways trend start | codable | Four turning points inside a prior swing's range | Nothing | [trend definition](trend-definition.md) |
| Expectancy, R:R skip rule | codable | Skip if reward to T1 is under risk | Nothing | [expectancy](expectancy.md), [entry methods](entry-methods.md) |
| Risk limits | codable | 1% a trade, 0.5% a part, 3% open, session stops | Daily-to-weekly translation | [money management](money-management.md) |
| S/R zone from a swing | proxy | Wick plus body of the swing candle | Merge distance, ranking, age decay | [support and resistance zones](support-and-resistance-zones.md) |
| Which levels matter | judgement | "Obvious" levels; best where price left fast | Ranking by departure speed, top-k | [support and resistance zones](support-and-resistance-zones.md) |
| Strength and weakness | proxy | Compare slope, projection, depth with recent swings | Every threshold | [strength and weakness](strength-and-weakness.md) |
| Climactic move | proxy | Wide ranges, far from the MA, high volume | Range and distance multiples | [strength and weakness](strength-and-weakness.md) |
| Expected future path | proxy | Six principles | Mapping features to a principle | [six principles](six-principles-of-future-direction.md) |
| Setup location and type | proxy | Five setups, each with location and weakness condition | Bar windows, distances | [setup locations](setup-locations.md) |
| Breakout failure window | proxy | Ideally 3-5 bars, no fixed number | The window | [setup bof](setup-bof.md) |
| Stall | judgement | About 3 bars that cannot push on | What counts as "cannot push" | [entry methods](entry-methods.md) |
| Last Wholesale Price | proxy | Breakout of the reversal pattern in the zone | Which bars form the pattern | [entry methods](entry-methods.md) |
| Stop placement | proxy | Beyond structure, "about 2 pips" | Buffer in ATR | [stop placement](stop-placement.md) |
| T1 / T2 | proxy | Next trading-TF swing; next higher-TF level | Which swing; "just inside" distance | [targets](targets.md) |
| Breakeven move | judgement | When you would not want the trade at entry again | A rule such as "at T1" | [trade management](trade-management.md) |
| Soft time stop | proxy | Exit when no progress in reasonable time | N bars, MFE threshold | [trade management](trade-management.md) |
| Scratch, reverse BOF into BPB, extend T2 | judgement | Bar-by-bar read | Everything | [trade management](trade-management.md) |
| Premise confirm / invalidate each bar | judgement | Ongoing analysis questions | Everything | [ongoing market analysis](ongoing-market-analysis.md) |
| Who is trapped | judgement | Traders proven wrong at real S/R | A positioning feed can measure it instead | [trapped traders](trapped-traders.md) |

## How to use it

- **Count the proxies before you build.** A family with ten proxy thresholds is ten trials, not one. Fix them from
  the book or from an earlier, separate dataset, and write them down before the first run.
- **Prefer measuring to inferring.** Where the book infers crowd behaviour from bars ("who is trapped"), crypto has
  direct data: long/short ratios, funding, open interest, breadth. Our one positioning stream measured +0.045 R a
  trade; the inferred candle versions measured about zero (fg §11, §15).
- **A mechanical result does not grade the book.** The author puts his edge in the judgement rows. A loss tests our
  rule, not his method (fg §11.5).

## Related

- [Signal builder guide](signal-builder-guide.md): the build checklist that uses this map.
- [Effective vs ineffective strategies](effective-vs-ineffective-strategies.md): the author's view of mechanical systems.
- [Crypto backtest evidence](crypto-backtest-evidence.md): what the proxied versions measured.
