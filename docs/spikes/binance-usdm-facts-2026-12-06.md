# Binance USDⓈ-M Futures: adapter facts (R3), checked 2026-12-06

## How this was checked

- Docs portal: developers.binance.com moved to a new layout (`/en/docs/products/...` guides plus `/en/docs/catalog/...` API reference). The old `/docs/derivatives/usds-margined-futures/...` URLs now redirect there.
- The guide pages were read from the portal's official full-text dump, `https://developers.binance.com/en/docs/llms-full.txt` (8.5 MB, fetched 2026-12-06). Guide pages show no per-page date, so dates below come from the change log entries.
- The catalog (endpoint reference) pages are rendered client-side. Some sections were read with a rendering fetch. Exact params, enums, response fields and descriptions come from the official generated connector, which is built from the same OpenAPI spec: `binance/binance-connector-js` commit `157fff5` (2026-12-04), package `@binance/derivatives-trading-usds-futures` v39.0.8.
- Short URL aliases used below:
  - **[UDS]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/user-data-streams
  - **[GI]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/general-info
  - **[QS]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/quick-start
  - **[ERR]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/error-code
  - **[CL]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/change-log (anchor = entry date)
  - **[WSN]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-market-streams/Important-WebSocket-Change-Notice
  - **[CONN]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-market-streams/Connect
  - **[WSAPI]** https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/websocket-api-general-info
  - **[CMUM]** https://developers.binance.com/en/docs/products/derivatives-trading-coin-futures/Important-CM-UM-Integration-Notice
  - **[TRADE]** https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/rest-api/trade
  - **[C-TRADE]** https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/src/rest-api/modules/trade-api.ts
  - **[C-TYPES]** https://github.com/binance/binance-connector-js/tree/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/src/rest-api/types
  - **[C-WS]** https://github.com/binance/binance-connector-js/tree/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/src/websocket-streams/types
  - **[C-TEST]** https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/tests/unit/rest-api/TradeApiTest.test.ts
  - **[C-CONST]** https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/common/src/constants.ts

---

## 1. Algo (conditional) orders: spike S2

### Background, confirmed

- **2025-11-06 entry, effective 2025-12-09:** `STOP_MARKET`, `TAKE_PROFIT_MARKET`, `STOP`, `TAKE_PROFIT` and `TRAILING_STOP_MARKET` moved to the Algo Service. [CL 2025-11-06]
- After the move, `POST /fapi/v1/order` and `POST /fapi/v1/batchOrders` reject those types with `-4120 STOP_ORDER_SWITCH_ALGO`. [CL 2025-11-06]
- Message text: "Order type not supported for this endpoint. Please use the Algo Order API endpoints instead." [ERR]
- Other notes in that entry:
  - No margin check runs before trigger.
  - GTE_GTC depends on positions only.
  - "**Modification of untriggered conditional orders is not supported.**" [CL 2025-11-06]
- **2025-12-29:** the `MAX_NUM_ALGO_ORDERS` filter was removed from exchangeInfo. The limit is now **200 conditional orders across all symbols**. [CL 2025-12-29]
- **2025-12-10:** `CONDITIONAL_ORDER_TRIGGER_REJECT` was deprecated effective 2025-12-15. Reject reasons now arrive in `ALGO_UPDATE`. [CL 2025-12-10]
- **2026-10-23:** max `callbackRate` for `TRAILING_STOP_MARKET` raised from 10 to 20. [CL 2026-10-23]

### Endpoints

| Action | Method + path | Params | Weight | Source |
|---|---|---|---|---|
| Place | `POST /fapi/v1/algoOrder` | see below | order limits: 1 (10s) + 1 (1m); IP weight 0 (since 2026-06-20) | [C-TRADE] newAlgoOrder; [CL 2026-06-20] |
| Query one | `GET /fapi/v1/algoOrder` | `algoId` **or** `clientAlgoId` (one is required); `recvWindow`. **No `symbol` param.** | IP 1 | [C-TRADE] queryAlgoOrder |
| Cancel one | `DELETE /fapi/v1/algoOrder` | `algoId` **or** `clientAlgoId`; `recvWindow`. No `symbol`. | IP 1 | [C-TRADE] cancelAlgoOrder |
| Cancel all (symbol) | `DELETE /fapi/v1/algoOpenOrders` | `symbol` (required), `recvWindow` | IP 1 | [C-TRADE] cancelAllAlgoOpenOrders |
| List open | `GET /fapi/v1/openAlgoOrders` | `algoType`, `symbol`, `algoId`, `recvWindow` (all optional) | 1 with symbol; **40** without | [C-TRADE] currentAllAlgoOpenOrders |
| History | `GET /fapi/v1/allAlgoOrders` | `symbol` (required), `algoId`, `startTime`, `endTime`, `limit`, `recvWindow` | IP 5 | [C-TRADE] queryAllAlgoOrders |

