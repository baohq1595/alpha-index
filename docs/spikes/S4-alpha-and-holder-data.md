# S4: Binance Alpha data, graduations, holder and liquidity sources

Research done on 6 Dec 2026. Blocks WP-35 (Alpha watch) and WP-37 (holder and liquidity checks). Alerts only: nothing here places an order.

All access dates below are 6 Dec 2026. "Observed" means I saw it in a public response I fetched that day; the trimmed responses are in `docs/spikes/s4-samples/`, each with a `.txt` sidecar that gives the URL and time. "(guess)" marks anything I could not confirm.

## Short answer

- **Alpha data is now officially documented.** Binance published the Alpha market-data endpoints on developers.binance.com and in its official SDKs (Postman changelog 37.0.0, 20 Jan 2026). The paths are the same `/bapi/defi/...` paths people scraped before. They are public, need no key and take no account.
- **Graduation to spot:** the token list field `cexStates` going `0 → 1` was right for every token I checked (87 of 87 were on spot). But it misses at least 4 tokens that are on spot with the Alpha flags switched off (TOWNS, RESOLV, FOGO, U; G is unclear). So use it together with a spot `exchangeInfo` diff.
- **Graduation to USDT-M perps:** no token-list field changes. `listingCex` stayed `false` for 156 tokens whose symbol has a USDT-M perp. Diff `fapi/v1/exchangeInfo` and match by symbol, then check the date.
- **Earliest signal:** Binance announcements (catalog 48). For CT, the perp was announced 75 minutes before trading opened. Polling the public list is fine for alerts. The official push stream needs an API key.
- **DexScreener** is easy to use (300 req/min, no key), but it can miss the main pool of Binance-Wallet tokens. For SHARE it showed $2.20 of liquidity, while Binance showed $3.25M and GoPlus $1.12M.
- **Holders:** GoPlus `token_security` works with no key (BSC, Base, Ethereum, Solana, Sui) and returns the top 10 holders with `is_contract`, `is_locked` and `tag`. GMGN now has an official OpenAPI with `stat.top_10_holder_rate`, but it needs a key from gmgn.ai/ai, and the free plan is small (5/5 leaky bucket).
- **Recommendation:** use GoPlus as the primary source for top-10 share, with GMGN as the fallback. For liquidity, use the Binance token list `liquidity` first, with DexScreener `token-pairs` (largest pool) as the cross-check.

---

## A. Binance Alpha: token list, klines, ticker

### Status: official, public, no key

- Binance documents six Alpha market-data endpoints under "Alpha Trading". Base URL `https://www.binance.com`. No API key, no signature and no headers in the docs or curl examples. Rate limits are not stated. Source: https://developers.binance.com/en/docs/catalog/advanced-trading-alpha-trading/api/rest-api/market-data (accessed 6 Dec 2026).
- Added to Binance's own Postman collection in version 37.0.0, dated 2026-01-20 ("Add `Alpha` Endpoints"). Source: https://github.com/binance/binance-api-postman/blob/master/CHANGELOG.md (accessed 6 Dec 2026).
- Official SDK: `binance-sdk-alpha` (Python). Its first release was 1.0.0 on 2026-01-23, and the latest is 5.0.0 on 2026-12-04 (commit `1f74932`). The REST client has only one API group, `market_data_api.py`, so there are no Alpha order or account calls in the official SDK. Source: https://github.com/binance/binance-connector-python/tree/master/clients/alpha (CHANGELOG.md and `rest_api/api/market_data_api.py`, accessed 6 Dec 2026). The same client exists for JS, Java, Go, Rust, PHP and .NET.
- SDK base-URL constants: `ALPHA_REST_API_PROD_URL = "https://www.binance.com"` and `ALPHA_WS_STREAMS_PROD_URL = "wss://nbstream.binance.com/w3w/wsa"`. Source: https://github.com/binance/binance-connector-python/blob/master/common/src/binance_common/constants.py (accessed 6 Dec 2026). There are WebSocket streams too: kline, ticker, all-tokens 24h ticker, depth and agg trades (same SDK, `websocket_streams/streams/default_api.py`). We do not need them for alerts.

### Endpoints (all `GET`, from the official docs page above)

