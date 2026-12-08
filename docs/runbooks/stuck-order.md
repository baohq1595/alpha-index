# Stuck order

**What the desk does on its own.**
- A send that throws (timeout, 5xx) marks the order `unknown` and queries it by client id every second for 10 s; it is
  never sent twice. If no answer comes, the alert is `ORDER_UNKNOWN` and the order stays `unknown`.
- Every reconciliation pass (startup, every 30 s in live mode, after a user-stream reconnect) queries each order in
  `intent`, `submitting` or `unknown`. An order the exchange does not know becomes `rejected` with `NOT_ON_VENUE`.
- Orders with the desk's client id (`trd_…-en|sl|tp1|tp2|x-…`) whose trade is closed are cancelled
  (`RECON_ORPHAN_CANCELLED`). One with no local trade at all is a mismatch `unknown_order:<clientId>`.
- A stop that is rejected or expires while the position is open closes the trade (`STOP_DEAD`); a stop cancelled
  outside the desk is replaced at once (`STOP_CANCELLED_OUTSIDE`).

## Steps

1. Find the order and its trade:
   ```bash
   sqlite3 -readonly data/live.db "SELECT o.client_id, o.role, o.state, o.last_error, t.id, t.state, t.symbol
     FROM orders o JOIN trades t ON t.id = o.trade_id
     WHERE o.state IN ('intent','submitting','unknown','working','partially_filled') ORDER BY o.updated_at"
   ```
2. Wait one reconciliation pass (30 s) and run the query again. Most `unknown` orders resolve here.
3. Check the order on the exchange by its client id (Binance app: Futures, Open Orders and Order History; a stop is
   a conditional order whose client algo id is the desk's client id). Compare with the row:
   - on the exchange and working, row still `unknown`: the next pass applies it; if it does not within a few minutes,
     look for `SYNC_FAILED` or `RECON_SYNC_FAILED` alerts and `venue request failed` log lines.
   - not on the exchange, row `working`: the next pass marks it; a missing stop is placed again for an open position
     (`RECON_STOP_PLACED`).
   - an entry left working that should not fill: close the trade from the desk (web desk Close, or
     `curl -s -X POST -H "Authorization: Bearer $TOKEN" $API/api/trades/<trade id>/close`). The close cancels what
     is left.
4. If the trade has a position and `/pos` shows **no working stop** for more than one pass: send `/halt`, then close
   the trade from the desk (step 3) or `/panic`. Do not place a stop by hand in the exchange app: the desk does not
   know its id and the reconciler treats it as foreign.
5. An `unknown_order:<clientId>` mismatch halts the desk after 5 minutes (`reconMismatchHaltMs`). Cancel that order in
   the Binance app if the desk did not place it in this DB (an order from another DB or a test run), then `/resume`.
