---
title: Trend definition
type: concept
summary: Trends come from swing points; an uptrend ends only when price breaks the swing low that led to the highest high, a range starts after four turning points inside the last swing, and a break counts only once price accepts it.
chapter: "3"
pages: "p.97-119"
tags: [trend, swings, range, acceptance, structure, ema]
codability: proxy
evidence: "Daily Dow-structure family: shorts +0.107 R, longs −0.053 R a trade (fg §4.2); swing-based situation routing added no edge (fg §12.5)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Trend definition

**A trend is read from swing highs and lows, and it changes only when price breaks the one swing that matters and then stays beyond it.**

## What the book says

**Building blocks** (p.97-98)
- Inside the higher timeframe framework, price moves between the trading timeframe's own S/R: its [swing points](swing-points.md).
- Trends are sequences of these swings: up, down, or sideways (a trading range) (p.99).

**Uptrend** (p.99-101)
- A repeating cycle: upward extension, swing high, downward pullback, swing low (p.99).
- What you see (p.99):
  - extensions are longer than pullbacks;
  - each extension breaks the previous swing high;
  - pullbacks do not break the previous swing low;
  - so swing highs and swing lows both rise.
- **End:** an uptrend ends when price breaks the swing low that led to the highest swing high of the trend (p.100).
- If price breaks a later swing low that did not lead to a new high, it is not a reversal. It may be a complex pullback (p.101, p.116). See [complex pullback](setup-cpb.md).
- Worked case (p.116): swing low E was followed by swing high F, which did not exceed the prior high D. Breaking E only signalled a complex pullback; the trend would end only below C, the low that led to D. It held, and the trend went on to new highs (p.116-117).

**Who drives an uptrend** (p.101-102)
- Buyers at a perceived good-value low start the move. Buyers keep paying up until short-term longs take profit and higher prices attract shorts, and a swing high forms.
- The pullback fails to attract enough selling to break the last swing low. Buying returns and shorts cover, and a higher low forms.
- Much of the buying in an uptrend comes from losing shorts: traders who keep trying to pick the top and are stopped out. The uptrend is largely fuelled by losers on the other side (p.102). See [trapped traders](trapped-traders.md).

**Downtrend** (p.103-106)
- The mirror: downward extension, swing low, upward pullback, swing high; lower lows and lower highs (p.103).
- **End:** a downtrend ends when price breaks the swing high that led to the lowest swing low (p.104).
- Breaking a later swing high that did not lead to a new low may be a complex pullback (p.105).
- Losing longs who try to pick the bottom fuel much of the selling (p.106).

**Sideways trend** (p.106-109)
- A series of swings between a significant upper resistance and a significant lower support. The bounds come from higher timeframe S/R and/or significant trading timeframe swings (p.106).
- **Start:** four turning points (swing highs and lows) form inside the range of a previous price swing (p.108).
- Fewer than four may be only a complex, three-swing pullback (p.108).
- **End:** price breaks the high or the low that defines the range (p.109).
- Order flow: buyers see value near the bottom and longs take profit near the top, until sentiment changes (p.109).
- Worked case (p.117-118): after a high at E, the swings F, G, H and I all stayed inside the prior swing, so the trend became sideways. The top is E. By the rule the bottom is swing low D, but he chose the nearby, lower swing B (the session low) as the level that must break for a downtrend: his subjective adjustment.

**Why not a moving average** (p.109-110, p.112)
- His charts show an EMA(20) or an EMA(9/18) cross, but they are not his trend definition (p.109).
- Trend comes from the order-flow imbalance, which traders judge from past imbalance areas: the swings. A line on the chart is not that (p.110).
- Which average, then? Any choice of length or type is arbitrary (p.110).
- An EMA cross only shows price has moved far enough to cross the lines. When it does mark a trend change, that is because price also crossed a key swing area and was accepted there (p.110).
- An EMA cannot tell you when a trend has changed or when the market is ranging. It approximates the trend well when there is one (p.110).
- EMA-slope definitions whipsaw in the back-and-fill at the end of a trend, worse than swing definitions (p.112).
- He keeps the EMA as a faint visual aid only. It also shows over-extension: price far from its average (p.110, p.117).

