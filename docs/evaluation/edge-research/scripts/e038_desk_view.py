"""E038 desk view: trend@1.2.0 against trend@1.1.0 under the risk engine, and the desk before / after
(pre-registered in knowledge/price-action/wiki/exp-038-trend-1-2-runner.md).

Runs: the latest trend_1.2.0 / trend_1.1.0 / retail_ls_1.1.0 / retail_ls_1.0.0 folders in data/research/backtests.
Daily R marked to market as packages/ledger dailySeries (e035_desk_view.daily). Desk: retail trades dropped when trend
already holds the coin (trend is scanned first); the heat cap shared across families is not modelled.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e038_desk_view.py
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402
import e035_desk_view as v  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

SPLIT = pd.Timestamp("2024-01-17", tz="UTC")
DESK_FROM, DESK_TO = pd.Timestamp("2022-03-01", tz="UTC"), pd.Timestamp("2026-12-04", tz="UTC")
DESK_SPLIT = DESK_FROM + (DESK_TO - DESK_FROM) / 2


def dd(r: pd.Series) -> float:
    c = r.cumsum()
    return float((c - c.cummax()).min())


def main():
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    runs = {k: v.latest(k.replace("@", "_") + "_") for k in ("trend@1.2.0", "trend@1.1.0", "retail_ls@1.1.0", "retail_ls@1.0.0")}
    T = {k: v.trades(p) for k, p in runs.items()}
    closes = {}
    for i in sorted(set().union(*(set(x.instrument) for x in T.values()))):
        b = ctx.candles(con, i, "1d", "open_time, close_time, close")
        closes[i] = dict(zip(b.close_time.astype("int64"), b.close.astype(float)))
    v.FROM, v.TO = pd.Timestamp("2021-03-01", tz="UTC"), pd.Timestamp("2026-12-05", tz="UTC")
    out = {"runs": {k: str(p.relative_to(ctx.ROOT)) for k, p in runs.items()}, "split": str(SPLIT.date())}
    for k in ("trend@1.2.0", "trend@1.1.0"):
        R, S = T[k], json.loads((runs[k] / "summary.json").read_text())
        h1, h2 = R[R.signal_at <= SPLIT], R[R.signal_at > SPLIT]
        d = v.daily(R, closes)
        st = S["stats"]
        out[k] = {"trades": int(len(R)), "longs": int((R.side == "long").sum()), "shorts": int((R.side == "short").sum()),
                  "net_r": float(R.net_r.mean()), "sum_net_r": float(R.net_r.sum()), "first_half": float(h1.net_r.mean()),
                  "second_half": float(h2.net_r.mean()),
                  "by_side": {s: [float(h1[h1.side == s].net_r.mean()), float(h2[h2.side == s].net_r.mean()), int((R.side == s).sum())] for s in ("long", "short")},
                  "by_year": S["byYear"], "skipped": S["skipped"], "ci": st["ci"], "dsr": st["dsr"], "gate": st["gate"],
                  "daily_sharpe": v.sharpe(d), "daily_sharpe_h1": v.sharpe(d[d.index <= SPLIT]), "daily_sharpe_h2": v.sharpe(d[d.index > SPLIT]),
                  "max_dd_r": dd(d)}
    a, b = out["trend@1.2.0"], out["trend@1.1.0"]
    rt = {"per_trade_both_halves": bool(a["first_half"] > b["first_half"] and a["second_half"] > b["second_half"]),
          "sharpe_higher": bool(a["daily_sharpe"] > b["daily_sharpe"]), "total_not_lower": bool(a["sum_net_r"] >= b["sum_net_r"])}
    rt["pass"] = all(rt.values())
    out["replacement_test"] = rt
    # the desk before / after on the common window
    v.FROM, v.TO = DESK_FROM, DESK_TO
    desk = {}
    for name, (tk, rk) in {"today (trend@1.1.0 + retail_ls@1.0.0)": ("trend@1.1.0", "retail_ls@1.0.0"),
                           "proposed (trend@1.2.0 + retail_ls@1.1.0)": ("trend@1.2.0", "retail_ls@1.1.0"),
                           "trend@1.2.0 + retail_ls@1.0.0": ("trend@1.2.0", "retail_ls@1.0.0"),
                           "trend@1.1.0 + retail_ls@1.1.0": ("trend@1.1.0", "retail_ls@1.1.0")}.items():
        tr, rl = T[tk], T[rk]
        blk = v.blocked(rl, tr)
        dt, drr = v.daily(tr, closes), v.daily(rl[~blk], closes)
        d = dt + drr
        desk[name] = {"sharpe": v.sharpe(d), "sharpe_h1": v.sharpe(d[d.index <= DESK_SPLIT]), "sharpe_h2": v.sharpe(d[d.index > DESK_SPLIT]),
                      "sum_r": float(d.sum()), "max_dd_r": dd(d), "corr": float(np.corrcoef(dt, drr)[0, 1]),
                      "retail_dropped": float(blk.mean())}
    out["desk"] = desk
    out["desk_split"] = str(DESK_SPLIT.date())
    (ctx.OUT / "E038.json").write_text(json.dumps(out, indent=1, default=float))
    print(json.dumps(out, indent=1, default=float))


if __name__ == "__main__":
    main()
