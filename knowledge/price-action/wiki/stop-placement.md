---
title: Stop placement
type: concept
summary: The initial stop goes where price should not trade if the premise is right, found before the entry, set per setup from structure, with a small buffer; it is a worst case, not the planned exit.
chapter: "4"
pages: "p.256-264"
tags: [stop, risk, execution, setup]
codability: proxy
evidence: "Daily alts, pb stop 0.25 ATR under the pullback: 58% of trades hit the full stop (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Stop placement

**Put the initial stop at the price your premise says cannot trade, decide it before you look for an entry, and expect
to exit well before it.**

## What the book says

- **Order of work.** As price enters a setup area, the first job is the stop, before any entry trigger (p.257). The
  stop then fixes the risk that the targets and the entry zone are measured against (see [entry methods](entry-methods.md)).
- **Definition.** The stop sits where price will not go if the expected path is right (p.257). If it is hit, either
  the premise was wrong (or became wrong as sentiment changed) or the timing was wrong. Either way you want out, so a
  stop-out is a risk exit to welcome, not a failure (p.257).
- **It is your read that is wrong, not the market.** Asked who decides that piercing a level makes a trade wrong, he
  answers that the market is never wrong; the stop marks where *his interpretation* fails, and a failed read means he
  should not be in the trade (p.264).
- **Find it on the lower timeframe.** The stop is visible on the trading timeframe (TTF), but he locates it on the
  lower timeframe (LTF), where the inside of each TTF candle shows strength and weakness (p.258). See
  [multiple-timeframe analysis](multiple-timeframe-analysis.md).
- **Per setup** (figures 4.38-4.39, p.257-263):
  - [TST](setup-tst.md): just beyond the extremes of the S/R zone being tested, if the approach shows no strength
    that hints at a breakout (p.258). A closer option is just beyond the tail of the test candle: less risk, more
    chance of a stop-out the wider stop would have survived (p.259).
  - [BOF](setup-bof.md): beyond the extreme of the failed breakout. Each new lower low with a rejecting tail moves the
    planned stop below it (p.261-262). Below *all* recent swing lows is preferred; below only the latest swing low is
    acceptable when the wider stop breaks the R:R limit (p.262).
  - [BPB](setup-bpb.md): first tentatively beyond the congestion before the breakout; then, once the pullback shows a
    clear sign of the trade's direction, beyond the pullback's swing extreme (p.260-261).
  - [PB](setup-pb.md): tentatively beyond the price action before the breakout, then pulled in beyond the latest low
    of the pullback once a candle confirms it (p.262-263).
  - [CPB](setup-cpb.md): beyond the extreme of the complex pullback (p.266).
- **Let the other side show its hand.** For a long, wait for the bears to show everything they have, then put the
  stop where they could not reach; mirror for shorts (p.259-260). The stop is often tentative, moved as bars unfold,
  and the trigger candle itself can move it; sometimes there is no stop location until the trigger candle (p.260).
- **No level? Use structure anyway.** Outside TST there may be no clean S/R line. The stop then rests on price action:
  ideally beyond a technical barrier such as higher-TF S/R or a TTF swing high/low (p.259, p.263).
- **Buffer.** How far beyond depends on confidence. Confident the level holds: immediately beyond it. Less confident
  (price may retest and poke past by a tick): further out (p.263). For him "immediately beyond" is two pips, chosen
  because he dislikes being stopped by one-pip overshoots, at the cost of one extra pip on real stop-outs (p.263).
- **Attached, not resting.** Until entry the stop is only a planned price attached to the entry order (p.259).
- **Worst case only.** He manages actively and tries to exit losers well before the stop: "The stop loss position is
  a worst-case stop." (p.263). See [trade management](trade-management.md).

## Why it works

- The stop sits behind the people the trade fades. If price reaches it, the traders you thought were trapped were
  right, and the order flow you counted on (see [trapped traders](trapped-traders.md)) is not coming.
- A stop beyond a swing or S/R zone sits behind resting opposing orders, so ordinary noise has to get through them
  first. A stop in open space has nothing in front of it.

## As a rule (for signal builders)

Inputs: TTF and LTF bars, confirmed [swing points](swing-points.md), the setup's zone from
[S/R zones](support-and-resistance-zones.md), ATR of the TTF.

