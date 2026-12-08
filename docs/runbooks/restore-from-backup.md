# Restore from backup

**Where the backups are.** The server takes `VACUUM INTO` snapshots: the trading DB of its mode every hour (48
hourly and 30 daily kept), `market.db` once a day (`BACKUP_MARKET_KEEP` kept, default 1). Folder:
`BACKUP_DIR`, default `DATA_DIR/backups`, one folder per DB, files `<db>-YYYYMMDDTHHMMZ.db` (UTC). Every file there
passed a read-only integrity check when it was written. When both `BACKUP_OFFSITE_*` commands are set, the newest
trading snapshot is also encrypted and copied off the machine once a day, as `<file>.enc`.

Health: jobs `backup:<db>` and `backup-offsite` in `/status`; a failure sends `Backup failed` or
`Off-machine backup failed`.

## Steps

1. Stop the server ([restart.md](restart.md), step 2). Never replace a DB file while the server runs.
2. Pick the snapshot: the newest one taken before the damage.
   ```bash
   pnpm backup list
   ```
   From the off-machine copy instead: fetch the `.enc` file with the same tool the upload command uses (for
   example `rclone copyto offsite:alpha-backups/live-20261208T1030Z.db.enc /tmp/live.db.enc`), then decrypt it with
   the private key: `age -d -i <identity file> -o /tmp/live-20261208T1030Z.db /tmp/live.db.enc`, or
   `openssl enc -d -aes-256-cbc -pbkdf2 -pass file:<pass file> -in /tmp/live.db.enc -out /tmp/live-20261208T1030Z.db`.
3. Check it (read-only):
   ```bash
   pnpm backup check data/backups/live/live-20261208T1030Z.db           # trading DB: full integrity check
   pnpm backup check data/backups/market/market-20261208T0230Z.db --quick
   ```
   It prints `ok`, the check messages, `schemaVersion` and the table count, and exits 1 when the check fails. Pick an
   older snapshot if it fails.
4. Keep the damaged files, then put the snapshot in place:
   ```bash
   mkdir -p data/broken
   for f in data/live.db data/live.db-wal data/live.db-shm; do [ -e "$f" ] && mv "$f" data/broken/; done
   cp data/backups/live/live-20261208T1030Z.db data/live.db
   chmod 600 data/live.db
   ```
   A snapshot is a complete database with no `-wal` file.
5. Schema: migrations run forward at startup, so a snapshot older than the code is upgraded. The server refuses a DB
   newer than the code; then check out the code that wrote it (`schemaVersion` from step 3 is the last migration
   applied).
6. Live trading DB only: the restored DB does not know trades opened after the snapshot time. Before starting,
   compare with the exchange (Binance app: Positions and Open Orders):
   - a position opened after the snapshot: close it in the app and cancel its orders, or expect the reconciler to
     adopt it as an external trade ([unknown-position.md](unknown-position.md)); its old orders then show as
     `unknown_order:<clientId>` mismatches, to cancel in the app;
   - trades in the snapshot that closed since are synced from the exchange on the first pass (`RECON_SYNCED_FLAT`).
7. Start the server and check `/status`, `/pos` and `/pnl`. The ledger statistics can be recomputed read-only:
   ```bash
   pnpm ledger-check -- --trading-db data/live.db --market-db data/market.db
   ```
8. `market.db` restored from a daily copy misses the bars since that copy. With the server stopped, fill the gap:
   `pnpm backfill -- --venue binance-usdm --tf 1h,4h,1d --since <snapshot date>`, then
   `pnpm analysis-backfill -- --venue binance-usdm --tf 1d --universe perp_core`. A lost `market.db` with no copy is
   rebuilt the same way from 2021 (hours).

## Snapshot by hand

Before an update with a migration, or before any manual change to a DB:

```bash
pnpm backup snapshot --db live       # or --db paper, --db market; same folders and names as the job
```

It works while the server runs (a consistent copy of a live WAL database), and it checks the copy.
