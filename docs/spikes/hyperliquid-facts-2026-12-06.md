# Hyperliquid facts (R5, 6 Dec 2026)

Read from the official docs (hyperliquid.gitbook.io, pages fetched as markdown on 6 Dec 2026) and from public testnet
responses recorded the same day in `hl-samples/` (`adapters/venue-hyperliquid/scripts/record.ts`, no key, testnet
only). Testnet and mainnet share the response shapes; testnet prices are not real.

## Client library (spike S11)

- **Picked: `@nktkas/hyperliquid` 0.33.3** (MIT; deps `@noble/hashes`, `decimal.js`, `valibot`, `@nktkas/rews`).
  1.18M npm downloads from 6 Nov to 5 Dec 2026, against 543k for all of CCXT. It exposes `cloid`, `grouping:
  'positionTpsl'`, `modify`, `orderStatus` by cloid and every user stream directly. Signing takes a viem or ethers
  account, so the adapter also depends on `viem` (for `privateKeyToAccount` on the agent key).
- CCXT is not used anywhere in the repo (the Binance adapters are our own signed clients), so it was not tried.

## Instruments and rounding

- `meta.universe[i]`: `name` (the coin, e.g. `BTC`), `szDecimals`, `maxLeverage`, `marginTableId`, optional
  `onlyIsolated`, `marginMode`, `isDelisted`. The asset index is the position in `universe` (BTC is 3 on testnet).
- **Prices:** at most 5 significant figures, and at most `6 − szDecimals` decimals for perps. Integer prices are
  always allowed. **Sizes:** rounded to `szDecimals`. **Minimum order value $10** ("Order must have minimum value of
  $10."). Trailing zeros are removed before signing (the SDK does it).
- Collateral and quote are USDC. Coins with a `k` prefix (`kPEPE`, `kBONK`) are 1,000 units.

## Market data

- `metaAndAssetCtxs`: universe plus one context per coin: `markPx`, `midPx`, `oraclePx`, `funding` (the current hourly
  rate), `openInterest` (coins), `premium`, `dayNtlVlm`, `prevDayPx`, `impactPxs`. Weight 20.
- `candleSnapshot {coin, interval, startTime, endTime}`: **only the most recent 5,000 candles** are available (1h:
  about 208 days; 15m: 52 days). Rows: `t`, `T` (close time, `t + interval − 1`), `o`, `h`, `l`, `c`, `v` (base),
  `n` (trades), all prices strings. Weight 20 plus 1 per 60 rows.
- `l2Book {coin}`: 20 levels a side, `{px, sz, n}`. Weight 2.
- `fundingHistory {coin, startTime}`: hourly rows `{coin, fundingRate, premium, time}`. Weight 20 plus 1 per 20 rows.
- **Funding is paid every hour**, at one eighth of the 8-hour formula, capped at 0.5% an hour, on the oracle price
  (not the mark).
- Streams (`wss://api.hyperliquid.xyz/ws`): `candle {coin, interval}` sends the **open** bar on every trade and has
  no closed flag (a bar is closed when a message for the next `t` arrives, or at `T`); `activeAssetCtx {coin}` sends
  the coin's context about once a second; `l2Book {coin}`; `allMids` (mids, not marks).
- Limits per IP: REST weight 1,200 a minute; 10 WebSocket connections; 1,000 subscriptions; 10 users across user
  subscriptions; 2,000 messages sent a minute.

## Trading

- Order: `{a: asset, b: isBuy, p, s, r: reduceOnly, t: {limit: {tif: 'Alo'|'Gtc'|'Ioc'}} | {trigger: {isMarket,
  triggerPx, tpsl: 'tp'|'sl'}}, c?: cloid}` with `grouping: 'na'|'normalTpsl'|'positionTpsl'`. There is no market
  order: a market order is an `Ioc` limit at a protective price.
- **TP/SL triggers on the mark price. A market TP/SL fills with up to 10% slippage** (fixed by the venue). A TP/SL
  from the position form is sized to the whole position and closes it all at trigger; a TP/SL with a size stays at
  that size. Children of a parent order are placed only if the parent fully fills (or partly fills and is cancelled
  for margin).
- **Fees (perps, base tier, 14-day volume < $5M): taker 0.045%, maker 0.015%.** Fee tiers count spot volume twice.
- `updateLeverage {asset, isCross, leverage}` sets margin mode and leverage in one call.

## Accounts, agent wallets and nonces

- An agent (API) wallet only signs. Every query must use the master or sub-account address; the agent's address
  returns an empty result.
- Nonces are kept per signer: the 100 highest are stored, a new one must be larger than the smallest of them, unused,
  and within (T − 2 days, T + 1 day). One agent wallet per process.
- An agent wallet is pruned when a new unnamed agent is approved, when it expires, or when the account has no funds.
  Never reuse an agent address: its nonce set may be pruned and old signed actions replayed.

## Rate budget per address

- 1 request per 1 USDC traded since the address was created, plus an initial 10,000. Rate-limited: 1 request every
  10 s. Cancels: `min(limit + 100000, 2 × limit)`. A batch of n orders counts n.
- `userRateLimit {user}` → `{cumVlm, nRequestsUsed, nRequestsCap, nRequestsSurplus}`.
- Open orders: 1,000 per user (+1 per $5M volume, max 5,000); at 1,000 open, reduce-only and trigger orders are
  refused.

## Still open (spike S12, needs a funded testnet account and an agent key)

- Can an approved agent wallet withdraw (the docs say it only signs; to be confirmed with a refused `withdraw3`)?
- Does a `positionTpsl` stop sent with size 0 cover fills that arrive after it was placed, and adds?
- Do trigger orders reserve margin?
- Do `userFills` and `userEvents` repeat a fill after a reconnect (`isSnapshot`)?