```
# long; mirror for shorts
anchor = setup-specific extreme, using only bars closed before the decision bar:
  TST : zone_bottom (or, tighter option, low of the test candle)
  BOF : min(low) of the breakout excursion below the level (all recent swing lows in the area)
  BPB : low of the pullback leg after the breakout
  PB  : low of the pullback leg
  CPB : lowest low of the complex pullback
stop = anchor - buffer
buffer = max(n_ticks * tick, b * ATR_ttf)        # n_ticks, b: our choice (fg used b = 0.25, fg §12.2)
risk = entry - stop                               # 1 R
```

- **Stop first, entry last.** Compute `stop` before the entry price. Never move the stop closer to make R:R pass; move
  the entry instead (the entry zone does that, see [entry methods](entry-methods.md)). The one sanctioned tightening is
  his BOF case: drop from "below all swing lows" to "below the latest swing low" when that is still a real structural
  point (p.262).
- **Re-anchor while pending.** While the entry order is pending, each new extreme in the setup area moves `anchor`
  (p.260-262). Re-price the stop and re-check R:R at every bar close; cancel if R:R fails.
- **Lookahead traps.**
  - Swing lows used as anchors exist only after their confirmation bars (2 bars for a 2-bar pivot). Before that, use
    the raw bar low, not the pivot.
  - **Fill-bar ambiguity.** A stop-entry can fill on a bar whose low is below the planned stop. With bar data you
    cannot tell whether the low came first (setup invalidated, no trade) or after the fill (a full loss). Resolve on
    the LTF path; else assume fill-then-stop, a full loss (**our choice**, conservative).
  - Intrabar stop vs target: if one bar spans both, assume the stop hit first unless the LTF path says otherwise.
- **Stop fill model.** A stop-market exit fills at `min(stop, bar open)` for a long (gap-through fills at the open)
  minus slippage; stress slippage on wide bars (**our choice**: 3-5x base on bars over 2 ATR).
- **R is set here.** Size, the 1:1 skip rule, the time stop and the per-area loss limit are all in units of this risk,
  so a buffer choice moves every downstream number.

## Crypto notes

- The book's two-pip buffer is about 0.01% of price on 6B; it has no meaning on alts. An ATR fraction is the nearest
  translation; fg used 0.25 ATR beyond structure (fg §12.2). This is our choice, not the book's.
- **Tight stops cost more R.** One round trip at taker prices is a fixed share of price, so halving the stop doubles
  the cost in R: for a 1-ATR stop, 0.33 R on 15m, 0.21 R on 1h, 0.10 R on 4h, 0.04 R on 1d (fg §12.1). The book's
  "tighter alternative" stop (p.259) is much more expensive on crypto than on 6B.
- **Too tight on daily alts.** Mechanical pb stops just under the pullback hit the full stop 58% of the time, with only
  27% reaching T1 (fg §12.3). Volatile-trend pullbacks of 65-75% are normal (fg §12.3); a stop under the latest
  wiggle is inside the noise. The book's own advice is to go wider when unsure (p.263).
- Liquidation wicks run through obvious lows on thin alt books. A buffer of a few ticks invites them.
- The desk sizes from ATR stops. A structural stop expressed in ATR is a different, variable distance; if a signal
  uses one, the desk's heat cap and sizing must read the signal's stop, not a default ATR multiple.

## Pitfalls

- Placing the stop after the entry, at a fixed distance, or wherever the R:R looks good. The book derives it from the
  premise first (p.257, p.278).
- Treating the stop as the plan. He expects to scratch most losers earlier (p.263, p.280); a backtest that only exits
  at the stop is testing a different method.
- Forgetting that the trigger candle can move the stop (p.260); pricing risk from a stale anchor.
- Buffers too small for the market's noise: the fg pb result (fg §12.3).

## Related

- [Targets](targets.md): measured from the same structure; T1 vs stop decides whether the trade exists.
- [Entry methods](entry-methods.md): the entry zone runs from the stop to the LWP/LRP.
- [Trade management](trade-management.md): breakeven and trailing reuse the same rule: where would you no longer want to be in the trade.
- [Swing points](swing-points.md): the anchors and their confirmation lag.
- [Money management](money-management.md): risk per part is defined off this stop.
