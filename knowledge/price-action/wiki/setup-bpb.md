---
title: Breakout pullback (BPB)
type: setup
summary: Price breaks S/R, is accepted beyond it and pulls back weakly; trade the continuation against the traders who faded the breakout.
chapter: "4"
pages: "p.218, p.231-234, p.246-249, p.251, p.260-261, p.496"
tags: [setup, bpb, continuation, breakout, trapped-traders]
codability: proxy
evidence: "Daily alts with trend: +0.018 R and +0.058 R, t<1; in ranges -0.252 R in 2024-26 (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Breakout pullback (BPB)

**After a breakout holds beyond the level, the first weak pullback traps the traders who bet on failure; enter with the
breakout as that pullback fails.**

## What the book says

**Definition and location (p.231-232).**
- A BPB is a breakout of support or resistance where price is accepted in the new area: it holds beyond the breakout
  point and forms a weaker pullback.
- Location: higher-timeframe S/R or the top or bottom of a sideways range.

**When to expect it (p.232, p.246, p.248).**
- Same starting point as a [BOF](setup-bof.md): the principles say the level may break (strength on the approach).
- After the break, watch both legs. Weakness on the breakout leg points to a BOF; weakness on the pullback points to a
  BPB (p.232).
- Trade only with acceptable R:R and a wholesale entry trigger (p.232).

**The weakness condition (p.218, p.233).**
- The first pullback toward the broken level is weak: it fails to get back through, slows, stalls into the old level
  from the new side, often with a rejection tail (p.233).
- A failed BOF is a BPB (p.232). If the breakout leg looked weak (BOF watch) but the pullback is weaker still, the
  breakout wins.

**Who is trapped (p.232).**
- Many traders fade every breakout by reflex, expecting it to fail.
- If other traders do not support that failure, the pullback is weak and itself fails.
- The faders are now caught. Their exits push the breakout to new highs or lows.
- He lists any BPB among the very best setups, because someone is badly caught (p.496).

**Initial stop (p.260-261).**
- Place it where price should not go if the breakout is accepted.
- He starts with a tentative stop beyond the pre-break congestion (if price gets back there, the premise is wrong), then
  tightens it to just beyond the pullback's swing once a clear sign of the new direction appears (p.260-261).

**Variants and timing (p.233).**
- A BPB can come soon after the break or much later. His later example, with a clear stall into the old level and an
  upper-tail rejection, gave the better trade (p.233).
- The BOF-scalp-then-BPB sequence: a breakout that shows weakness on both legs can give a quick BOF and then a BPB for a
  nimble trader (p.233).

**In a strong trend (p.251).**
- Approach S/R barriers expecting them to break, and look for the trade on the first pullback after the break. That is
  the BPB as the with-trend trade.

## Why it works

- Breakouts are widely faded. The faders sell the pullback with stops just beyond the breakout extreme or the pullback
  high.
- If the pullback is weak (no follow-through, stalls at the old level), the faders are the only sellers. Buyers who
  missed the break wait at the old level.
- When price turns up again, the faders' stops (buy orders) fire together with the late breakout buyers. That is the
  continuation fuel.
- The old resistance has become support (polarity flip, see
  [support and resistance zones](support-and-resistance-zones.md)), which gives a natural stop location.

## As a rule (for signal builders)

**Inputs.** Trading-TF bars, ATR, a level `L` (higher-TF zone edge or range boundary), trend state, a pullback weakness
measure.

**Long BPB above resistance (shorts mirrored).**
1. **Break.** A bar closes above `L` (close-based, **our choice**). Optional strength gate on the approach.
2. **Acceptance.** No close back below `L` (or below `L - b` ATR, **our choice**) since the break. A close back below
   cancels the BPB and hands over to BOF logic.
3. **First pullback.** Down-close bar(s) after the breakout high. Only the first pullback counts (**our choice**, the
   book stresses the first after a break, p.251).
