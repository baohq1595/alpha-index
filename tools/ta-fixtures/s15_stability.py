"""S15: how stable are smartmoneyconcepts events on a causal window?

Runs the worker's compute() bar by bar (window = the last 1,000 closed bars, exactly the live request) over the
2-year recordings and tracks every event id:

- lag      = (first close at which it was reported - drawnAt) in bars: the report lag a live consumer sees
- vanished = reported at some close, then missing at a later close while its drawnAt was still in the newer half
             of the window (so the window edge is not the reason): the library withdrew it
- final_absent = missing at the last close at which it was still eligible (withdrawn for good)
Events already present in the first window (drawn before the run started) are left out.

- repriced = reported with a different price/top/bottom at a later close

  uv run --project apps/analysis-worker python tools/ta-fixtures/s15_stability.py [--swing-length-1h 5] [--limit N]

Needs data/<SYM>-1h.jsonl from record_bars.py (2024-12-01 .. 2026-12-01). Writes results/s15-<SYM>-sl<k>.json.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from fixturelib import DATA, ROOT, SYMBOLS, VENUE, load_jsonl

H = 3_600_000


def run(job: tuple[str, int, int | None]) -> dict:
    symbol, sl, limit = job
    from analysis_worker import features

    features.SPEC["swingLength"]["1h"] = sl
    features.SPEC["liquidity"]["emit"] = True  # measure sweeps too (analysis@1.0.0 leaves them out after this spike)
    bars = load_jsonl(DATA / f"{symbol}-1h.jsonl")
    if limit:
        bars = bars[: limit + features.WINDOW]
    close_t = [b["closeTime"] for b in bars]
    inst = f"{VENUE}:{symbol}"
    W = features.WINDOW
    ev: dict[str, dict] = {}
    active: set[str] = set()
    t0 = time.time()
    steps = 0
    for k in range(W - 1, len(bars)):
        res = features.compute({"instrument": inst, "tf": "1h", "version": features.VERSION, "bars": bars[k - W + 1:k + 1]})
        steps += 1
        now = {e["id"]: e for e in res["events"]}
        for i, e in now.items():
            sig = (e["price"], e.get("top"), e.get("bottom"))
            r = ev.get(i)
            if r is None:
                ev[i] = r = {"kind": e["kind"], "drawnAt": e["drawnAt"], "first": close_t[k], "last": close_t[k],
                             "sig": sig, "vanished": False, "reappeared": False, "repriced": False, "missingNow": False}
            else:
                if r["missingNow"]:
                    r["reappeared"] = True
                if sig != r["sig"]:
                    r["repriced"] = True
                r["last"] = close_t[k]
            r["missingNow"] = False
            active.add(i)
        half_start = close_t[k - W + 1 + W // 2]
        for i in list(active):
            r = ev[i]
            if r["drawnAt"] < half_start:
                active.discard(i)  # left the newer half: no longer expected
                continue
            if i not in now:
                r["missingNow"] = True
                r["vanished"] = True
        if steps % 2000 == 0:
            print(f"{symbol} sl={sl}: {steps} steps, {time.time() - t0:.0f}s", file=sys.stderr, flush=True)
    # an event whose last eligible close did not report it was withdrawn for good
    by_kind: dict[str, dict] = {}
    initial = 0
    for r in ev.values():
        if r["first"] == close_t[W - 1]:
            initial += 1  # already in the first window: drawn before the run started, its lag is unknown
            continue
        k = by_kind.setdefault(r["kind"], {"n": 0, "vanished": 0, "final_absent": 0, "reappeared": 0, "repriced": 0, "lags": []})
        k["n"] += 1
        k["vanished"] += r["vanished"]
        k["final_absent"] += r["missingNow"]
        k["reappeared"] += r["reappeared"]
        k["repriced"] += r["repriced"]
        k["lags"].append((r["first"] - r["drawnAt"]) // H)
    out = {"symbol": symbol, "tf": "1h", "swingLength": sl, "steps": steps, "seconds": round(time.time() - t0, 1),
           "from": close_t[W - 1], "to": close_t[-1], "initialEventsSkipped": initial, "kinds": {}}
    for kind, k in sorted(by_kind.items()):
        lags = np.array(k.pop("lags"))
        out["kinds"][kind] = {**k, "lag_bars": {q: int(np.percentile(lags, p)) for q, p in
                                                (("p10", 10), ("p50", 50), ("p90", 90), ("p99", 99))} | {"max": int(lags.max()), "min": int(lags.min())}}
    return out


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--swing-length-1h", type=int, nargs="+", default=[3])
    p.add_argument("--limit", type=int, default=None, help="only the first N steps (smoke runs)")
    a = p.parse_args()
    jobs = [(s, sl, a.limit) for s in SYMBOLS for sl in a.swing_length_1h]
    with Pool(len(jobs)) as pool:
        results = pool.map(run, jobs)
    (ROOT / "results").mkdir(exist_ok=True)
    for r in results:
        with open(ROOT / "results" / f"s15-{r['symbol']}-sl{r['swingLength']}.json", "w") as f:
            json.dump(r, f, indent=1, sort_keys=True)
        print(json.dumps({k: (v["n"], v["vanished"], v["final_absent"], v["lag_bars"]["p50"], v["lag_bars"]["p90"])
                          for k, v in r["kinds"].items()}), r["symbol"], r["swingLength"], r["seconds"])


if __name__ == "__main__":
    main()
