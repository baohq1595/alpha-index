# Restart

**Safe at any time in live mode, with care.** Stops live on the exchange, not in the process. On start, the live
desk runs the live guard, syncs the clock with Binance, then runs a reconciliation pass before any card can execute:
every open trade gets a working stop first, positions nobody here opened are adopted with a stop, orders lost in a
crash are marked `NOT_ON_VENUE`.

**Avoid** the first minute after a bar close (`:00`, and 00:00 UTC for daily bars): scans, exits and the candle sync
run then. Do not restart during an exchange outage: startup reads instruments over REST and fails without them
(see [exchange-outage.md](exchange-outage.md)).

## Steps

1. Note the state before: `/status` and `/pos` (Telegram, web command bar or `POST /api/command`).
2. Stop the server with SIGTERM (clean shutdown: timers, streams, the analysis worker):
   - started by hand: `kill <pid>` with the pid from `lsof -nP -iTCP:8790 -sTCP:LISTEN`. Avoid
     `pkill -f apps/server/src/main.ts` when a second server (another checkout) runs on this machine: it stops both.
   - under the deploy plan's systemd unit (`alpha-desk`, once installed): `sudo systemctl restart alpha-desk`, then
     skip to step 4.
3. Start it:
   ```bash
   nohup node --import tsx apps/server/src/main.ts >> data/logs/server-local.log 2>&1 &
   ```
   On a Mac, `nohup caffeinate -i node --import tsx …` keeps the machine awake. Without Telegram set up, put
   `NOTIFIERS=` in `.env`.
4. Watch the start. Each of these lines appears once per start:
   ```bash
   tail -f data/logs/server-local.log | grep -E 'live execution ready|live desk ready|paper desk ready|server listening|startup failed|invalid configuration|live guard failed'
   ```
   - `invalid configuration:` (plain text, exit code 2): fix `.env`; the message names the key.
   - `live guard failed: not starting the live desk`: the log lists each failure (key restrictions, `LIVE_CONFIRM`,
     `live.db`, starting capital). Fix and start again.
   - `live execution ready` carries `offsetMs` and `entriesRefused`; a non-null `entriesRefused` means the clock is
     off (see [clock-skew.md](clock-skew.md)).
5. Check:
   - `/status`: feeds `ok`, job `reconcile` ok with no error, trading state as before.
   - `/pos`: every open trade shows a stop; none shows **no working stop**.
   - Alerts after the start: `RECON_STOP_PLACED` (a stop was missing and is placed), `RECON_ADOPTED` (see
     [unknown-position.md](unknown-position.md)), `RECON_MISMATCH` (see [server-down-open-positions.md](server-down-open-positions.md)).
6. If the restart was for an update with a migration, take a snapshot before step 2:
   `pnpm backup snapshot --db live` (see [restore-from-backup.md](restore-from-backup.md)). Migrations only go forward.
