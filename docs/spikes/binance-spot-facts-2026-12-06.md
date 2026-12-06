# Binance SPOT API facts for the spot execution adapter (2026-12-06)

Sources: official docs only, read 2026-12-06 from the `master` branch of
https://github.com/binance/binance-spot-api-docs (mirrored at https://developers.binance.com/docs/binance-spot-api-docs).
No trading, account or production endpoint was called.

Short source keys used below:

- REST = https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md
- WSAPI = https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-api.md
- UDS = https://github.com/binance/binance-spot-api-docs/blob/master/user-data-stream.md
- FILTERS = https://github.com/binance/binance-spot-api-docs/blob/master/filters.md
- ERRORS = https://github.com/binance/binance-spot-api-docs/blob/master/errors.md
- ENUMS = https://github.com/binance/binance-spot-api-docs/blob/master/enums.md
- CL = https://github.com/binance/binance-spot-api-docs/blob/master/CHANGELOG.md
- FIX = https://github.com/binance/binance-spot-api-docs/blob/master/fix-api.md
- OPO = https://github.com/binance/binance-spot-api-docs/blob/master/faqs/opo.md
- COMM = https://github.com/binance/binance-spot-api-docs/blob/master/faqs/commission_faq.md
- STP = https://github.com/binance/binance-spot-api-docs/blob/master/faqs/stp_faq.md
- GLOSS = https://github.com/binance/binance-spot-api-docs/blob/master/faqs/spot_glossary.md
- TRAIL = https://github.com/binance/binance-spot-api-docs/blob/master/faqs/trailing-stop-faq.md
- DEMO = https://github.com/binance/binance-spot-api-docs/blob/master/demo-mode/general-info.md
- DEMO-CL = https://github.com/binance/binance-spot-api-docs/blob/master/demo-mode/CHANGELOG.md
- TESTNET = https://github.com/binance/binance-spot-api-docs/blob/master/testnet/general-info.md
- TESTNET-CL = https://github.com/binance/binance-spot-api-docs/blob/master/testnet/CHANGELOG.md

Weight note for every order-placement row below: since CL 2026-03-27, request weight is **0 when the
request succeeds** for `POST /api/v3/order`, `POST /api/v3/orderList/oco|oto|otoco`, `DELETE /api/v3/orderList`
and the other place/cancel endpoints (REST and WS API). Failed requests still pay the documented weight.
Unfilled order count (the `ORDERS` limiter) is unchanged. (CL 2026-03-27; TESTNET-CL 2026-03-27)

---

## 1. OTOCO: `POST /api/v3/orderList/otoco`

- Weight 1 (0 on success, see above). Unfilled Order Count 3. Adds 3 orders to `EXCHANGE_MAX_NUM_ORDERS` and `MAX_NUM_ORDERS` at placement. (REST, "New Order list - OTOCO")
- WS API method: `orderList.place.otoco`, weight 1, unfilled order count 3. (WSAPI)
- Structure: 1 working order, then a pending above + pending below pair that forms an OCO. Only the working order is on the book at first. Pending orders go on the book only when the working order is **fully filled**. Pending pair follows the Order list OCO rules. (REST)
- Working leg type: `workingType` = `LIMIT` or `LIMIT_MAKER` only. (REST)
- Pending above type: `STOP_LOSS_LIMIT`, `STOP_LOSS`, `LIMIT_MAKER`, `TAKE_PROFIT`, `TAKE_PROFIT_LIMIT` (mandatory). (REST)
- Pending below type: `STOP_LOSS`, `STOP_LOSS_LIMIT`, `TAKE_PROFIT`, `TAKE_PROFIT_LIMIT` (documented as **not mandatory**; behaviour when omitted is not documented). (REST)
- Pairing rule inherited from OCO: one leg `LIMIT_MAKER` / `TAKE_PROFIT` / `TAKE_PROFIT_LIMIT`, the other `STOP_LOSS` / `STOP_LOSS_LIMIT`. For a SELL pair: `LIMIT_MAKER`/`TAKE_PROFIT_LIMIT` price > last traded price > `STOP_LOSS`/`STOP_LOSS_LIMIT` stopPrice. (REST, OCO section)
- Typical long-entry shape from the docs' rules: working BUY `LIMIT`; pendingSide SELL; pendingAboveType `LIMIT_MAKER` (target); pendingBelowType `STOP_LOSS_LIMIT` (stop).

Parameters (REST):

