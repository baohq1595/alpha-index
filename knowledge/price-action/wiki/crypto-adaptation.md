---
title: Crypto adaptation
type: guide
summary: What breaks when the method moves from 3-minute FX futures to 4h/1d crypto perps (timeframes, costs, scratches, funding, 24/7 sessions, correlation, lag), and the fix for each.
chapter: 6, 7
pages: p.452-477, p.479-488
tags:
- crypto
- costs
- timeframes
- funding
- correlation
codability: n/a
evidence: 'Costs by timeframe and the daily choice: fg §12.1; correlation and heat cap: fg §1, §5; listing age untested as a rule (E028)'
sources:
- ytc
- fg
updated: '2026-12-09'
---

# Crypto adaptation

**The book trades one liquid futures contract on 3-minute bars with costs well under 0.1 R. Our desk trades about
30 correlated altcoin perps on 4h and daily bars, 24/7, with funding. Most of the method transfers, but every number
attached to it has to be re-derived.**

## What the book assumes

- Intraday, one instrument at a time, GBP futures and index futures, 30 / 3 / 1 minute charts (p.79-81).
- Risk of 6-12 pips, about 0.04-0.08% of price, against under 1 pip of costs: costs are a small share of R.
- Swings must be large compared with costs; higher costs need higher timeframes (p.454).
- Sessions with an open, a news calendar and holidays (p.425, p.462).
- At most 3% total open risk, with correlated positions counted as one trade (p.479-488).

## Mapping, assumption by assumption

| Book assumption | On 4h/1d crypto perps | What to do |
|---|---|---|
| 30 / 3 / 1 minute timeframes | The book shows daily / 4h / 1h sets for FX (p.458-460) | Structure on 1d, trade on 4h or 1d, time entries on 1h. Our tests chose 1d to trade, 1h to fill (fg §12.1) |
| Costs well under 0.1 R | 0.24% round trip; 0.10 R a trade on 4h, 0.04 R on 1d for a 1-ATR stop (fg §12.1) | Trade 1d, or use maker orders where the fill model is honest about misses |
| Breakeven scratches are free | A +1 pip scratch becomes −0.05 to −0.1 R after costs | Count scratches with full costs; his 65% win rate excludes breakevens ([goals and targets](goals-and-targets.md)) |
| No financing | Funding every 8h on perps; longs paid 0.007-0.032 R a trade in our families (fg §6) | Model funding in R; it can dominate multi-day holds in squeezes (fg §3, F3) |
| Session opens, the Asian range, UK open window | Trades 24/7; no open | Use the 00:00 UTC daily close and funding times as the structural clock |
| News blackout before releases | Crypto news: CPI, FOMC, token unlocks, listings, delistings | Use the desk's event-risk blocks (unlocks, listings, delistings) or declare the omission |
| One instrument, 1-2 setups an hour | About 30 coins, a few setups a month per coin | Pool across coins; that brings regime and survivorship issues |
| Correlated positions count as one | Alts move with BTC | The desk's heat cap (3% per direction, beta-weighted, about 4 open alts) is the book's rule made precise; it lifted trend from +0.10 to +0.18 R a trade (fg §1) |
| 2-bar swing confirmation is minutes late | 8h late on 4h, 2 days on 1d | Price the lag into the entry and R:R; never use a swing before it is confirmed ([swing points](swing-points.md)) |
| Stop orders fill near the stop | Liquidation wicks gap through stops | Fill stops at the next traded price on the 1h path; stress slippage on volatile bars |
| Manage every 3-minute bar | Management every 4h or 1d bar | Resolve stop vs target inside one bar conservatively (stop first), or use 1h data |
| Limit entries at a stall | Limits fill on the moves that come back | Good for fading trapped traders; bad for breakouts (fg §13) |

## Numbers to re-derive, never copy

- The stop buffer ("about 2 pips"): use a fraction of ATR, **our choice**, for example 0.1-0.25 ATR.
- Stall length (about 3 bars), breakout-failure window (3-5 bars), time stops: on 1d these are days, not minutes;
  each is a free parameter.
- Pullback depth norms: he says 65-75% pullbacks were normal in volatile trends; daily alts pull back further than
  a stop "just under the pullback" allows (fg §12.3).
- Listing age: young tokens carry unlock and vesting supply, a context FX futures never had. In the OI-build trap,
  longs on coins listed under about two years lost inside the sequence but did not lose in both halves when traded
  alone, so no filter was adopted ([E028](exp-028-oi-trap-no-young-longs.md)). Any cut is a free parameter.
- Open-interest history lives outside market.db: the archive behind fg §14 and E025-E028 is `data/raw/binance_metrics`
  → `data/evaluation/family-gate-2026-12/oi_daily.parquet`; the desk's `open_interest` table starts 2026-12-04. A
  family built on OI needs that history loaded first.
- Funding is a return source, not only a cost: fading crowded shorts (bottom-decile, negative funding) for 7 days
  collected about 0.05 R a trade ([E031](exp-031-funding-crowd-no-washed-shorts.md)).
- Binance's default funding is 0.01% per 8 h (the interest component). A coin at that rate pays no long premium even
  when it ranks in the market's top funding decile; 43% of top-decile shorts were such coins
  ([E032](exp-032-funding-crowd-premium.md)). Test crowds against the default, not only by rank.

## What does not change

- The order of importance: structure, then trend, then strength and weakness, then setup, then trigger
  ([overview](overview.md)).
- Fading trapped traders as the reason a trade works ([trapped traders](trapped-traders.md)).
- Structure targets and the skip rule when reward to T1 is under 1 R ([targets](targets.md),
  [entry methods](entry-methods.md)).
- Risk per trade and total open risk caps ([money management](money-management.md)).

## Related

- [Other markets and timeframes](other-markets-and-timeframes.md): the book's own transfer rules.
- [Crypto backtest evidence](crypto-backtest-evidence.md): what the mapped version measured.
- [Signal builder guide](signal-builder-guide.md): how to apply all this to a new family.