- **History notes** [C-TRADE]:
  - If `algoId` is set, the call returns orders >= that id.
  - The window must be under 7 days (default: the last 7 days).
- **Retention, for query and history** [C-TRADE]:
  - Not found: orders `CANCELED`/`EXPIRED` with no fill once 3 days old.
  - Not found: any order once 90 days old.
- **Query note:** `algoId` "is self-increment for each specific symbol". [C-TRADE]

### Place params: `POST /fapi/v1/algoOrder`

Source for this section: [C-TRADE] newAlgoOrder (enums are at the end of that file), plus [TRADE] for required markers.

- **Required:**
  - `algoType` (only enum value: `CONDITIONAL`)
  - `symbol`
  - `side` (`BUY`/`SELL`)
  - `type` (`STOP_MARKET`, `TAKE_PROFIT_MARKET`, `STOP`, `TAKE_PROFIT`, `TRAILING_STOP_MARKET`; the connector enum also lists `LIMIT`/`MARKET`)
  - `timestamp`
  - On [TRADE], `quantity` is **not** marked required.
- **Optional:**
  - `positionSide`: default `BOTH` in one-way mode. `LONG`/`SHORT` in hedge mode, where it must be sent.
  - `timeInForce`: GTC, IOC, FOK, GTX, GTD, RPI. For `STOP`/`TAKE_PROFIT` it defaults to GTC.
  - `quantity`: "Cannot be sent with `closePosition`=`true`".
  - `price`.
  - `triggerPrice`: "Trigger price". The param is named `triggerPrice`, **not** `stopPrice`.
  - `workingType`: `MARK_PRICE` or `CONTRACT_PRICE`.
  - `priceMatch`.
  - `closePosition`: `"true"`/`"false"`. Close-All, used with STOP_MARKET or TAKE_PROFIT_MARKET.
  - `priceProtect`: `"true"`/`"false"`. Used with STOP_MARKET or TAKE_PROFIT_MARKET. On trigger, the gap between MARK_PRICE and CONTRACT_PRICE must not exceed the symbol's `triggerProtect` (from exchangeInfo).
  - `reduceOnly`: `"true"`/`"false"`. "Cannot be sent in Hedge Mode; cannot be sent with `closePosition`=`true`".
  - `activatePrice`, `callbackRate`: trailing stop only.
  - `clientAlgoId`: "A unique id among open orders. Automatically generated if not sent." Pattern **`^[\.A-Z\:/a-z0-9_-]{1,36}$`**, so 1–36 chars from `A-Z a-z 0-9 . : / _ -`.
  - `newOrderRespType`: ACK or RESULT.
  - `selfTradePreventionMode`.
  - `goodTillDate`.
  - `recvWindow`.
- **closePosition=true rules:**
  - When triggered, it closes the whole long position (if SELL) or short position (if BUY).
  - It cannot be combined with `quantity` or `reduceOnly`.
  - In hedge mode it cannot be used with BUY on LONG or SELL on SHORT.
- **Trigger rules:**
  - STOP/STOP_MARKET BUY: price >= triggerPrice. SELL: price <= triggerPrice.
  - TAKE_PROFIT* BUY: price <= triggerPrice. SELL: price >= triggerPrice.
  - "Price" means MARK_PRICE or CONTRACT_PRICE, per `workingType`.
- **`-2021` "Order would immediately trigger"** is documented for TRAILING_STOP_MARKET when `activatePrice` is on the wrong side. [C-TRADE]

**Example request, built for our case (not a doc example; param names per [C-TRADE]):**

```
POST /fapi/v1/algoOrder
algoType=CONDITIONAL&symbol=BTCUSDT&side=SELL&type=STOP_MARKET&triggerPrice=58000
&closePosition=true&workingType=MARK_PRICE&priceProtect=true&clientAlgoId=sl-7f3a2b
&timestamp=...&signature=...
```

- One-way mode: omit `positionSide` (defaults to BOTH) and do **not** send `reduceOnly` or `quantity`.

**Doc example request** [TRADE]: `algoType=CONDITIONAL, symbol=BNBUSDT, side=BUY, type=STOP_MARKET, timestamp=1770736694138`.

**Doc/connector example response, place** [C-TEST] newAlgoOrder (matches [TRADE]):

