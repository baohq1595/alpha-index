---
title: Multiple timeframe analysis
type: concept
summary: Use three timeframes with fixed jobs (higher for the S/R framework, trading for trend and setups, lower for timing) and do not demand that their trends agree.
chapter: "3, 6"
pages: "p.79-85, p.456-461"
tags: [timeframes, structure, trend, entry]
codability: codable
evidence: "Not tested as such; costs pushed our trading timeframe from 4h to 1d with 1h fills (fg §12.1); daily level + 1h BOF trigger lost (E043)"
sources: [ytc, fg]
updated: '2026-12-10'
---

# Multiple timeframe analysis

**Trade one timeframe, but read it inside the higher timeframe's support and resistance, and time it with the lower one; trend agreement across timeframes is not required.**

## What the book says

**Timeframes are only views** (p.79)
- The market trades in the present, one transaction at a time. Timeframes exist only in how we choose to look at past prices.
- A higher timeframe shows more of the big picture. A lower one shows more detail.
- Many participants act on many timeframes, so the trader has to choose.

**How many** (p.79)
- Six charts at once, weekly down to 1 minute, is too much to absorb while learning.
- One timeframe is better than too many. He can trade that way because he sees the higher timeframes inside the lower data.
- His recommendation, above all while learning: three. He may glance at the daily chart before the session, but the analysis uses three.

**The three jobs** (p.80-81)

| Timeframe | Job |
|---|---|
| Higher (HTF) | Lays the framework: S/R zones that act as barriers to the trading timeframe's moves. "We've defined our battlefield." |
| Trading (TTF) | The one traded. Read the trend, judge strength and weakness, and project the likely path inside the HTF framework. Trade its swings whether it trends or ranges. |
| Lower (LTF) | Fine-tunes the TTF read by showing the push and pull inside a swing, and times entries and exits. |

- The point of the higher timeframe is context (p.81):
  - a TTF trend may be only one swing inside an HTF range, so watch for a reversal at HTF barriers;
  - a TTF breakout may only push price deeper into an HTF resistance area, so watch for a breakout failure.
- Naming: zones found on the HTF are "support" and "resistance". Turning points on the TTF are "swing highs/lows" (p.84). HTF zones are visible on the TTF; TTF swings are often invisible on the HTF (p.84).

**Do not require alignment** (p.80, p.82)
- A common newer-trader error is to trade only when all three timeframes trend the same way.
- He gives three reasons this fails:
  - it cuts opportunity sharply;
  - it still ignores the barriers that can stop the trend;
  - it ignores how much time markets spend moving sideways.
- He links it to lagging, indicator-based with-trend entries that simply hope the trend lasts (p.80).
- With-trend trades are better when available, but he shows a counter-trend trade on purpose (p.82).

**The worked example** (p.82-84)
- HTF (30 min): old support broke hard and became resistance; price comes back to test it.
- TTF (3 min): an uptrend pushes into that resistance and pokes slightly above it. He expects first a break that fails, second a break that holds.
- LTF (1 min): momentum clearly slows after the poke above the prior swing high and the round number.
- The trade: short where the breakout buyers' stops sit, counter-trend, with a first target just above the prior swing low. It reached the target within minutes.

**The sets he uses**

| Use | HTF | TTF | LTF | Page |
|---|---|---|---|---|
| Standard (6B, YM) | 30 min | 3 min | 1 min | p.80-81 |
| Alternate, when out of sync or for spot GBP/USD | 60 min | 5 min | (1 min) | p.80-81 |
| GBP/USD until mid-2009 | 60 / 30 min | 5 min | 1 min | p.456 |
| Slightly higher | 60 min | 15 min | 5 min | p.457 |
| Swing trading | daily | 4 hour | 1 hour | p.458 |
| Around a job | weekly | daily | 4 hour | p.460 |

- He switches sets when he does not feel in sync with price (p.81).
- For spot forex he would not go below the 60/30, 5/3, 1-minute set, and only for pairs with high volatility relative to the spread. Higher costs need higher timeframes (p.461).
- More on markets and sets: [other markets and timeframes](other-markets-and-timeframes.md).

## Why it works

- Each timeframe holds different traders. HTF zones are where the larger, slower participants acted, and where their memories and orders sit. A TTF move that runs into one meets those orders. See [support and resistance zones](support-and-resistance-zones.md).
- The LTF shows the moment urgency fades inside a TTF swing. That is where the trapped side will soon have to exit, which is the entry the book wants. See [trapped traders](trapped-traders.md).
- An alignment filter answers a different question ("is everything trending?"). Location answers the book's question: is there room for this swing, or a barrier in its way?

