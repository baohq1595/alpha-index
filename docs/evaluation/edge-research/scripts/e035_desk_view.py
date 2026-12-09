"""E035 desk view: retail_ls@1.1.0 against retail_ls@1.0.0 under the risk engine, next to trend@1.1.0
(pre-registered in knowledge/price-action/wiki/exp-035-retail-ls-1-1-runner.md).

Reads the runner's trades.csv of each run (latest retail_ls runs in data/research/backtests, trend@1.1.0's 7 Dec run) and
the snapshot's daily closes. Daily R is marked to market at each close exactly as packages/ledger dailySeries does.
Desk view: a retail trade is dropped when trend already holds the coin at its open (trend is scanned first; one position
per instrument across families). The heat cap shared across families is not modelled.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e035_desk_view.py
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

DAY = 86_400_000
FROM, TO = pd.Timestamp("2022-03-01", tz="UTC"), pd.Timestamp("2026-12-05", tz="UTC")
SPLIT = pd.Timestamp("2024-07-18", tz="UTC")
RUNS = ctx.ROOT / "data" / "research" / "backtests"


def latest(prefix: str, root: Path = RUNS) -> Path:
    runs = sorted(p for p in root.iterdir() if p.name.startswith(prefix) and (p / "summary.json").exists())
    return runs[-1]


def trades(run: Path) -> pd.DataFrame:
    T = pd.read_csv(run / "trades.csv")
    for c in ("signal_at", "opened_at", "closed_at"):
        T[c] = pd.to_datetime(T[c], utc=True)
    return T


def daily(T: pd.DataFrame, closes: dict) -> pd.Series:
    first, last = int(FROM.value // 10**6 // DAY), int(TO.value // 10**6 // DAY)
    r = np.zeros(last - first + 1)

    def add(d, v):
        if 0 <= d - first < len(r):
            r[d - first] += v
    for t in T.itertuples():
        s = 1 if t.side == "long" else -1
        o, c = t.opened_at.value // 10**6, t.closed_at.value // 10**6
        d0, d1 = o // DAY, max(o // DAY, (c - 60_000) // DAY)
        k = t.qty * s / t.risk_amount
        prev, raw = t.entry, 0.0
        cl = closes.get(t.instrument, {})
        for d in range(d0, d1):
            px = cl.get((d + 1) * DAY - 1)
            if px is None:
                continue
            add(d, k * (px - prev)); raw += k * (px - prev); prev = px
        add(d1, k * (t.exit - prev)); raw += k * (t.exit - prev)
        held = d1 - d0 + 1
        for d in range(d0, d1 + 1):
            add(d, -t.funding_r / held)
        rest = t.net_r - raw + t.funding_r
        add(d0, rest / 2); add(d1, rest / 2)
    return pd.Series(r, index=pd.to_datetime((np.arange(first, last + 1) * DAY), unit="ms", utc=True))


def sharpe(x: pd.Series) -> float:
    return float(x.mean() / x.std() * np.sqrt(365)) if x.std() > 0 else float("nan")


def blocked(R: pd.DataFrame, by: pd.DataFrame) -> np.ndarray:
    out = np.zeros(len(R), bool)
    for i, t in enumerate(R.itertuples()):
        h = by[by.instrument == t.instrument]
        out[i] = bool(((h.opened_at <= t.opened_at) & (h.closed_at > t.opened_at)).any())
    return out


def main():
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    runs = {"retail_ls@1.1.0": latest("retail_ls_1.1.0_"), "retail_ls@1.0.0": latest("retail_ls_1.0.0_"),
            "trend@1.1.0": latest("trend_1.1.0_", ctx.ROOT / "data" / "backtests")}
    T = {k: trades(v) for k, v in runs.items()}
    insts = sorted(set().union(*(set(x.instrument) for x in T.values())))
    closes = {}
    for i in insts:
        b = ctx.candles(con, i, "1d", "open_time, close_time, close")
        closes[i] = dict(zip(b.close_time.astype("int64"), b.close.astype(float)))
    out = {"runs": {k: str(v.relative_to(ctx.ROOT)) for k, v in runs.items()}, "split": str(SPLIT.date())}
    trend = T["trend@1.1.0"]
    dtr = daily(trend, closes)
    for k in ("retail_ls@1.1.0", "retail_ls@1.0.0"):
        R = T[k]
        S = json.loads((runs[k] / "summary.json").read_text())
        h1, h2 = R[R.signal_at <= SPLIT], R[R.signal_at > SPLIT]
        dr = daily(R, closes)
        blk = blocked(R, trend)
        drd = daily(R[~blk], closes)
        st = S["stats"]
        out[k] = {
            "trades": int(len(R)), "longs": int((R.side == "long").sum()), "shorts": int((R.side == "short").sum()),
            "net_r": float(R.net_r.mean()), "sum_net_r": float(R.net_r.sum()), "first_half": float(h1.net_r.mean()),
            "second_half": float(h2.net_r.mean()), "n_first_half": int(len(h1)), "n_second_half": int(len(h2)),
            "by_side": {s: {"n": int((R.side == s).sum()), "net_r": float(R[R.side == s].net_r.mean()),
                            "first_half": float(h1[h1.side == s].net_r.mean()), "second_half": float(h2[h2.side == s].net_r.mean())}
                        for s in ("long", "short") if (R.side == s).any()},
            "by_year": S["byYear"], "signals": S["signals"], "skipped": S["skipped"],
            "runner_sharpe": st["daily"].get("sharpeAnnual", st["daily"].get("sharpe")), "dsr": st["dsr"].get("dsr"),
            "dsr_n_trials": st["dsr"].get("nTrials"), "ci": st["ci"], "gate": st["gate"],
            "daily_sharpe": sharpe(dr), "daily_sharpe_h1": sharpe(dr[dr.index <= SPLIT]), "daily_sharpe_h2": sharpe(dr[dr.index > SPLIT]),
            "corr_with_trend": float(np.corrcoef(dr, dtr)[0, 1]),
            "desk": {"dropped_trend_holds": float(blk.mean()), "kept_trades": int((~blk).sum()), "kept_net_r": float(R[~blk].net_r.mean()),
                     "combined_sharpe": sharpe(dtr + drd), "combined_sharpe_h1": sharpe((dtr + drd)[dtr.index <= SPLIT]),
                     "combined_sharpe_h2": sharpe((dtr + drd)[dtr.index > SPLIT]), "combined_sum_r": float((dtr + drd).sum())},
        }
    out["trend@1.1.0"] = {"trades_in_window": int(((trend.opened_at >= FROM) & (trend.opened_at < TO)).sum()),
                          "daily_sharpe": sharpe(dtr), "sum_r": float(dtr.sum())}
    a, b = out["retail_ls@1.1.0"], out["retail_ls@1.0.0"]
    out["replacement_test"] = {
        "per_trade_both_halves": bool(a["first_half"] > b["first_half"] and a["second_half"] > b["second_half"]),
        "sharpe_higher": bool(a["daily_sharpe"] > b["daily_sharpe"]), "total_not_lower": bool(a["sum_net_r"] >= b["sum_net_r"])}
    out["replacement_test"]["pass"] = all(out["replacement_test"].values())
    (ctx.OUT / "E035.json").write_text(json.dumps(out, indent=1, default=float))
    print(json.dumps(out, indent=1, default=float))


if __name__ == "__main__":
    main()
