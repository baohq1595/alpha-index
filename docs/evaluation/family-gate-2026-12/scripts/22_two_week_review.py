"""Two-week paper checkpoint for trend@1.1.0 and retail_ls@1.0.0 (owner, 7 Dec 2026: results in 2 weeks, not 3 months).

Two weeks cannot prove an edge (retail_ls: ~14 trades, standard error of the mean ~0.19 R against +0.045 R). It can show
whether paper behaves like the backtest. The rules are fixed here, before any paper trade:
  bands:  from a backtest run folder, every 14-day window (one per start day, 2024-01-01 on): trades opened in it and
          their R at the window's last daily close (closed trades: net R; open ones: marked at that close, entry costs
          only). Percentiles 5 / 50 / 95 -> tables/two_week_bands.csv.
  review: the paper desk's trades and signals for a family since its paper start, the same measures, against the bands,
          plus signal parity with a backtest replay of the same days and the slippage paid.
Usage:
  python 22_two_week_review.py bands <family version> <backtest run dir>
  python 22_two_week_review.py review <family version> <paper start YYYY-MM-DDTHH:MM> <checkpoint YYYY-MM-DD> [<replay run dir>]
"""
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from common import ROOT, TABLES

DAY = 86_400_000
MKT = ROOT / "data" / "market.db"
PAPER = ROOT / "data" / "paper.db"
BANDS = TABLES / "two_week_bands.csv"
MODEL_SLIP_BPS = 7.0  # per side: half spread 2 + extra 5 (sim.py / runner)


def closes(con, inst):
    d = pd.read_sql_query("SELECT close_time, close FROM candles WHERE instrument_id=? AND tf='1d' ORDER BY close_time", con, params=(inst,))
    return d.close_time.to_numpy(), d.close.astype(float).to_numpy()


def mark_r(row, at, cache, con):
    """R of a trade at the daily close `at`: net R if closed by then, else marked at that close (entry costs only)."""
    if row.closed_ms <= at:
        return row.net_r
    ct, c = cache.setdefault(row.instrument, closes(con, row.instrument))
    k = np.searchsorted(ct, at, "right") - 1
    if k < 0:
        return 0.0
    sg = 1.0 if row.side == "long" else -1.0
    dist = abs(row.entry - row.initial_stop)
    return sg * (c[k] - row.entry) / dist - row.entry_cost_r


def window_stats(T, start, end, con, cache):
    w = T[(T.opened_ms >= start) & (T.opened_ms <= end)]
    r = np.array([mark_r(x, end, cache, con) for x in w.itertuples()]) if len(w) else np.array([])
    return len(w), float(r.sum()) if len(r) else 0.0, float(r.mean()) if len(r) else np.nan


