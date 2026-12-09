"""Improvement rounds of E029 (funding crowd caught by a 3-day break), each a pre-registered filter check
(base / kept / dropped, ctx.filter_round). The frozen filter of each round lives here; its reasoning on the page.
Usage: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e029_rounds.py E030
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402
import e029_funding_crowd as e  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

# drop(F) -> True = drop; base = the round this one builds on (its drop is applied first); n_trials = the line's N
ROUNDS = {
    "E030": dict(n_trials=22, base=None, why="no trade against the daily swing trend (book p.223)",
                 drop=lambda F: F.trend_rel == "against"),
    "E031": dict(n_trials=23, base="E030", why="no new short when breadth200 < 0.05 (E024)",
                 drop=lambda F: (F.side == "short") & (F.breadth200 < 0.05)),
    "E032": dict(n_trials=24, base="E031", why="a short needs 3-day funding above the exchange default (f3d > 0.0009)",
                 drop=lambda F: (F.side == "short") & ~(F.f3d > 0.0009)),
}


def drops(eid, F):
    r = ROUNDS[eid]
    return r["drop"](F).fillna(False).to_numpy(bool)


def prev_mask(eid, F):
    b = ROUNDS[eid]["base"]
    return (drops(b, F) | prev_mask(b, F)) if b else np.zeros(len(F), bool)


def main(eid):
    f = pd.read_parquet(ctx.FG / "funding_features.parquet")
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S = e.build(f, con)
    F = ctx.features(S, con, sorted(f.instrument.unique()))
    F["fpct"], F["f3d"] = S.fpct.to_numpy(), S.f3d.to_numpy()
    r = ROUNDS[eid]
    ctx.filter_round(eid, S, F, drops(eid, F), prev_mask(eid, F), r["n_trials"], r["why"], con)


if __name__ == "__main__":
    main(sys.argv[1])
