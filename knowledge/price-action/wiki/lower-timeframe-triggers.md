---
title: Lower-timeframe triggers
type: concept
summary: The lower-timeframe patterns used to time an entry (reversal candles, spike and ledge, micro double top/bottom, spring/upthrust, micro 3-swing, micro 123, test of breakout point, expansion bar); each confirms short-term sentiment and marks a stop, and none counts outside a valid setup area and entry zone.
chapter: "4"
pages: "p.283-298"
tags: [entry, trigger, lower-timeframe, patterns]
codability: proxy
evidence: "Not tested on a lower TF; candle shapes alone on 4h/1d ~0 R gross over placebo (fg §11.4); a one-bar 1h rejection at the prior day's extreme lost before costs (E043)"
sources: [ytc, fg]
updated: '2026-12-10'
---

# Lower-timeframe triggers

**A lower-timeframe pattern is a timing tool inside a setup, not a signal: it must show sentiment turning your way and
give you a price that should not trade, and it only counts inside the entry zone.**

## What the book says

- **Role.** The trading timeframe (TTF) decides where to trade; the lower timeframe (LTF) decides when (p.298). During
  the learning years most traders need a visible trigger to act; he uses either a stall or a pattern trigger
  (p.283-284). See [entry methods](entry-methods.md) for the stall.
- **Definition.** A pattern trigger is *any* LTF pattern that does two things (p.286):
  1. confirms short-term sentiment in the direction of the trade premise;
  2. marks an area price should not reach, which can serve as the stop.
- **The list** (p.287-290). Standard candlestick reversal patterns, standard price-bar reversal patterns, and trap
  patterns that prove the losing side wrong:

| Trigger (bullish form; bearish mirrors) | What it shows | Entry point (book) | Stop marker |
|---|---|---|---|
| Reversal candle or bar pattern | Sellers rejected at the level (hammer, engulfing, morning star, dragonfly doji) | Break of the pattern's high (p.296-297) | Pattern low |
| Spike and ledge | A fast spike down is reversed; later bars cannot get back to its low and form a shelf | Break above the ledge (p.287) | Spike low |
| Micro double bottom | A second low holds at the first | Once the second low is confirmed; at the latest when the middle high breaks (p.288) | Second low |
| Spring (bearish: upthrust) | A spike below support reversed within one or two candles | Break of the spring candle's high (p.288) | Spring low |
| Micro 3-swing retrace | A three-leg pullback ends | When the final low is confirmed, or price trades or closes back over the earlier low (p.289) | Last swing low |
| Micro 123 bottom | Low, rally, higher low | Once the higher low is confirmed, not on the break of the rally high (p.289) | The higher low |
| Test of breakout point | Price broke short-term resistance, came back to it, and it holds | On the hold of the retest (p.290) | Below the retested level |
| Expansion bar | After a pullback to the moving-average area, a larger-range bar in the trade direction | On the expansion bar (p.290) | Its low / the pullback low |

- **The LWP still rules.** In a TST at 30-min support, the classic double-bottom entry (break of the high between the
  two lows) lay beyond the LWP, so he entered on the close of the high-close bull candle that confirmed the second low
  instead (p.292). Retail-style confirmation is refused even when it would have worked.
- **Worked examples.**
  - A BOF at a swing low (an aggressive, lower-odds setup he likes when the trend is tiring or the test is a weak
    retest of a climactic low): a spring below short-term LTF support; entry on the break above the spring gained
    six pips over the LWP (p.291).
  - A BOF with two options: a break below a shooting-star-like candle plus a spinning top, or a micro 123 top that
    triggers right at the LWP, which adds confidence but no price (p.293).
  - A BPB entered below a bearish engulfing pattern or below a shooting star (p.296).
  - A CPB where the TTF formed a spring and the LTF trigger was both a spring and a candle pattern (p.297).
- **Order type.** He works the trigger with a limit where he can, or a stop order; never a market order (p.291).
- **Early triggers carry risk.** An LTF trigger before the LWP has the level at its back but not yet the trapped
  traders' exits; it must be scratched if it fails to carry through the LWP (p.298).

## Why it works

- Each trap pattern is a small failure of the other side at the level: a spike that cannot hold, a second push that
  cannot make a new extreme, a breakout that cannot be undone. The traders who acted on that push are now wrong and
  close to their stops, and the pattern's extreme is exactly where their read would be proved right. See
  [trapped traders](trapped-traders.md).
- On its own the same pattern means little; the higher-TF level and the TTF weakness are what make the losers numerous
  enough to matter (p.281, p.298).

## As a rule (for signal builders)

Gate first, pattern second:

