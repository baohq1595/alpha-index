# Exchange outage

**Symptoms.** `/status` shows the venue `DOWN`; log lines `venue request failed` with `status` 5xx or none;
`VENUE_UNAVAILABLE` in job errors (`reconcile`, `time-sync`, `candle-sync:<venue>`); stale-data alerts; Binance's
status or announcement pages report an incident.

**What the desk does on its own.**
- Stops already on the exchange keep working through most incidents; the exchange runs them, not the desk.
- Stale feeds block new entries on the affected coins (`STALE_FEED`).
- Signed requests retry 5xx answers with backoff. A send that fails is queried, never resent (see
  [stuck-order.md](stuck-order.md)).
- Streams reconnect with backoff; a user-stream reconnect runs a reconciliation.
- HTTP 418 on the trading API (IP ban) moves trading to `HALTED` with the alert `IP banned`.

## Steps

1. Send `/halt` (trading state `REDUCING`): no new entries until the exchange is healthy again. Exits and stops still
   work.
2. Keep the server running. Do not restart it during the outage: startup loads instruments and, in live mode, syncs
   the clock over REST, and the process exits with `startup failed` when the exchange does not answer.
3. Check open positions on the exchange's app or website if it answers, and their stops. If the trading API is down
   but the app works, close by hand there only if the risk cannot wait; then read the hand-close note in
   [server-down-open-positions.md](server-down-open-positions.md).
4. When the exchange is back:
   - `/status`: feeds `ok`, job `reconcile` ok with no error;
   - `/pos`: every trade has a stop;
   - alerts after the recovery: `RECON_*`, `ORDER_UNKNOWN`, `STOP_DEAD`.
5. Send `/resume`. In live mode it runs a reconciliation and refuses unless clean (only from `HALTED`; from
   `REDUCING` it applies at once).
6. If `IP banned`: wait until the time in the alert, then `/resume`. Repeated 418s mean the desk is sending too
   many requests; open an issue with the log lines `venue request failed` around the ban.

Hyperliquid: the same steps. Its execution has no server-time endpoint, and its stop-move rate is bounded by the
address budget (`Hyperliquid address budget low` alert).