```json
{"algoId":2146760,"clientAlgoId":"6B2I9XVcJpCjqPAJ4YoFX7","algoType":"CONDITIONAL","orderType":"TAKE_PROFIT",
 "symbol":"BNBUSDT","side":"SELL","positionSide":"BOTH","timeInForce":"GTC","quantity":"0.01","algoStatus":"NEW",
 "triggerPrice":"750.000","price":"750.000","icebergQuantity":null,"selfTradePreventionMode":"EXPIRE_MAKER",
 "workingType":"CONTRACT_PRICE","priceMatch":"NONE","closePosition":false,"priceProtect":false,"reduceOnly":false,
 "activatePrice":"","callbackRate":"","createTime":1750485492076,"updateTime":1750485492076,"triggerTime":0,"goodTillDate":0}
```

- The doc example is inconsistent: the request sends `STOP_MARKET` but the response shows `orderType: TAKE_PROFIT`. [TRADE]
- The response names the type field `orderType`, not `type`, and the status field `algoStatus`, not `status`. [C-TYPES] new-algo-order-response.ts

**Query one, extra fields** [C-TYPES] query-algo-order-response.ts and [C-TEST] queryAlgoOrder:

- `actualOrderId` (string): the matching-engine orderId after trigger.
- `actualPrice`, `actualType`, `actualQty`, `tpOrderType`.
- Example values: `"algoStatus":"CANCELED","actualOrderId":"","actualPrice":"0.00000","actualType":"LIMIT","actualQty":"0.01"`.

**Open / history list items** [C-TYPES]:

- Same fields as query-one.
- Plus `tpTriggerPrice`, `tpPrice`, `slTriggerPrice`, `slPrice`.
- Without `actualType`/`actualQty`.

**Cancel response** [C-TEST] cancelAlgoOrder, also shown on [TRADE]:

```json
{"algoId":2146760,"clientAlgoId":"6B2I9XVcJpCjqPAJ4YoFX7","code":"200","msg":"success"}
```

- `code` is a **string** here.
- Cancel-all returns `{"code":200,"msg":"success"}` with a numeric code. [C-TYPES] cancel-all-algo-open-orders-response.ts

### Algo status values

Source: [UDS] "Event: Algo Order Update".

| Status | Meaning |
|---|---|
| `NEW` | placed, not yet triggered |
| `CANCELED` | canceled |
| `TRIGGERING` | condition met; forwarded to the matching engine |
| `TRIGGERED` | placed into the matching engine |
| `FINISHED` | the triggered order was filled or canceled in the matching engine |
| `REJECTED` | denied by the matching engine, for example a margin check failure |
| `EXPIRED` | canceled by the system, for example a GTE_GTC order after all positions on the symbol were closed |

### Can a working algo order be modified?

- **No.** "Modification of untriggered conditional orders is not supported." [CL 2025-11-06]
- No modify endpoint exists for algo orders. `PUT /fapi/v1/order` says "currently only LIMIT order modification is supported". [C-TRADE] modifyOrder; [TRADE]
- To change one: cancel and re-place.

---

## 2. User data stream

### listenKey lifecycle (USDⓈ-M)

- `POST /fapi/v1/listenKey` (start), `PUT /fapi/v1/listenKey` (keepalive), `DELETE /fapi/v1/listenKey` (close).
  - Each is weight 1, security type `USER_STREAM`: API key header only, no signature. [C-TRADE-sibling](https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/src/rest-api/modules/user-data-streams-api.ts); security types table in [GI]
- **Validity** [UDS]:
  - A listenKey is valid for 60 min after creation.
  - `PUT` extends it by 60 min. If PUT returns `-1125` ("This listenKey does not exist"), recreate it with POST.
  - `POST` on an account that already has an active key returns **the same key** and extends it.
  - `DELETE` closes the stream.
- **Keepalive interval:** the connector text says "It's recommended to send a ping about every 60 minutes". [user-data-streams-api.ts](https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/derivatives-trading-usds-futures/src/rest-api/modules/user-data-streams-api.ts)
  - That equals the expiry. Docs give no shorter figure. A ~30 min keepalive is our own safety margin, not a doc number.
- **Responses** [C-TYPES] start-user-data-stream-response; [CL 2024-04-19]:
  - Start returns `{"listenKey":"..."}`.
  - PUT has returned `{"listenKey":"..."}` too since 2024-04-25.
- The WebSocket API equivalents are `userDataStream.start`, `userDataStream.ping` and `userDataStream.stop`. [UDS]
- **Connection limit:** a single connection lives 24 h ("expect to be disconnected at the 24 hour mark"). [UDS]
- **Ping/pong:** the server pings every 3 min and disconnects if no pong arrives within 10 min. [CONN]
- **`listenKeyExpired` event** `{e, E, listenKey}`: no more events arrive until a valid key is used. [UDS]; [C-WS] listen-key-expired.ts
- **Ordering:** the same event type on one connection is strictly ordered by `T` and `E`. Use `E` across event types. [UDS]

