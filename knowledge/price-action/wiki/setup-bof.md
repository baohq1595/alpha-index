---
title: Breakout failure (BOF)
type: setup
summary: Price breaks an S/R level, shows weakness beyond it and falls back; trade the failure against the trapped breakout traders.
chapter: '4'
pages: p.218, p.228-232, p.243-251, p.261-262
tags:
- setup
- bof
- reversal
- range
- breakout
- trapped-traders
codability: proxy
evidence: 'Daily alts: +0.020 R in ranges in both periods, t<1; -0.191 R then -0.016 R with trend (fg §12.3); 1h BOF at the prior day''s extreme: -0.135 R, below random entries (E043)'
sources:
- ytc
- fg
updated: '2026-12-10'
---

# Breakout failure (BOF)

**When a breakout of S/R cannot attract follow-through and comes back through the level, the breakout traders are
trapped; trade back into the area they broke out of.**

## What the book says

**Definition and location (p.228).**
- A BOF is a breakout of support or resistance that fails.
- Location: higher-timeframe S/R or the top or bottom of a sideways range.
- In a weak trend it can also be a counter-trend trade at a swing high or low. Lower probability (p.228).

**When to expect it (p.228, p.246, p.248).**
- When the principles of future direction say the level may break: strength on the approach to S/R (Sixth Principle,
  p.248) or strength toward a range boundary (Fourth Principle, p.246).
- Then watch the price action after the breakout. Weakness after the break flags a possible BOF (p.228).
- Trade only with acceptable R:R and a wholesale entry trigger (p.228).

**The weakness condition (p.229-231).**
- A stall just beyond the level is weakness: a strong breakout would have kept going (p.230).
- Two failed attempts to push on after the break are a good sign the market will go the other way (p.229).
- A run of tests that cannot make new progress, before the break, shows the stronger side; then a break with no
  follow-through leaves the breakout traders stuck (p.231).

**How many bars to allow (p.229).**
- No fixed number. Judge it from the breakout traders' view: is the price action making them afraid and ready to quit?
- In practice he rarely sees it hold beyond about 3-5 trading-timeframe bars, and faster is better (p.229).

**Who is trapped (p.228).**
- The break draws in breakout traders. The break cannot attract enough new order flow, so it shows weakness.
- When price fails back to the area before the level, they must exit, and their orders push against the original
  breakout. The BOF trades that failure.

**Initial stop (p.261-262).**
- No clean line to hide behind; it depends on price action. Put the stop where price should not go if the failure is
  real.
- He moves the planned stop to each new extreme beyond the level while waiting for the trigger.
- Preferred: beyond all recent swing extremes, if R:R still allows. A closer stop beyond the latest swing is acceptable
  when the wide one breaks R:R, but it gets hit more often (p.262).

**Managing the BOF / BPB fork (p.232, p.246, p.248-249).**
- A BOF entered before price has crossed back over the level must be managed aggressively.
- If the pullback after the break is itself weak, the BOF is failing: scratch it and be ready to reverse into a
  [BPB](setup-bpb.md) (p.232). A failed BOF is a BPB.
- Weakness can show on both legs, so a nimble trader can take a BOF scalp and then a BPB (p.233).

**News caution (p.230).**
- Breakouts started by big news releases can fail, but avoid entering until price is back to normal speed.

**Variants (p.243-244, p.250-251).**
- **At range boundaries** BOF is always the higher-probability setup, because breakout traders add trapped flow (p.245).
- **Counter-trend BOF** at a swing high in an uptrend (swing low in a downtrend): only in a slow, wide-swinging or
  clearly slowing trend with small projection. Lower probability; manage aggressively (p.243-244).
- Against a strong trend, counter-trend trades are always lower probability. After a clear weakening (a deep, strong
  pullback followed by a weaker retest) he prefers a counter-trend BOF to a TST, for the larger trapped flow (p.251).

## Why it works

- Breakout traders buy above resistance and put their stops just below it or below the breakout bar.
- If no new buyers follow, the breakout traders are the last buyers. Price drifts back.
- Once price is back below the level, the break is visibly wrong. Their stops (sell orders) fire in one place, and the
  pre-break sellers at resistance add to the flow. That combined selling is the BOF's fuel.
- Compared with a [TST](setup-tst.md) there is one more trapped group: the people who bought the break.

## As a rule (for signal builders)

**Inputs.** Trading-TF bars, ATR, a level `L` (higher-TF zone edge, range boundary, or for the counter-trend variant a
confirmed swing point), trend state, a strength measure.

**Long BOF at support (shorts mirrored).**
1. **Level.** `L` = the support level known at the break bar (from confirmed swings or zones).
2. **Expected break.** Optional strength-on-approach gate (Fourth/Sixth Principle). Without it you also catch BOFs of
   tests that were expected to hold; tag them.
3. **Break.** A bar closes below `L` (close-based break, **our choice**; a wick-only break is a TST).
4. **Failure.** Within `N` bars of the break (book: no fixed number, about 3-5 typical, p.229; `N` **our choice**), a
   bar closes back above `L`. Track the lowest low since the break: `ext`.
