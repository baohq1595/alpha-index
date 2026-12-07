# Data sources for measuring coin "attention": endpoints, fields, limits, costs (as of 2026-12-07)

Method note: doc pages were read on 2026-12-07. Where the Binance doc site renders client-side and could not be read, I probed the live public endpoints from this machine on 2026-12-07 and measured weights from the `x-mbx-used-weight-1m` response header (weight = header delta between consecutive calls). Those findings are labelled "live probe" and cite the endpoint URL itself. The live probe also listed the data.binance.vision S3 bucket and downloaded one metrics file and one klines file to read their headers.

## 1. Binance USDT-M futures (fapi): tickers, klines, /futures/data stats, liquidations

### Takeaway
Klines (quote volume, trade count, taker buy volume) and tickers are the backbone. Bulk history for klines exists on data.binance.vision, so you can backtest them honestly. Every `/futures/data/*` stats endpoint (OI history, long/short ratios, taker ratio, basis) keeps only about 30 days and rejects any older `startTime`. Their deep history comes only from the daily `metrics` archive (section 3), or from your own forward collection. The liquidation stream is throttled to the largest liquidation per symbol per second, so it undercounts.

### Cited Findings
- fapi global IP limit is `REQUEST_WEIGHT` 2400 per minute. Order limits are 1200 per minute and 300 per 10 seconds (from the `rateLimits` array of `/fapi/v1/exchangeInfo`, which listed 961 symbols) — [live probe: fapi exchangeInfo](https://fapi.binance.com/fapi/v1/exchangeInfo)
- Limits are per IP, not per API key. A violation returns 429, and repeat offenders get bans that scale from 2 minutes to 3 days (HTTP 418) — [Binance USDⓈ-M General Info](https://developers.binance.com/docs/derivatives/usds-margined-futures/general-info)
- `GET /fapi/v1/ticker/24hr`. Measured weight: 1 with `symbol`, 40 without (all symbols). Fields: `symbol, priceChange, priceChangePercent, weightedAvgPrice, lastPrice, lastQty, openPrice, highPrice, lowPrice, volume, quoteVolume, openTime, closeTime, firstId, lastId, count` (`count` = number of trades in 24h) — [live probe: fapi ticker/24hr](https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=BTCUSDT)
- `GET /fapi/v1/klines`. Measured weight for `limit=1000` is 5. Each row is `[openTime, open, high, low, close, volume, closeTime, quoteVolume, numberOfTrades, takerBuyBaseVolume, takerBuyQuoteVolume, ignore]` — [live probe: fapi klines](https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=1000). Not verified on the doc page (it did not render): the weight bands for other `limit` values.
- `GET /futures/data/openInterestHist`
  - Params: `symbol`, `period` (5m, 15m, 30m, 1h, 2h, 4h, 6h, 12h plus one hidden value, likely 1d), `limit` (default 30, max 500), `startTime`, `endTime`.
  - Fields: `symbol, sumOpenInterest, sumOpenInterestValue, CMCCirculatingSupply, timestamp`.
  - IP weight 0, with a separate limit of 1000 requests per 5 minutes per IP.
  - "Only the data of the latest 1 month is available." Periods with no trades are left out, not back-filled.
  - Source: [Binance Open Interest Statistics](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Open-Interest-Statistics)
- The retention limit is hard. `startTime` = now − 29 days returns data. `startTime` = now − 31 days returns `{"code":-1130,"msg":"parameter 'startTime' is invalid."}` — [live probe: openInterestHist](https://fapi.binance.com/futures/data/openInterestHist?symbol=BTCUSDT&period=1h&limit=1)
- `GET /futures/data/globalLongShortAccountRatio`
  - Params: same as above (period enum, limit max 500, default 30).
  - Fields: `symbol, longShortRatio, longAccount, shortAccount, timestamp`.
  - Weight 0, 1000 requests per 5 minutes per IP, latest 30 days only.
  - Source: [Binance Long/Short Ratio](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Open-Interest-Statistics)
- `GET /futures/data/topLongShortAccountRatio` and `GET /futures/data/topLongShortPositionRatio` both return `symbol, longAccount, longShortRatio, shortAccount, timestamp`. The `1d` period works, and no `x-mbx-used-weight` header came back, which fits weight 0 under the separate `/futures/data` limiter — [live probe: topLongShortAccountRatio](https://fapi.binance.com/futures/data/topLongShortAccountRatio?symbol=BTCUSDT&period=1d&limit=1), [live probe: topLongShortPositionRatio](https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=1h&limit=1)
- `GET /futures/data/takerlongshortRatio` returns `buySellRatio, buyVol, sellVol, timestamp` — [live probe: takerlongshortRatio](https://fapi.binance.com/futures/data/takerlongshortRatio?symbol=BTCUSDT&period=1h&limit=2)
- `GET /futures/data/basis`
  - Params: `pair`, `contractType` (PERPETUAL / CURRENT_QUARTER / NEXT_QUARTER), `period`, `limit` (max 500, default 30).
  - Fields: `pair, contractType, indexPrice, futuresPrice, basis, basisRate, annualizedBasisRate, timestamp`.
  - Weight 0, latest 30 days only.
  - Source: [Binance Basis](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Open-Interest-Statistics)
- Liquidation streams: `{symbol}@forceOrder` and `!forceOrder@arr`, updated every 1000 ms.
  - Per symbol, only the largest liquidation in each 1000 ms window is pushed as a snapshot. Nothing is sent if there was none.
  - Payload: `e, E, o{s, S, o, f, q, p, ap, X, l, z, T}`. The all-market stream adds `ps` (pair) and `st` (1 = UM, 2 = CM), and pushes a merged UM+CM feed after the CM migration.
  - Nothing is marked deprecated.
  - Source: [Binance All Market Liquidation Order Streams](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/All-Market-Liquidation-Order-Streams)
- Futures `!ticker@arr` is unaffected by the Spot retirement: "futures and delivery streams are unchanged as they still support !ticker@arr" — [ccxt node-binance-api PR (via search)](https://github.gg22.workers.dev/ccxt/node-binance-api/pull/979); Binance has a separate USDⓈ-M [Important WebSocket Change Notice](https://developers.binance.com/docs/derivatives/usds-margined-futures/websocket-market-streams/Important-WebSocket-Change-Notice) page (contents not read).

### Inferences
- Per-coin attention from fapi alone, all point-in-time and backtestable via archives:
  - volume z-score: quoteVolume relative to its own rolling median
  - trade-count z-score (`count` / numberOfTrades)
  - taker-buy share: takerBuyQuote / quoteVolume
  - OI change (from `metrics`)
  - liquidation spikes (forward collection only)
- One `/fapi/v1/ticker/24hr` call without a symbol (weight 40) covers ~960 symbols. Polling it every minute uses 40 of the 2400 per-minute budget. `!ticker@arr` over websocket costs no REST weight at all.
- The `/futures/data` limiter (1000 per 5 min) allows about 3.3 calls per second. Polling 1h stats for ~500 symbols × 4 endpoints = 2000 calls, about 10 minutes of budget per hour. That is fine, but it must be paced.

### Gaps
- Could not render the doc page for the klines weight table, the `!ticker@arr` / `!miniTicker@arr` futures update speeds (from memory these are 1000 ms; unverified), or the futures websocket connection limits. The Important-WebSocket-Change-Notice page was not read.

## 2. Binance spot (api/v3) and Binance Alpha public endpoints

### Takeaway
Spot gives the same kline fields as futures, plus rolling-window tickers. Spot `!ticker@arr` was retired on 2026-03-26. Use `!miniTicker@arr`, `<symbol>@ticker` or `!ticker_<window>@arr` instead. The Binance Alpha public `bapi` endpoints are unauthenticated. The token list is a rich attention snapshot (volume24h, count24h, holders, liquidity, score, hotTag), but it is live-only, so holder growth and Alpha volume history have to be forward-collected (klines are the exception, with `startTime`/`endTime`).

### Cited Findings
- Spot `GET /api/v3/ticker/24hr` weight:

  | Request | Weight |
  |---|---|
  | `symbol` given | 2 |
  | `symbol` omitted | 80 |
  | `symbols` with 1–20 symbols | 2 |
  | `symbols` with 21–100 symbols | 40 |
  | `symbols` with 101+ symbols | 80 |

  Source: [binance-spot-api-docs rest-api.md](https://raw.githubusercontent.com/binance/binance-spot-api-docs/master/rest-api.md)
- Spot `GET /api/v3/ticker` (rolling window) costs weight 4 per requested symbol, whatever the `windowSize`. The cap is 200 once more than 50 `symbols` are requested — [binance-spot-api-docs rest-api.md](https://raw.githubusercontent.com/binance/binance-spot-api-docs/master/rest-api.md)
- Spot klines weight is 2 — [binance-spot-api-docs rest-api.md](https://raw.githubusercontent.com/binance/binance-spot-api-docs/master/rest-api.md)
- Spot `!ticker@arr` timeline:
  - 2025-11-14: deprecated.
  - 2025-12-02: docs removed.
  - 2026-02-24: retirement announced for 2026-03-26.
  - Replacements: `<symbol>@ticker` or `!miniTicker@arr`.
  - Source: [binance-spot-api-docs CHANGELOG.md](https://raw.githubusercontent.com/binance/binance-spot-api-docs/master/CHANGELOG.md)
- `!miniTicker@arr` does not carry priceChange, percentChange, bestBid/Ask or numTrades — [ccxt PR (via search)](https://github.gg22.workers.dev/ccxt/node-binance-api/pull/979)
- Spot also has the all-market rolling-window stream `!ticker_<windowSize>@arr`, which only includes tickers that changed. Websocket connections are limited to 5 incoming messages per second — [binance-spot-api-docs web-socket-streams.md](https://raw.githubusercontent.com/binance/binance-spot-api-docs/master/web-socket-streams.md)
- Binance Alpha base URL is `https://www.binance.com`. Endpoints:
  - `GET /bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list`
  - `GET /bapi/defi/v1/public/alpha-trade/get-exchange-info`
  - `GET /bapi/defi/v1/public/alpha-trade/klines`. Params: `symbol` like `ALPHA_<id>USDT`, `interval` from 1s/15s/1m up to 1M, `limit` (default 500, max 1500), `startTime`, `endTime`. Each row: open time, OHLC, volume, close time, quote volume, trade count, taker buy base, taker buy quote.
  - `GET /bapi/defi/v1/public/alpha-trade/ticker`. Fields: `volume, quoteVolume, count` and others.
  - `GET /bapi/defi/v1/public/alpha-trade/agg-trades` (max 1000).
  - `GET /bapi/defi/v1/public/alpha-trade/fullDepth`.
  - Success is `code: "000000"`. Rate limits are not documented.
  - Source: [Binance Alpha 24hr ticker doc + sidebar](https://developers.binance.com/docs/alpha/market-data/rest-api/24hr-ticker-price-change), [Alpha token list doc](https://developers.binance.com/docs/alpha/market-data/rest-api/token-list)
- The token list returned 688 tokens on 2026-12-07.
  - Field keys: `alphaId, symbol, name, chainId, chainName, contractAddress, price, percentChange24h, priceHigh24h, priceLow24h, volume24h, count24h, marketCap, fdv, liquidity, holders, totalSupply, circulatingSupply, listingTime, listingCex, hotTag, score, mulPoint, onlineTge, onlineAirdrop, offline, offsell, fullyDelisted, cexCoinName, cexStates, bnExclusiveState, stockState, rwaInfo`, among others.
  - `alphaId` comes back as `"ALPHA_1287"`, so the klines symbol is `ALPHA_1287USDT`.
  - Source: [live probe: Alpha token list](https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list)
- The doc example symbol `ALPHA_175USDT` returned `-1121 Invalid symbol` on the ticker, so ids go stale after delisting. Always map ids from the token list — [live probe: Alpha ticker](https://www.binance.com/bapi/defi/v1/public/alpha-trade/ticker?symbol=ALPHA_175USDT)

### Inferences
- Snapshot the Alpha token list every 5–15 minutes into SQLite. That builds your own point-in-time history of `holders` (holder growth), `count24h`, `volume24h`, `liquidity`, `hotTag` and `score`. Nothing public archives these fields.
- `listingCex` and `cexCoinName` let you detect the Alpha → spot/futures listing transition.

### Gaps
- No documented rate limit for `bapi` endpoints. These are web-app endpoints, not a versioned public API, so stability and terms are unclear. No data.binance.vision archive for Alpha was found. The meanings of `score` and `mulPoint` are not documented.

## 3. data.binance.vision bulk archives (futures/um, spot)

### Takeaway
This is the only free source of deep point-in-time history for Binance OI, long/short ratios and taker ratio: the daily `metrics` files at 5-minute resolution, from 2020-09 for BTCUSDT. UM liquidation snapshots are not published (only COIN-M has them), and UM `bookTicker` stopped in March 2024.

### Cited Findings
- `data/futures/um/daily/` contains: `aggTrades, bookDepth, bookTicker, indexPriceKlines, klines, markPriceKlines, metrics, premiumIndexKlines, trades`. There is no `liquidationSnapshot` — [S3 listing um/daily](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/um/daily/)
- `data/futures/um/monthly/` contains: `aggTrades, bookTicker, fundingRate, indexPriceKlines, klines, markPriceKlines, premiumIndexKlines, trades` — [S3 listing um/monthly](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/um/monthly/)
- `data/futures/cm/daily/` does include `liquidationSnapshot` and `metrics`. The BTCUSD_PERP liquidation files seen span 2023-06-25 to at least 2024-10-14 (listing truncated at 1000 keys) — [S3 listing cm/daily](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/futures/cm/daily/)
- Spot daily contains only `aggTrades, klines, trades` — [S3 listing spot/daily](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?delimiter=/&prefix=data/spot/daily/)
- `metrics` file `BTCUSDT-metrics-YYYY-MM-DD.zip`:
  - The first file is 2020-09-01, and 2026-12-01 was downloadable.
  - 288 rows per day (5-minute steps).
  - Header: `create_time, symbol, sum_open_interest, sum_open_interest_value, count_toptrader_long_short_ratio, sum_toptrader_long_short_ratio, count_long_short_ratio, sum_taker_long_short_vol_ratio`.
  - Rows were not in time order in the file (00:00 then 00:45). Sort on load.
  - More than 1000 UM symbols have metrics folders.
  - Source: [S3 listing metrics/BTCUSDT](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?prefix=data/futures/um/daily/metrics/BTCUSDT/), [file](https://data.binance.vision/data/futures/um/daily/metrics/BTCUSDT/BTCUSDT-metrics-2026-12-01.zip)
- UM klines CSV header: `open_time, open, high, low, close, volume, close_time, quote_volume, count, taker_buy_volume, taker_buy_quote_volume, ignore`. BTCUSDT 1h daily files start 2019-12-31 — [file](https://data.binance.vision/data/futures/um/daily/klines/BTCUSDT/1h/BTCUSDT-1h-2026-12-01.zip), [S3 listing](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?prefix=data/futures/um/daily/klines/BTCUSDT/1h/)
- Other start dates:
  - UM `bookTicker` (BTCUSDT): 2023-05-16 to 2024-03-30, then nothing.
  - UM `bookDepth`: starts 2023-01-01.
  - UM monthly `fundingRate`: starts 2020-01.
  - Source: [S3 listing bookTicker](https://s3-ap-northeast-1.amazonaws.com/data.binance.vision?prefix=data/futures/um/daily/bookTicker/BTCUSDT/)
- Every zip has a `.CHECKSUM` sidecar — same S3 listings.

### Inferences
- Column mapping, from matching names to the REST endpoints (not documented by Binance; verify by overlapping 30 days of REST data):

  | metrics column | REST endpoint |
  |---|---|
  | `count_toptrader_long_short_ratio` | topLongShortAccountRatio |
  | `sum_toptrader_long_short_ratio` | topLongShortPositionRatio |
  | `count_long_short_ratio` | globalLongShortAccountRatio |
  | `sum_taker_long_short_vol_ratio` | takerlongshortRatio |

- Symbols renamed with multipliers (for example `1000PEPEUSDT`) live under the multiplier name. `PEPEUSDT` had no metrics folder.
- Liquidation history for UM perps is not freely available from Binance. Use forward collection from `!forceOrder@arr`, or Coinalyze `liquidation-history`.

### Gaps
- No official doc page was read that defines the metrics columns or the publication lag of daily files (observed: the 2026-12-01 file existed on 12-07).

## 4. Social and search attention: Google Trends, CoinGecko, CMC, LunarCrush, Santiment, X, Reddit, Telegram, Binance Square, Kaito

### Takeaway
For a budget desk, the only cheap historical social or attention series are these:
- LunarCrush, from $90 per month, with history since 2020
- Santiment's free tier, but restricted metrics have a 30-day lag and capped history
- Google Trends (the official API is still an application-gated alpha; pytrends is archived and flaky)

CoinGecko `/search/trending` and CMC most-visited/trending are live snapshots, so they need forward collection. X is pay-per-read at $0.005 per post, which is costly at scale.

### Cited Findings
- Google Trends API (alpha) was announced 2025-07-24. Access rolls out to a limited number of developers through applications. It gives a rolling 5-year window and excludes Trending Now — [Google Search Central blog](https://developers.google.com/search/blog/2025/07/trends-api), [signup page](https://developers.google.com/search/apis/trends)
- pytrends status:
  - The GitHub repo was archived 2025-04-17. The last PyPI release is 4.9.2 (April 2023).
  - Its README says "This is not an official or supported API".
  - A 2026 test reports that Explore methods work but the trending-search methods return 404.
  - Sources: [pytrends repo mirror](https://github.com/nikxif/pytrends), [apiserpent 2026 report](https://apiserpent.com/blog/pytrends-dead-google-trends-data-2026). Secondary sources; status of the official alpha in late 2026 unconfirmed.
- CoinGecko plans:
  - Demo (free): 100 calls per minute, 10,000 calls per month, 1 year of daily and hourly coin history, 1 API key.
  - Basic: $35 per month (or $29 per month yearly), 100k credits, 300 per minute, 2 years of history.
  - Analyst: $129, 500k credits, 500 per minute, 13 years (daily from 2013, hourly from 2018).
  - Lite: $499. Pro: $999.
  - Source: [CoinGecko API pricing](https://www.coingecko.com/en/api/pricing)
- CMC plans:

  | Plan | Price/month | Credits/month | Requests/min | History (daily / intraday) |
  |---|---|---|---|---|
  | Basic | free | 15,000 | 50 | 1 year / 1 month |
  | Builder | $29 | 150,000 | 300 | 3 years / 1 month |
  | Startup | $79 | 450,000 | 600 | all time / 1 month |
  | Growth | $299 | 2,000,000 | 750 | all time / 3 months |
  | Professional | $699 | — | — | — |

  The page lists Trending Latest, Gainers & Losers, Most Visited, Community Trending Tokens and Community Trending Topics, but the per-plan availability did not render — [CMC API pricing](https://coinmarketcap.com/api/pricing/)
- CMC `/v1/cryptocurrency/trending/most-visited`: `time_period` is 24h (default), 7d or 30d. It costs 1 credit per 250 results returned — [CMC credit guide](https://coinmarketcap.com/api/resources/what-one-credit-buys-endpoint-by-endpoint), [CMC API reference](https://coinmarketcap.com/api/documentation/pro-api-reference/cryptocurrency)
- LunarCrush plans:
  - Light: $90 per month ($864 per year), 2,000 requests per day, 10 per minute.
  - Medium: $300 per month, 20,000 per day, 100 per minute.
  - Heavy: $900 per month, 100,000 per day, 500 per minute.
  - All 37 endpoints are on every tier, and historical social data since 2020 is in every plan.
  - Metrics named: Galaxy Score, AltRank, social volume, sentiment, social dominance.
  - No free tier. Trials only on Enterprise.
  - Source: [LunarCrush pricing](https://lunarcrush.com/pricing)
- Santiment Free plan:
  - Restricted metrics: 1 year of history and a 30-day realtime lag. Another Academy page says 2 years minus the last 30 days, so the sources conflict.
  - Free-access metrics have full history and realtime data.
  - Free limits: 1,000 calls per month, 100 per minute.
  - Whether `social_volume_total` is free or restricted today was not confirmed.
  - Sources: [Santiment API plans](https://academy.santiment.net/products-and-plans/sanapi-plans), [historical/realtime restrictions](https://academy.santiment.net/sanapi/historical-and-realtime-data-restrictions/), [rate limits](https://academy.santiment.net/sanapi/rate-limits)
- X API is pay-per-use: post reads cost $0.005 each, capped at 3M reads per billing month. Owned reads cost $0.001. Credits are prepaid in the Developer Console. The pay-per-use model replaced the $200 Basic plan — [X API pricing](https://docs.x.com/x-api/getting-started/pricing), [Open Terms Archive memo](https://opentermsarchive.org/en/memos/x-replaces-its-dollar200-entry-level-api-plan-with-a-pay-per-use-model/)

### Inferences
- Cost example: 50 coins × 100 posts per hour × 24 × 30 = 3.6M reads. That is over the 3M cap and about $18k per month, so X is impractical beyond a handful of cashtags.
- CoinGecko `/search/trending` and CMC most-visited reflect the current state only. To use them as signals, snapshot them hourly from now on. A backtest on them is impossible until you have collected months of data.
- LunarCrush Light ($90 per month, 2,000 calls per day) is the cheapest route to a historical social series for backtesting. Check whether its history is point-in-time or revised.

### Gaps
- Not researched within the tool budget: Reddit API terms and pricing, Telegram (no aggregate API; would need your own bot or channel scraping), Binance Square (no public endpoint found), Kaito mindshare API (no public pricing found), the CoinGecko `/search/trending` doc page (endpoint path and Demo-plan availability not verified from docs), and the CoinGlass free "Demo" plan limits.

## 5. Aggregated derivatives data: Coinalyze, CoinGlass, Velo, Laevitas

### Takeaway
Coinalyze is free (40 calls per minute) and covers OI, funding, predicted funding, liquidations, long/short and OHLCV with buy volume across exchanges. But intraday history is capped at 1,500–2,000 points (about 62–83 days at 1h), and only daily bars are kept forever. CoinGlass starts at $29 per month (30 requests per minute, personal use).

### Cited Findings
- Coinalyze basics:
  - Auth: an `api_key` header or query param. Limit: 40 API calls per minute per key. A 429 response includes `Retry-After`.
  - "We keep only between 1500 and 2000 datapoints for intraday timeframe/granularity (1 minute till 12 hours), the old data is deleted each day. For daily timeframe/granularity we do not delete the old data."
  - The API is free. Cite Coinalyze when you use the data publicly.
  - Source: [Coinalyze API doc](https://api.coinalyze.net/v1/doc/)
- Coinalyze endpoints: `/exchanges, /future-markets, /spot-markets, /open-interest, /funding-rate, /predicted-funding-rate, /open-interest-history, /funding-rate-history, /predicted-funding-rate-history, /liquidation-history, /long-short-ratio-history, /ohlcv-history`.
  - Intervals: 1min, 5min, 15min, 30min, 1hour, 2hour, 4hour, 6hour, 12hour, daily.
  - Up to 20 symbols per request, and each symbol costs one call.
  - Response fields:

    | Endpoint | Fields |
    |---|---|
    | open-interest-history | `t, o, h, l, c` |
    | liquidation-history | `t, l, s` (long and short liquidations) |
    | long-short-ratio-history | `t, r, l, s` |
    | ohlcv-history | `t, o, h, l, c, v, bv, tx, btx` (buy volume, trade count, buy trade count) |

  - `convert_to_usd` option.
  - Source: [Coinalyze API doc](https://api.coinalyze.net/v1/doc/)
- CoinGlass plans:

  | Plan | Price/month | Requests/min | Endpoints | Use |
  |---|---|---|---|---|
  | Hobbyist | $29 | 30 | 80+ | personal only |
  | Startup | $79 | 80 | 130+ | personal only |
  | Standard | $299 | 300 | — | commercial |
  | Professional | $699 | 1,200 | — | commercial |

  Updates are ≤1 minute on all tiers — [CoinGlass pricing](https://coinglass.com/pricing), corroborated by [Comparedge (Jul 2026)](https://comparedge.com/tools/coinglass/pricing)

### Inferences
- Coinalyze daily history is effectively unlimited, so you can backtest cross-exchange daily OI and liquidations. For hourly backtests beyond about 2–3 months, you must have been archiving Coinalyze intraday yourself. Start a daily backfill job now, since the old points are deleted daily.
- Coinalyze liquidations are aggregated per bar. That is a better history source for UM liquidations than Binance's own throttled stream, because Binance publishes no UM liquidation archive.

### Gaps
- Velo and Laevitas pricing and limits were not researched (tool budget). CoinGlass per-endpoint history depth was not confirmed.

## 6. On-chain / DEX attention for Alpha tokens: DEX Screener, GeckoTerminal, Birdeye, holders

### Takeaway
DEX Screener and GeckoTerminal are free and keyless but give live snapshots: boosts, trending metas, txns buys/sells and volume windows. DEX Screener has no history endpoint. GeckoTerminal has pool OHLCV. Binance's own Alpha token list is the easiest holder-count source.

### Cited Findings
- DEX Screener endpoints:
  - 60 requests per minute: `/token-profiles/latest/v1, /token-profiles/recent-updates/v1, /community-takeovers/latest/v1, /ads/latest/v1, /metas/trending/v1, /metas/meta/v1/{slug}`.
  - Limit not stated on the page: `/token-boosts/latest/v1, /token-boosts/top/v1, /orders/v1/{chainId}/{tokenAddress}, /latest/dex/pairs/{chainId}/{pairId}, /latest/dex/search, /token-pairs/v1/{chainId}/{tokenAddress}, /tokens/v1/{chainId}/{tokenAddresses}`.
  - Pair fields: `volume`, `txns{buys,sells}`, `priceChange`, `boosts.active`, `pairCreatedAt`. Meta timeframes: m5/h1/h6/h24.
  - No historical or OHLC endpoint.
  - Source: [DEX Screener API reference](https://docs.dexscreener.com/api/reference)
- GeckoTerminal public API: 30 calls per minute, keyless, beta. The limit was raised from 10 to 30 on 2023-04-19. CoinGecko's keyless-API page instead says about 10 per minute, which conflicts. Paid CoinGecko plans get higher limits. The OHLCV path is `/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}` (third-party source) — [GeckoTerminal FAQ](https://apiguide.geckoterminal.com/faq), [changelog](https://apiguide.geckoterminal.com/changelogs), [CoinGecko keyless API](https://docs.coingecko.com/docs/keyless-public-api)
- CoinGecko Demo keeps pool OHLCV history for 6 months — [CoinGecko API pricing](https://www.coingecko.com/en/api/pricing)
- Binance Alpha token list exposes `holders` per token (for example 63,579 for SHARE on 2026-12-07) and `liquidity` — [live probe: Alpha token list](https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list)

### Inferences
- For Alpha tokens (mostly BSC), a cheap stack:
  1. Binance token-list snapshots, for holders, volume and trade count.
  2. GeckoTerminal pool OHLCV, for up to 6 months of backfill on Demo.
  3. DEX Screener boosts and txns, as a forward-only attention or paid-promotion flag. Boosts are paid ads, so treat them as a promotion signal, not organic attention.

### Gaps
- Birdeye pricing page redirected (`data.birdeye.so/docs/guides/payment/pricing`) and was not read. Holder-history sources (Moralis, BscScan/Etherscan v2 token holder endpoints, Dune) were not researched. The GeckoTerminal trending_pools endpoint path and fields were not verified from official docs.