### Stream URL: changed in 2026

- **New production base: `wss://fstream.binance.com/private`.** User data is at `/ws/<listenKey>`, for example `wss://fstream.binance.com/private/ws/<listenKey>`. [UDS]
- **2026-03-05:** the base URL was split into `/public`, `/market` and `/private`. [CL 2026-03-05]; [WSN]
- **2026-04-02:** legacy URLs were set to be decommissioned on **2026-04-23**. [CL 2026-04-02]
- **After that date** [WSN]; [CONN]:
  - Legacy `wss://fstream.binance.com/ws` and `/stream` connections "will ONLY be able to receive data from `/public`". Channels under `/market` and `/private` stop pushing.
  - **So the old listenKey URL `wss://fstream.binance.com/ws/<listenKey>` no longer delivers user data.** The listenKey mechanism itself is unchanged. Only the path changed.
- **Alternative `/private` forms** with event filtering and multiple keys [WSN]:
  - `wss://fstream.binance.com/private/ws?listenKey=<k>&events=ORDER_TRADE_UPDATE/ACCOUNT_UPDATE`
  - `wss://fstream.binance.com/private/stream?listenKey=<k1>&events=ORDER_TRADE_UPDATE&listenKey=<k2>&events=ACCOUNT_UPDATE`
  - JSON `SUBSCRIBE` with listenKey event items is also supported.
- **No WebSocket-API user-data subscription for futures:** the USDⓈ-M docs list no spot-style `userDataStream.subscribe`.
  - [WSAPI] says user data needs "a separate WebSocket connection".
  - The connector WS API exposes only `userDataStream.start/ping/stop`.

### `ALGO_UPDATE`

- Pushed when an algo order is created or changes status. [UDS]
- Top level: `e`="ALGO_UPDATE", `T` (transaction time), `E` (event time), `o` (object). [C-WS] algo-update.ts; catalog schema
- **`o` fields** (descriptions verbatim from the spec, via [C-WS] algo-update-o.ts):

| key | meaning |
|---|---|
| `caid` | Client Algo Id |
| `aid` | Algo Id |
| `at` | Algo Type |
| `o` | Order Type |
| `s` | Symbol |
| `S` | Side |
| `ps` | Position Side |
| `f` | Time in force |
| `q` | Quantity |
| `X` | **Algo Status** (values in the table in section 1) |
| `ai` | **Order Id**: the matching-engine order id |
| `ap` | Avg fill price in ME (only once triggered and placed in ME) |
| `aq` | Executed qty in ME (same) |
| `act` | Actual order type in ME (same) |
| `tp` | Trigger Price |
| `p` | Order Price |
| `V` | STP mode |
| `wt` | Working type |
| `pm` | Price match mode |
| `cp` | If Close-All |
| `pP` | Price protection on |
| `R` | reduce only |
| `tt` | Trigger time |
| `gtd` | GTD time |
| `rm` | **Algo order failed reason** |
| `ia` | activated (trailing only; live since 2026-08-21) |
| `spt` / `spv` / `splv` | CHASE-order sub-price fields (added 2026-11) |

- The docs render the payload only as a schema. No example JSON is shown, so the shape below is assembled from the field list:

```json
{"e":"ALGO_UPDATE","T":0,"E":0,"o":{"caid":"sl-7f3a2b","aid":2146760,"at":"CONDITIONAL","o":"STOP_MARKET","s":"BTCUSDT",
 "S":"SELL","ps":"BOTH","f":"GTC","q":"0","X":"TRIGGERED","ai":"<orderId>","ap":"0","aq":"0","act":"MARKET","tp":"58000",
 "p":"0","V":"NONE","wt":"MARK_PRICE","pm":"NONE","cp":true,"pP":true,"R":false,"tt":0,"gtd":0,"rm":"","ia":false}}
```

- **Trailing stops:** before trigger you may get two `NEW` events, first `ia:false`, then `ia:true`. [CL 2026-08-21]

### Triggered algo order → `ORDER_TRADE_UPDATE`

- **What the docs say:**
  - `TRIGGERED` means the order "has been successfully placed into the matching engine".
  - `FINISHED` means it filled or was canceled there.
  - `ALGO_UPDATE.o.ai` is that ME "Order Id". [UDS]; [C-WS]
  - REST query exposes the same link as `actualOrderId`. [C-TYPES]
  - `ORDER_TRADE_UPDATE` is pushed for every order created or status change. [UDS]
  - **So the link is `ALGO_UPDATE.o.ai` (= `actualOrderId`) == `ORDER_TRADE_UPDATE.o.i` (orderId).**