| Parameter | Mandatory | Notes |
|---|---|---|
| symbol | YES | |
| listClientOrderId | NO | Unique among open order lists; auto-generated. Same id accepted again only when the previous list is filled or completely expired. Must differ from working/pendingAbove/pendingBelow client ids. |
| newOrderRespType | NO | `ACK`, `RESULT`, `FULL` |
| selfTradePreventionMode | NO | Allowed values depend on symbol config |
| workingType | YES | `LIMIT`, `LIMIT_MAKER` |
| workingSide | YES | `BUY`/`SELL` |
| workingClientOrderId | NO | Unique among open orders; auto-generated |
| workingPrice | YES | |
| workingQuantity | YES | |
| workingIcebergQty | NO | Only if workingTimeInForce = GTC or workingType = LIMIT_MAKER |
| workingTimeInForce | NO | Mandatory when workingType = LIMIT. Whether IOC/FOK is allowed for the working leg: not documented |
| workingStrategyId / workingStrategyType | NO | strategyType must be >= 1000000 |
| workingPegPriceType / workingPegOffsetType / workingPegOffsetValue | NO | Pegged orders |
| pendingSide | YES | `BUY`/`SELL` |
| pendingQuantity | YES | "Sets the quantity for the pending orders" (one quantity for both legs) |
| pendingAboveType | YES | see above |
| pendingAboveClientOrderId | NO | |
| pendingAbovePrice | NO* | For STOP_LOSS_LIMIT, LIMIT_MAKER, TAKE_PROFIT_LIMIT |
| pendingAboveStopPrice | NO* | For STOP_LOSS, STOP_LOSS_LIMIT, TAKE_PROFIT, TAKE_PROFIT_LIMIT |
| pendingAboveTrailingDelta | NO | |
| pendingAboveIcebergQty | NO | Only with GTC or LIMIT_MAKER |
| pendingAboveTimeInForce | NO* | Required for STOP_LOSS_LIMIT / TAKE_PROFIT_LIMIT |
| pendingAboveStrategyId / StrategyType / PegPriceType / PegOffsetType / PegOffsetValue | NO | |
| pendingBelowType | NO | see above |
| pendingBelow* (ClientOrderId, Price, StopPrice, TrailingDelta, IcebergQty, TimeInForce, StrategyId, StrategyType, Peg*) | NO* | Same pattern as pendingAbove* |
| workingQuoteNotionalLimit / pendingAboveQuoteNotionalLimit / pendingBelowQuoteNotionalLimit | NO | BUY side only (added CL 2026-11-11, live from 2026-11-20) |
| recvWindow | NO | max 60000, up to 3 decimals |
| timestamp | YES | |

Conditional mandatory (REST): `workingType=LIMIT` -> `workingTimeInForce`; pending `LIMIT_MAKER` -> `pending*Price`;
pending `STOP_LOSS`/`TAKE_PROFIT` -> `pending*StopPrice` and/or `pending*TrailingDelta`;
pending `STOP_LOSS_LIMIT`/`TAKE_PROFIT_LIMIT` -> `pending*Price`, `pending*StopPrice` and/or `pending*TrailingDelta`, `pending*TimeInForce`.