5. **Weakness extra (optional, our choice):** the post-break leg has small projection beyond `L` (< x ATR) or two
   failed pushes (two lower-low attempts that close back near `L`).
6. **Trigger.** Buy stop at the reclaim bar's high (LWP), valid a few bars (**our choice**).
7. **Stop.** `ext` minus a buffer (**our choice**, e.g. 0.25 ATR). Wide variant: beyond all swing lows of the episode.
8. **Targets.** T1 = the next opposing swing or zone inside the range; T2 = the far side of the range or the next
   higher-TF zone. Skip unless reward to T1 >= risk.
9. **Fork to BPB.** If, after entry, price pulls back weakly while still below `L` and breaks lower, exit and evaluate a
   short BPB instead (the book's scratch-and-reverse).

**Environment gate.**
- With-range or approach-to-higher-TF-S/R: allowed.
- Counter-trend at a swing point: only if the trend is flagged "weakening" (lower projection, deeper pullbacks). Never in
  a steady trend.

**Lookahead traps.**
- `L` must exist before the break bar. Swing points confirm late (2 bars in our coding).
- `ext` must stop updating at the trigger fill; do not use the post-entry low as the stop.
- Situation labels: decide which bar defines the situation (break bar or reclaim bar) and fix it. They differ: the
  break itself can flip a swing-based trend label.

## Crypto notes

**What our test used (fg §12.2, script 13).**
- Daily bars, fills on the 1h path. Level = the last confirmed swing low (long) or high (short). No higher-TF zones and no
  range-boundary requirement: it is closest to the book's swing-point version.
- Break: a close below the level; failure: a close back above within 3 bars.
- Not taken when the situation at the break was against the trade (no counter-trend BOF against a steady trend).
- Buy stop at the reclaim bar's high, valid 3 bars; stop 0.25 ATR under the lowest low since the break; T1 = last swing
  high; skip unless reward to T1 >= risk; half 2 trails 3 ATR; 10-bar time stop.
- The table labels the situation at the reclaim bar.

**What it found (fg §12.3, ytc_setups.csv).**

| Situation | 2021-23 n | 2021-23 net R | 2024-26 n | 2024-26 net R | Gross R 2024-26 |
|---|---|---|---|---|---|
| range | 436 | +0.020 | 828 | +0.020 | +0.053 |
| with trend | 192 | -0.191 (t -2.4) | 395 | -0.016 | +0.007 |
| against (label flipped by the break) | 160 | +0.060 | 283 | -0.128 (t -1.6) | -0.096 |
| all | 788 | -0.024 | 1,506 | -0.017 | +0.013 |

- **In a range it is positive in both periods but tiny**, t < 1: no proven edge (fg §12.3).
- **With trend it lost.** A long BOF at a swing low in an uptrend is a pullback that breaks the swing low and fails. The
  book ranks that as one of the best trades (p.242, p.496); our coding lost -0.19 R in 2021-23.
- Win rate about 41-46%, T1 reached about 22-33% (ytc_setups.csv).

**Our reading.**
- The range result is the best evidence we have that a BOF has some pull on daily alts, but +0.02 R is inside noise.
- The coding had no strength-on-approach gate and no post-break weakness measure. Both are the book's core conditions.
- 24/7 crypto has stop runs through obvious swing lows all the time; many "failures" are liquidations, not trapped
  breakout traders. A level ranking (higher-TF zones) may separate them. Untested.
- **Trend routing matters for measured traps too.** On the funding-crowd trap, signals against the daily swing trend
  lost in both halves (−0.047 / −0.034 R, [E030](exp-030-funding-crowd-with-trend.md)), as the book's routing predicts.
- **At yesterday's high or low on 1h it loses** ([E043](exp-043-pdh-pdl-failed-break-1h.md)): fading the day's first
  hourly break that closes back inside made −0.135 R a trade over 2021-2026, with gross R below random entries in
  every context. The first rejection at a watched crypto level is more often a pause than a failure.

## Pitfalls

- Fading every breakout. Many traders do, which is exactly what makes the [BPB](setup-bpb.md) work (p.232).
- Holding a BOF that has not crossed back over the level while the pullback weakens (p.232).
- Entering in the news spike itself (p.230).
- Counter-trend BOFs in a strong trend (p.250-251).
- A stop at the latest swing when a wider one still fits R:R (p.262).
- Ours: using the last swing as the level instead of ranked S/R; no strength gate before the break.

## Related

- [setup-bpb](setup-bpb.md): the other branch after a break; a failed BOF is a BPB.
- [setup-tst](setup-tst.md): the no-break version at the same level.
- [trapped-traders](trapped-traders.md): the breakout trader as the trapped group.
- [setup-environment-map](setup-environment-map.md): BOF at range edges and in breakout environments.
- [stop-placement](stop-placement.md): moving the planned stop to each new extreme.
- [crypto-backtest-evidence](crypto-backtest-evidence.md): all setup results side by side.