## As a rule (for signal builders)

**Ratios.** The book states sets, not a ratio rule. From its sets (our arithmetic):
- HTF : TTF ranges from 4x (60/15) to 12x (60/5); daily/4h is 6x, 30/3 is 10x.
- TTF : LTF ranges from 3x (3/1, 15/5) to 6x (daily/4h).
- A rule like "HTF = 4-12 x TTF, LTF = 3-6 x smaller" is **our choice** drawn from these.

**Roles in code**

```
HTF:  zones = support_and_resistance_zones(closed HTF bars)     # location only
TTF:  state = trend_state(confirmed TTF swings)                  # up / down / range
      setup = setup_rules(state, zones, strength features)
LTF:  trigger = ltf_trigger(LTF bars inside the setup area)      # optional
      if no LTF: simplified entry, a stop order past the TTF trigger bar
```

- **HTF gives location, not direction.** Useful HTF features: inside a zone or not; the nearest zone on each side; distance to each in TTF ATR; whether the zone has flipped.
- **Do not gate on HTF trend agreement.** The book rejects it (p.80). If you add an HTF trend filter anyway, call it a separate hypothesis and count it as a trial.
- **Room to target.** The next opposing zone bounds the reward. Skip setups whose reward to the first target is below the risk. See [targets](targets.md) and [entry methods](entry-methods.md).
- **No LTF data?** Using only the TTF with a stop-order entry matches the book's simplified entry. See [entry methods](entry-methods.md) and [lower timeframe triggers](lower-timeframe-triggers.md).

**Lookahead traps**
- **Unclosed HTF bars.** At a 4h close of 08:00 UTC the current daily bar is not finished. Use only HTF bars closed at or before the decision time. Resampling then forward-filling the current HTF bar is the classic leak.
- **HTF swings lag more.** A 2-bar pivot on 1d is confirmed 2 days later; on 1w, 2 weeks later. Carry each zone's `usable_from` time into TTF logic.
- **Intrabar order on the LTF.** When a TTF bar touches both stop and target, resolve with LTF bars or assume the stop came first.
- **Timestamp alignment.** Bar open versus bar close labels differ across sources. Align on close time.

## Crypto notes

- **The book's swing set fits crypto directly:** daily / 4h / 1h (p.458). So 1d gives structure, 4h trend and setups, 1h triggers (our mapping).
- **Costs pushed us one step higher.** One round trip of about 0.24% costs 0.10 R on 4h with a 1-ATR stop, and 0.04 R on 1d. On 1h it is 0.21 R (fg §12.1). Our setup tests therefore traded 1d with fills on the 1h path, the book's set moved up a step (fg §12.1). The book makes the same argument for forex spreads (p.461).
- **Lower timeframes need limit orders.** Limits in and out cut 1h costs to 0.03 R, but need a fill model for missed fills and adverse selection. Untested (fg §12.1).
- **Trend side mattered in our data, which looks like the alignment the book rejects.** Longs against the EMA50/200 trend lost −0.081 ATR one day after a 4h level signal, −0.227 after three days (fg §11.3). Most of that is the momentum the trend family already earns (fg §11.3). Treat it as a separate effect, not as proof that alignment filters are the method.
- **No sessions.** His HTF often marks session ranges (p.95). On 24/7 crypto, use the daily open and the prior day and week extremes instead (our inference). See [crypto adaptation](crypto-adaptation.md).
- **Daily level, 1h trigger, tested once** ([E043](exp-043-pdh-pdl-failed-break-1h.md)): fading a failed hourly
  break of the prior day's extreme lost in every context. The book's timeframe stack moved down to 1h did not help.

## Pitfalls

- Too many timeframes on screen, and no clear job for each (p.79).
- Requiring all timeframes to trend the same way (p.80).
- Ignoring HTF barriers in a TTF trend: the trend may be one swing of an HTF range (p.81).
- Reading the LTF as a separate market with its own trades. It only refines the TTF read and timing (p.81).
- Leaking an unfinished HTF bar into a TTF decision (our trap).
- Picking the timeframe set without checking costs against swing size (p.461; fg §12.1).

## Related

- [support and resistance zones](support-and-resistance-zones.md): what the higher timeframe supplies.
- [market structure](market-structure.md): the framework built on the higher timeframe.
- [trend definition](trend-definition.md): what the trading timeframe supplies.
- [lower timeframe triggers](lower-timeframe-triggers.md): what the lower timeframe supplies.
- [other markets and timeframes](other-markets-and-timeframes.md): the book's other timeframe sets.
- [crypto adaptation](crypto-adaptation.md): mapping the sets to 4h/1d perps.
