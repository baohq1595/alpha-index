---
title: Strength and weakness
type: concept
summary: How to read which side is winning from momentum, projection, depth, climactic moves and failure to continue, always relative to recent swings.
chapter: '3'
pages: p.120-151
tags:
- concept
- trend
- momentum
- projection
- depth
- climax
- analysis
codability: proxy
evidence: 'Market breadth as a filter: crowded longs (E002) and washed-out shorts (E024, E027) lose; a full failure to continue after an OI build beats a partial one (E025 vs E026); mechanical pb and tst lose on daily alts (fg §12.3); one-bar climax signs at a 50-day breakout mark strength, not exhaustion (E039); falling projection lowers a breakout''s edge but it still earns (E041)'
sources:
- ytc
- fg
updated: '2026-12-10'
---

# Strength and weakness

**Price tends to move toward the side showing strength and away from the side showing weakness, and you only see
either by comparing the current swing with recent swings.**

## What the book says

- After structure and trend tell you where price has been, strength and weakness tell you where it is likely to go.
  Beggs calls this the *future trend* (p.120).
- The core claim: price leaves clues about how hard each side (bulls, bears) is pushing. The market usually
  "moves in the direction of strength, and against the direction of weakness" (p.121).
- Clear signals are often missing; swings in both directions can look alike. But a *sudden change* in strength is
  almost always visible, and that change is the useful clue (p.122).
- The analysis runs on the trading timeframe and is fine-tuned on the lower timeframe (p.123). See
  [multiple-timeframe analysis](multiple-timeframe-analysis.md).

### Momentum: speed and acceleration

- Momentum here is a property of price, not an indicator. He rejects RSI, MACD, Stochastics and the rest (p.123).
- It is really two things: *speed* (price change per unit time, the slope of a swing) and *acceleration* (change of
  speed, the curve of a swing) (p.123-125).
- Nothing is judged in absolute terms. You compare the current swing with earlier swings (p.126). Three questions:
  1. Is this swing faster or slower than the last swing in the **same** direction? Slowing extensions with
     quickening pullbacks warn that a trend is weakening (p.126-127, p.134).
  2. Is it faster or slower than the last swing in the **opposite** direction? This can show who leads even when
     same-direction swings look identical (p.128-130).
  3. Is the swing **accelerating or decelerating** inside itself? (p.131)
- When no comparison shows a change, expect the trend to carry on as it is (p.128).
- **Deceleration** is weakness in that swing. It points to a correction, not necessarily a reversal (p.131).
  Deceleration *into* S/R means the level is likely to hold (p.136-138).
- **Acceleration** is harder. Usually it is strength and favours continuation (p.131-132, p.138).
- **Climactic acceleration** is the exception: an extreme, emotional chase. Signs are widening bar ranges, price far
  from any average line and volume far above recent levels (p.132, p.139). It runs until no one is left to buy (or
  sell), then at minimum forms S/R, sometimes a fast reversal, sometimes a retest of the exhaustion point first
  (p.133, p.139-140). Background context tells you which reading of acceleration applies (p.133).
- A level that price left quickly is a better level the next time it is tested (p.137). See
  [S/R zones](support-and-resistance-zones.md).
- Use the lower timeframe when the trading timeframe is unclear: inside congestion, at a swing break, and in a setup
  area (p.140-142).

### Projection and depth

- **Projection**: how far an extension travels past the previous swing extreme (past the prior high in an uptrend).
  Rising projection = trend strength; falling projection = trend weakness (p.144-145). His chart example measures it
  as a share of the extension's own range: 45%, then 52%, then 25% (p.145).
- **Depth**: how much of the previous extension a pullback retraces, in percent. Rising depth = trend weakness;
  falling depth = trend strength (p.146-147). Example: 45%, 40%, then 85% (p.147).
- You do not need to compute percentages; look for changes that are obvious (p.146).
- **No fixed norms.** Calling 38% shallow or 62% extreme is wrong; normal depends on the market (p.148). In one
  volatile trend 65-75% pullbacks were normal, and only pullbacks longer than their extensions signalled the end
  (p.149).
- Projection and depth sometimes show a shift that momentum misses (p.149).

