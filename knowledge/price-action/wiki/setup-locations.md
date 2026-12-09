---
title: Setup locations
type: concept
summary: The two building blocks behind every setup (fading weakness, fading trapped traders), why setups sit at S/R and in pullbacks, why nothing is traded in between, and what to do when price enters a setup area.
chapter: "4"
pages: "p.217-225, p.254-257"
tags: [setup, location, weakness, trapped-traders, order-flow, contrarian]
codability: proxy
evidence: "No setup location coded on daily alts kept an edge out of sample; best cells +0.02 to +0.06 R, t<1 (fg §12.3)"
sources: [ytc, fg]
updated: 2026-12-09
---

# Setup locations

**Trade only where other traders are about to be forced out: at S/R levels and in trend pullbacks, when the move into
that place shows weakness, and do nothing in between.**

## What the book says

**The basis (p.217).**
- Markets are traders making decisions, not price moving by itself (p.217, recalling chapter 2).
- One trader's decision is hard to predict. Under stress, decisions become predictable.
- So the plan is: find the places where many traders will feel stress and act to relieve it, then enter before or with
  them and ride the order flow their exits create (p.217).
- Another way to say it: fade the traders who fight the market bias, at the place where they see they are wrong and must
  get out (p.218). The bias comes from the [six principles of future direction](six-principles-of-future-direction.md).

**Building block 1: fading weakness (p.218-219).**
- The future trend moves with strength and against weakness ([strength and weakness](strength-and-weakness.md)).
- He does not jump on new strength. That entry is usually late.
- He finds weakness and enters the other way, at or before the point where the weakness gives way to strength. That is
  where traders on the weak side are stopped out or give up (p.218).
- He looks for weakness in a few key places: higher-timeframe S/R, range S/R, key swing highs and lows, and pullbacks in
  a trend (p.218).
- Four low-probability trades he wants to fade (p.218-219):
  - entering with a weak push straight into S/R: the push will likely fail;
  - entering a breakout that shows weakness: the breakout will likely fail;
  - fading a breakout whose first pullback is weak: the pullback will likely fail and the breakout continue;
  - trying to catch a reversal on a weak pullback against a trend: the pullback will likely fail and the trend continue.
- These four map onto TST, BOF, BPB and PB/CPB. The analysis of future direction already tells you where the
  opportunities are (p.219).

**Contrarian, but selective (p.219).**
- The method goes against the crowd, but not against every move. Opposing everything is foolish.
- Oppose the crowd only when it holds a very low-probability position: when the move is weak and about to be overwhelmed
  by the stronger side.

**Building block 2: fading trapped traders (p.220-222).**
- A trapped trader fights the bias, sits in a drawdown, sees the mistake and must exit (p.220). See
  [trapped traders](trapped-traders.md).
- Example 1 (p.220): in an uptrend a pullback breaks a swing low; shorts sell the break; the breakout candle has no
  follow-through; a strong bull candle then runs their stops and drives to new highs.
- Example 2 (p.221-222): price breaks down out of a range and crawls back up to the breakout point. Two groups of longs
  are trapped: late buyers of the rally into resistance, and holders from before the break who hoped to get out at
  breakeven. When price falls again from resistance, both groups sell.
- Every one of his setups contains a trapped group. Find them and be part of the order flow that springs the trap
  (p.222).

**Do not hunt for setups (p.222-224).**
- The main job is awareness of structure and of the likely path of order flow. Setups then show themselves (p.222).
- Hunting for setups loses the bigger picture. You see "trapped traders" in places that do not matter and become the
  trapped one (p.222).
- His failed example (p.222-223): a long at a round number that had no history as support, against a strong bearish
  bias. Two errors: the bias was strong the other way, and the level was not real S/R.
- His fix: wait for a clear reversal from the level and then a weaker retest, so you trade at a proven imbalance and
  against weakness (p.223).
- Trading is not objective analysis. It is finding weakness, entering at a wholesale price against it, and managing the
  trade actively (p.224).

**Where the opportunities are (p.225).**
- At S/R (higher-timeframe S/R, range S/R, swing highs and lows) and on pullbacks in a trend.
- Found there through weakness that traps others in low-probability positions.
- Three setups at S/R: [TST](setup-tst.md), [BOF](setup-bof.md), [BPB](setup-bpb.md). Two in a trend: [PB](setup-pb.md),
  [CPB](setup-cpb.md) (p.225). Which one depends on the expected environment: see
  [setup environment map](setup-environment-map.md).

**Setup areas in the analysis process (p.254-255).**
- Step 6 of [initial market analysis](initial-market-analysis.md) is to mark the next potential setup areas: where
  weakness should play out against S/R and swing points (TST, BOF, BPB), or within a trend (PB, CPB).
- When price reaches one of those areas, run the trading process.

**Trading in between setup areas (p.256).**
- On his timeframes he expects about one or two setups an hour, sometimes more, sometimes less.
- If a higher timeframe feels slow, do not look for extra trades between setup areas.
- If you want more action, keep the same strategy and move to lower timeframes.

