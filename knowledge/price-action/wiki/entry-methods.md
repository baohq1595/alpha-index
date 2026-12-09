---
title: Entry methods
type: concept
summary: Stop, then targets, then the entry zone (stop to the nearer of the Last Wholesale Price and the Last R:R Price); enter by a stop order at the LWP (simplified) or by working a limit on a stall or lower-TF trigger (active); bracket both; never market, never chase.
chapter: "4"
pages: "p.270-298, p.395-396"
tags: [entry, execution, lwp, lrp, orders]
codability: proxy
evidence: "Stop-order 'confirm' entries ~+0.02 R net over market, ~30% never fill (fg §11.4); resting limits on trend fill mostly on losers (fg §13)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Entry methods

**Define the stop and targets first, then an entry zone that is both wholesale and at least 1:1 to T1; work the best
price inside it, and if price leaves the zone without you, let the trade go.**

## What the book says

**Order of work.** Price enters a setup area; find the [stop](stop-placement.md); find [targets](targets.md); define
the entry zone; then enter (p.257, p.264, p.278-281). Most traders do it backwards: trigger first, stop behind it,
target at 2-3R, with no check that the target is reachable (p.278-279).

**No entry type is best in advance.** A stop (breakout-style) entry wins when price runs straight away; a limit
(pullback-style) entry wins in chop, gives a buffer to scratch a failure, and loses when the market reverses before a
stop order would have filled (p.270-271). Smooth markets lean to stop entries, choppy ones to limits, but you only know
in hindsight (p.271-272). So pick a zone you accept, work the best price in it, and put the effort into management,
which matters more than entry (p.272).

**Last Wholesale Price (LWP).** Wholesale prices are early in a swing, where professionals enter; retail prices are
late, where the public reacts to a broken swing or an indicator cross (p.272-274; see
[wholesale vs retail entries](wholesale-vs-retail-entries.md)). The LWP is the break of the TTF reversal pattern or
congestion in the setup area: the point where the trapped traders' stops start to fill (p.275, p.277). Anything at or
before it is wholesale; after it is retail. Examples (p.275-276): the low of a low-close range candle after a
retest (BPB); the high of the last low-close bear candle on a second-chance BOF; the low of a bear candle that
reverses a strong bull candle (TST); the high of a bull candle with a lower tail (PB); the high of a two-candle
reversal (CPB); the top of a pause at range support (TST long). The LWP is often known only when that candle closes
(p.297). When price grinds, go back to first principles: the LWP is where *most* of the losers' stops sit (p.395).

**Last R:R Price (LRP).** Apply the minimum R:R on top of the stop and T1 to get the last price you may enter (p.279).
He wants 1:1 for part 1, so the LRP is exactly half way between stop and T1 (p.280). 1:1 is enough for him because
active management cuts most losers before the stop and part 2 runs further (p.280).

**Entry zone.** From the stop to whichever of LWP and LRP is nearer the stop (p.280). Inside it the entry is both
wholesale and acceptable on R:R. Eyeball it; do not turn it into arithmetic (p.281). Worked case: a CPB short whose
LWP gave 14 pips of risk for 2 of reward, so he would only enter at or above the LRP, half way to T1 (p.285).

**Preconditions** (p.281): price in a setup area fading weakness; stop found; targets found; zone found.

**Simplified entry** (p.282). Place a stop-entry order at the LWP as soon as it is known. Move it if a better LWP
forms; cancel it if the setup is invalidated. Only when the entry gives at least 1:1 to T1; else pass. It costs some
price versus a worked entry, but the LWP is where order flow starts to help, so it is still effective. He recommends
it to traders whose decisions are still bent by hesitation.

**Active entry** (p.283-293, his own). On the LTF, inside the zone, he enters on one of two signs:
- **Stall**: price clearly unable to go beyond the setup S/R, usually at least three TTF candles (p.284). Confidence
  that the level holds lets him rest a limit order near the level: a deep wholesale price, small risk, large reward
  (p.284-286). Risks: the level breaks and the limit fills into a loser the stop order would have avoided; or the
  limit never fills (p.285). He once missed a stall limit by one pip (p.396).
- **Pattern trigger**: any LTF pattern that confirms short-term sentiment and marks a price that should not trade
  (p.286). See [lower-timeframe triggers](lower-timeframe-triggers.md). Even when a trigger lands right at the LWP
  it adds confidence, not price (p.293).

**Order types** (p.291). He prefers a limit (buy at the bid, sell at the ask), adjusted as needed, never chased past
the LWP/LRP. A stop entry is fine if you want certainty of fill. "I do not ever recommend MARKET orders for entry"
(p.291), because of slippage.

**Bracketing** (p.294-295). Two goals conflict: best price, and not missing a fast move. When the LWP lies inside the
zone, place a stop-entry at the LWP *and* work a limit nearer the level; cancel the other on a fill. If the LWP is
outside the zone, do not place a stop order there, and do not place one at the LRP either, since the LRP is not a
technical level; just work the limit and accept a miss (p.295).

**Missed trades.** Never chase beyond the wholesale or R:R limits; the edge lives at the setup area (p.295). Journal
the miss for review, then wait for a second-chance retest or the next setup (p.275, p.277, p.295).