### Failure to continue

- When a pattern creates an obvious expectation for the crowd (a strong impulse plus a weak pullback should make a
  new low) and the move does not come, that failure shows weakness in that direction (p.150).
- It also covers a break of the level that quickly fails (p.151).

### Other tools

- Volume and market internals may help, but only as secondary evidence of a change in sentiment (p.151).

## Why it works

- Each swing is the net result of urgency on both sides ([order flow and urgency](order-flow-and-urgency.md)).
  If sentiment had not changed, the next swing would look like the last; a shallower extension or deeper pullback
  means one side has gained or lost urgency (p.146, p.149).
- Weakness creates [trapped traders](trapped-traders.md): late buyers in a slowing extension sit in loss during a
  deep pullback and add to selling when they bail (p.134). A climax traps the last emotional entrants, whose stops
  fuel the reversal (p.133).

## As a rule (for signal builders)

Inputs: confirmed [swing points](swing-points.md) on the trading timeframe, OHLCV, ATR(14) (**our choice** of
normaliser). Legs alternate between pivots p_{k-1} -> p_k with price P and bar index t.

Leg features (all **our choice** in exact form; the book gives only visual comparisons):

| Feature | Definition | Reads as |
|---|---|---|
| `len_k` | abs(P_k - P_{k-1}) | size of leg |
| `dur_k` | t_k - t_{k-1}, in bars | time of leg |
| `speed_k` | len_k / dur_k / ATR at t_{k-1} | slope (p.124) |
| `same_ratio_k` | speed_k / speed_{k-2} | Q1: vs last same-direction leg |
| `opp_ratio_k` | speed_k / speed_{k-1} | Q2: vs last opposite leg |
| `accel_k` | speed of last third of the leg / speed of first third | Q3: >1 accelerating, <1 decelerating |
| `proj_k` | (P_k - P_{k-2}) / len_k, signed in trend direction | projection (p.145); <=0 is a failure to make a new extreme |
| `depth_k` | len_k / len_{k-1} for a pullback leg | depth (p.146); >1 means it retraced the whole extension |

Turning features into flags:
- Compare each feature with the same feature on the last 1-3 legs of the same type, not with a constant. A change
  counts only outside a dead band, e.g. ratio outside [0.8, 1.25] (**our choice**). This follows his warning against fixed norms
  (p.148-149).
- Optionally z-score `depth_k` against the last N pullbacks of the same trend (N = 4-6, **our choice**) so a
  volatile trend's 70% pullback reads as normal.
- `trend_weak` if any of: extension speed falling, pullback speed rising, projection falling, depth rising, a
  failure to continue. `trend_strong` for the mirror. Both or neither = no change, so the trend state stands
  (p.128).
- `decel_into_sr`: the running leg is inside or within 0.5 ATR (**our choice**) of a zone and `accel < 0.7`
  (**our choice**). Raises the odds the zone holds (p.136-138).
- `climax`: running leg with `accel` high, bar ranges rising for 3+ bars, last range > 2 ATR, close > 2 ATR from
  EMA(20), volume > 2x its 20-bar median. Every number is **our choice**; the book names the signs, not sizes
  (p.132, p.139).
- `failure_to_continue`: after an impulse leg plus a weaker pullback, the next extension confirms a pivot without
  passing P_{k-2}; or it closes past it and closes back inside within M bars (M = 1-3, **our choice**) (p.150-151).

Lookahead traps:
- A pivot is known only 2 bars after it forms ([swing points](swing-points.md)). A leg's `len`, `dur` and `speed`
  are final only then. Before that, measure the *running* leg from the last confirmed pivot to the current close,
  and label it running.
- `accel` over thirds needs the leg's end. For a live read use the last n bars vs the leg's earlier bars.
- Normalise by ATR at the leg start, not at the end, or the end of a climax shrinks its own speed.

## Crypto notes

- Our inference: on 4h/1d alts, depth norms vary a lot by coin and regime. The book's volatile-trend case (65-75%
  normal, p.149) is the typical case for alts, so a fixed depth threshold is the wrong tool.
