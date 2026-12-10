# Can the desk trade 15m or 1h? (10 Dec 2026)

Owner's question: research a lower-timeframe feature, like the book's 1-minute trading, on 15m and 1h for our perps.

## Short answer

- **1s and 1m: no.** A round trip with taker fills costs 0.24% of price. A 1-minute ATR on the top coins is roughly
  0.2% (our estimate from the 15m ATR), so every trade would start more than 1 R behind. Below a minute, crypto is
  market making (maker rebates, co-location, order-book data), a different business from this desk.
- **1h: not with any idea found so far.** Two pre-registered ideas built on trapped traders both failed after costs,
  and neither would pass even with limit orders in and out.
- **15m: not tested.** The research snapshot holds only 10 days of 15m candles. Costs are 1.5x the 1h costs, so a 15m
  idea needs an even larger edge.

## Costs by timeframe

Top-30 coins less BTC/ETH, 2025-01 to 2026-12 (15m: last 10 days). One round trip: 24 bps with taker fills and 7 bps
slippage each side, 14 bps with a limit entry and a stop exit, 4 bps with limit orders in and out (no fill model).
Source: `data/evaluation/edge-research/intraday_costs.json`, script `docs/evaluation/edge-research/scripts/intraday.py`.

| TF | ATR(14), % of price | Taker, 1 ATR stop | Taker, 2 ATR stop | Limit in, stop out, 1 ATR | Limit in and out, 1 ATR |
|---|---|---|---|---|---|
| 15m | 0.79% | 0.31 R | 0.15 R | 0.18 R | 0.05 R |
| 1h | 1.18% | 0.20 R | 0.10 R | 0.12 R | 0.03 R |
| 4h | 2.47% | 0.10 R | 0.05 R | 0.06 R | 0.02 R |
| 1d | 6.60% | 0.04 R | 0.02 R | 0.02 R | 0.01 R |

For comparison, the daily families' edges are 0.08-0.23 R a trade, and every candle or setup edge we measured on 4h
and 1d was 0-0.06 R gross (fg §11-12).

## What was tested on 1h

28 coins, 2021-03 to 2026-12, entry at the next 1h open, 2 ATR(14) stop, exit after 24 hours, costs and funding in,
random-entry placebo, both halves. Pre-registered in the wiki before any run.

| Experiment | Idea (who is trapped) | Trades | Edge over random entries (halves) | Net R (halves) | Limit orders in and out | Verdict |
|---|---|---|---|---|---|---|
| E042 | A 2 ATR hour while open interest falls 3 SD: forced sellers (liquidations) are done, price rebounds | 1,368 | +0.143 / −0.041 | +0.038 / −0.126 | +0.107 / −0.044 | fails |
| E043 | The day's first hourly break of yesterday's high/low closes back inside: breakout buyers trapped (the book's BOF, daily level, 1h trigger) | 18,384 | −0.002 / −0.057 | −0.104 / −0.159 | −0.016 / −0.062 | fails |

- E042 had a real edge in 2021 to mid-2024 that is gone since. Even then, costs (0.09 R) left only +0.038 R a trade.
- E043 was worse than random entries in every context: on perps the first rejection at yesterday's extreme is more
  often a pause before the break.
- With portfolio limits: E042 −0.058 R, E043 −0.140 R.

## What a 15m test would need

- Data: Binance public monthly 15m klines (`data.binance.vision/data/futures/um/monthly/klines/<SYM>/15m/`), about
  125 KB a month per coin, about 200-250 MB for the 28 coins since 2021, stored under `data/raw/` and parsed to a
  research file (not into market.db).
- Fills: stops and targets inside a 15m bar would be resolved stop-first (conservative). Exact fills need 1m data,
  about 3 GB.
- The same two ideas, or new ones, at 15m face 0.15 R of costs at a 2 ATR stop.

## Recommendation

Keep the desk on daily bars. The one lever that could open lower timeframes is limit-order execution, and E042's
second half shows it would not have been enough there; E017 showed limits on breakouts fill mostly the losers. A 15m
test is cheap in data but has a low prior after these results.

**Owner's decision, 10 Dec 2026:** skip 15m; the desk stays on daily bars.

Wiki: `knowledge/price-action/wiki/exp-042-liquidation-flush-1h.md`, `exp-043-pdh-pdl-failed-break-1h.md`,
`crypto-backtest-evidence.md` §13, `other-markets-and-timeframes.md`.
