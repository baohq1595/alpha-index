#!/bin/bash
# One Binance USDT-M testnet run on this Mac (WP-32), recorded. GitHub-hosted runners get HTTP 451 from Binance, so the
# owner starts it from the web desk (Testnet page, POST /api/testnet/run) or by hand. A run is green only if the suite
# exits 0, the bracket test ran (5 passed) and /panic was flat in under 5 s: a skipped run (no key) is red.
# Writes the log to data/testnet/nightly/<local time>.log and one JSON line to data/testnet/nights.jsonl.
set -u
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
unset CI
NIGHTS="$REPO/data/testnet/nights.jsonl"

OUT="$REPO/data/testnet/nightly"
mkdir -p "$OUT"
STAMP="$(date +%Y-%m-%dT%H-%M-%S)"
LOG="$OUT/$STAMP.log"
echo "log: ${LOG#$REPO/}"
START=$(date +%s)
pnpm testnet-suite 2>&1 | perl -pe 'BEGIN { $| = 1 } s/\e\[[0-9;]*m//g' >"$LOG"
CODE=${PIPESTATUS[0]}
SECS=$(( $(date +%s) - START ))
num() { grep -oE "$1" "$LOG" | grep -oE '[0-9]+' | tail -1; }
PASSED=$(num 'Tests +[0-9]+ passed'); PASSED=${PASSED:-0}
FAILED=$(num '[0-9]+ failed'); FAILED=${FAILED:-0}
PANIC=$(num '"panicMs":[0-9]+')
GREEN=false
if [ "$CODE" -eq 0 ] && [ "$PASSED" -ge 5 ] && [ -n "$PANIC" ] && [ "$PANIC" -lt 5000 ]; then GREEN=true; fi
printf '{"date":"%s","ts":"%s","green":%s,"exit":%d,"passed":%d,"failed":%d,"panicMs":%s,"secs":%d,"commit":"%s","log":"%s"}\n' \
  "$(date +%Y-%m-%d)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$GREEN" "$CODE" "$PASSED" "$FAILED" "${PANIC:-null}" "$SECS" \
  "$(git rev-parse --short HEAD)" "${LOG#$REPO/}" >>"$NIGHTS"
echo "green=$GREEN exit=$CODE passed=$PASSED failed=$FAILED panicMs=${PANIC:-none} log=${LOG#$REPO/}"
[ "$GREEN" = true ]
