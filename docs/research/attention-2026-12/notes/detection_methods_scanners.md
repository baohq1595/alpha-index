# Crypto attention / unusual-activity detection: methods and open-source scanners

Scope note: researched 7 Dec 2026. GitHub numbers (stars, last push, license) come from the GitHub API on that date. Rules marked "(code)" were read from the repo source, not the README. X/Twitter and Reddit were not reachable as primary sources (no login; search returned no Reddit threads). Practitioner advice below comes from blogs, papers and vendor docs, and that limit is noted where it matters.

## 1. Detection definitions (formulas, windows, thresholds)

### Takeaway
Almost every working scanner reduces to "current bar volume ÷ baseline of the previous N bars, with the current bar excluded, AND a price move in the same bar, AND a minimum dollar volume". The real choices are the baseline statistic (mean, median, EWMA), N (10-20 bars), the multiplier (2.5x-5x), and the extra confirmers: taker-buy share, open interest (OI) in coin units, OI ÷ market cap, and volume ÷ OI.

### Cited Findings
**Relative volume (RVOL), mean baseline**
- TradingView screener RVOL = current volume ÷ SMA(volume, 10). The SMA covers the past 10 bars and does **not** include the current bar. In the script this is written as `AvgVol[1]`. For crypto on centralised exchanges, volume is converted to USD first: quote-denominated volume is used as-is, base-denominated volume is multiplied by close. — [TradingView support](https://www.tradingview.com/support/solutions/43000635874-how-do-we-calculate-relative-volume-and-relative-volume-at-time/)
- stefanoviana/crypto-pump-scanner (code): `volume_ratio = last_candle_vol / mean(candle_volumes[:-1])` on 1m candles. It declares an `EWMA_SPAN=20` config, but the ratio code uses a plain mean. The trigger is `volume_ratio >= 5.0` AND a price change of at least 3% over the last 5 x 1m candles. — [repo](https://github.com/stefanoviana/crypto-pump-scanner)
- NeonMyceliumR/Crypto-Scanner compares yesterday's daily volume with the 14-day average and reports the % change, for example "+580%". — [repo](https://github.com/NeonMyceliumR/Crypto-Scanner)

**RVOL, median baseline (robust)**
- SamPom100/UnusualVolumeDetector (code; US equities, but the most-starred example of the pattern): `baseline = volume.rolling(20).median().shift(1)`. A bar is flagged if `volume >= 3 x baseline` AND `volume >= 10,000`. A ticker is skipped if its 20-bar median dollar volume is below $5,000,000 or its price is below $20. It looks back 6 months and only reports anomalies from the last 4 days. — [market_scanner.py](https://github.com/SamPom100/UnusualVolumeDetector/blob/master/market_scanner.py)
- StanlyPost/OI-and-upVolume bot3.0.py (code; Binance spot, 1m): the quote-volume spike must be at least 2.5x the **median of the last 20 minutes**. — [repo](https://github.com/StanlyPost/OI-and-upVolume)

**Volume z-score**
- A commercial scanner described on DEV Community flags volume more than 2.0 standard deviations above normal. It is a hosted tool, not open source. — [DEV Community](https://dev.to/agenthustler/5-free-tools-to-detect-crypto-pump-and-dump-schemes-in-2026-2jec)
- I found no open-source crypto scanner that uses a median/MAD z-score in code. The median baseline in SamPom100 and StanlyPost is the closest robust variant I found. — (search result; see Gaps)

**Time-of-day-adjusted volume**
- TradingView "Relative Volume at Time" compares the current bar with the average of the **same time-of-day bar over the last 10 days**. It supports only 5-minute bars. Cumulative mode is the default: it uses volume summed since the period anchor. — [TradingView support](https://www.tradingview.com/support/solutions/43000635874-how-do-we-calculate-relative-volume-and-relative-volume-at-time/); [RVAT help](https://in.tradingview.com/support/solutions/43000705489-relative-volume-at-time/)
- Sources disagree on the default lookback: one third-party RVAT script says "TV uses 5 but I have used 20". — [TradingView script](https://in.tradingview.com/script/ymSKOLKX-Relative-Volume-at-Time-RVolAT-Chart)

**Cross-sectional ranking**
- freqtrade VolumePairList ranks every pair by `quoteVolume` and keeps the top `number_assets`. The default volume is the 24h ticker quote volume. In lookback mode it is the sum of `((open+high+low)/3) x volume` over `lookback_period` candles of `lookback_timeframe`. — [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- freqtrade PercentChangePairList ranks by `(Close_now - Close_prev)/Close_prev x 100`. It uses the 24h ticker change, or candle mode with `lookback_timeframe` / `lookback_period`. It has `min_value` / `max_value` and `sort_direction` asc/desc. — [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- ogu83/binancePump listens to the Binance all-ticker websocket. It ranks symbols by price-change % between updates and also tracks volume change and tick count per symbol (`min_perc = 0.05`). — [repo](https://github.com/ogu83/binancePump)

**Turnover (volume ÷ market cap, volume ÷ OI, OI ÷ market cap)**
- The Coinglass OI ranking table shows OI/market cap and Volume/OI (24h) as columns. — [Coinglass OI page](https://www.coinglass.com/pt/open-interest)
- rohit366/cryptoPumpDetector flags "unusual volume that exceeds market cap in cheap coins". The repo is stale (last push 2018). — [repo](https://github.com/rohit366/cryptoPumpDetector)
- Kaiko uses OI ÷ market cap to flag tokens with unusually large perp positioning. — [Kaiko research](https://research.kaiko.com/insights/the-state-of-crypto-derivatives)
- HTX argues that growth in the OI/volume ratio is a cleaner sign of committed capital than raw volume. This is exchange commentary, not a test. — [HTX](https://www.htx.com/en-in/news/the-true-and-false-prosperity-of-perpetual-contracts-have-yo-GiSjRIuu/)

**OI change + price change regimes**
- Coinglass "accumulation" alert defaults (shown in the condition bar; the user can edit them):
  - 1h price change at least 5%
  - 1h OI change **in coins** at least 8%
  - OI at least $5M
  - OI/market cap at least 40%
  - It checks every 15 minutes, fires at most once per coin per direction per 24h, and shows snapshots at trigger, 1h before, and now. — [Coinglass](https://www.coinglass.com/pt/open-interest)
- Coinglass measures OI in coins because USD OI moves with price when no position changes. Example from their FAQ: BTC +5% with no new positions gives USD OI +5% but flat coin OI. — [Coinglass](https://www.coinglass.com/pt/open-interest)
- Velo's OI change column = % change in total **dollar** OI versus 24h ago. Funding is OI-weighted across exchanges. — [Velo docs](https://velodata.gitbook.io/velo-data/chart-page/table)
- The four quadrants (price up/OI up = new longs, price down/OI down = long liquidation, and so on) are a common framework in community scripts. Coinglass shows the columns but does not label the regimes. — [TradingView Volatility Direction screener](https://in.tradingview.com/script/bOP8jxkZ-Screener-Volatility-Direction/)
- mileshkin89/open_interest_screener alerts when OI growth passes a user-set % within a user-set timeframe (5m, 15m...). Signals fire at the close of each 5-minute bar, because exchange APIs give OI at 5m granularity. Each alert carries price and volume change and the number of signals for that coin in the last 24h. — [repo](https://github.com/mileshkin89/open_interest_screener)
- StanlyPost bot3.0.py (code): OI growth at least 4.0% between polls taken 30s apart, OI at least $100,000, top 5 per scan, 10-minute cooldown. — [repo](https://github.com/StanlyPost/OI-and-upVolume)
- Binance `GET /futures/data/openInterestHist` returns `sumOpenInterest` (coins) and `sumOpenInterestValue` (USD) plus `CMCCirculatingSupply`. Periods run from 5m to 1d, history is **only the latest 1 month**, max 500 rows. — [Binance USDⓈ-M docs](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Taker-BuySell-Volume)

**Taker buy ratio**
- Binance klines carry `Quote asset volume`, `Number of trades`, `Taker buy base asset volume` and `Taker buy quote asset volume` in every bar. That means taker share and average trade size need no extra endpoint. Max 1000 bars per call. — [binance-spot-api-docs rest-api.md](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md)
- StanlyPost (code): `taker_buy_quote / quote_volume >= 0.60` AND 1m price change at least +0.4% AND volume at least 2.5x the 20-minute median. A "dip buy" variant fires on price at most -1.0%, taker-buy share at least 0.60 and volume at least 1.8x. — [repo](https://github.com/StanlyPost/OI-and-upVolume)
- stefanoviana advertises "buy ratio >65%", but in code it is the **share of volume on green candles** over the last 5 candles, not true taker-buy volume. — [pump_scanner.py](https://github.com/stefanoviana/crypto-pump-scanner)

**Number of trades vs volume (whale prints / fake volume)**
- ogu83/binancePump tracks tick (trade) count alongside volume per symbol. — [repo](https://github.com/ogu83/binancePump)
- DEX Screener separates transactions from unique makers: one wallet trading 100 times adds 100 transactions but only 1 maker. — [DEX Screener docs](https://docs.dexscreener.com/trending); [DEV Community](https://dev.to/jumpbit/why-unique-makers-matter-for-dexscreener-rankings-231o)

**Spread / depth**
- freqtrade SpreadFilter removes a pair if `1 - bid/ask > max_spread_ratio`. The default is 0.005 (0.5%). — [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- I found no open-source scanner that triggers on a change in depth. order-flow-screener draws resting-liquidity heatmaps and absorption/iceberg markers, but I did not read its alert rules. — [repo](https://github.com/zadescoxp/order-flow-screener)

**Volatility / range measures used as filters**
- freqtrade VolatilityFilter (code): `returns = log(close.shift(1)/close)`, then `rolling(lookback).std() x sqrt(lookback)`, averaged over the window. — [VolatilityFilter.py](https://github.com/freqtrade/freqtrade/blob/develop/freqtrade/plugins/pairlist/VolatilityFilter.py)
- freqtrade RangeStabilityFilter (code): `(max(high) - min(low)) / min(low)` over the lookback candles. — [rangestabilityfilter.py](https://github.com/freqtrade/freqtrade/blob/develop/freqtrade/plugins/pairlist/rangestabilityfilter.py)
- Hummingbot `scripts/screener_volatility.py` (code) ranks a fixed pair list on 3m candles by NATR, Bollinger-band width % and BB %, over a 200-bar window. It shows the top 20 and reports every 6h. It has no volume trigger. — [screener_volatility.py](https://github.com/hummingbot/hummingbot/blob/master/scripts/screener_volatility.py)

### Inferences
- The desk's `volXAvg` (volume ÷ 20-bar average) matches the TradingView/stefanoviana pattern. Two adjustments come straight from the code above:
  - Exclude the current bar from the baseline (`shift(1)`).
  - Consider a median baseline (SamPom100, StanlyPost) so that one earlier spike does not hide the next one.
- On 1h bars, a time-of-day baseline (same hour over the last 10-20 days) is the crypto version of RVAT. Asian/US session volume swings could otherwise make every 14:00 UTC bar look "unusual".
- Coin-denominated OI (`sumOpenInterest`) is the right input for the desk's OI-surge family. USD OI (`sumOpenInterestValue`) adds price change into the OI signal.
- `taker_buy_quote / quote_volume` and `quote_volume / number_of_trades` (average trade size) come free in every Binance kline. They are the cheapest confirmers to add.

### Gaps
- I found no open-source crypto scanner that implements a median/MAD z-score. The only z-score threshold found (2.0σ) is from a commercial tool.
- I did not find the exact TradingView default lookback for RVAT on crypto, or how it handles 24/7 sessions (the help page does not address it).
- I did not find a published depth-change trigger with numbers.

## 2. Open-source implementations

### Takeaway
The big frameworks (freqtrade, Hummingbot, Jesse, OctoBot) are active but contain only **universe filters** (rank by volume, drop illiquid, young or delisting pairs). None has an "unusual volume" trigger. Dedicated pump or volume-spike scanners are small (under 200 stars), often stale, and mostly built for 1m bars and Telegram alerts. Their rules are simple enough to copy.

### Cited Findings
Frameworks (GitHub API, 7 Dec 2026):

| Repo | Stars | Last push | License | Relevant rule |
|---|---|---|---|---|
| [freqtrade/freqtrade](https://github.com/freqtrade/freqtrade) | 57,633 | 2026-12-07 | GPL-3.0 | Pairlist chain (Section 3) |
| [hummingbot/hummingbot](https://github.com/hummingbot/hummingbot) | 21,535 | 2026-12-04 | Apache-2.0 | `screener_volatility.py`: NATR/BB ranking, no volume trigger |
| [jesse-ai/jesse](https://github.com/jesse-ai/jesse) | 8,884 | 2026-12-03 | MIT | No built-in screener found (not verified in code) |
| [Drakkar-Software/OctoBot](https://github.com/Drakkar-Software/OctoBot) | 7,029 | 2026-12-03 | GPL-3.0 | TA evaluators only. Volume appears only as an RSI-dip weight and in a Klinger oscillator evaluator ([momentum.py](https://github.com/Drakkar-Software/OctoBot-Tentacles/blob/master/Evaluator/TA/momentum_evaluator/momentum.py)) |

Dedicated scanners:

| Repo | Stars | Last push | License | Data | Exact rule |
|---|---|---|---|---|---|
| [SamPom100/UnusualVolumeDetector](https://github.com/SamPom100/UnusualVolumeDetector) | 969 | 2026-12-04 | MIT | yfinance daily, **equities** | vol at least 3x prior 20-day median; median $vol at least $5M; price at least $20; last 4 days |
| [zadescoxp/order-flow-screener](https://github.com/zadescoxp/order-flow-screener) | 362 | 2026-12-03 | Apache-2.0 | 10 exchanges via Siebly SDKs | Order-flow terminal (footprint, CVD, OI, funding, liquidation heatmap, block-print alerts). Alert rules not read. Created 2026-10-08, so the star count is young |
| [uzair-inamdar/crypto-whale-watcher](https://github.com/uzair-inamdar/crypto-whale-watcher) | 196 | 2022-12-10 (stale) | GPL-3.0 | Exchange trades | Alerts on big single trades (thresholds not read) |
| [ogu83/binancePump](https://github.com/ogu83/binancePump) | 56 | 2025-05-30 | none | Binance all-ticker websocket | Rank by price change % between updates, plus volume change and tick count; `min_perc=0.05` |
| [stefanoviana/crypto-pump-scanner](https://github.com/stefanoviana/crypto-pump-scanner) | 15 | 2026-04-27 | MIT | Bybit USDT perps, 1m, every 3s | See below |
| [StanlyPost/OI-and-upVolume](https://github.com/StanlyPost/OI-and-upVolume) | 1 | 2025-08-17 | none | Binance spot 1m + `/fapi/v1/openInterest` | Spot: taker-buy share at least 0.60, 1m price change at least +0.4%, vol at least 2.5x 20-minute median. Futures: OI at least +4% between polls, OI at least $100k. Excludes BUSD/FDUSD |
| [mileshkin89/open_interest_screener](https://github.com/mileshkin89/open_interest_screener) | 1 | 2025-08-18 | MIT | Multi-exchange OI, 5m | User-set OI % over a user-set timeframe; signal count in the last 24h |
| [NeonMyceliumR/Crypto-Scanner](https://github.com/NeonMyceliumR/Crypto-Scanner) | 1 | 2026-07-25 | MIT | Binance daily | Yesterday's volume vs 14-day average, % change |
| [NigaByte031/binance-futures-screener](https://github.com/NigaByte031/binance-futures-screener) | 0 | 2026-12-03 | MIT | Binance USDT-M | Ranks all perps by 2h/6h/12h/24h change |
| [H3Cki/PumpDetector](https://github.com/H3Cki/PumpDetector) | 35 | 2021-01-07 (stale) | none | Binance | Market tracker |
| [leo-aa88/crypto_alert_bot](https://github.com/leo-aa88/crypto_alert_bot) | 10 | 2021-07-07 (stale) | GPL-3.0 | Binance, 33 coins | Alarm when volume passes a threshold |
| [rohit366/cryptoPumpDetector](https://github.com/rohit366/cryptoPumpDetector) | 12 | 2018-03-20 (stale) | GPL-2.0 | n/a | Volume greater than market cap in cheap coins |

Source for the table rows: the repos linked in the table.

stefanoviana full rule (code):
- **Universe filter:** 24h quote volume at least $500k; stock tokens blacklisted.
- **Trigger:** vol at least 5x the prior mean AND price at least +3% over 5 minutes.
- **Confirmers:**
  - RSI(14) between 60 and 85
  - 3 consecutive green candles
  - green-volume share at least 0.65
- **Exits:** stop at 1.5x ATR; take profit 40% at +5%, 30% at +10%, then trail 3%, rest at +20%.
- **Cooldown:** 30 minutes per coin.
- **Short side:** short the exhaustion when RSI > 80, volume falls 40% and funding > 0.1%.
- **Advertised extras:** a new-listing sniper and a -$50 daily-loss circuit breaker. No out-of-sample results are published.
- Source: [pump_scanner.py](https://github.com/stefanoviana/crypto-pump-scanner)

Other findings:
- The pump-and-dump research repos are academic, not scanners. Bayi-Hu/Pump-and-Dump-Detection-on-Cryptocurrency (SIGMOD '23, 63 stars, last push 2024-01) predicts the target coin from Telegram pump-channel sequences. — [repo](https://github.com/Bayi-Hu/Pump-and-Dump-Detection-on-Cryptocurrency)
- Several "pump bot" repos (fj317/PumpBot 189 stars, abayomi185/simple-pump-and-dump-bot 77 stars) are for *participating* in organised pump events, not detecting them. Most are stale (2021-2023). — [fj317/PumpBot](https://github.com/fj317/PumpBot); [abayomi185](https://github.com/abayomi185/simple-pump-and-dump-bot)

### Inferences
- No mature, maintained open-source "unusual volume scanner for Binance perps" exists. The desk would be writing its own.
- The best copyable designs are the SamPom100 baseline (median, `shift(1)`, 3x, dollar-volume floor) and the StanlyPost confirmer (taker-buy share at least 0.60 plus coin-OI growth). Port them to 1h/4h closed bars.
- freqtrade's pairlist chain is the best-documented **pre-filter** to run before any trigger.
- Every dedicated scanner works on 1m-5m bars. Their thresholds (5x, +3% in 5 minutes) do not carry over to 1h-1d bars without re-fitting.

### Gaps
- I did not read the alert thresholds in order-flow-screener or crypto-whale-watcher.
- I did not inspect Jesse for a screener module.
- I did not search TradingView open-source RVOL scripts one by one. The TradingView support doc is the authoritative definition used here.

## 3. False positives and filters

### Takeaway
Practitioners filter before they trigger. The common filters are:
- a dollar-volume floor ($500k-$5M a day)
- a listing-age floor (about 10 days)
- dropping pairs with a delisting announced
- a spread cap (0.5%)
- price-step / precision checks
- excluding stablecoins and non-crypto tokens
- an OI floor ($100k-$5M)
- a per-coin cooldown
- a "consecutive bars" or "bar must close" confirmation against single-candle spikes

Wash trading is a real issue on unregulated venues but much less on large regulated ones.

### Cited Findings
- freqtrade's documented full example chain, in order:
  1. VolumePairList (top 20 by quoteVolume)
  2. DelistFilter (`max_days_from_now=0`, removes every pair with a delisting scheduled)
  3. AgeFilter (`min_days_listed=10`)
  4. PrecisionFilter
  5. PriceFilter (`low_price_ratio=0.01`, meaning one price tick may not exceed 1% of price)
  6. SpreadFilter (`max_spread_ratio=0.005`)
  7. RangeStabilityFilter (10 days, `min_rate_of_change=0.01`)
  8. VolatilityFilter (10 days, 0.05-0.50)
  9. ShuffleFilter
  - Source: [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- AgeFilter default is `min_days_listed=10`. DelistFilter supports Binance (spot in live mode only), Bybit futures and Bitget futures. PrecisionFilter is "pointless for futures". — [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- MarketCapPairList uses CoinGecko rank (`max_rank`; above 250 "not recommended") and can work as a blacklist mode or a category filter. — [freqtrade plugins](https://www.freqtrade.io/en/stable/plugins/)
- Liquidity floors seen in code:
  - $500k 24h quote volume — [stefanoviana](https://github.com/stefanoviana/crypto-pump-scanner)
  - $5M 20-day median dollar volume, 10k share minimum, price at least $20 — [SamPom100](https://github.com/SamPom100/UnusualVolumeDetector/blob/master/market_scanner.py)
  - OI at least $100k — [StanlyPost](https://github.com/StanlyPost/OI-and-upVolume)
  - OI at least $5M — [Coinglass](https://www.coinglass.com/pt/open-interest)
- Stablecoin / non-crypto exclusion: StanlyPost hard-codes `EXCLUDE={"BUSDUSDT","FDUSDUSDT"}`; stefanoviana blacklists stock tokens (TSLA, GOOGL...). — [StanlyPost](https://github.com/StanlyPost/OI-and-upVolume); [stefanoviana](https://github.com/stefanoviana/crypto-pump-scanner)
- Guards against single-candle spikes and repeat alerts:
  - 3 consecutive green candles plus an RSI cap at 85 — [stefanoviana](https://github.com/stefanoviana/crypto-pump-scanner)
  - Per-coin cooldowns: 30 minutes (stefanoviana), 10 minutes (StanlyPost), once per direction per 24h (Coinglass) — [Coinglass](https://www.coinglass.com/pt/open-interest)
  - mileshkin89 reports how many times the coin signalled in the past 24h, so repeat signals are visible. — [mileshkin89](https://github.com/mileshkin89/open_interest_screener)
- Wash trading: Cong, Li, Tang and Yang (data from late 2019) estimate wash trading averaged over 70% of reported volume on 26 unregulated exchanges, and found none on 3 regulated ones. Their detection uses Benford's law, round-size trade clustering and power-law tails. — [NBER w30783](https://www.nber.org/system/files/working_papers/w30783/w30783.pdf)
- A later study with direct evidence supports the Benford, clustering, lognormal and structural-break tests, but says power-law tail tests can mislead. — [arXiv 2411.08720](https://arxiv.org/pdf/2411.08720)
- Trade-size tests are of little use on DEXs. — [arXiv 2102.07001](https://arxiv.org/pdf/2102.07001)
- DEX Screener rankings: volume bots raise volume, transactions and makers together, so all three are easy to inflate. — [Blockonomi](https://blockonomi.com/how-to-trend-on-dexscreener-in-2026-how-the-trending-algorithm-actually-works/)
- OI data quality: some of the largest exchanges systematically misquote Bitcoin perp open interest (Giagkiozis & Said, *Ledger*). — [arXiv 2310.14973](https://arxiv.org/pdf/2310.14973v2)

### Inferences
- For a Binance-only desk, a reasonable default pre-filter copied from the above:
  - drop stablecoin bases (USDC, FDUSD, TUSD...) and leveraged tokens (UP/DOWN)
  - drop pairs listed less than 10 days ago and pairs with a delisting scheduled
  - require 24h quote volume above a floor (about $5M for perps is SamPom100's floor applied to crypto; $500k is the pump-scanner floor)
  - require a spread at or below 0.5%
  - for perps, require coin OI at least $5M (Coinglass default)
- Binance Alpha tokens are exactly the low-cap, new-listing population these filters remove. A read-only Alpha watch should be labelled "attention only", not a trade candidate, unless the token also lists on perps.
- Average trade size (`quote_volume / trades`) jumping while the trade count stays flat is the cheap "few whale prints" check. A stable or rising trade count is evidence of broad participation.

### Gaps
- I found no published thresholds for "volume per trade" spikes.
- I found no published study on wash-trading share specifically on Binance USDT-M after 2023.

## 4. How commercial screeners present "trending / attention"

### Takeaway
Commercial tools show a sortable table of short-window % changes. The common columns are price, volume, OI in coins, OI/market cap, volume/OI and funding, with 1h/4h/24h windows. Alerts fire when several thresholds are met together, with a cooldown. "Trending" lists on CoinGecko and DEX Screener measure **attention** (searches, page visits, paid boosts), not trading quality.

### Cited Findings
- **Coinglass OI ranking table columns:**
  1. Coin
  2. Price
  3. Price 24h
  4. OI (USD)
  5. OI (coins) 1h
  6. OI (coins) 24h
  7. OI/market cap
  8. Volume/OI 24h
  9. Funding rate
  10. OI (coins) 7d
  11. 24h signal
  - The accumulation alert defaults are listed in Section 1. — [Coinglass](https://www.coinglass.com/pt/open-interest)
- The Coinglass API offers OI change over 5m, 15m, 30m, 1h, 4h and 24h. The gainers/losers screener pairs Price (1h%) with OI (1h%). — [Coinglass gainers-losers](https://www.coinglass.com/gainers-losers); [Coinglass Coin Markets API (Apify)](https://apify.com/api_merge/coinglass-coin-markets)
- **Velo table:** price, volume delta (24h / 1h / 10m), dollar OI, OI change vs 24h ago, 24h funding (OI-weighted, optionally annualised), last funding, 24h liquidations. It has favourites, watchlists and column filters. — [Velo docs](https://velodata.gitbook.io/velo-data/chart-page/table)
- **TradingView screener:** RVOL (10-bar SMA, current bar excluded, USD-converted) and RVAT (same 5m bar over 10 days). TradingView also publishes a "prices with OI rising" crypto list. — [TradingView support](https://www.tradingview.com/support/solutions/43000635874-how-do-we-calculate-relative-volume-and-relative-volume-at-time/); [TradingView OI rising](https://in.tradingview.com/markets/cryptocurrencies/prices-oi-rising/)
- **CoinGecko trending:**
  - The API ranks coins by search popularity over the last 24h: 15 coins, 7 NFTs (ranked by floor-price change) and 5 categories, cached for 10 minutes. — [CoinGecko API docs](https://docs.coingecko.com/reference/trending-search)
  - The website instead says its list is sorted by searches in the last **3 hours**, which conflicts with the API's 24h. — [CoinGecko trending page](https://www.coingecko.com/en/highlights/trending-crypto)
- **DEX Screener Trending Score** inputs:
  - market activity (volume, liquidity, transactions, unique makers, holders)
  - community engagement (page visitors, emoji reactions)
  - trust (Enhanced Token Info, security audits)
  - The weighting is proprietary.
  - Paid Boosts multiply the score for 12-24h. — [DEX Screener trending](https://docs.dexscreener.com/trending); [Boosting](https://docs.dexscreener.com/boosting)
- **Mileshkin89 alert content** (an open-source example of trader-facing presentation): OI growth, price and volume change in the interval, signal frequency over 24h, and a clickable exchange link and symbol. — [repo](https://github.com/mileshkin89/open_interest_screener)
- **Binance Top Movers:** I could not find Binance's official definitions of the categories (for example "New 24h High", "Rally", "Pullback"). Binance Square posts use the labels without defining them and say rankings shift every few minutes. — [Binance Square post](https://www.binance.com/fr/square/post/291298747764465)

### Inferences
- The desk's web app can copy the Coinglass/Velo layout:
  - one row per candidate
  - columns: RVOL (time-of-day adjusted), price change over the trigger bar, coin-OI change 1h/24h, OI/market cap, volume/OI, funding, taker-buy share, number of signals for that coin in the last 24h
  - a link to the chart
- Sort by a composite or by RVOL.
- CoinGecko and DEX Screener "trending" are attention measures that can be bought or gamed (boosts, volume bots). At most they are a secondary attention flag, never a trigger.

### Gaps
- Binance Top Movers category definitions: not found (needs the in-app tooltips or Help Center, which I could not reach).
- Laevitas screener columns: not researched (no time).
- Binance Square trending ranking logic: not found.

## 5. Practitioner advice on trading volume surges (2024-2026)

### Takeaway
I found no settled consensus, and no Reddit or X threads were retrievable. The written evidence splits:
- Open-source pump bots chase, with tight confirmers and staged exits, but publish no audited results.
- Academic crypto evidence leans against buying abnormal volume where shorting is hard.
- Some backtests fade extreme moves.

The defensible position is to test both chase and fade on the same events, net of costs.

### Cited Findings
- **Chase with confirmers:**
  - Entry needs volume at least 5x AND price at least +3% AND RSI between 60 and 85 (skip already-exhausted moves) AND 3 green candles.
  - Exits are staged (take profit at +5%, +10%, +20%; trailing stop after the second target), with a 30-minute cooldown.
  - The short side fades exhaustion: RSI > 80, volume down 40%, funding > 0.1%.
  - No validated results are published.
  - Source: [stefanoviana](https://github.com/stefanoviana/crypto-pump-scanner)
- **A momentum write-up that went long on volume spikes closing up** (and skipped entries that had already run too far) reports the strategy failed with a 28% win rate. — [greyy substack](https://greyy.substack.com/p/fmqs)
- **Fade:** a 1m BTC-USD jump-mean-reversion backtest shorts after upward z-score jumps and buys after downward ones. The author warns that results depend on the volatility regime. — [DEV Community](https://dev.to/ayratmurtazin/intraday-volatility-jump-mean-reversion-trading-strategy-for-btc-usd-in-python-d1o)
- **A volume-reversal strategy** waits for volume to fade after an abnormal bar, then trades against the prior trend with limits at the high-volume candle's extremes. — [DEV Community / FMZ](https://dev.to/fmzquant/volume-reversal-trend-capture-strategy-5gih)
- **Academic, crypto:** in a Binance study (*Financial Management*, 2025), high abnormal volume (read as disagreement) is followed by **lower** future returns when short-sale constraints bind. The effect disappears once margin trading is enabled for the coin. — [RePEc](https://ideas.repec.org/a/bla/finmgt/v54y2025i3p633-672.html)
- **Academic, equities:** the original high-volume return premium (Gervais, Kaniel, Mingelgrin) is positive in stocks, and larger when the volume shock comes without an abnormal return. — [Wharton WP](https://rodneywhitecenter.wharton.upenn.edu/wp-content/uploads/2014/04/9901.pdf)
- **Short-term reversal** premia in crypto are concentrated in low-volume assets. — [Riksbank WP 413](https://www.riksbank.se/globalassets/media/rapporter/working-papers/2022/no.-413-trading-volume-and-liquidity-provision-in-cryptocurreny-markets.pdf)
- **Anecdote:** Delphi Digital noted that top assets did well over the 30 days after outsized volume spikes. This is a single observation and paywalled. — [Delphi Digital](https://members.delphidigital.io/feed/a-spike-in-outsized-volume)
- **Overfitting warning:** 78 of 100 RSI configurations were "profitable" on 23,610 daily bars from 8 assets. — [CoinPaprika](https://coinpaprika.com/education/backtest-crypto-strategy)
- **OI is not a direction predictor on its own.** — [Atomic Wallet academy](https://academy.atomicwallet.io/articles/open-interest-in-crypto)

### Inferences
- For a 1h-1d, human-approved desk:
  - Treat a volume surge as a **candidate flag**, not an entry.
  - Decide chase vs fade from the joint state: price move direction, coin-OI change, funding and taker share. This is the desk's existing OI-surge family.
  - Test both on the same event set with fees and slippage. Include a time stop (for example, exit if the move has not continued within N bars).
  - The Binance study suggests spot-only small caps without margin are where surges are most likely to fade. Perps with liquid shorting are where the "disagreement" effect should be weaker.
- The 1m pump-bot thresholds (5x, 3% in 5 minutes, RSI 60-85) must be re-fitted for 1h/4h bars. They should not be copied as-is.

### Gaps
- No X/Twitter or Reddit r/algotrading threads were retrieved (X needs login, and the search engine returned no Reddit results). Practitioner views here come from blogs and papers only.
- I found no published out-of-sample test of "wait for pullback/retest after a volume breakout" in crypto.
- I found no Robot Wealth or Quantpedia article specifically on crypto volume surges in the searches run.
