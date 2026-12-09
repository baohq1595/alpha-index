"""E024 research check: trend@1.1.0 without SHORT signals when breadth200 < 0.05 (pre-registered in
knowledge/price-action/wiki/exp-024-washed-out-shorts.md before this script ran).

Re-trades trend@1.1.0's stored signals (backtest.db) with the family's exits (3 ATR(20) stop, 3 ATR(20) trail) through
edgecheck, three ways on one half split: all signals (base), kept (the filter on) and dropped (the shorts removed).
Pass: dropped shorts lose net in both halves, and kept net R is above base net R in both halves.
Writes data/evaluation/edge-research/E024*.json; record with: edge.py record E024 --check data/evaluation/edge-research/E024.json
"""
import json
import sqlite3
import sys
from pathlib import Path

import pandas as pd

ROOT = Path.home() / "workspace" / "alpha-index"
sys.path.insert(0, str(ROOT / "knowledge" / "price-action" / "tools"))
from edgecheck import Exit, check  # noqa: E402

RUN = ROOT / "data" / "backtests" / "trend_1.1.0_2021-03-01_2026-12-05_2026-12-07T091651"
OUT = ROOT / "data" / "evaluation" / "edge-research"
EXIT = Exit(stop=3.0, trail=3.0)
CUT = 0.05


def main():
    con = sqlite3.connect(f"file:{RUN / 'backtest.db'}?mode=ro", uri=True)
    sg = pd.read_sql_query("SELECT symbol, bar_close_time, side, payload_json FROM signals", con)
    sg["breadth200"] = sg.payload_json.map(lambda p: json.loads(p)["features"].get("breadth200"))
    sg["instrument"] = sg.symbol.where(sg.symbol.str.contains(":"), "binance-usdm:" + sg.symbol)
    sg = sg[["instrument", "bar_close_time", "side", "breadth200"]]
    drop = (sg.side == "short") & sg.breadth200.notna() & (sg.breadth200 < CUT)
    split = int(sg.bar_close_time.min() + (sg.bar_close_time.max() - sg.bar_close_time.min()) // 2)
    res = {}
    for name, df in (("base", sg), ("kept", sg[~drop]), ("dropped", sg[drop])):
        res[name] = check(df, "1d", "atr20", EXIT, OUT / f"E024_{name}.json", split_ms=split)
    k, b, d = res["kept"], res["base"], res["dropped"]
    passed = all([d["first_half"] < 0, d["second_half"] < 0, k["first_half"] > b["first_half"], k["second_half"] > b["second_half"]])
    k.update({"base_net_r": b["net_r"], "base_first_half": b["first_half"], "base_second_half": b["second_half"],
              "dropped_n": d["n"], "dropped_net_r": d["net_r"], "dropped_first_half": d["first_half"],
              "dropped_second_half": d["second_half"], "dropped_t": d["t"],
              "advance": passed, "advance_rule": "pre-registered: dropped shorts net < 0 in both halves and kept net > base net in both halves"})
    (OUT / "E024.json").write_text(json.dumps(k, indent=1, default=float))
    for name, r in res.items():
        print(f"{name:8} n {r['n']:4}  net {r['net_r']:+.3f} (t {r['t']:+.2f})  halves {r['first_half']:+.3f} / {r['second_half']:+.3f}  "
              f"edge vs placebo {r['edge_vs_placebo']:+.3f}")
    print("pass:", passed)


if __name__ == "__main__":
    main()