def bands(version, run):
    con = sqlite3.connect(f"file:{MKT}?mode=ro", uri=True)
    T = pd.read_csv(Path(run) / "trades.csv")
    T["opened_ms"] = pd.to_datetime(T.opened_at, utc=True).astype("int64") // 1_000_000
    T["closed_ms"] = pd.to_datetime(T.closed_at, utc=True).astype("int64") // 1_000_000
    T["entry_cost_r"] = (T.fee_r + T.slip_r) / 2
    cache = {}
    first = int(pd.Timestamp("2024-01-01", tz="UTC").value // 1_000_000)
    last = int(T.opened_ms.max()) - 14 * DAY
    rows = []
    for s in range(first, last, DAY):
        n, tot, mean = window_stats(T, s, s + 14 * DAY - 1, con, cache)
        rows.append({"start": s, "n": n, "sum_r": tot, "mean_r": mean})
    W = pd.DataFrame(rows)
    out = [{"family": version, "measure": m, "p05": W[m].quantile(0.05), "p50": W[m].quantile(0.5), "p95": W[m].quantile(0.95),
            "windows": int(W[m].notna().sum())} for m in ("n", "sum_r", "mean_r")]
    out.append({"family": version, "measure": "cost_r_per_trade", "p05": (T.fee_r + T.slip_r).quantile(0.05),
                "p50": (T.fee_r + T.slip_r).median(), "p95": (T.fee_r + T.slip_r).quantile(0.95), "windows": len(T)})
    B = pd.read_csv(BANDS) if BANDS.exists() else pd.DataFrame()
    B = pd.concat([B[B.family != version] if len(B) else B, pd.DataFrame(out)], ignore_index=True)
    B.to_csv(BANDS, index=False, float_format="%.4f")
    print(pd.DataFrame(out).round(3).to_string())


def review(version, start_iso, checkpoint, replay=None):
    start = int(pd.Timestamp(start_iso, tz="UTC").value // 1_000_000)
    end = int(pd.Timestamp(checkpoint, tz="UTC").value // 1_000_000) - 1  # the close before the checkpoint day
    p = sqlite3.connect(f"file:{PAPER}?mode=ro", uri=True)
    # entries come from the fills (trades.qty / avg_entry are written at close only)
    T = pd.read_sql_query("""SELECT t.id, t.symbol, t.side, t.state, t.risk_amount, t.opened_at, t.closed_at, t.net_r,
                                    SUM(f.qty) AS qty, SUM(f.price * f.qty) / SUM(f.qty) AS entry, SUM(f.fee) AS fee_entry,
                                    SUM(ABS(f.price - f.mid_at_decision) * f.qty) / SUM(f.mid_at_decision * f.qty) * 1e4 AS slip_bps,
                                    SUM(ABS(f.price - f.mid_at_decision) * f.qty) AS slip_entry
                             FROM trades t JOIN orders o ON o.trade_id = t.id AND o.role = 'en' JOIN fills f ON f.order_id = o.id
                             WHERE t.family_version_id=? AND t.opened_at>=? GROUP BY t.id""", p, params=(version, start))
    con = sqlite3.connect(f"file:{MKT}?mode=ro", uri=True)
    T["instrument"] = np.where(T.symbol.str.contains(":"), T.symbol, "binance-usdm:" + T.symbol)
    T["opened_ms"] = T.opened_at.astype("int64")
    T["closed_ms"] = pd.to_numeric(T.closed_at, errors="coerce").fillna(np.inf)
    risk = T.risk_amount.astype(float)
    T["initial_stop"] = T.entry - np.where(T.side == "long", 1, -1) * risk / T.qty
    T["entry_cost_r"] = (T.fee_entry + T.slip_entry) / risk
    T["net_r"] = pd.to_numeric(T.net_r, errors="coerce")
    n, tot, mean = window_stats(T, start, end, con, {})
    slip_bps = T.slip_bps.median() if len(T) else np.nan
    B = pd.read_csv(BANDS)
    B = B[B.family == version].set_index("measure")
    res = {"trades": n, "sum_r": tot, "mean_r": mean, "median_entry_slip_bps": slip_bps}
    verdict = []
    for m, v in (("n", n), ("sum_r", tot)):
        lo, hi = B.loc[m, "p05"], B.loc[m, "p95"]
        verdict.append(f"{m} {v:.2f} vs band {lo:.2f}..{hi:.2f}: " + ("below" if v < lo else "above" if v > hi else "inside"))
    if slip_bps == slip_bps:
        verdict.append(f"entry slippage {slip_bps:.1f} bps vs model {MODEL_SLIP_BPS}: " + ("BREAK (> 2x)" if slip_bps > 2 * MODEL_SLIP_BPS else "ok"))
    if replay:
        S = pd.read_sql_query("SELECT symbol, bar_close_time, payload_json FROM signals WHERE family_version_id=? AND bar_close_time BETWEEN ? AND ?",
                              p, params=(version, start, end))
        R = pd.read_sql_query("SELECT symbol, bar_close_time, payload_json FROM signals WHERE bar_close_time BETWEEN ? AND ?",
                              sqlite3.connect(Path(replay) / "backtest.db"), params=(start, end))
        norm = lambda s: s.str.replace("binance-usdm:", "", regex=False)
        live, rep = set(zip(norm(S.symbol), S.bar_close_time)), set(zip(norm(R.symbol), R.bar_close_time))
        res.update({"live_signals": len(live), "replay_signals": len(rep), "live_only": sorted(live - rep), "replay_only": sorted(rep - live)})
        verdict.append("signals: " + ("match" if live == rep else f"DIFFER (live only {len(live - rep)}, replay only {len(rep - live)})"))
    print(json.dumps(res, default=str, indent=1))
    print("\n".join(verdict))


if __name__ == "__main__":
    a = sys.argv[1:]
    {"bands": lambda: bands(a[1], a[2]), "review": lambda: review(a[1], a[2], a[3], a[4] if len(a) > 4 else None)}[a[0]]()