**The subjective overlay** (p.111-114)
- Every objective definition will at some point flip on a pullback that goes just far enough, then resume. His example: the swing rule turned a clear downtrend into an uptrend by one tick (p.111).
- In his words: "Every objective trend definition breaks down at some point" (p.112).
- His fix: let price test, and even exceed, the trend-change level. The trend changes only when price is **accepted** in the new area (p.112).
  - **Acceptance:** price holds beyond the level and continues.
  - **Rejection:** price quickly returns inside the old trend's structure, and the trend stands (p.113).
- Tests of the trend-change level are rich information about the future trend (p.113).
- Taken further, the trend is what it looks like: lower left to upper right is up, upper left to lower right is down, anything else is sideways. The swing rules come second (p.114).
- If you read it wrong, price will soon tell you (p.114).

**Acceptance in the examples** (p.115-119)
- Uptrend to downtrend (p.115): the first close below the trend-end swing low was strongly bearish. Three weak bullish bars followed, showing a lack of demand. Continuation lower confirmed the change.
- Downtrend break (p.116): a fast move up broke the key swing high, but the next bar paused. He wanted a bar or two more before accepting an uptrend.
- Range breaks rejected (p.119): price broke range support twice and could not hold, so the trend stayed sideways.
- Range to down, back to range (p.119): a weak bounce failed to make a higher high, and price collapsed below support again, so he called a downtrend. Later a strong move broke the swing high that led to the lowest low, which put price back inside the range. The range was restored, with its lower bound moved to the swing low that led back into it.

## Why it works

- The trend-end swing low is where the last wave of buyers who pushed price to its high stepped in. If price breaks it, those buyers are trapped and the sellers have shown they can overpower the trend's best demand.
- Breaking a later, shallower swing low traps fewer buyers. The low that built the high is still defended, so the trend is only pausing.
- Acceptance matters because a break that fails traps the breakout traders instead. That failure is itself fuel for the old trend. See [breakout failure](setup-bof.md).

## As a rule (for signal builders)

**Inputs:** trading timeframe bars, confirmed swings with `final_at` (see [swing points](swing-points.md)), ATR.

**Objective state machine** (book rules; the acceptance test is **our choice**)

```
state UP:
  trend_high = highest high since the trend began
  anchor     = the swing low that led to trend_high
               (the last confirmed swing low before the bar that set trend_high;
                if none is confirmed yet, the lowest low since the prior high: our choice)
  on each bar:
    if high > trend_high: trend_high = high; anchor = as above
    if break_below(anchor):                       -> pending DOWN (needs acceptance)
    if four confirmed swings after trend_high all lie inside [anchor, trend_high]:
                                                  -> RANGE, bounds [anchor, trend_high]
state DOWN: mirror (anchor = the swing high that led to the lowest low)
state RANGE [lo, hi]:
    if break_above(hi) -> pending UP;  if break_below(lo) -> pending DOWN
pending X: accept   -> state X, starting a new trend from the break
           reject   -> back to the prior state (a failed break; log it)
```

- **Complex pullback check:** a break of any swing low other than `anchor` changes nothing.
- **When the anchor moves:** only when price makes a new trend high. Swing lows that did not lead to a new high never become the anchor (p.116).
- **Counting four turning points:** count confirmed swings of either type after the trend extreme. Use each swing's `final_at`, so the range state starts at the fourth swing's `final_at`, not at its pivot bar.
- **Break test:** the book breaks on price (a one-tick poke counts objectively, p.111). In code use `low < anchor` for the objective break and a close-based acceptance on top.
- **Acceptance proxies** (all **our choice**; pick one before testing):
  - `n` consecutive closes beyond the level (`n = 2`);
  - no close back beyond the level within `m` bars of the break (`m = 3`);
  - the breaking bar closes in its outer third and the next bars fail to retrace more than half of it (a [candle classification](candle-classification.md) reading).
