# Unknown position on the exchange

**What the desk does on its own (perps, live).** Each reconciliation pass (startup, every 30 s, after a user-stream
reconnect) looks for positions with no local trade. It adopts each one as an `external` trade, places a reduce-only
stop 5% from the mark, and alerts `EXTERNAL_POSITION` and `RECON_ADOPTED` (trade id, instrument, quantity, stop). If
the adoption fails, the reconciler reports `RECON_MISMATCH` with the key `external:<instrument>` and halts the desk
after 5 minutes. Spot balances are never adopted (the owner's own coins are not a trade).

## Steps

1. Read the alert: trade id, instrument, quantity, stop price. Or list recent adoptions:
   ```bash
   sqlite3 -readonly data/live.db "SELECT datetime(ts/1000,'unixepoch'), detail_json FROM audit_log WHERE action='trade.adopt' ORDER BY ts DESC LIMIT 5"
   ```
2. Find where it came from:
   - an order placed by hand in the Binance app or another tool on the same account;
   - a second process trading with the same keys (another checkout's server, a script);
   - a trade of this desk missing from the DB after a restore ([restore-from-backup.md](restore-from-backup.md)).
   Stop the second source before anything else, or the next position comes back the same way.
3. Decide:
   - **Close it:** web desk Close on the trade, or
     `curl -s -X POST -H "Authorization: Bearer $TOKEN" $API/api/trades/<trade id>/close`. The desk closes it
     reduce-only and cancels its stop.
   - **Keep it:** it is now a desk trade with a stop 5% from the mark; check the stop level on the web desk and move
     it if needed.
4. If the adoption failed (`external:<instrument>` mismatch): close the position in the Binance app with its orders.
   There is no local trade, so the mismatch clears on the next pass. If the desk halted meanwhile, `/resume`.
5. Check `/pos` and `/status`.
