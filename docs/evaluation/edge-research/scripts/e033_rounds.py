"""Improvement rounds of E033 (retail crowd caught by a 3-day break), each a pre-registered filter check
(base / kept / dropped, ctx.filter_round). The frozen filter of each round lives here; its reasoning on the page.
Usage: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e033_rounds.py E034
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402
import e033_retail_trap as e  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

# drop(F) -> True = drop; base = the round this one builds on (its drop is applied first); n_trials = the line's N
ROUNDS = {
    "E034": dict(n_trials=27, base=None, why="no short when the coin's ATR percentile (180 d) >= 50",
                 drop=lambda F: (F.side == "short") & (F.atr_pctile >= 50)),
}


def drops(eid, F):
    return ROUNDS[eid]["drop"](F).fillna(False).to_numpy(bool)


def prev_mask(eid, F):
    b = ROUNDS[eid]["base"]
    return (drops(b, F) | prev_mask(b, F)) if b else np.zeros(len(F), bool)


def main(eid):
    D = pd.read_parquet(ctx.FG / "oi_daily.parquet")
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S, F = e.signals_and_features(con, D)
    r = ROUNDS[eid]
    ctx.filter_round(eid, S, F, drops(eid, F), prev_mask(eid, F), r["n_trials"], r["why"], con)


if __name__ == "__main__":
    main(sys.argv[1])