- **Rejection** = a close back inside within `m` bars. Emit it as an event: it is the raw material for a breakout failure.
- **Subjective "looks like" overlay:** no faithful code exists. A proxy such as the slope of a regression over the last `w` bars in ATR units (**our choice**) can veto a flip, but it is a new indicator and a new trial.
- **EMA:** fine as a feature (distance from EMA20 in ATR for over-extension). Not as the state.

**Lookahead traps**
- The state at bar `t` may use only swings with `final_at <= t`.
- A pending break resolves at bar `t + n` or `t + m`. Record the state change at the resolving bar, not back-dated to the break bar. Back-dating turns the acceptance filter into a future peek.
- The range bounds, especially his subjective choice of a lower swing (p.118), must not be picked from bars after `t`.

**Simpler versions and what they lose**
- "Up = last two swing highs rising and last two swing lows rising, else range" drops the anchor rule. A complex pullback that makes a lower high turns the state to range, while the book keeps the trend (p.101, p.116). Report it as a simplification.

## Crypto notes

- **Our setup tests used the simple version.** Up = higher highs and higher lows from 2-bar pivots usable 2 bars later; down the mirror; range anything else (fg §12.2). It has no anchor rule, no four-swing range start and no acceptance test, so it is not the book's state machine.
- **Swing-based situation did not route well.** Choosing setups by that single-coin state did not add an edge; market breadth and open-position count did (fg §12.5). The faithful state machine is untested.
- **Daily Dow structure as a stand-alone family (dow@1.0.0):** shorts +0.107 R a trade (t 2.5, 4 of 6 years positive), longs −0.053 R (fg §4.2). Trades held over 30 days made +0.823 R; trades held 10-30 days lost −0.237 R (fg §4.2). The edge is in long holds, which means trend persistence once a change is accepted. It is parked: far from the gate's Sharpe bar (fg §4.2).
- **Trend side matters more than candles.** Longs against an EMA50/200 trend lost −0.081 ATR one day after a 4h level signal; with the trend they gained +0.015 (fg §11.3). An EMA side was informative in our data even though the book uses it only as a visual aid. Much of it is the momentum the trend family already earns (fg §11.3).
- **Lag cost.** A 2-bar pivot plus a 2-bar acceptance filter is 16 hours on 4h and 4 days on 1d. On a 3-min chart it was 12 minutes. Expect state changes late in the move.
- **Wicks.** A single liquidation wick through an anchor is a typical crypto false break. Close-based acceptance handles it better than a price-based break (our inference).

## Pitfalls

- Ending a trend on the break of the wrong swing low: one that did not lead to the high (p.101, p.116).
- Calling a range after only three turning points; that may be a complex pullback (p.108).
- Flipping the trend on a one-tick break with no acceptance (p.111-113).
- Using an EMA cross or slope as the definition (p.110, p.112).
- Back-dating an acceptance decision to the break bar in a backtest (our trap).
- Treating our simplified "HH/HL else range" state as the book's rule (fg §12.2).

## Related

- [swing points](swing-points.md): the swings the trend is built from, and their confirmation lag.
- [market structure](market-structure.md): the higher timeframe zones the trend moves between.
- [strength and weakness](strength-and-weakness.md): how to judge a test of the trend-change level.
- [six principles of future direction](six-principles-of-future-direction.md): what a weakening trend usually does next.
- [setup-pb](setup-pb.md), [setup-cpb](setup-cpb.md): trading pullbacks inside a trend.
- [setup-bof](setup-bof.md): trading a rejected break.
- [setup-environment-map](setup-environment-map.md): which setup fits which trend state.
- [effective vs ineffective strategies](effective-vs-ineffective-strategies.md): why indicator trend rules fail.
