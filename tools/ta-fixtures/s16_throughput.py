"""S16: can one worker keep up when every timeframe closes at once for 100 instruments?

Spawns the real worker exactly as the adapter does (`uv run --frozen --project apps/analysis-worker worker`, from the
repo root), waits for its first ping, then sends 400 compute requests (100 instruments x 15m/1h/4h/1d, window 1,000)
over the JSON-lines protocol, one in flight at a time like the adapter, and reports the wall time. With --workers N
the 400 requests are split across N workers.

The 100 instruments are 1,000-bar slices of the recorded BTC and ETH 1h series at different offsets, re-stamped on
each timeframe's grid (the maths cost depends on the bar count, not on the symbol).

  uv run --project apps/analysis-worker python tools/ta-fixtures/s16_throughput.py [--workers 1 2]
"""
from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path

from fixturelib import DATA, SYMBOLS, load_jsonl

REPO = Path(__file__).resolve().parents[2]
CMD = ["uv", "run", "--frozen", "--project", "apps/analysis-worker", "worker"]
TF_MS = {"15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}
W = 1000


def requests() -> list[str]:
    series = [load_jsonl(DATA / f"{s}-1h.jsonl") for s in SYMBOLS]
    out = []
    for i in range(100):
        src = series[i % 2]
        off = (i // 2) * 300
        win = src[off:off + W]
        for tf, ms in TF_MS.items():
            t0 = 1_700_000_000_000 // ms * ms
            bars = [{**b, "openTime": t0 + j * ms, "closeTime": t0 + (j + 1) * ms - 1} for j, b in enumerate(win)]
            out.append(json.dumps({"id": len(out), "op": "compute", "instrument": f"x:SYM{i:03d}USDT", "tf": tf,
                                   "version": "analysis@1.0.0", "bars": bars}))
    return out


def run_worker(lines: list[str], lat: list[float], ready: threading.Barrier) -> None:
    p = subprocess.Popen(CMD, cwd=REPO, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    assert p.stdin and p.stdout
    p.stdin.write(json.dumps({"id": -1, "op": "ping"}) + "\n")
    p.stdin.flush()
    p.stdout.readline()
    ready.wait()
    for line in lines:
        t = time.perf_counter()
        p.stdin.write(line + "\n")
        p.stdin.flush()
        r = json.loads(p.stdout.readline())
        lat.append(time.perf_counter() - t)
        if not r["ok"]:
            raise SystemExit(r["error"])
    p.stdin.close()
    p.wait()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, nargs="+", default=[1, 2])
    a = ap.parse_args()
    reqs = requests()
    mb = sum(len(r) for r in reqs) / 1e6
    print(f"{len(reqs)} requests, {mb:.1f} MB of request JSON", file=sys.stderr)
    for n in a.workers:
        lat: list[float] = []
        parts = [reqs[i::n] for i in range(n)]
        ready = threading.Barrier(n + 1)
        threads = [threading.Thread(target=run_worker, args=(part, lat, ready)) for part in parts]
        for th in threads:
            th.start()
        ready.wait()  # every worker is up (start-up is not counted)
        t = time.perf_counter()
        for th in threads:
            th.join()
        total = time.perf_counter() - t
        lat.sort()
        print(json.dumps({"workers": n, "requests": len(lat), "total_s": round(total, 2),
                          "per_request_ms": {"p50": round(statistics.median(lat) * 1000, 1),
                                             "p90": round(lat[int(len(lat) * 0.9)] * 1000, 1),
                                             "max": round(lat[-1] * 1000, 1)}}))


if __name__ == "__main__":
    main()