- Our mechanical pullback setup used a stop just under the pullback and no depth comparison. It lost on daily alts
  (-0.08 to -0.15 R gross), with 58% full stops; stops were too tight for normal alt pullbacks (fg §12.3).
- The range test that required a weak approach also lost (-0.05 R gross in 2024-26) (fg §12.3). So a crude
  weakness proxy alone has not produced an edge.
- Volume is available on perps and fits the book's climax signs. Open interest and liquidation spikes are a crypto
  analogue of his market internals; untested as a climax flag (our inference).
- In our tests, market-level context (crowded breadth, coin volatility, trend side) moved results more than any
  single-coin shape (fg §6, §11.5). Strength features should be tried as filters inside that context, not alone.
- Market-wide weakness works as a filter on both sides. Longs fail when more than 60% of coins are above their EMA
  200 (the crowded gate, [E002](exp-002-crowded-gate.md)); shorts fail when fewer than 5% are
  ([E024](exp-024-washed-out-shorts.md): −0.234 R a trade, both halves negative; promising, found on the same data).
- **A full failure to continue beats a partial one.** A short build that price fully retraces (close above the
  build bars' highest high) made +0.047 R; one that only gets back to its starting close made +0.004 R
  ([E026](exp-026-oi-trap-build-extreme.md), [E025](exp-025-oi-build-trap.md)). In volatility expansion the partial
  version lost in both halves (−0.031 / −0.035 R): a strong, volatile leg that pauses is not a failure.
- A close beyond the prior 3 days' extreme, used as "strength against the crowd" after a funding extreme, was no
  better than the same break on any day ([E029](exp-029-funding-crowd-break.md)).
- With the retail crowd against it, the same 3-day close beyond the extreme was worth +0.08 R a trade over a plain 3-day
  break on the same coins ([E033](exp-033-retail-crowd-break.md)). Strength against a crowd, not strength alone.
- **One-bar climax signs mark strength at a daily breakout, not exhaustion.** trend@1.2.0's 50-day breakouts that
  closed at least 2 ATR beyond EMA 20 on at least twice the usual volume made +0.242 R (+0.248 / +0.236, n 318),
  better than the rest; climax longs +0.44 R in both halves. Dropping them cut net R in both halves
  ([E039](exp-039-trend-no-climax.md), fails). Calling a climax needs background (p.133), not one bar's size.
- **Falling projection lowers a breakout's edge but does not make it a loser.** trend@1.2.0's breakouts whose last
  push projected less than 0.8x the one before (2-bar swings) had +0.038 R of edge over random entries against
  +0.126 R for the rest, and still made +0.115 / +0.160 R; skipping them cut net R in both halves
  ([E041](exp-041-trend-no-falling-projection.md), fails). Weakness is a ranking, not a veto, at a 50-day breakout.
- A climax with money leaving (a 2 ATR hour while open interest falls) rebounded on 1h in 2021-24 but not later, and
  never by more than costs ([E042](exp-042-liquidation-flush-1h.md)).

## Pitfalls

- Treating momentum as an indicator value. It is a comparison between swings (p.123, p.126).
- Reading every acceleration as strength. Extreme acceleration is exhaustion (p.133, p.139).
- The opposite mistake, from our data: calling a breakout bar a climax from its distance and volume alone. At a daily
  50-day breakout those bars were the best trades ([E039](exp-039-trend-no-climax.md)).
- Using Fibonacci-style fixed depth levels (p.148).
- Expecting a reversal from weakness alone. Weakness first means correction (p.131); see
  [six principles](six-principles-of-future-direction.md).
- Measuring legs from unconfirmed pivots in a backtest: it quietly uses future bars.

## Related

- [Trend definition](trend-definition.md): the trend these features grade.
- [Swing points](swing-points.md): where legs start and end, and the confirmation lag.
- [Six principles of future direction](six-principles-of-future-direction.md): what to expect once strength or
  weakness is known.
- [Initial market analysis](initial-market-analysis.md): step 3 of the process uses this page.
- [Setup PB](setup-pb.md) and [setup TST](setup-tst.md): setups that need weakness in the pullback or approach.
- [Crypto backtest evidence](crypto-backtest-evidence.md): what our mechanical proxies returned.