4. **Weakness of the pullback** (**our choice**, freeze before testing):
   - pullback slope (ATR per bar) below the breakout leg's slope;
   - pullback depth < x of the breakout leg, or it stalls within y ATR of `L`;
   - optional rejection tail at the old level.
5. **Trigger.** Buy stop at the high of the latest pullback bar (LWP), valid up to `M` bars after the break (**our
   choice**).
6. **Stop.** Below the pullback low minus a buffer (**our choice**). Wide variant: below the pre-break congestion.
7. **Targets.** T1 = the next opposing level; T2 = the next higher-TF zone. If price is at new highs with no level
   above, trail instead ([targets](targets.md)).
8. **Room.** Skip unless reward to T1 >= risk, when a T1 exists.

**Lookahead traps.**
- `L` must be known before the break bar.
- The "breakout high" is only known once the pullback starts; do not use a later, higher high.
- The weakness comparison must use the breakout leg as it was at the trigger bar.
- When the BPB comes from a reversed BOF, log the BOF loss too; the pair is one decision.

## Crypto notes

**What our test used (fg §12.2, script 13).**
- Daily bars, fills on the 1h path. The breakout is trend@1.0.0's signal: a close above the previous 50-day high. `L` =
  that channel level, not a ranked S/R zone.
- Pullback: the first down-close bar(s) after the breakout that do not close back below the level.
- Buy stop at the high of the latest down-close bar, valid 10 bars; stop 0.25 ATR under the pullback low.
- No T1: the whole position trails 3 ATR (new highs have no level above).
- No pullback-weakness measure beyond "did not close back below the level".

**What it found (fg §12.3, ytc_setups.csv).**

| Situation | 2021-23 n | 2021-23 net R | 2024-26 n | 2024-26 net R | Gross R 2024-26 |
|---|---|---|---|---|---|
| with trend | 371 | +0.018 | 366 | +0.058 (t 0.6) | +0.085 |
| range | 301 | +0.045 | 289 | -0.252 (t -2.9) | -0.230 |

- **With trend: positive in both periods but under +0.06 R with t < 1.** No proven edge (fg §12.3).
- **In a range it broke down in 2024-26.** Breaking a 50-day high from a range is often a range-top fakeout on alts.
- Win rate is only about 24-33%: with no T1 and a 3-ATR trail, this coding is a trend-follower's profile, not the book's
  high-win-rate one (ytc_setups.csv).
- Costs were 0.02-0.07 R a trade, higher in 2021-23.

**Our reading.**
- This is the closest of the five setups to something useful: it is trend@1.0.0's breakout bought on a pullback.
- But in a portfolio it takes the coin's slot from the trend trade itself, and routed portfolios got worse (fg §12.4).
- Limit orders at the broken level (the book's wholesale idea for a BPB) filled mostly on breakouts that fail and missed
  the runaways (fg §13.1). A stop entry above the pullback, as tested here, avoids that adverse selection but pays
  taker costs.

## Pitfalls

- Reflexively fading the breakout: that is the trapped side of this setup (p.232).
- Treating any pullback as a BPB. It must be weak, and price must stay accepted beyond the level (p.231-232).
- Holding a failing BOF instead of reversing into the BPB (p.232).
- Ours: using a channel break instead of a real level, and running BPB in range situations where it lost.
- Ours: counting a BPB and the trend breakout as two independent trades on the same coin.

## Related

- [setup-bof](setup-bof.md): the other branch after a break.
- [support-and-resistance-zones](support-and-resistance-zones.md): polarity flip at the broken level.
- [trend-definition](trend-definition.md): acceptance beyond a level.
- [setup-environment-map](setup-environment-map.md): BPB in breakout environments and strong trends.
- [wholesale-vs-retail-entries](wholesale-vs-retail-entries.md): why the pullback entry is cheaper than the breakout.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): all setup results side by side.