```
armed = in_setup_area(TTF) and setup_valid(TTF) and price <= zone_top     # long; zone_top = min(LWP, LRP)
if not armed: ignore every LTF pattern
trigger fires on an LTF bar close; the order (stop at trigger price) is active from the next LTF bar
stop = trigger's stop marker - buffer ; re-check R:R to T1 with that stop (it may be tighter than the TTF stop)
```

Proxy definitions (all thresholds **our choice**; the book gives shapes, not numbers):
- **Reversal candle**: from [candle classification](candle-classification.md), e.g. a high-close bar after a lower low
  in the zone; trigger = its high + tick.
- **Spike and ledge**: a bar with range >= 1.5 ATR_ltf making a new area low and closing in its upper half; then >= 3
  bars whose lows stay above the spike low and whose highs sit in a band of <= 0.5 ATR_ltf; trigger = band top + tick.
- **Micro double bottom**: two confirmed LTF swing lows within 0.25 ATR_ltf; trigger = close of the first high-close
  bar after the second low; cap at the intervening swing high or the TTF LWP, whichever is nearer.
- **Spring**: an LTF low below the most recent LTF swing low (or the zone edge), and a close back above it within 1-2
  bars; trigger = spring bar high + tick.
- **Micro 3-swing**: down-up-down legs from confirmed LTF swings with the third leg reaching past the first low;
  trigger = price back above that first low.
- **Micro 123**: swing low (1), swing high (2), higher low (3) confirmed; trigger = close of the confirming bar, not
  the break of (2).
- **Test of breakout point**: an LTF close above a short-term swing high, then a pullback with low within 0.25 ATR_ltf
  of it and a high-close bar; trigger = that bar's high.
- **Expansion bar**: after >= 2 bars of pullback ending within 0.5 ATR_ltf of an EMA (length free, e.g. 20), a bar
  with range >= 1.5x the mean of the last 10 bars closing in its top third; trigger = its close or high.

Lookahead traps:
- **Unclosed TTF bar.** The LTF trigger fires inside a TTF bar that has not closed. Do not use that TTF bar's
  close, candle type or range in the gate; use the last closed TTF bar.
- **Pivot lag.** Swing-based triggers (double bottom, 3-swing, 123) need confirmed LTF pivots; with 2-bar pivots the
  confirmation is 2 LTF bars late, which can push the trigger past the zone.
- **Confirmation means a close.** Entering on the confirming bar's close is a market-at-close fill; model it as the
  next bar's open plus slippage, not the close.
- **Many patterns, one trade.** With eight trigger types the chance that something fires in every zone is high. Fix
  the list before testing and count each added type as a trial.

## Crypto notes

- With a 1d trading TF the LTF is 1h or 4h (fg §12.1). A 1h trigger stop is about 1 ATR(1h), and a 1-ATR 1h stop
  costs about 0.21 R per taker round trip (fg §12.1). A tighter trigger stop raises the cost share; check the R:R
  after costs with the trigger's stop.
- Candle shapes alone carry close to no edge on 4h/1d alts: pin bars and engulfing beat a random-entry placebo by 0.00
  to 0.03 R gross on 4h, and pin bars lost on 1d (fg §11.4). That is consistent with the book's ordering: the
  pattern is the last and least important layer (fg §11.5).
- Not tested yet: LTF triggers gated by a valid daily setup area and zone. That is the fair version; the fg tests used
  candles anywhere or at a 20-bar extreme.
- Wicks from liquidations make springs and upthrusts common on alts; most are not at a real level. The area gate does
  most of the work.
- **Tested on 1h at daily levels** ([E043](exp-043-pdh-pdl-failed-break-1h.md)): a one-bar rejection of the prior
  day's high or low was a negative signal before costs (−0.024 R gross against +0.010 R for random entries).

## Pitfalls

- Trading the pattern without the setup: the fg candle results (fg §11.4) and the book's own warning (p.281, p.298).
- Taking the textbook confirmation entry when it lies past the LWP (p.292).
- Using an LTF trigger's tight stop without re-checking the R:R floor, or the reverse: taking the TTF stop but sizing
  as if the LTF stop applied.
- Treating a pre-LWP trigger fill like an LWP fill; it needs faster scratching (p.298).

## Related

- [Entry methods](entry-methods.md): the entry zone, the stall, bracketing.
- [Candle classification](candle-classification.md): the candle vocabulary used to read triggers.
- [Swing points](swing-points.md): micro swings and their confirmation lag.
- [Setup locations](setup-locations.md): the gate a trigger must sit inside.
- [Crypto backtest evidence](crypto-backtest-evidence.md): what candle patterns did on their own.
