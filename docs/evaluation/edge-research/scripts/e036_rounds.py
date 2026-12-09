"""Improvement rounds of E036 (aggressive takers caught by a 3-day break), each a pre-registered filter check
(base / kept / dropped, ctx.filter_round), plus the same filter applied to the plain 3-day break on the same coin-days:
a filter that helps any signal (E024's, E030's) must not be credited to the taker measure.
Usage: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e036_rounds.py E037
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402
import e036_taker_trap as e  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from edgecheck import Exit, check  # noqa: E402

ROUNDS = {
    "E037": dict(n_trials=24, base=None, why="no new short when breadth200 < 0.05 (E024)",
                 drop=lambda F: (F.side == "short") & (F.breadth200 < 0.05)),
}


def drops(eid, F):
    return ROUNDS[eid]["drop"](F).fillna(False).to_numpy(bool)


def prev_mask(eid, F):
    b = ROUNDS[eid]["base"]
    return (drops(b, F) | prev_mask(b, F)) if b else np.zeros(len(F), bool)


def main(eid):
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S, F, f = e.signals_and_features(con)
    r = ROUNDS[eid]
    k = ctx.filter_round(eid, S, F, drops(eid, F), prev_mask(eid, F), r["n_trials"], r["why"], con)
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    C = e.build(f, con, plain=True)
    FC = ctx.features(C, con, sorted(f.instrument.unique()))
    keepc = ~(drops(eid, FC) | prev_mask(eid, FC))
    cols = ["instrument", "bar_close_time", "side"]
    cp = check(C[keepc][cols], "1d", "atr20", Exit(stop=3.0, trail=None, max_bars=7), ctx.OUT / f"{eid}_plain.json",
               placebo_repeats=5, split_ms=split)
    beats = bool(k["edge_first_half"] > cp["edge_first_half"] and k["edge_second_half"] > cp["edge_second_half"])
    k.update({"plain_filtered_n": cp["n"], "plain_filtered_net_r": cp["net_r"], "plain_filtered_first_half": cp["first_half"],
              "plain_filtered_second_half": cp["second_half"], "plain_filtered_edge_first_half": cp["edge_first_half"],
              "plain_filtered_edge_second_half": cp["edge_second_half"], "beats_plain_filtered": beats})
    (ctx.OUT / f"{eid}.json").write_text(json.dumps(k, indent=1, default=float))
    print(f"plain break with the same filter: n {cp['n']} net {cp['net_r']:+.3f} halves {cp['first_half']:+.3f} / "
          f"{cp['second_half']:+.3f} edge {cp['edge_first_half']:+.3f} / {cp['edge_second_half']:+.3f}; taker beats it: {beats}")


if __name__ == "__main__":
    main(sys.argv[1])
