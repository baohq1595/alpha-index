"""Record closed 1h klines from the public USDT-M futures endpoint (no keys) into JSON-lines bar files.

Usage (from the repo root):
  uv run --project apps/analysis-worker python tools/ta-fixtures/record_bars.py \
      --symbol BTCUSDT --tf 1h --start 2024-12-01 --end 2026-12-01 --out tools/ta-fixtures/data/BTCUSDT-1h.jsonl

Each line: {"openTime","closeTime","open","high","low","close","volume","quoteVolume"} with prices as the
exchange's decimal strings. The range is fixed by --start/--end, so re-running gives the same file.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from datetime import datetime, timezone

BASE = "https://fapi.binance.com/fapi/v1/klines"
TF_MS = {"15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}


def ms(day: str) -> int:
    return int(datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp() * 1000)


def canon(s: str) -> str:
    """Exchange strings carry trailing zeros ("97000.10"); store the canonical form."""
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return s or "0"


def fetch(symbol: str, tf: str, start: int, end: int) -> list[dict]:
    out: list[dict] = []
    cur = start
    while cur < end:
        url = f"{BASE}?symbol={symbol}&interval={tf}&startTime={cur}&endTime={end - 1}&limit=1500"
        req = urllib.request.Request(url, headers={"User-Agent": "ta-fixtures/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            rows = json.load(r)
        if not rows:
            break
        for k in rows:
            if k[6] >= end:  # only bars closed before the end of the range
                continue
            out.append({
                "openTime": k[0], "closeTime": k[6], "open": canon(k[1]), "high": canon(k[2]), "low": canon(k[3]),
                "close": canon(k[4]), "volume": canon(k[5]), "quoteVolume": canon(k[7]),
            })
        cur = rows[-1][0] + TF_MS[tf]
        time.sleep(0.25)
    # de-duplicate and check continuity
    seen: dict[int, dict] = {b["openTime"]: b for b in out}
    bars = [seen[k] for k in sorted(seen)]
    gaps = sum(1 for a, b in zip(bars, bars[1:]) if b["openTime"] - a["openTime"] != TF_MS[tf])
    print(f"{symbol} {tf}: {len(bars)} bars, {gaps} gaps", flush=True)
    return bars


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--symbol", required=True)
    p.add_argument("--tf", default="1h")
    p.add_argument("--start", required=True)
    p.add_argument("--end", required=True)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    bars = fetch(a.symbol, a.tf, ms(a.start), ms(a.end))
    with open(a.out, "w") as f:
        for b in bars:
            f.write(json.dumps(b, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
