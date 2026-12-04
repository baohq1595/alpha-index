"""Print the S15 tables (markdown) from results/s15-*.json, so docs/spikes/S15.md quotes saved numbers."""
from __future__ import annotations

import json

from fixturelib import ROOT

ORDER = ["swing_high", "swing_low", "bos_up", "bos_down", "choch_up", "choch_down", "fvg_up", "fvg_down", "fvg_filled",
         "sweep_high", "sweep_low"]


def main() -> None:
    files = sorted((ROOT / "results").glob("s15-*.json"))
    runs = [json.load(open(f)) for f in files]
    for sl in sorted({r["swingLength"] for r in runs}):
        rs = [r for r in runs if r["swingLength"] == sl]
        print(f"\n### swing_length {sl} on 1h ({', '.join(r['symbol'] for r in rs)}; {sum(r['steps'] for r in rs):,} bar closes)\n")
        print("| kind | events | vanished | vanished % | withdrawn for good | reappeared | repriced | lag p50 | lag p90 | lag p99 | lag max |")
        print("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
        for k in ORDER:
            ks = [r["kinds"][k] for r in rs if k in r["kinds"]]
            if not ks:
                continue
            n = sum(x["n"] for x in ks)
            v = sum(x["vanished"] for x in ks)
            fa = sum(x["final_absent"] for x in ks)
            ra = sum(x["reappeared"] for x in ks)
            rp = sum(x["repriced"] for x in ks)
            lag = lambda q: "/".join(str(x["lag_bars"][q]) for x in ks)  # noqa: E731
            print(f"| {k} | {n:,} | {v:,} | {100 * v / n:.1f}% | {fa:,} | {ra:,} | {rp:,} | {lag('p50')} | {lag('p90')} | {lag('p99')} | {lag('max')} |")
        print("\nLag columns are BTC/ETH, in bars from drawnAt to the first close that reported the event.")
        for r in rs:
            print(f"- {r['symbol']}: {r['steps']:,} closes in {r['seconds']} s; {r['initialEventsSkipped']} events already in the first window left out")


if __name__ == "__main__":
    main()