- **What the docs do not say:**
  - Which client order id (`c`) the triggered ME order carries, for example whether it equals `clientAlgoId`.
  - Whether `ORDER_TRADE_UPDATE` carries an `aid`/algoId field. The `ORDER_TRADE_UPDATE` schema has **no algo-id field**. [C-WS] order-trade-update-o.ts
  - What `o`/`ot` show for the ME order: the order types list still includes STOP_MARKET etc. `ALGO_UPDATE.act` gives the "actual order type in matching engine".
- **Needs a testnet check.**

### `ORDER_TRADE_UPDATE` key fields

Source: [C-WS] order-trade-update-o.ts; enums from [UDS].

- `s` symbol.
- `c` Client Order Id.
- `S` side.
- `o` order type.
- `f` TIF.
- `q` orig qty.
- `p` orig price.
- `ap` avg price.
- `sp` stop price.
- `x` **Execution Type**: NEW, CANCELED, CALCULATED (liquidation), EXPIRED, TRADE, AMENDMENT.
- `X` **Order Status**: NEW, PARTIALLY_FILLED, FILLED, CANCELED, EXPIRED, EXPIRED_IN_MATCH.
- `i` orderId.
- `l` last filled qty.
- `z` cumulative filled qty.
- `L` last filled price.
- `N` commission asset.
- `n` commission.
- `T` trade time.
- `t` trade id.
- `b`/`a` bid/ask notional.
- `m` maker side?
- `R` reduce only.
- `wt` working type.
- `ot` original order type.
- `ps` position side.
- `cp` close-all.
- `AP`/`cr` trailing fields.
- `pP` price protect.
- `si`/`ss` ignore.
- `rp` realized profit of the trade.
- `V` STP.
- `pm` price match.
- `gtd`.
- `er` expiry reason (0–9; 8 = "initial order has expired after the stop order is triggered").
- `M` modifyId (AMENDMENT only, since 2026-07-30).
- Liquidation: `c` = "autoclose-XXX". ADL: `c` = "adl_autoclose". [UDS]
- `TRADE_LITE` is a lower-latency event carrying fill fields only (`s,q,p,m,c,S,L,l,t,i`). [UDS]; [C-WS] trade-lite.ts

### `ACCOUNT_UPDATE`

Source: [UDS]; [C-WS] account-update*.ts; [CL 2026-08-07].

- **Top level:** `E`, `T`, `a`.
- **`a`:**
  - `m` reason: DEPOSIT, WITHDRAW, ORDER, FUNDING_FEE, ... (17 values, listed in [UDS]).
  - `B[]` balances.
  - `P[]` positions.
  - `S`: symbol, FUNDING_FEE events only, since 2026-08-07.
- **`B[]`:** `a` asset, `wb` wallet balance, `cw` cross wallet balance, `bc` balance change excluding PnL and commission.
- **`P[]`:** `s` symbol, `pa` position amount, `ep` entry price, `bep` breakeven price, `cr` (pre-fee) accumulated realized, `up` unrealized PnL, `mt` margin type, `iw` isolated wallet, `ps` position side.
- Only changed positions are pushed. Unfilled or canceled orders do not trigger the event. [UDS]

---

## 3. Testnet / demo: spike S1

- **Docs, current:**
  - "The REST base url for **testnet** is `https://demo-fapi.binance.com`".
  - "The Websocket base url for **testnet** is `wss://demo-fstream.binance.com`".
  - "Most of the endpoints can be used in the testnet platform." [GI]
