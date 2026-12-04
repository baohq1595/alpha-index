"""Write the committed fixtures.

  uv run --project apps/analysis-worker python tools/ta-fixtures/make_fixtures.py [--bars]

--bars   re-cut fixtures/bars/<SYM>-1h.json (the last 1,500 bars) from data/<SYM>-1h.jsonl (record_bars.py)
always   recompute fixtures/analysis/<SYM>-1h.json from the committed bars with the worker's compute():
         growing warm-up windows from bar 0, then 200 bar-by-bar steps with the full 1,000-bar window.
         Every file carries the library versions; any change in output fails the regression tests unless the
         analysis version changes too.
"""
from __future__ import annotations

import argparse
import json
import sys

from analysis_worker.features import SPEC, VERSION, WINDOW, compute
from analysis_worker.main import versions
from fixturelib import DATA, FIXTURES, SYMBOLS, VENUE, load_bars_fixture, load_jsonl, request, result_sha

N_BARS = 1500
WARMUP_ENDS = [5, 30, 120, 199, 201, 260, 400]   # growing windows bars[0:k]
STEPS = 200                                       # full windows ending at the last STEPS bars


def cut_bars(symbol: str) -> None:
    bars = load_jsonl(DATA / f"{symbol}-1h.jsonl")[-N_BARS:]
    out = {"instrument": f"{VENUE}:{symbol}", "tf": "1h", "source": "USDT-M futures public klines, closed bars",
           "count": len(bars), "bars": bars}
    (FIXTURES / "bars").mkdir(parents=True, exist_ok=True)
    with open(FIXTURES / "bars" / f"{symbol}-1h.json", "w") as f:
        json.dump(out, f, separators=(",", ":"))
        f.write("\n")


def analysis_fixture(symbol: str) -> None:
    fx = load_bars_fixture(symbol)
    inst, tf, bars = fx["instrument"], fx["tf"], fx["bars"]
    steps = []
    seen: set[str] = set()

    def step(window: list[dict], kind: str) -> None:
        res = compute(request(inst, tf, window))
        new = [e for e in res["events"] if e["id"] not in seen]
        seen.update(e["id"] for e in res["events"])
        steps.append({"kind": kind, "start": bars.index(window[0]), "end": bars.index(window[-1]) + 1,
                      "closeTime": res["frame"]["closeTime"], "frame": res["frame"], "patterns": res["patterns"],
                      "eventCount": len(res["events"]), "newEvents": new, "resultSha256": result_sha(res)})

    for k in WARMUP_ENDS:
        step(bars[:k], "warmup")
    seen.clear()
    for end in range(len(bars) - STEPS + 1, len(bars) + 1):
        step(bars[end - WINDOW:end], "full")
    out = {"version": VERSION, "versions": versions(), "spec": SPEC, "instrument": inst, "tf": tf,
           "window": WINDOW, "barsFile": f"bars/{symbol}-1h.json", "steps": steps}
    (FIXTURES / "analysis").mkdir(parents=True, exist_ok=True)
    with open(FIXTURES / "analysis" / f"{symbol}-1h.json", "w") as f:
        json.dump(out, f, sort_keys=True, separators=(",", ":"))
        f.write("\n")
    print(f"{symbol}: {len(steps)} steps, {len(seen)} distinct events", file=sys.stderr)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--bars", action="store_true")
    a = p.parse_args()
    for s in SYMBOLS:
        if a.bars:
            cut_bars(s)
        analysis_fixture(s)


if __name__ == "__main__":
    main()
