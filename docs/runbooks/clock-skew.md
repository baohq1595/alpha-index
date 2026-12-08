# Clock skew

**Alert.** `Clock skew on <venue>: local clock is N ms behind/ahead of <venue> server time (limit 500 ms)` (high).
Live desk only, Binance execution venues.

**What the desk does on its own.** New entries are refused with the reason code `CLOCK_SKEW`: new cards are drafted
as rejected, an Approve is refused by its fresh risk check, and the broker refuses to open. Exits, stop moves,
protection, reconciliation and `/panic` keep working. While refused, the offset is measured again every 60 s (job
`clock-skew:<venue>`), and the `time-sync` job shows an error. When the offset is back under 500 ms, entries are
allowed again and the alert `Clock skew cleared` is sent. At startup, entries stay refused until the first
measurement under 500 ms.

## Steps

1. Check the host's time sync:
   - Linux: `chronyc tracking` (offset should be under 10 ms) and `timedatectl` (`System clock synchronized: yes`);
   - macOS: `sntp time.apple.com`.
2. Compare with Binance directly:
   ```bash
   node -e "fetch('https://fapi.binance.com/fapi/v1/time').then(r=>r.json()).then(j=>console.log(j.serverTime-Date.now(),'ms'))"
   ```
   This includes half a round trip of error.
3. Fix the host clock: on Linux, `sudo systemctl restart chrony` and wait for `chronyc tracking` to settle; on a Mac,
   turn "Set time and date automatically" off and on. A VPS whose clock keeps drifting needs a provider ticket.
4. Wait up to a minute for `Clock skew cleared`. No restart is needed.
5. Cards refused during the skew are not retried: approve a new card if the setup still holds.