- **API key** [QS]; FAQ "How to Test Functions on Binance Spot Testnet and Futures Demo Trading?" (updated 2025-10-06) https://www.binance.com/en/support/faq/detail/ab78f9a1b8824cf0a106b4229c76496d:
  - [QS]: "Futures Testnet ... only available via the API". It points to the **Futures Demo Trading** page, https://demo.binance.com/en/futures/BTCUSDT.
  - FAQ steps: log in at demo.binance.com, open API Management (https://demo.binance.com/en/my/settings/api-management), click "Create API".
- **Conflicting official sources:**
  - [WSAPI] still says the WS-API testnet is `wss://testnet.binancefuture.com/ws-fapi/v1`.
  - The official connector keeps **both** environments [C-CONST]:
    - `..._REST_API_TESTNET_URL = https://testnet.binancefuture.com`
    - `..._REST_API_DEMO_URL = https://demo-fapi.binance.com`
    - `..._WS_STREAMS_TESTNET_URL = wss://fstream.binancefuture.com`
    - No demo WS-streams constant.
  - Its README still links the "Futures Testnet" at https://testnet.binancefuture.com/.
  - So both hosts are referenced. The general-info doc names `demo-fapi` as *the* testnet.
- **`/private` path on demo:** the USDⓈ-M doc gives only the base `wss://demo-fstream.binance.com`.
  - The **Options** general-info page (same host) lists `wss://demo-fstream.binance.com/public/`, `/market/` and `/private/`. https://developers.binance.com/en/docs/products/derivatives-trading-options/general-info
  - By analogy, user data on demo is probably `wss://demo-fstream.binance.com/private/ws/<listenKey>`. **Not stated for USDⓈ-M.**
- **Does `/fapi/v1/algoOrder` work on testnet/demo?**
  - **No doc, change-log entry or announcement says either way.** The 2025-11-06 migration entry names no environment.
  - The only statement is the generic "most endpoints can be used". [GI]
  - CCXT (unofficial) routes demo trading to `demo-fapi.binance.com` and conditional orders to `fapiPrivatePostAlgoOrder`. That shows intent, not proof.
  - **Must be tested.**
- Demo trading is described as having the same features as live (Spot Demo Mode page; not stated for futures). https://developers.binance.com/en/docs/products/spot/demo-mode/general-info

---

## 4. Other endpoints we call

Weights and params below are from [C-TRADE] and the account/market modules of the same connector, unless noted.

| Endpoint | Params | Weight | Response / notes |
|---|---|---|---|
| `POST /fapi/v1/leverage` | `symbol`, `leverage`, `recvWindow` | 1 | `{leverage, maxNotionalValue, symbol}`. Max leverage is symbol-specific (`initialLeverage` of bracket 1 from `/fapi/v1/leverageBracket`); the fixed 125 cap was removed from docs 2026-10-09 [CL 2026-10-09] |
| `POST /fapi/v1/marginType` | `symbol`, `marginType` = `ISOLATED` or `CROSSED` | 1 | `{"code":200,"msg":"success"}`. Already set → **`-4046 NO_NEED_TO_CHANGE_MARGIN_TYPE` "No need to change margin type."** [ERR] |
| `GET /fapi/v1/positionSide/dual` | `recvWindow` | **30** | `{"dualSidePosition": true}`: true = hedge, false = one-way. Since the CM migration (2026-06-30), UM and CM **share** this setting; POST flips both and fails with -4067 / -4068 if either side has open orders or positions [C-TRADE] changePositionMode; [CMUM] |
| `POST /fapi/v1/order` | `symbol, side, type, positionSide, timeInForce, reduceOnly, quantity, price, newClientOrderId, newOrderRespType, priceMatch, selfTradePreventionMode, goodTillDate, recvWindow` | order limits 1 (10s) + 1 (1m); IP 0 | LIMIT needs `timeInForce`, `quantity`, `price`. MARKET needs `quantity`. TIF enum: GTC, IOC, FOK, **GTX** (post-only), GTD, RPI. `reduceOnly` "Cannot be sent in Hedge Mode". **`newClientOrderId` pattern `^[\.A-Z\:/a-z0-9_-]{1,36}$`**; over 36 chars gives `-4015`; duplicate gives `-4116` [ERR]. Since 2026-06-30 the placement ack **no longer carries `avgPrice`/`cumQuote`** [CMUM] |
| `GET /fapi/v1/order` | `symbol` (required), `orderId` or `origClientOrderId` | 1 | Fields: avgPrice, clientOrderId, cumQuote, executedQty, orderId, origQty, origType, price, reduceOnly, side, positionSide, status, stopPrice, closePosition, symbol, time, timeInForce, type, activatePrice, priceRate, updateTime, workingType, priceProtect, priceMatch, selfTradePreventionMode, goodTillDate. Same 3-day / 90-day retention as algo orders |
| `DELETE /fapi/v1/order` | `symbol`, `orderId` or `origClientOrderId` | 1 | Order object. Not found gives `-2011` "Unknown order sent" [ERR] |
| `GET /fapi/v1/openOrders` | `symbol` (optional) | 1 with symbol; 40 without | array |
| `GET /fapi/v3/positionRisk` | `symbol` (optional) | 5 | Only symbols with a position or open orders. Fields: `symbol, positionSide, positionAmt, entryPrice, breakEvenPrice, markPrice, unRealizedProfit, liquidationPrice, isolatedMargin, notional, marginAsset, isolatedWallet, initialMargin, maintMargin, positionInitialMargin, openOrderInitialMargin, adl, bidNotional, askNotional, updateTime`. **No leverage or marginType field in v3** (check `/fapi/v1/symbolConfig` if needed; not verified here) |
| `GET /fapi/v1/userTrades` | `symbol` (required), `orderId`, `startTime`, `endTime`, `fromId`, `limit` (default 500, max 1000 [TRADE]) | 5 | Window **≤ 7 days**; default is the last 7 days; `fromId` cannot be combined with start/end; **only the past 3 months** (was 6 until 2026-08-26 [CL 2026-08-26]). Fields: `buyer, commission, commissionAsset, id, maker, orderId, price, qty, quoteQty, baseQty, marginAsset, realizedPnl, side, positionSide, symbol, pair, time` (`pair`, `baseQty`, `marginAsset` added 2026-08-05) |
| `GET /fapi/v1/time` | none | 1 | `{"serverTime": ...}` |

### Error codes

Source: [ERR] unless noted.

- `-1021 INVALID_TIMESTAMP`: "Timestamp for this request is outside of the recvWindow." / "...was 1000ms ahead of the server's time."
- `-5028 ME_RECVWINDOW_REJECT`: the matching engine also checks recvWindow.
- `-2011 CANCEL_REJECTED`: "Unknown order sent" (cancel of an order not in the book).
- `-2013 NO_SUCH_ORDER`: "Order does not exist."
- `-2019 MARGIN_NOT_SUFFICIEN` (sic): "Margin is insufficient."
- `-4164 MIN_NOTIONAL`: "Order's notional must be no smaller than %s (unless you choose reduce only)".
- `-4120 STOP_ORDER_SWITCH_ALGO`.
- `-2021 ORDER_WOULD_IMMEDIATELY_TRIGGER`.
- `-2022 REDUCE_ONLY_REJECT`.
- `-4061 POSITION_SIDE_NOT_MATCH`.
- `-4059 NO_NEED_TO_CHANGE_POSITION_SIDE`.
- `-1125 INVALID_LISTEN_KEY`.
- `-1008`: throttled. Reduce-only / close-position orders are exempt. [GI]
- **`-5022 GTX_ORDER_REJECT`** ("Post Only order will be rejected"): this is an **error response, not an EXPIRED order**. [CL 2023-03-08], release 2023-03-22:
  - Since that release, a GTX order that would take "will get rejected directly and receive error response".
  - There is "no `order_trade_update` message", and the order "can't be found in `GET /fapi/v1/order`".
  - Before the release it was NEW followed by EXPIRED.
- **HTTP 503 "Unknown error, please check your request or try again later."**: the execution status is **unknown** and may have succeeded. Reconcile via WS or a query before retrying. [GI]

### Signing

- **Header:** `X-MBX-APIKEY`. [GI]
- **HMAC** [GI]:
  - SIGNED = TRADE and USER_DATA.
  - `signature` = HMAC-SHA256(secretKey, totalParams), where totalParams = query string concatenated with the request body.
  - Hex output; not case sensitive.
  - Must be the last parameter.
- **`timestamp`:** ms, required. [GI]
- **`recvWindow`:** default **5000**. Accept rule: `timestamp < serverTime + 1000 && serverTime - timestamp <= recvWindow`. [GI]
  - **Max:** the USDⓈ-M general-info gives no maximum.
  - On [TRADE], `POST /fapi/v1/order` and `/algoOrder` show no max, but "Place Multiple Orders" shows **max 60000**. The wallet `apiRestrictions` doc also shows max 60000.
  - Treat **60000** as the cap. This is ambiguous for single-order endpoints.
- **RSA** keys are supported (PKCS#8; signature base64 then URL-encoded). [GI]
- **Ed25519** [WSAPI]:
  - Documented for USDⓈ-M in the **WebSocket API**: `session.logon` accepts "Only Ed25519 keys", and there is a "SIGNED request example (Ed25519)".
  - The REST general-info page shows only HMAC and RSA examples.
  - The official connector's shared signer signs REST requests with RSA **or ED25519** private keys (https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/common/src/utils.ts).
  - So Ed25519 is very likely accepted on fapi REST, but the **futures REST docs do not say so explicitly**.

### CM–UM integration (2026-06-30), side effects on a UM adapter

Source: [CMUM].

- UM and CM share one IP weight budget: **2400/min**.
- They also share one order budget: **1200/min and 300/10s**.
- `dualSidePosition` is shared.
- `/fapi/v1/userTrades`, `/allOrders` and `/forceOrders` can now return both UM and CM data. [CL 2026-08-05]

---

## 5. Key restriction check: `GET /sapi/v1/account/apiRestrictions`

Source: https://developers.binance.com/docs/wallet/account/api-key-permission (rendered 2026-12-06); [wallet connector](https://github.com/binance/binance-connector-js/blob/157fff5676ae8750bb1c77cf9ada54dfbee500d0/clients/wallet/src/rest-api/modules/account-api.ts).

- **Host:** `https://api.binance.com`. Mirrors `api-gcp`, `api1`–`api4` also work.
- **Weight:** IP 1.
- **Security:** USER_DATA (signed).
- **Params:** `timestamp`, `recvWindow` (max 60000).
- **Response** (doc example):

```json
{"ipRestrict":false,"createTime":1623840271000,"enableReading":true,"enableWithdrawals":false,"enableInternalTransfer":true,
 "enableMargin":false,"enableFutures":false,"permitsUniversalTransfer":true,"enableVanillaOptions":false,"enableFixApiTrade":false,
 "enableFixReadOnly":true,"enableSpotAndMarginTrading":false,"enablePortfolioMarginTrading":true}
```

- **Notes:**
  - `enableFutures` is false if the key was created before the Futures account was opened, or if portfolio margin is enabled.
  - Withdrawals via API require an IP restriction.
  - The old `tradingAuthorityExpirationTime` field no longer appears in the doc or the connector type.
- **Testnet/demo:**
  - No official doc lists a testnet or demo host for `/sapi`. The wallet connector defines only `WALLET_REST_API_PROD_URL = https://api.binance.com` [C-CONST].
  - The Spot Demo Mode page maps only `https://api.binance.com/api` → `https://demo-api.binance.com/api` and does not mention `/sapi`.
  - The futures demo hosts are `fapi` only.
  - **Conclusion:** this check is production-only per the docs. Skip or mock it in demo.

---

## 6. CCXT (spike S3, note only)

- **Yes.** In ccxt master (`package.json` 4.5.96), `binance.createOrder` routes conditional linear (USDⓈ-M) orders through the algo API. https://github.com/ccxt/ccxt/blob/master/ts/src/binance.ts
  - An order is conditional if the params contain any of `triggerPrice`, `stopPrice`, `stopLossPrice`, `takeProfitPrice`, `trailingPercent`, `callbackRate` or `trailingDelta`.
  - Such orders set `algoType='CONDITIONAL'` and call `fapiPrivatePostAlgoOrder`.
  - Query, cancel, open and history use `fapiPrivateGetAlgoOrder`, `fapiPrivateDeleteAlgoOrder`, `fapiPrivateGetOpenAlgoOrders` and `fapiPrivateGetAllAlgoOrders`.
  - `-4120` maps to `InvalidOrder`.
- CCXT keeps both `testnet.binancefuture.com` (sandbox) and `demo-fapi.binance.com` (`enableDemoTrading`) URLs.

---

## Uncertain / needs a testnet check

1. **Does `POST /fapi/v1/algoOrder` (and query, cancel, openAlgoOrders) work on `demo-fapi.binance.com`, and on `testnet.binancefuture.com`?** No official statement either way.
2. **Which testnet is canonical:** `demo-fapi` / `demo-fstream` (general-info) vs `testnet.binancefuture.com` / `fstream.binancefuture.com` (WS-API page and connector constants). Check that a demo.binance.com key works on each.
3. **User-data WS path on demo:** is it `wss://demo-fstream.binance.com/private/ws/<listenKey>`? This is inferred from the Options page. Does the bare `/ws/<listenKey>` still deliver on demo?
4. **Triggered algo → ME order linkage:** confirm `ALGO_UPDATE.o.ai` == `ORDER_TRADE_UPDATE.o.i`. Find out what `c` (client id) the ME order gets, whether it relates to `clientAlgoId`, and what `o`/`ot` show (MARKET vs STOP_MARKET). Also check the event order: ALGO_UPDATE TRIGGERING → TRIGGERED → ORDER_TRADE_UPDATE NEW/TRADE → ALGO_UPDATE FINISHED.
5. **`/private/ws/<listenKey>` vs `/private/ws?listenKey=..&events=..`:** do both forms deliver all event types? Does `ALGO_UPDATE` need to be listed in `events=` when that form is used?
6. **recvWindow max** for `/fapi/v1/order` and `/algoOrder`: 60000 is assumed, not stated for these endpoints.
7. **Ed25519 on fapi REST:** the connector supports it, but the docs show it only for the WS API.
8. **`clientAlgoId` uniqueness scope:** docs say "unique among open orders". Can it collide with `newClientOrderId` values of regular orders?
9. **Rejected-on-trigger handling:** confirm `X=REJECTED` with `rm` text arrives via `ALGO_UPDATE`, since CONDITIONAL_ORDER_TRIGGER_REJECT is deprecated.
10. **Doc example inconsistency** on New Algo Order: the request says STOP_MARKET, the response says TAKE_PROFIT. Rely on the field names, not the example values.