| Path | Params | Notes |
|---|---|---|
| `/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list` | none | Every Alpha token. Observed: 688 rows, 863 KB, `cache-control: max-age=60`, served through CloudFront |
| `/bapi/defi/v1/public/alpha-trade/get-exchange-info` | none | `symbols[]`: `symbol` (`ALPHA_105USDT`), `status`, `baseAsset` (`ALPHA_105`), `quoteAsset`, precisions, `filters`, `orderTypes` |
| `/bapi/defi/v1/public/alpha-trade/klines` | `symbol` (req), `interval` (req), `limit` (max 1500, default 500), `startTime`, `endTime` (ms) | Intervals: `1s 15s 1m 3m 5m 15m 30m 1h 2h 4h 6h 8h 12h 1d 3d 1w 1M` (SDK `KlinesIntervalEnum`) |
| `/bapi/defi/v1/public/alpha-trade/ticker` | `symbol` (req) | 24h rolling stats |
| `/bapi/defi/v1/public/alpha-trade/agg-trades` | `symbol` (req), `fromId`, `startTime`, `endTime`, `limit` (max 1000) | |
| `/bapi/defi/v1/public/alpha-trade/fullDepth` | `symbol` (req), `limit` (5, 10, 20, 50, 100, 500, 1000) | |

- **Symbol format:** `{alphaId}{quote}`, for example `ALPHA_1287USDT`. You take `alphaId` from the token list. Source: SDK docstrings ("use token ID from Token List") in `market_data_api.py` above. Observed working on 6 Dec 2026.
- **Envelope:** every response is `{"code":"000000","message":null,"messageDetail":null,"data":...,"success":true}`. Success means `code == "000000"`. Observed, and stated in the SDK model `token_list_response.py`.

### Token list fields

Field names are from the SDK model `token_list_response_data_inner.py` (5.0.0) and from the live response. The docs give a description for only a few fields. Meanings marked (guess) are my reading of the live data.

- Identity: `alphaId` ("ALPHA token ID, e.g. ALPHA_175"), `tokenId` (32-hex, "Unique token identifier"), `symbol`, `name`, `chainId`, `chainName`, `contractAddress`, `decimals`, `iconUrl`, `chainIconUrl`.
- Market: `price`, `percentChange24h`, `volume24h`, `marketCap`, `fdv`, `liquidity`, `totalSupply`, `circulatingSupply`, `holders`, `priceHigh24h`, `priceLow24h`, `count24h`. All are decimal **strings** with up to 36 decimal places.
- State flags (booleans unless noted): `listingCex`, `cexCoinName` (string), `offline`, `offsell`, `cexOffDisplay`, `canTransfer`, `hotTag`, `onlineTge`, `onlineAirdrop`, `stockState`, `bnExclusiveState`, `score` (int), `mulPoint` (int), `listingTime` (ms), `tradeDecimal`, `denomination`.
- **Fields in the live response that are not in the SDK model:** `cexStates` (int 0/1), `fullyDelisted` (bool) and `rwaInfo` (object or null). Observed 6 Dec 2026. Parse the list leniently.
- `chainId` values observed: `56` BSC (503 tokens), `CT_501` Solana (70), `8453` Base (46), `1` Ethereum (39), `CT_784` Sui (13), `4663` Robinhood (5), `42161` Arbitrum (4), `146` Sonic (4), `CT_195` TRON (3), `59144` Linea (1). Non-EVM chains use `CT_` ids, so we need our own map to DexScreener and GoPlus chain ids.
- What the flags seem to mean, from the counts in the 6 Dec 2026 response (script and output: `s4-samples/s4_alpha_graduation_crossmatch.*`):
  - `cexStates = 1` (87 tokens): listed on Binance spot. All 87 have a spot symbol, and all 87 also have `offline = offsell = fullyDelisted = cexOffDisplay = true`, so Alpha trading is closed after graduation. Observed.
  - `listingCex = true` (121): a superset of `cexStates = 1`. Of the 34 rows with `listingCex = true` and `cexStates = 0`, 19 have only a perp, 13 have neither, and 2 have spot. These include tokenised stocks (`TSLAon`, `CRCLon`) and old tokens such as MYX, MOODENG and FARTCOIN. Meaning unclear (guess: "has some Binance exchange market, or had one once").
  - `stockState = true` (80) always comes with a non-null `rwaInfo` (80): tokenised stocks with market hours (`marketStatus`, `nextOpenTime`). Observed. Filter them out of a memecoin watch.
  - `offline = true` (310), `fullyDelisted = true` (119): removed from Alpha. Removed tokens stay in the list, so you cannot detect delisting by a row going missing.
  - `score`: only the values 0, 1, 10, 11, 60, 61, 101, 110 and 111 occur. It looks like digit flags, not a quality score (guess). Do not use it as a ranking.
  - `mulPoint`: 1, 2 or 4 (guess: the Alpha Points volume multiplier).
  - `onlineTge` / `onlineAirdrop`: true for 71 and 325 tokens (guess: had a Binance Wallet TGE or airdrop event).
  - `listingTime`: ms timestamp, read as the Alpha listing time. Some rows look re-stamped. LAB shows an Alpha `listingTime` of 2026-03-10, but its perp has been live since 2025-10-17 (guess: reset on a contract migration or relisting).