**When price enters a setup area (p.256-257).**
- Reaching a setup area does not mean a trade. It means high alert.
- Remove distractions, follow every bar, keep the feel for sentiment ([ongoing market analysis](ongoing-market-analysis.md)).
- Look for three things, in this order: a stop location first (p.257), then targets, then an entry.
- Only trade if the R:R is acceptable and a wholesale entry trigger appears inside the area (p.225).

## Why it works

- A stop order is a forced decision. When many stops sit in one place, their execution is predictable order flow.
- S/R and swing points are where those stops cluster: traders who bet on a break or a reversal put their stops just
  beyond the same levels everyone can see.
- Weakness into the level means the side pushing has few new participants. When they give up, there is nobody left to
  absorb the opposite flow, and the trapped exits add to it.
- Entering at the moment weakness turns gives a small risk (the stop sits just beyond the level) and a move that starts
  soon. That is how location works on both levers of [expectancy](expectancy.md).

## As a rule (for signal builders)

**A setup = location x weakness x trapped group x room.** Code each as its own boolean so a trade log can say which
gate passed.

1. **Location.** One of: inside a higher-TF S/R zone, at a range boundary, at a trading-TF swing high/low, or in a
   pullback of a defined trend. Build zones as in [support and resistance zones](support-and-resistance-zones.md),
   swings as in [swing points](swing-points.md), trend state as in [trend definition](trend-definition.md).
2. **Weakness at the location.** A measured feature, relative to the previous swing, never an absolute value: slope,
   projection, depth, deceleration, stall bars (see [strength and weakness](strength-and-weakness.md)). Thresholds are
   **our choice**.
3. **Trapped group.** Name it in the rule: "breakout buyers above the swing high", "shorts who sold the swing-low
   break". If you cannot name a group whose stop sits just beyond your entry level, it is not a setup.
4. **Room.** Reward to T1 >= risk (the LRP rule, p.280); skip otherwise.

**The between-areas rule is a hard filter.**
- No setup area active = no entry, whatever the candle says. A candle pattern firing outside an area is exactly what the
  book calls a context-free signal (see [effective vs ineffective strategies](effective-vs-ineffective-strategies.md)).
- Precompute setup areas at the close of each bar from confirmed data only. An area is "active" when price is inside it
  or within x ATR of it (**our choice**, e.g. 0.25 ATR).

**When price enters the area, the order of work is fixed.**
- Stop location first, then T1/T2, then the entry trigger. In code: compute the stop and T1 before looking for the
  trigger, and drop the candidate if room fails. This avoids the common bug of finding the trigger first and then
  choosing a stop that makes R:R look good.

**The "real level" test.**
- His failed example was a level with no past turns. Require a level to have at least one prior swing or zone turn in
  the lookback (**our choice**: lookback and minimum count).
- Require the higher-timeframe bias not to be strongly against the trade (see
  [setup environment map](setup-environment-map.md)).

**Lookahead traps.**
- Swing points confirm late (2 bars after the pivot in our coding). A level is usable only from its confirmation bar.
- Range bounds drawn after the range is complete look perfect in hindsight. Build them from swings known at each bar.
- "Weaker retest" needs the first reversal and its strength measured before the retest bar.

## Crypto notes

- **Frequency.** He gets one or two setups an hour on 3-minute bars (p.256). On daily crypto one coin gives a few a
  month; our test needed the top-30 perps over five years to get hundreds of trades per cell (fg §12.3).
- **Lower timeframes are not free here.** His answer to "too few setups" is a lower timeframe (p.256). On crypto perps a
  1-ATR stop costs about 0.21 R on 1h and 0.33 R on 15m against 0.04 R on daily (fg §12.1). The cost wall blocks his
  advice unless entries and exits are limit orders.
- **What we found.** Each setup was coded at its book location and scored per situation (fg §12.2-12.3). None showed a
  proven edge: pb and tst lost before costs, and the two cells positive in both periods (bpb with trend, bof in a range)
  were under +0.06 R with t < 1 (fg §12.3).
- **Our reading.** The mechanical location gates were coarse proxies: last swing low instead of a ranked zone, any
  down-close bar instead of measured weakness. The book puts the edge in recognising weakness and real levels, which our
  proxies did not capture (fg §12.5).

## Pitfalls

- Looking for setups instead of reading structure (p.222).
- Seeing trapped traders at levels that are not real S/R, or against a strong bias (p.222-223).
- Fading strength. The method fades weakness only; a strong push into a level is a breakout candidate, not a TST
  (p.218, p.248).
- Contrarian by reflex: opposing every move (p.219).
- Entering on new strength after it shows. That is late, and the stop is far (p.218).
- Trading in between setup areas because the timeframe feels slow (p.256).

## Related

- [trapped-traders](trapped-traders.md): the order-flow idea in depth.
- [strength-and-weakness](strength-and-weakness.md): how weakness is read.
- [six-principles-of-future-direction](six-principles-of-future-direction.md): where the bias comes from.
- [setup-environment-map](setup-environment-map.md): which setup to expect at which location.
- [setup-tst](setup-tst.md), [setup-bof](setup-bof.md), [setup-bpb](setup-bpb.md), [setup-pb](setup-pb.md),
  [setup-cpb](setup-cpb.md): the five setups.
- [stop-placement](stop-placement.md): the first thing to find when price enters an area.
- [expectancy](expectancy.md): how location drives win rate and size ratio.
