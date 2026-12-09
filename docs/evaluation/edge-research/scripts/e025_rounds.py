"""Improvement rounds of E025 (the OI-build trap) that add a filter: base / kept / dropped, as the E024 filter check.

Each round is pre-registered on its experiment page before it runs; this file only holds the frozen filter of each.
Usage: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e025_rounds.py E027
Writes data/evaluation/edge-research/<EID>.json (kept, with base_* and dropped_* fields and the capped replica),
<EID>_{base,kept,dropped}.json and <EID>_features.parquet.
"""
from __future__ import annotations

import importlib
import json
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path.home() / "workspace" / "alpha-index"
os.environ.setdefault("ALPHA_MARKET_DB", str(ROOT / "data" / "research" / "market.db"))

# each round: the signal variant it builds on (LEVEL of e025_oi_build_trap), the line's trials after registering it
# (DSR N), and the frozen filter (True = drop the signal)
ROUNDS = {
    "E027": dict(level="extreme", n_trials=28, why="no new short when breadth200 < 0.05 (E024)",
                 drop=lambda F: (F.side == "short") & (F.breadth200 < 0.05)),
    "E028": dict(level="extreme", n_trials=29, why="E027 + no new long on a coin listed under 730 days",
                 drop=lambda F: ((F.side == "short") & (F.breadth200 < 0.05)) | ((F.side == "long") & (F.age_days < 730)),
                 base="E027"),
}


def main(eid: str):
    r = ROUNDS[eid]
    os.environ["LEVEL"] = r["level"]
    os.environ["N_TRIALS"] = str(r["n_trials"])
    sys.path.insert(0, str(Path(__file__).parent))
    m = importlib.import_module("e025_oi_build_trap")
    import numpy as np
    import pandas as pd

    D = pd.read_parquet(m.FG / "oi_daily.parquet")
    S = m.build_signals(D)
    con = sqlite3.connect(f"file:{m.MARKET_DB}?mode=ro", uri=True)
    F = m.features(S, D, con)
    F.to_parquet(m.OUT / f"{eid}_features.parquet")
    drop = r["drop"](F).fillna(False).to_numpy()
    prev = ROUNDS[r["base"]]["drop"](F).fillna(False).to_numpy() if r.get("base") else np.zeros(len(F), bool)
    sig = S[["instrument", "bar_close_time", "side"]]
    split = int(sig.bar_close_time.min() + (sig.bar_close_time.max() - sig.bar_close_time.min()) // 2)  # same split every round
    sig, drop = sig[~prev], drop[~prev]
    res = {}
    for name, df in (("base", sig), ("kept", sig[~drop]), ("dropped", sig[drop])):
        res[name] = m.check(df, "1d", "atr20", m.EXIT, m.OUT / f"{eid}_{name}.json", split_ms=split)
    k, b, d = res["kept"], res["base"], res["dropped"]
    passed = bool(d["first_half"] < 0 and d["second_half"] < 0 and k["first_half"] > b["first_half"] and k["second_half"] > b["second_half"])
    R = pd.read_parquet(m.OUT / f"{eid}_kept.trades.parquet")
    closes = {}
    for inst in R.instrument.unique():
        c = m.candles(con, inst, "1d", "open_time, close_time, close")
        closes[inst] = (c.close_time.to_numpy(), c.close.to_numpy())
    cap, rel = m.capped(R, closes, split)
    k.update({"base_net_r": b["net_r"], "base_first_half": b["first_half"], "base_second_half": b["second_half"],
              "dropped_n": d["n"], "dropped_net_r": d["net_r"], "dropped_first_half": d["first_half"],
              "dropped_second_half": d["second_half"], "dropped_t": d["t"], "filter": r["why"],
              "advance": passed, "advance_rule": "pre-registered: dropped net < 0 in both halves and kept net > base net in both halves",
              "capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"])})
    out = m.OUT / f"{eid}.json"
    out.write_text(json.dumps(k, indent=1, default=float))
    (m.OUT / f"{eid}.trades.parquet").write_bytes((m.OUT / f"{eid}_kept.trades.parquet").read_bytes())
    for name, x in res.items():
        print(f"{name:8} n {x['n']:4}  net {x['net_r']:+.3f} (t {x['t']:+.2f})  halves {x['first_half']:+.3f} / {x['second_half']:+.3f}  "
              f"edge vs placebo {x['edge_vs_placebo']:+.3f}")
    print("pass:", passed, "| capped:", {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in cap.items()})


if __name__ == "__main__":
    main(sys.argv[1])