- **pendingQuantity vs working leg:** docs only say it sets the quantity of the pending orders. No rule ties it to `workingQuantity` and Binance does not adjust it for commission (not documented). (REST)
- **Client order id length / charset:** REST/WS docs give no limit ("A unique id among open orders. Automatically generated if not sent."). The FIX doc states client order id fields (`ClOrdID`, `OrigClOrdID`, `ClListID`, ...) must match `^[a-zA-Z0-9-_]{1,36}$`. Treat 36 chars of `[a-zA-Z0-9-_]` as the safe limit; REST limit itself: not documented. (REST; FIX)
- Reusing a clientOrderId: accepted only when the previous order is filled (REST) / filled or expired (WS API trading requests). (REST; https://developers.binance.com/docs/binance-spot-api-docs/web-socket-api/trading-requests)
- **Response shape:** top-level `orderListId`, `contingencyType` (= `OTO` for OTOCO, per the example), `listStatusType` (`EXEC_STARTED`), `listOrderStatus` (`EXECUTING`), `listClientOrderId`, `transactionTime`, `symbol`, `orders[]` (`symbol`, `orderId`, `clientOrderId`), `orderReports[]` (`symbol`, `orderId`, `orderListId`, `clientOrderId`, `transactTime`, `price`, `origQty`, `executedQty`, `origQuoteOrderQty`, `cummulativeQuoteQty`, `status`, `timeInForce`, `type`, `side`, `stopPrice`, `workingTime`, `selfTradePreventionMode`). Working report `status=NEW`, pending reports `status=PENDING_NEW`. (REST)
- Expiry reason is shown in placement responses for order lists since CL 2026-03-09 (`expiryReason` / `eR`). (CL 2026-03-09; ENUMS)
- ContingencyType enum lists only `OCO` and `OTO` (no `OTOCO` value). (ENUMS)
- **Rejection error codes** (ERRORS):
  - `-1013` filter failures: `Filter failure: PRICE_FILTER | PERCENT_PRICE_BY_SIDE | LOT_SIZE | NOTIONAL | MIN_NOTIONAL | MAX_NUM_ORDERS | MAX_NUM_ALGO_ORDERS | MAX_NUM_ORDER_LISTS | EXCHANGE_MAX_NUM_ORDERS | EXCHANGE_MAX_NUM_ALGO_ORDERS | EXCHANGE_MAX_NUM_ORDER_LISTS | TRAILING_DELTA | ...`; also STP: "This symbol does not allow the specified self-trade prevention mode." (STP)
  - `-2010 NEW_ORDER_REJECTED` with messages incl. "Account has insufficient balance for requested action.", "Order would immediately match and take.", "Order would trigger immediately.", "The relationship of the prices for the orders is not correct.", "OCO orders are not supported for this symbol", "Duplicate order sent.", "Unsupported order combination", quote-notional-limit messages.
  - `-1158 OCO_ORDER_TYPE_REJECTED`, `-1160` (iceberg needs GTC), `-1165/-1166/-1196/-1197/-1198/-1199` (leg on wrong side of price), `-1168 BOTH_OCO_ORDERS_CANNOT_BE_LIMIT`.
  - Generic: `-1102` missing/malformed param, `-1106` param not required, `-1111` too much precision, `-1100` illegal chars, `-1015` too many orders, `-1021` timestamp, `-1022` signature, `-2015` key/IP/permission.
  - OTO/OTOCO-specific error names ("invalid working type" etc.): not documented in errors.md.

## 2. OTO: `POST /api/v3/orderList/oto` (entry + stop, no target)

- Weight 1 (0 on success). Unfilled Order Count 2. Adds 2 orders to `EXCHANGE_MAX_NUM_ORDERS` and `MAX_NUM_ORDERS`. WS API: `orderList.place.oto`. (REST; WSAPI)
- `workingType`: `LIMIT` or `LIMIT_MAKER`. `pendingType`: any order type except `MARKET` with `quoteOrderQty`. So `STOP_LOSS_LIMIT` or `STOP_LOSS` is allowed as the pending leg. (REST)
- Parameters: symbol, listClientOrderId, newOrderRespType, selfTradePreventionMode, workingType, workingSide, workingClientOrderId, workingPrice, workingQuantity, workingIcebergQty, workingTimeInForce, workingStrategyId, workingStrategyType, workingPeg*, pendingType (YES), pendingSide (YES), pendingClientOrderId, pendingPrice, pendingStopPrice, pendingTrailingDelta, pendingQuantity (YES), pendingIcebergQty, pendingTimeInForce, pendingStrategyId, pendingStrategyType, pendingPeg*, workingQuoteNotionalLimit, pendingQuoteNotionalLimit, recvWindow, timestamp. (REST)
- Conditional: `workingType=LIMIT` -> workingTimeInForce; `pendingType=LIMIT` -> pendingPrice + pendingTimeInForce; `STOP_LOSS`/`TAKE_PROFIT` -> pendingStopPrice and/or pendingTrailingDelta; `STOP_LOSS_LIMIT`/`TAKE_PROFIT_LIMIT` -> pendingPrice, pendingStopPrice and/or pendingTrailingDelta, pendingTimeInForce. (REST)
- Pending order placed only when the working order is **fully filled**. If either order is cancelled individually, the other is cancelled or expired. (REST)
- If the working order fills immediately, the response shows the working order `FILLED` but the pending order still `PENDING_NEW`; you must query again to see its real state. (REST)
- Response: `contingencyType=OTO`, `listStatusType=EXEC_STARTED`, `listOrderStatus=EXECUTING`, working `NEW`, pending `PENDING_NEW`. (REST)
- Error codes: same family as section 1. (ERRORS)

## 3. OCO re-place and order-list cancel

### `POST /api/v3/orderList/oco` (new OCO)

- Weight 1 (0 on success). Unfilled Order Count 2. WS API: `orderList.place.oco`. The older `POST /api/v3/order/oco` / WS `orderList.place` are the deprecated legacy OCO and do not accept the new quote-notional params. (REST; WSAPI; CL 2026-11-11)
- Params: symbol, listClientOrderId, side (YES), quantity (YES, both legs), aboveType (YES), aboveClientOrderId, aboveIcebergQty, abovePrice, aboveStopPrice, aboveTrailingDelta, aboveTimeInForce, aboveStrategyId, aboveStrategyType, abovePegPriceType, abovePegOffsetType, abovePegOffsetValue, belowType (YES), belowClientOrderId, belowIcebergQty, belowPrice, belowStopPrice, belowTrailingDelta, belowTimeInForce, belowStrategyId, belowStrategyType, belowPeg*, newOrderRespType, selfTradePreventionMode, aboveQuoteNotionalLimit, belowQuoteNotionalLimit, recvWindow, timestamp. (REST)
- `aboveType`: enum values not listed in the OCO field description (OTOCO `pendingAboveType` lists `STOP_LOSS_LIMIT`, `STOP_LOSS`, `LIMIT_MAKER`, `TAKE_PROFIT`, `TAKE_PROFIT_LIMIT`). `belowType`: `STOP_LOSS`, `STOP_LOSS_LIMIT`, `TAKE_PROFIT`, `TAKE_PROFIT_LIMIT`. One leg must be LIMIT_MAKER/TAKE_PROFIT/TAKE_PROFIT_LIMIT, the other STOP_LOSS/STOP_LOSS_LIMIT. (REST)
- SELL rule: "LIMIT_MAKER/TAKE_PROFIT_LIMIT price > Last Traded Price > STOP_LOSS/STOP_LOSS_LIMIT stopPrice". BUY rule is mirrored. Errors `-1165`/`-1166`/`-1196`..`-1199`, `-2010` "The relationship of the prices for the orders is not correct." (REST; ERRORS)
- `aboveIcebergQty` / `belowIcebergQty` are DECIMAL (doc fix CL 2026-12-03).
- Response: `contingencyType=OCO`, `listStatusType=EXEC_STARTED`, `listOrderStatus=EXECUTING`. (REST)

### `DELETE /api/v3/orderList` (cancel order list)

- Weight 1 (0 on success). Params: `symbol` (YES), `orderListId` or `listClientOrderId` (one required), `newClientOrderId` (NO), `recvWindow`, `timestamp`. WS API: `orderList.cancel`. (REST)
- If both ids are sent, `orderListId` is searched first and `listClientOrderId` must match it, otherwise rejected. (REST; CL 2025-04-07)
- **Cancelling one order of a list cancels the whole list** (REST "Cancel Order list" notes; OTO note "the other order in the order list will also be canceled or expired").
- Response: list `ALL_DONE`, each leg `CANCELED`. (REST)

## 4. Queries and weights

| Call | Weight | Key facts | Source |
|---|---|---|---|
| `GET /api/v3/order` | 4 | `symbol` + `orderId` or `origClientOrderId`. Both sent: orderId searched first, clientOrderId must match. Missing both -> `-1102`. Orders cancelled/expired with no fills >90 days ago -> `-2026 ORDER_ARCHIVED`. | REST; ERRORS; CL 2025-04-07 |
| `GET /api/v3/orderList` | 4 | `orderListId` or `origClientOrderId` (= the listClientOrderId). Returns list header + `orders[]` (no orderReports). Since 2025-08-12 reads the cache first. | REST; CL 2025-08-12 |
| `GET /api/v3/openOrderList` | 6 | No `symbol` param. Returns all open order lists. | REST |
| `GET /api/v3/allOrderList` | 20 | `fromId` (cannot combine with start/end), `startTime`/`endTime` max 24h window, `limit` default 500 max 1000. | REST |
| `GET /api/v3/openOrders` | 6 with `symbol`, 80 without | | REST |
| `GET /api/v3/allOrders` | 20 | `orderId` (>=), start/end max 24h, limit 500/1000. | REST |
| `GET /api/v3/myTrades` | 20; 5 when `orderId` given | `symbol` required; `fromId` returns trades with id >= fromId; start/end window max 24h; limit default 500 max 1000. Supported combos: symbol; +orderId; +startTime; +endTime; +fromId; +startTime+endTime; +orderId+fromId. Fields: symbol, id, orderId, orderListId, price, qty, quoteQty, commission, commissionAsset, time, isBuyer, isMaker, isBestMatch. | REST; CL 2025-04-07 |
| `GET /api/v3/account` | 20 | `omitZeroBalances` (default false). `balances[]` of `{asset, free, locked}` as strings; plus commission rates, permission flags, accountType, permissions, uid. | REST |
| `GET /api/v3/account/commission` | 20 | `symbol` required. Returns `standardCommission`, `specialCommission` (since 2025-08-12), `taxCommission` (each maker/taker/buyer/seller), `discount` {`enabledForAccount`, `enabledForSymbol`, `discountAsset`, `discount`}. | REST; CL 2025-08-12 |
| `GET /api/v3/myPreventedMatches` | 2 by preventedMatchId; 20 by orderId | STP-expired matches. | REST |
| `GET /api/v3/rateLimit/order` | 40 | Current unfilled-order counts. | REST |

- `free` = usable to trade or withdraw; `locked` = locked in open orders and other services. (GLOSS)
- Rate-limit values in enums (`REQUEST_WEIGHT` 6000/min, `ORDERS` 10/s, `RAW_REQUESTS` 61000/5min) are examples; read live values from `exchangeInfo`. Testnet raised `RAW_REQUESTS` to 300,000/5min (TESTNET-CL 2026-03-27). (ENUMS)

## 5. Fees in base asset

- Commission is charged in the **received asset**: base asset for a BUY, quote for a SELL, unless paid in BNB. Commission = notional x sum of applicable rates. (COMM)
- BNB discount applies when `enabledForAccount` and `enabledForSymbol` are true and enough BNB is held; standard commission x `discount` (0.25 in the FAQ example). Tax and special commission are not discounted. If BNB is insufficient, the full commission is taken from the received asset. (COMM)
- So a BUY of Q base filled without BNB pay leaves roughly Q - commission free base. The docs do not state this as a balance rule explicitly: not documented beyond the "received asset" rule.
- **OTOCO/OTO pending SELL with pendingQuantity = bought qty, fee taken in base:** no doc statement that Binance adjusts it. The only related text is expiry reason `REJECTED`: "A contingent order or OTO order was rejected by the matching engine, often due to insufficient funds or filter rejection." Expected outcome: pending legs rejected/expired and the list ends. Exact behaviour: not documented. (ENUMS)
- **OPO / OPOCO solve this** (`POST /api/v3/orderList/opo`, `POST /api/v3/orderList/opoco`, WS `orderList.place.opo|opoco`, live on all symbols since 2025-12-02): pending orders have **no quantity param**; the quantity is "based on the received quantity from the working order once it fully fills"; "The received quantity will have commission deducted as appropriate"; "The commission is taken from the available funds instead (i.e. `free` balances) if the received asset is not BNB" (fallback when free is short: not documented). Only BUY working + SELL pending. LOT_SIZE etc. checked after the fill; leftover locked funds return to free. Symbol needs `otoAllowed` + `opoAllowed` (+ `ocoAllowed` for OPOCO). OPOCO weight 1, unfilled order count 3; OPO 2. (OPO; REST; CL 2025-12-02)
- BNB fee toggle (turn "pay fees with BNB" on/off): not documented in the spot API docs (it is a wallet `/sapi` feature; Spot Testnet supports only `/api`). Spot API can only read the state via `discount.enabledForAccount`. (COMM; TESTNET)
- Testnet commission rates: not documented (TESTNET-CL 2026-03-05 only mentions adding commissions to *test* orders). Demo Mode commission rates: not documented.

## 6. User data stream today

- **listenKey is gone for spot.** `POST/PUT/DELETE /api/v3/userDataStream` and WS `userDataStream.start/.ping/.stop` became unavailable **2026-02-20 07:00 UTC** on prod (CL 2026-01-21) and **2026-02-04** on Spot Testnet (TESTNET-CL 2026-01-21). `/api/v1/userDataStream` GET/DELETE retired 2026-03-25 (CL 2026-03-09). listenKey use on `wss://stream.binance.com` was deprecated 2025-04-07 and its docs removed 2025-10-24.
- Replacement: User Data Stream on the **WebSocket API** (`wss://ws-api.binance.com:443/ws-api/v3`; testnet `wss://ws-api.testnet.binance.vision/ws-api/v3`; demo `wss://demo-ws-api.binance.com/ws-api/v3`). (WSAPI; DEMO)
- Two ways (WSAPI "User Data Stream requests"):
  - `session.logon` (weight 2; params apiKey, timestamp, signature, recvWindow) then `userDataStream.subscribe` (weight 2; params `apiKey`, optional `filter`). Session authentication: "Only Ed25519 keys are supported for this feature." Changelog 2025-04-29 promised HMAC/RSA support but no later entry confirms it for `session.logon`.
  - `userDataStream.subscribe.signature` (weight 2; params `apiKey`, `timestamp`, `signature`, optional `recvWindow`, optional `filter`). No logon needed and works with **any API key type** (HMAC, RSA, Ed25519). (CL 2025-08-12)
- Request shape: `{"id": "<uuid>", "method": "userDataStream.subscribe.signature", "params": {"apiKey": "...", "timestamp": 1770736694138, "signature": "..."}}`. Response: `{"id": "...", "status": 200, "result": {"subscriptionId": 0}}`. (WSAPI)
- `filter` (since 2026-11-11): keys `e` (event type), `s` (symbol), `a` (asset), `x` (execution type, executionReport only); values ORed within a key, keys ANDed; for signature subscriptions it is part of the signed string with keys sorted `a,e,s,x` and no whitespace. Re-subscribing replaces the filter. (WSAPI; CL 2026-11-11)
- Limits: one active subscription per account per connection; up to 1,000 active subscriptions per session and 65,535 over the session lifetime. `userDataStream.unsubscribe` (optional `subscriptionId`; none = close all). `session.subscriptions` lists them. `session.logout` closes only subscriptions made via `userDataStream.subscribe`, not `.signature` ones. (WSAPI)
- Subscription lifetime: no expiry documented; bounded by the connection, which is "only valid for 24 hours". Server pings every 20 s; no pong within a minute -> disconnect. (WSAPI)
- Event envelope: JSON text frame `{"subscriptionId": 0, "event": {...}}`, one event per frame. (WSAPI; CL 2025-08-12)
- Events: `executionReport` (order updates), `listStatus` (order lists, sent in addition to executionReport), `outboundAccountPosition` (balance changed; `B[]` of `{a, f, l}`, `u` last update time), `balanceUpdate` (deposits/withdrawals/transfers; `a`, `d` delta, `T`), `externalLockUpdate`, `eventStreamTerminated` (`e`, `E`; sent on logout or `userDataStream.unsubscribe`). (UDS; CL 2025-12-18)
- Also `serverShutdown` event exists on the WebSocket API (no fixed lead time since 2026-06-09); reconnect on it. (CL 2026-05-06, 2026-06-09)
- `executionReport` fields: `e` event type, `E` event time, `s` symbol, `c` clientOrderId, `S` side, `o` type, `f` timeInForce, `q` qty, `p` price, `P` stopPrice, `F` icebergQty, `g` orderListId, `C` original clientOrderId (of the order being cancelled), `x` execution type, `X` order status, `r` reject reason, `i` orderId, `l` last executed qty, `z` cumulative filled qty, `L` last executed price, `n` commission, `N` commission asset, `T` transaction time, `t` trade id, `v` prevented match id, `I` execution id, `w` is on book, `m` is maker, `O` creation time, `Z` cumulative quote qty, `Y` last quote qty, `Q` quote order qty, `W` working time, `V` STP mode, `d`/`D` trailing delta/time, `j`/`J` strategy id/type, `A`/`B` prevented qty / last prevented qty, `u` trade group id, `U` counter order id, `Cs` counter symbol, `pl`/`pL`/`pY` prevented execution qty/price/quote, `Qq` quote notional limit, `eV` effective STP mode, `b` match type, `a` allocation id, `k` working floor, `uS` used SOR, `gP`/`gOT`/`gOV`/`gp` peg fields, `eR` expiry reason. Average price = `Z / z`. (UDS)
- `listStatus` fields: `e`, `E`, `s`, `g` orderListId, `c` contingency type, `l` list status type, `L` list order status, `r` list reject reason, `C` listClientOrderId, `T`, `O[]` of `{s, i, c}`. (UDS)
- Execution types (`x`): `NEW`, `CANCELED`, `REPLACED`, `REJECTED`, `TRADE`, `EXPIRED`, `TRADE_PREVENTION`. Order status (`X`): `NEW`, `PENDING_NEW`, `PARTIALLY_FILLED`, `FILLED`, `CANCELED`, `PENDING_CANCEL` (unused), `REJECTED`, `EXPIRED`, `EXPIRED_IN_MATCH`. (ENUMS)
- Ordering between `executionReport` and `outboundAccountPosition`: not documented.

## 7. Testnet vs Demo Mode

| | Spot Demo Mode | Spot Testnet |
|---|---|---|
| REST | `https://demo-api.binance.com/api` | `https://testnet.binance.vision/api` (also `https://api1.testnet.binance.vision/api`) |
| WebSocket API | `wss://demo-ws-api.binance.com/ws-api/v3` | `wss://ws-api.testnet.binance.vision/ws-api/v3` |
| Market streams | `wss://demo-stream.binance.com/ws` and `/stream` (9443 variants) | `wss://stream.testnet.binance.vision/ws` and `/stream` (9443 variants) |
| Keys | Log in to Binance, open Binance Demo Trading, create key at `https://demo.binance.com/en/my/settings/api-management` | Log in at testnet.binance.vision; HMAC, RSA (2048-4096, PKCS#1 v1.5) or Ed25519 |
| Prices | "similar to the live exchange", not real | independent of live |
| Features/limits | "always has the same features as the live exchange"; IP limits, unfilled order count, filters exactly as live | `/api` only, no `/sapi`; limits and filters "generally the same"; may carry testnet-only features |
| Balances | Reset any time from the UI | Reset about monthly without notice (orders wiped); keys survive resets |
| Maintenance | Announced in DEMO-CL (e.g. 2026-11-17 6-8 h downtime) | Announced in TESTNET-CL (resets e.g. 2026-12-02, 2026-10-07) |

Sources: DEMO; DEMO-CL; TESTNET; TESTNET-CL; CL 2026-01-29 (Demo Mode launched).

- Do demo.binance.com keys work on the demo endpoints: yes, that is the documented way to get demo keys. Supported key types for demo: not documented. (DEMO)
- Which one Binance recommends: neither is recommended outright. Testnet is for integrating upcoming features not yet live; Demo Mode is for testing against realistic market data. (DEMO)

## 8. STOP_LOSS_LIMIT trigger and LIMIT_MAKER reject

- `STOP_LOSS_LIMIT`: "once the market price hits the `stopPrice`, a `LIMIT` order is placed on the order book" at `price`. Needs `timeInForce`, `quantity`, `price`, and `stopPrice` and/or `trailingDelta`. (GLOSS; REST POST /api/v3/order)
- Trigger direction: SELL `STOP_LOSS(_LIMIT)` triggers when market price <= stopPrice; SELL `TAKE_PROFIT(_LIMIT)` when >= stopPrice; BUY mirrored. (TRAIL table; REST "Price above market price: STOP_LOSS BUY, TAKE_PROFIT SELL")
- Which price triggers: docs say "market price"; the trailing-stop FAQ scenarios use the last trade price, and OCO price rules use "Last Traded Price". An explicit "triggers on last traded price" sentence: not documented. (GLOSS; TRAIL; REST)
- A stop that would trigger immediately is rejected: `-2010` "Order would trigger immediately." (ERRORS)
- `LIMIT_MAKER`: "a LIMIT order that will be rejected if the order immediately matches and trades as a taker" (post-only). Reject: `-2010 NEW_ORDER_REJECTED`, msg "Order would immediately match and take." (REST; ERRORS)
- For the OTOCO target leg, the pending `LIMIT_MAKER` is checked when the working order fills; if it would take at that moment the behaviour (reject + list end vs other) is not documented beyond expiry reason `REJECTED`. (ENUMS)

## 9. Sizing filters

- `PRICE_FILTER`: `minPrice <= price <= maxPrice`, `price % tickSize == 0`; 0 disables a rule; also applies to `stopPrice`. (FILTERS)
- `LOT_SIZE`: `minQty <= qty <= maxQty`, qty a multiple of `stepSize` (also icebergQty). `MARKET_LOT_SIZE` same for MARKET. (FILTERS)
- `MIN_NOTIONAL`: price x qty >= `minNotional`; `applyToMarket`, `avgPriceMins`. `NOTIONAL`: `minNotional <= price x qty <= maxNotional`; `applyMinToMarket`, `applyMaxToMarket`, `avgPriceMins`. (FILTERS)
- `PERCENT_PRICE_BY_SIDE`: BUY price in `[avg x bidMultiplierDown, avg x bidMultiplierUp]`; SELL in `[avg x askMultiplierDown, avg x askMultiplierUp]`. "avg" = reference price when it exists and is non-null (since CL 2026-05-06), else VWAP over `avgPriceMins` (0 = last price). Same reference-price change for `PERCENT_PRICE`, `MIN_NOTIONAL`, `NOTIONAL`. (FILTERS; CL 2026-05-06)
- `MAX_NUM_ORDERS` (`maxNumOrders`): open orders per symbol, algo + normal. OTOCO adds 3, OTO 2, OCO 2 at placement (so pending legs count immediately). (FILTERS; REST)
- `MAX_NUM_ALGO_ORDERS` (`maxNumAlgoOrders`): open algo orders per symbol; algo = `STOP_LOSS`, `STOP_LOSS_LIMIT`, `TAKE_PROFIT`, `TAKE_PROFIT_LIMIT`. So stop legs count; `LIMIT_MAKER` target does not. Whether an unplaced pending stop counts at list placement: not documented. Since 2025-08-27 the engine rejects order lists that would exceed order-count filters (incl. algo). (FILTERS; CL 2025-08-12)
- `MAX_NUM_ORDER_LISTS` (`maxNumOrderLists`): open order lists per symbol, 20 since 2025-08-28; an OTOCO counts as one list. (FILTERS; CL 2025-08-12)
- Others that can bite: `TRAILING_DELTA`, `MAX_POSITION`, `MAX_ASSET`, `EXCHANGE_MAX_NUM_*`, `MAX_NUM_ORDER_AMENDS` (10). (FILTERS)

## 10. Self-trade prevention

- Modes: `NONE`, `EXPIRE_TAKER`, `EXPIRE_MAKER`, `EXPIRE_BOTH`, `DECREMENT`, `TRANSFER`. (ENUMS; STP)
- Default: if `selfTradePreventionMode` is not sent, the symbol's `defaultSelfTradePreventionMode` (exchangeInfo) applies; allowed values in `allowedSelfTradePreventionModes`. The exchangeInfo example shows default `NONE`; the real per-symbol default must be read from exchangeInfo. (STP; REST)
- Sending a mode not allowed for the symbol -> `-1013` "This symbol does not allow the specified self-trade prevention mode." This is the only documented STP rejection. (STP)
- Taker's mode decides; `TRANSFER` only when both sides use it, else `DECREMENT`. `DECREMENT` allowed on all symbols since 2025-04-21; `TRANSFER` since 2026-04-02. (STP; CL)
- STP-expired orders get status `EXPIRED_IN_MATCH`, execution type `TRADE_PREVENTION`; `eV` shows the effective mode. (ENUMS; UDS; CL 2026-11-11)
- STP behaviour specific to order lists (e.g. OTOCO pending SELL matching your own resting BUY): not documented.

---

## Traps

1. **Fee-in-base breaks OTO/OTOCO exits.** pendingQuantity is fixed at placement; a BUY fee taken in base leaves less than that quantity free. Binance does not document any auto-adjust; the only hint is expiry reason `REJECTED` ("often due to insufficient funds"). Use **OPO/OPOCO** (quantity = received qty net of commission) or pay fees in BNB, or size pendingQuantity = workingQuantity x (1 - taker/maker rate) rounded down to `stepSize`.
2. **listenKey is dead** on prod since 2026-02-20 (testnet 2026-02-04). Any library still calling `POST /api/v3/userDataStream` will fail.
3. **HMAC keys cannot `session.logon`** (Ed25519 only). With HMAC use `userDataStream.subscribe.signature`. Connections live 24 h max: plan reconnect + resubscribe + reconcile by REST.
4. **OTO response lies on instant fills:** pending legs show `PENDING_NEW` even after the working order filled. Re-query (`GET /api/v3/orderList`) or trust the user data stream.
5. **Cancelling any one leg cancels the whole list.** Moving a stop means cancel list + place new OCO (`POST /api/v3/orderList/oco`), with a brief unprotected window.
6. **`GET /api/v3/orderList` returns no fills/prices** (only `orders[]` ids); you need `GET /api/v3/order` per leg (weight 4 each) or `myTrades`.
7. **OTOCO `contingencyType` is `OTO`** (enum has only `OCO`/`OTO`); do not switch on `OTOCO`.
8. **Weights are 0 on success** for order place/cancel since 2026-03-27, but failures still cost the full weight and the `ORDERS` unfilled-order-count limiter is unchanged.
9. **Filters now use the reference price** (since 2026-05-06) for PERCENT_PRICE(_BY_SIDE) and (MIN_)NOTIONAL, not just the 5-min average; precompute from exchangeInfo + reference price, not last price.
10. **Pending legs count toward MAX_NUM_ORDERS immediately** (OTOCO = 3) and the engine rejects lists that would exceed count filters (since 2025-08-27); max 20 open order lists per symbol.
11. **Client order id limits are only documented in FIX** (`^[a-zA-Z0-9-_]{1,36}$`); stay inside it for REST too. listClientOrderId must differ from every leg's clientOrderId.
12. **`pendingBelowType` is documented as optional** on OTOCO though the pending pair must follow OCO rules; always send both legs explicitly.
13. **Demo Mode is not real liquidity** ("similar to" live prices) and has multi-hour maintenance windows; Testnet resets about monthly without notice and wipes orders. Neither is a fee-accurate venue: commission rates there are not documented.
14. **Legacy OCO** (`POST /api/v3/order/oco`, WS `orderList.place`) is deprecated and misses newer params; use `/api/v3/orderList/oco`.
15. **Trigger price source is not stated explicitly** (docs say "market price"; examples use last trade). Do not assume mark/mid price.