**Scaling.** He goes all in and scales out; scaling in (part 1 by worked limit, part 2 by stop at LWP) is an option to
test (p.295).

**Early entries need care** (p.298). A limit filled before the LWP does not yet have trapped traders behind it; price
can reverse and stop you before reaching the LWP. It still has the level at its back, but it must be scratched if it
fails to push through the LWP (see [trade management](trade-management.md)).

**Summary** (p.298): the TTF says where to trade, the LTF says when.

## Why it works

- At the LWP the traders who faded the wrong way start hitting their stops, so their exits push your way (see
  [trapped traders](trapped-traders.md)). An entry after that point buys from them at a worse price and leaves less
  of the swing (p.273-275).
- The LRP keeps the trade worth taking: if the next opposing level is closer than the stop, even a correct read
  pays less than a wrong one costs.

## As a rule (for signal builders)

```
# long; mirror for shorts. All inputs from bars closed before the order is placed.
stop, T1 = from stop-placement and targets
LRP = stop + 0.5 * (T1 - stop)                    # 1:1 to T1 (book)
LWP = high of the TTF reversal/congestion bar(s) in the area + tick   # known at that bar's close (p.297)
zone_top = min(LWP, LRP)
skip if zone_top <= stop                          # no valid zone

SIMPLIFIED:  if LWP <= LRP: buy-stop at LWP, active from the next bar; else skip
ACTIVE:      limit at a stall or LTF trigger price, only if price <= zone_top
BRACKET:     if LWP <= LRP: buy-stop at LWP + working limit, one-cancels-other; else limit only
ON EACH BAR CLOSE while pending:
  re-anchor stop / LWP if a new extreme formed; recompute LRP, zone_top
  cancel if price traded below stop (invalidated), or the zone_top was passed without a fill (missed)
  cancel after TTL bars                            # TTL: our choice; the book gives none
```

- **Stop-entry fill.** Fills when the bar's high reaches the trigger; price = `max(trigger, open)` plus slippage
  (gap-through fills at the open); taker fee. If the fill price is above `zone_top` (a gap), treat it as a chase:
  skip, or exit at once (**our choice**; the book never chases).
- **Limit fill.** Count it only when price trades *through* the limit (fg used 5 bps on 1h bars, fg §13); price =
  the limit; maker fee. A touch is not a fill (his one-pip miss, p.396).
- **Bracket in one bar.** If both legs could fill inside one bar, resolve on the LTF; otherwise assume the worse
  price fills (**our choice**). Never let both fill: OCO is a hard invariant (p.295).
- **R:R uses the fill, not the plan.** Recompute `(T1 - fill) / (fill - stop)` with costs; the 1:1 test should
  include round-trip cost in both legs (**our choice**).
- **Lookahead traps.** The LWP bar must be closed before its price is used; a pivot-based LWP waits for pivot
  confirmation; never place the stop order on the same bar whose close defined it and also fill it on that bar.
- **Codability.** The simplified entry is fully codable and the book endorses it (p.282). The stall is a proxy (N TTF
  bars with highs/lows inside a band of k ATR at the level; **our choice** N = 3 from the book's "at least three",
  k free). Discretionary limit placement is judgement.

## Crypto notes

- **Stop vs market.** Waiting for a stop-order confirm beat market entry by about +0.02 R net in three of four candle
  rows, and about 30% of stop orders never filled (fg §11.4). That matches the book's dislike of market entries, but
  the gain is small.
- **Limits on the wrong family.** Resting limits for the trend breakout family filled mostly on the breakouts that
  came back and failed; no limit variant beat market entries over the full period (fg §13). Wholesale limits suit
  fades of trapped traders, not breakouts whose edge is the moves that never return (fg §13).
- **Costs.** Limits in and out cut a 1-ATR round trip on 1h from 0.21 R to 0.03 R (fg §12.1), the one lever for
  lower timeframes, but only for a signal that has an edge before costs (fg §13).
- **The desk.** The desk enters at market at the mark, the opposite of the book's rule (p.291). Two desk guards play
  the book's no-chase role: the 0.25 R drift refusal rejects an entry that has moved away from the card's price, and
  the 10-minute card TTL is a pending-order lifetime. A faithful fade signal would publish its LWP and zone_top so the
  desk can refuse an entry beyond them.

## Pitfalls

- Trigger first, stop and target afterward (p.278).
- Chasing after the LWP, including the classic double-bottom neckline entry when it lies past the LWP (p.292).
- A stop order at the LRP: no technical reason for it (p.295).
- Unhedged brackets that fill twice (p.295).
- Touch-as-fill for limits; ignoring the adverse selection of limit fills (fg §13).
- Treating early limit fills like LWP fills: they need faster scratches (p.298).

## Related

- [Wholesale vs retail entries](wholesale-vs-retail-entries.md): the idea behind the LWP.
- [Lower-timeframe triggers](lower-timeframe-triggers.md): the patterns used in an active entry.
- [Stop placement](stop-placement.md) and [targets](targets.md): the two inputs of the zone.
- [Trade management](trade-management.md): what happens after the fill, including early-entry scratches.
- [Expectancy](expectancy.md): why the 1:1 floor and the win/loss size ratio matter.