- `holders` is null for 101 rows and `liquidity` is null for 81 rows (for example, every Sui token has null `holders`). Observed.

### Ticker and klines (observed 6 Dec 2026, `ALPHA_1287USDT`)

- Ticker `data`: `symbol, priceChange, priceChangePercent, weightedAvgPrice, lastPrice, lastQty, openPrice, highPrice, lowPrice, volume, quoteVolume, openTime, closeTime, firstId, lastId, count`. Numbers are strings; times and ids are ints. Sample: `s4-samples/binance_alpha_ticker_ALPHA_1287USDT.json`.
- Klines `data`: an array of 12-element arrays in spot-kline order (open time, O, H, L, C, volume, close time, quote volume, trades, taker buy base, taker buy quote, ignore). **Every element is a string, including the timestamps.** The SDK types it as `str | int`. Sample: `s4-samples/binance_alpha_klines_ALPHA_1287USDT_1h.json`.

### Community code I checked (for paths and quirks, not for semantics)

- `wolfyxbt/JJBoard` `api/alpha.js`, last commit 2026-07-21. It proxies the token list server-side because the browser hits CORS limits, and it says public CORS proxies "are now blocked by Binance's WAF". It sends a browser User-Agent and falls back to `https://www.binance.info`. https://github.com/wolfyxbt/JJBoard/blob/main/api/alpha.js
- `jacke-pp/open-yoki` `app/server/market.mjs`, last commit 2026-10-28. It skips rows with `offline || fullyDelisted || offsell` and polls Alpha every 120 s. Its comment says `api.binance.com` and `fapi.binance.com` answer 451 from US servers while `www.binance.com` answers. https://github.com/jacke-pp/open-yoki/blob/main/app/server/market.mjs
- `CheshireMew/OpenTrading` `app/infra/market_data/onchain.py`, last commit 2026-11-27. It uses the token list and `get-exchange-info` with a 600 s cache, plus klines and ticker. https://github.com/CheshireMew/OpenTrading/blob/main/app/infra/market_data/onchain.py
- `LoveBloodAndDiamonds/pycryptoapi` `binance_alpha/client.py`, last commit 2026-07-25. It handles HTTP 429 explicitly. https://github.com/LoveBloodAndDiamonds/pycryptoapi
- `Sliipyy/bn-alpha` `script.py`, last commit 2025-10-09. It detects new Alpha listings by diffing the token list keyed on `symbol` (which breaks on duplicate symbols; see Traps). https://github.com/Sliipyy/bn-alpha

---

## B. Graduation: Alpha token gets a spot or USDT-M listing

### What each signal gives

| Signal | Spot | USDT-M perp | How early | Reliability (6 Dec 2026 data) |
|---|---|---|---|---|
| Announcement, catalog 48 ("New Cryptocurrency Listing") | yes | yes | Earliest. CT perp: published 06:30 UTC, trading 07:45 UTC (75 min) | Titles need parsing. List view has `publishDate = null`, so fetch detail per new item |
| Token list `cexStates 0→1` (and `cexCoinName` set) | yes | **no** | Unknown. Not measured (guess: at or after spot open) | 87/87 correct, but misses at least 4 spot listings |
| Token list `listingCex` | partly | no | Unknown | Noisy (34 rows true without `cexStates`) |
| Spot `exchangeInfo` new base asset | yes | no | At or slightly before open (guess) | Symbol match only: collisions (MEME, AI, FUN, BTG, BOT, FUEL) |
| `fapi/v1/exchangeInfo` new `PERPETUAL` + `onboardDate` | no | yes | `onboardDate` = open time | Symbol match only; 1000-prefix and CJK symbols occur |

Sources:

- Announcement list: `GET https://www.binance.com/bapi/composite/v1/public/cms/article/catalog/list/query?catalogId=48&pageNo=1&pageSize=50`. Observed fields per article: `id, code, title, ...`, with `publishDate`, `catalogId` and `body` null in the list view; `data.total = 2312`. Sample: `s4-samples/binance_cms_catalog48_page1_trimmed.json`. Older code shows the same path and catalogId (`chainmyway/cex-monitor` `src/binance.rs`, last commit 2025-08-05, polls `catalogId=48&pageSize=1`: https://github.com/chainmyway/cex-monitor/blob/main/src/binance.rs).
- Announcement detail: `GET https://www.binance.com/bapi/composite/v1/public/cms/article/detail/query?articleCode={code}`. Observed: `publishDate` (ms), `firstCatalogId: 48`, `firstCatalogName: "New Cryptocurrency Listing"`, `title`, `contentJson` (a rich-text tree containing the "Launch Time ... (UTC)" table). Sample: `s4-samples/binance_cms_article_detail_CTUSDT.json`.
- Official push channel: the WebSocket `com_announcement_en` at `wss://api.binance.com/sapi/wss`. Messages carry `catalogId, catalogName, publishDate, title, body, disclaimer`. **It is signed, so it needs a Binance API key and secret.** A read-only key with no trading permission would do (guess: not tested). Sources: https://github.com/binance/binance-connector-python/tree/master/clients/cms (README and `websocket_streams/models/com_announcement_en_response.py`), docs https://developers.binance.com/en/docs/products/announcements/announcement (accessed 6 Dec 2026). This is spike S5's question too.
- Spot open time: the first 1m kline from `GET https://data-api.binance.vision/api/v3/klines?symbol={SYM}USDT&interval=1m&startTime=0&limit=1`. Observed.
- Perp open time: `onboardDate` in `GET https://fapi.binance.com/fapi/v1/exchangeInfo`. Observed. Statuses seen: `TRADING` 822, `SETTLING` 138, `PENDING_TRADING` 1. The one `PENDING_TRADING` (GAIBUSDT) had an `onboardDate` a year old, so do not read `PENDING_TRADING` as "about to list" without checking the date.
- Removal from Alpha on graduation: every `cexStates = 1` row has `offline`, `offsell` and `fullyDelisted` set (observed). A press report on Espresso (ESP) said Alpha balances move to Spot accounts within 24 h of spot opening. I found it only through a web search, and the page (mexc.com/news/697198) now returns 410, so treat it as unverified.

### Past examples (Alpha listing, then perp, then spot)

From the 6 Dec 2026 token list, fapi `exchangeInfo` and the first spot kline. Evidence: `s4-samples/binance_spot_first_kline_graduates.json`.

| Token | Chain | Alpha `listingTime` (UTC) | USDT-M perp open | Spot open | Alpha → spot |
|---|---|---|---|---|---|
| NIGHT (ALPHA_489) | BSC | 2025-12-09 09:30 | 2025-12-10 11:00 | 2026-03-11 15:30 | 92 days |
| ZKP (ALPHA_504) | BSC | 2025-12-19 11:00 | 2025-12-21 10:00 | 2026-01-07 14:00 | 19 days |
| GENIUS (ALPHA_887) | BSC | 2026-04-13 15:30 | 2026-04-16 03:30 | 2026-05-22 12:00 | 39 days |
| CFG (ALPHA_817) | Ethereum | 2026-03-16 10:48 | 2026-03-16 13:00 | 2026-03-16 13:00 | same day |
| RE (ALPHA_992) | Ethereum | 2026-06-18 12:00 | 2026-06-18 14:00 | 2026-06-18 14:00 | same day |
| CT (ALPHA_1228), perp only | BSC | 2026-09-30 08:00 | 2026-10-01 07:45 (announced 06:30) | not on spot | — |

- The usual path is Alpha first, then a USDT-M perp within 0–3 days, then spot weeks later or never. 156 live Alpha tokens have a perp but no spot.
- Some perps open **before** the Alpha listing: pre-market perps. Examples: ZAMA perp 2026-01-09 vs Alpha 2026-02-02; OPN, ROBO and KAT are the same. A perp listing date before the Alpha date is normal, not a data error.
- NIGHT's spot listing came through a HODLer Airdrops announcement on 11 Mar 2026. That is from secondary press found by web search; I did not pin the official article or its publish time.

### Which to trust

- For spot: alert on the announcement (earliest), confirm with spot `exchangeInfo` plus the first kline, and record `cexStates` as a third witness. Do not rely on `cexStates` alone: it misses at least 4 of about 91 spot-listed Alpha tokens. TOWNS, RESOLV and FOGO are on spot with `offline`/`offsell`/`fullyDelisted` = true but `cexStates = 0`; U is on spot with `offline = true`. G is unclear: the Solana token may not be the spot G. MIRA is a collision: the Alpha MIRA is a Solana token from Dec 2024, while MIRAUSDT perps date from Sep 2025.
- For perps: announcement first, `fapi exchangeInfo` diff as confirmation. The token list has no perp signal.
- None of the Binance spot or futures responses carry a contract address. Matching is by symbol, so confirm with `cexCoinName` where it is set, and drop any match whose spot or perp start date is long before the token's Alpha `listingTime` (an old, unrelated coin with the same ticker, such as MEME on Robinhood vs MEMEUSDT from 2023). Exception: pre-market perps.

---

## C. DexScreener public API

Source for everything in this section unless noted: the reference https://docs.dexscreener.com/api/reference and its embedded OpenAPI file (`openapi-spec.yml`, linked from https://docs.dexscreener.com/api/reference.md), accessed 6 Dec 2026.

- Base URL `https://api.dexscreener.com`. No API key in the spec.
- **300 requests/min**: `GET /latest/dex/pairs/{chainId}/{pairId}`, `GET /tokens/v1/{chainId}/{tokenAddresses}` ("One or multiple, comma-separated token addresses (up to 30 addresses)"), `GET /token-pairs/v1/{chainId}/{tokenAddress}`, `GET /latest/dex/search?q=`.
- **60 requests/min**: `/token-profiles/latest/v1`, `/token-profiles/recent-updates/v1`, `/community-takeovers/latest/v1`, `/ads/latest/v1`, `/token-boosts/latest/v1`, `/token-boosts/top/v1`, `/orders/v1/{chainId}/{tokenAddress}`, `/metas/trending/v1`, `/metas/meta/v1/{slug}`.
- Response shapes: `tokens/v1` and `token-pairs/v1` return a **bare array** of `Pair`. `latest/dex/pairs` and `latest/dex/search` return `{schemaVersion, pairs[]}`.
- `Pair` fields: `chainId, dexId, url, pairAddress, labels[]`, `baseToken{address,name,symbol}`, `quoteToken{...}`, `priceNative` (string), `priceUsd` (string, nullable), `txns{m5,h1,h6,h24:{buys,sells}}`, `volume{m5,h1,h6,h24}`, `priceChange{...}` (nullable), `liquidity{usd (nullable), base, quote}` (nullable), `fdv` (nullable), `marketCap` (nullable), `pairCreatedAt` (ms, nullable), `info{imageUrl,websites[],socials[]}`, `boosts{active}`.
- WebSockets exist at `wss://api.dexscreener.com`, but only for profiles, boosts, takeovers and ads, not prices. Source: https://docs.dexscreener.com/api/websockets.md.
- Terms (last updated 18 Aug 2023): a revocable licence; commercial use is allowed; you may not build a competing product or resell the data; free and paid tiers are mentioned. Source: https://docs.dexscreener.com/api/api-terms-and-conditions.md.
- Chain ids observed in responses: `bsc`, `solana`, `base`. `ethereum`, `arbitrum`, `sui`, `tron`, `sonic` and `linea` are (guess, not verified). Check each one once when recording fixtures.
- Observed behaviour (samples in `s4-samples/dexscreener_*`):
  - `cache-control: public, max-age=30` through Cloudflare, so polling one token faster than every 30 s gains nothing.
  - `tokens/v1` returned **one pair per token**, not the deepest one. For SHARE (BSC) it returned a Uniswap v4 pool with `liquidity.usd = 2.2` and `volume: {}`.
  - `token-pairs/v1` for SHARE returned only 2 pools, and neither was the Pancake Infinity CL pool GoPlus reports ($1.12M). One pool had `liquidity: null` and SHARE as the quote token.
  - For YZY (Solana), `token-pairs/v1` returned 7 pools; one Meteora DLMM pool holds about $38M and the rest are dust.

---

## D. Holder concentration and liquidity sources

### GMGN

- **There is now an official API.** The host is `https://openapi.gmgn.ai`, from `GMGNAI/gmgn-skills` (MIT, created 2026-03-12, last push 2026-12-02), `src/config.ts` (`DEFAULT_HOST`). https://github.com/GMGNAI/gmgn-skills
- Auth: the header `X-APIKEY` plus the query params `timestamp` (unix seconds, ±5 s) and `client_id` (UUID, a replay within 7 s is rejected). Swap and order routes also need `X-Signature` from a private key. Read routes do not. Source: `src/client/OpenApiClient.ts` and `src/client/signer.ts` in that repo. To get a key, you paste an Ed25519 public key at https://gmgn.ai/ai (repo `Readme.md`). For us: never set `GMGN_PRIVATE_KEY`. Without it the client cannot sign trades.
- Read endpoints: `GET /v1/token/info` (weight 1), `/v1/token/security` (1), `/v1/token/pool_info` (1), `/v1/market/token_top_holders` (5, up to 100 holders). Query params are `chain` and `address`. Chains: `sol, bsc, base, eth, arbitrum, hyperevm, robinhood, ...`. Source: `skills/gmgn-token/SKILL.md` (last commit 2026-11-13) and `docs/cli-usage.md`.
- `token/info` → `stat.top_10_holder_rate` (0–1), `stat.dev_team_hold_rate`, `stat.creator_hold_rate`, `stat.fresh_wallet_rate`, and more. One call at weight 1 gives the top-10 share directly. Source: `skills/gmgn-token/SKILL.md`.
- Rate limits: a leaky bucket per plan, Free `5/5`, Plus `20/20`, Pro `50/50` (rate/capacity). A 429 carries `X-RateLimit-Reset` and bodies such as `RATE_LIMIT_BANNED` with `reset_at`. Retrying during a ban extends it, up to 5 minutes. Source: same SKILL.md. The bucket's time unit is not stated (guess: per second).
- IPv4 only: the skill says to check for IPv6 if you get 401/403 with good credentials. Source: same SKILL.md.
- Scraping the gmgn.ai web endpoints: the repo itself pitches the API as the way to avoid "getting blocked by Cloudflare" (`Readme.md`). Do not scrape the web endpoints.
- Terms of use for the API: not found (gap).

### Free alternatives

| Source | Auth | Free limits | Top-holder fields | Chains for us | Source |
|---|---|---|---|---|---|
| **GoPlus** `GET https://api.gopluslabs.io/api/v1/token_security/{chain_id}?contract_addresses=` | Optional `Authorization: Bearer` (the docs say without a token you get only the first address's result) | Free plan: 150K CU/month, 30k CU/day, 150 CU/min. CU per call not published | `holders[]` = top 10 with `address, balance, percent` (0–1 string), `is_contract`, `is_locked`, `tag`; `holder_count`; `lp_holders[]`, `lp_holder_count`, `lp_total_supply`; `dex[]` with `liquidity` (USD), `name`, `pair`; `is_honeypot`, `buy_tax`, `sell_tax`, `owner_change_balance`, `is_mintable`, `is_proxy`, `is_open_source`, `creator_percent`, `owner_percent` | EVM ids include `1, 56, 8453, 42161, 59144, 146, tron`. Solana: `/api/v1/solana/token_security?contract_addresses=`. Sui: `/api/v1/sui/token_security`. No Robinhood (4663) | https://docs.gopluslabs.io/reference/tokensecurityusingget_1.md, https://docs.gopluslabs.io/reference/solanatokensecurityusingget.md, https://docs.gopluslabs.io/reference/suitokensecurityusingget.md, pricing https://gopluslabs.io/en/security-api |
| **GMGN** OpenAPI | Key (free sign-up) | Free 5/5 bucket; `token/info` weight 1 | `stat.top_10_holder_rate`; top holders up to 100 (weight 5) | sol, bsc, base, eth, arbitrum, robinhood | above |
| Solana RPC `getTokenLargestAccounts` | none on your own RPC | **Turned off on the public mainnet endpoint**: "answer every request with HTTP 429 ... which waiting does not clear" | top 20 **token accounts** (not owners) | Solana only | https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/rpc/http/gettokenlargestaccounts.mdx (commit 2026-11-24) |
| Etherscan V2 `module=token&action=topholders` | key | PRO endpoint ("Standard Plan and above"), 2 calls/s; and **BSC (56) and Base (8453) are paid tier only** on V2 | `TokenHolderAddress, TokenHolderQuantity, TokenHolderAddressType` (C/A) | EVM | https://docs.etherscan.io/api-reference/endpoint/toptokenholders, https://docs.etherscan.io/supported-chains.md |
| Birdeye `GET /defi/v3/token/holder` | key | Standard (free): 30,000 CU, 1 rps; the holder endpoint is listed as available on Standard | holder list | Solana-first | https://data.birdeye.so/docs/guides/data-accessibility-by-packages.md, https://data.birdeye.so/docs/guides/payment/pricing.md |
| Moralis `/erc20/{address}/owners`, holder stats | key | "There is no self-serve free plan; request a free trial" | top holders with labels; holder supply stats | EVM, Solana | https://docs.moralis.com/get-started/pricing.md, https://docs.moralis.com/_llms/data-api.txt |
| CoinGecko `/onchain/networks/{network}/tokens/{address}/top_holders` | Pro key | Analyst plan and above only; Beta | up to 50 (40 on Solana) | many | https://docs.coingecko.com/reference/top-token-holders-token-address.md |
| Binance token list | none | n/a | only `holders` (count), no shares | Alpha tokens | section A |

Observed GoPlus behaviour (samples `s4-samples/goplus_*`):

- No `Authorization` header and one address per call: it worked for BSC and Solana.
- **The Solana schema is different from EVM.** Holders use `account` and `token_account`, there is no `is_contract`, and `mintable` and `freezable` are objects `{authority[], status}`.
- SHARE (BSC): the raw top-10 sum is 93.5%. Holder #1 is 75.5%, a contract with an empty `tag` and `is_locked: 0` (guess: a vesting or custody contract). So the raw top-10 share would flag nearly every new Alpha token.
- SHARE `dex[]`: GoPlus found the Pancake Infinity CL pool with $1.12M that DexScreener did not show.

### Recommendation for D

- **Top-10 holder share: GoPlus primary, GMGN fallback.**
  - GoPlus needs no key, covers BSC, Base, Ethereum, Solana and Sui, and gives per-holder `is_contract`, `is_locked` and `tag`, so we can compute an adjusted share without burn, LP, locked and known-contract addresses.
  - GMGN's `top_10_holder_rate` is one number with no breakdown in `token/info`. It is a good cross-check and covers Robinhood chain, which GoPlus does not.
- **Liquidity USD: Binance token list `liquidity` primary, DexScreener `token-pairs/v1` (sum or max of `liquidity.usd`) fallback.**
  - The Binance value is what Binance itself shows for Alpha tokens.
  - DexScreener covers tokens not on Alpha, but it can miss Binance-Wallet pools.
  - GoPlus `dex[].liquidity` is a third witness on EVM chains.
  - When the sources disagree by more than 10x, show both and say which is which. Do not pick one silently.

---

## E. Thresholds practitioners use (sourced only)

- **GMGN** (official workflow docs in `GMGNAI/gmgn-skills`, last commit 2026-03-28):
  - `top_10_holder_rate`: < 20% healthy, 20–50% caution, > 50% "extreme concentration, whale exit risk". `docs/workflow-risk-warning.md`
  - Due diligence: `< 0.20` good, `0.20–0.40` caution, `> 0.50` whale risk. `docs/workflow-token-due-diligence.md`
  - Early screening: red flag at `> 0.6`. `docs/workflow-early-project-screening.md`
  - Liquidity: "< $10k = extreme exit slippage risk". A liquidity drop of more than 30% in a short period is a warning. The top 1–3 wallets holding more than 20% combined is a concentration warning. `docs/workflow-risk-warning.md`
  - Links: https://github.com/GMGNAI/gmgn-skills/tree/main/docs
- **Solana Tracker** risk score:
  - Top 10 holders "own more than 15% of the total supply" is Danger.
  - A single holder above 10% is Danger, with weights rising up to > 90%.
  - "Low" and "Very Low" liquidity flags exist, but the dollar cutoffs are not published.
  - Source: https://docs.solanatracker.io/data-api/risk.md
- Not found: GoPlus, DexScreener and Binance publish no top-10 or liquidity thresholds. Token Sniffer and RugCheck cutoffs show up only in third-party write-ups, so I left them out.
- My take (guess, not sourced): these thresholds were built for pump.fun-style memes. Alpha tokens often have 70–90% in vesting or custody contracts, so apply them to the adjusted share (contracts, LP, burn and locked removed), not the raw sum.

---

## Recommendation

**Build against:**

1. `binance-alpha` VenueData (read only), using the six official paths above. Poll the token list every 60 s; it is CDN-cached for 60 s, so faster polling gains nothing. Fetch klines and ticker on demand per `ALPHA_{n}USDT`. Key the list by `alphaId` (or `chainId + contractAddress`), never by `symbol`.
2. Graduation detector: three independent watchers, each writing a timestamped event, and one alert per (token, venue).
   - (a) Announcements: poll catalog 48 every 60 s (guess at a polite interval), and fetch the detail of each new `code` for `publishDate` and the launch time. Upgrade to `com_announcement_en` if S5 approves using a read-only key.
   - (b) Spot and USDT-M `exchangeInfo` diffs every 5 min, with the first spot kline as the confirmed open time.
   - (c) Token list `cexStates`, `listingCex` and `cexCoinName` transitions.
   - Match by `cexCoinName` or symbol, with the date check from section B.
3. ContextSource `goplus`: top 10 holders, contract and lock flags, `dex[]` liquidity, honeypot and tax flags. One address per call, cached for 1 h per token.
4. ContextSource `dexscreener`: `token-pairs/v1/{chain}/{address}` for liquidity, volume and `pairCreatedAt`; `tokens/v1` only for batches of up to 30 addresses.
5. ContextSource `gmgn` (optional, needs a key): `GET /v1/token/info` for `stat.top_10_holder_rate`. Fallback only, to stay inside 5/5.

**Record as fixtures** (S4 asks for a week of recordings):

- The full token list every 15 min for 7 days, gzip-compressed (about 860 KB raw each). This catches flag transitions with real timestamps.
- Every new catalog-48 article plus its detail.
- Spot and fapi `exchangeInfo` once a day, plus a diff on change.
- At least one fixture per edge case:
  - a graduation, with the token list before and after
  - a perp-only graduation
  - a day-one spot listing that `cexStates` misses
  - a duplicate symbol
  - a tokenised stock (`stockState`)
  - a Sui token with null `holders`
  - DexScreener with `liquidity: null` and `volume: {}`
  - GoPlus EVM and Solana shapes
  - a 429 from each provider

**Breakage plan:**

- Parse with a lenient schema: unknown fields are kept, and only the fields we use are required. Fail closed per token, never for the whole list.
- Health check: `code == "000000"`, `data.length` within ±20% of the last good count, and `alphaId` present. On failure, keep the last good snapshot, mark it stale, and raise one alert.
- The official SDK changelog is the early warning. Watch `clients/alpha/CHANGELOG.md` for path or model changes.
- If `www.binance.com` blocks us, try `https://www.binance.info` (used by JJBoard), with a normal browser User-Agent. Never use CORS proxies.
- Do not import any Alpha order, account or Binance Wallet endpoint. The official Alpha SDK has none, which keeps the R4 rule "No Alpha order path exists in code" easy to check with a grep.

## Traps

- **Duplicate symbols inside the Alpha list.** 23 symbols are used by more than one token on 6 Dec 2026 (SHARE, H, ORDER, AIA, SLX, TAC, PLAY, PORT3, BOB, ...), usually after a chain or contract migration. Key by `alphaId` or contract.
- **Symbol collisions with old Binance coins:** MEME (Robinhood chain) vs MEMEUSDT (2023); AI, FUN, BTG, BOT and FUEL are the same kind. A symbol match is not a graduation.
- **`cexStates` misses some spot listings** (TOWNS, RESOLV, FOGO, U; maybe G), and **nothing in the token list marks a perp listing.**
- **`listingCex = true` does not mean a spot listing** (34 rows without one, including tokenised stocks).
- **Graduated and delisted tokens stay in the list** with `offline`/`offsell`/`fullyDelisted` = true. Filter them out before computing movers.
- **Two different "volumes":** the token list `volume24h` for SHARE was about $954k, while the Alpha order-book ticker `quoteVolume` was about $78k. Label which one is shown.
- **Prices are long decimal strings** (up to 36 digits) and kline timestamps are strings. Use `Decimal` (D10) and parse times explicitly.
- **`fapi/v1/exchangeInfo` `serverTime` was 33 h stale** (2026-12-05 02:54 UTC on two fetches at 2026-12-06 12:26 UTC, `x-cache: Miss`). The symbol list was current (it included 2026-12-03 listings). Do not use that field as a clock.
- **`PENDING_TRADING` is not always "about to list"** (GAIBUSDT had an old `onboardDate`).
- **Pre-market perps open before the Alpha listing** (ZAMA, OPN, ROBO, KAT), so the "perp after Alpha" date filter needs that exception.
- **The announcement list has null `publishDate`.** Fetch the detail per article.
- **The official announcement WebSocket is signed:** it needs an API key, even though it only reads.
- **DexScreener `tokens/v1` returns one pair per token,** and it may not be the main pool. DexScreener can miss Binance-Wallet (Pancake Infinity) pools entirely. `liquidity` can be null and `volume` can be `{}`.
- **The raw GoPlus top-10 share is misleading for Alpha tokens:** vesting and custody contracts dominate (SHARE: 75.5% in one untagged contract). `percent` is a 0–1 fraction string.
- **GoPlus without a token returns only the first address** in a batch (per its SDK docs). Call one address at a time, or get a token.
- **The GoPlus Solana response is a different schema** from EVM.
- **Solana public RPC refuses `getTokenLargestAccounts`** with a permanent 429, and it returns token accounts, not owners.
- **Etherscan V2: BSC and Base are paid only,** and `topholders` is PRO, so BscScan is not a free option any more.
- **GMGN:** IPv4 only; retrying during a ban extends it (up to 5 min); top-holders costs 5x the weight of `token/info`. Never configure `GMGN_PRIVATE_KEY` (it signs trades).
- **`listingTime` may be re-stamped** after a migration (LAB, AIA). Do not read it as "first listed on Alpha" without care.
- **Non-EVM `chainId` values** (`CT_501`, `CT_784`, `CT_195`) need an explicit map to DexScreener (`solana`, ...) and GoPlus (`/solana/`, `/sui/`, `tron`) chain ids.
