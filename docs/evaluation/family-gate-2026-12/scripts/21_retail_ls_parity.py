"""Parity of retail_ls@1.0.0 as built (TS snapshot z-score, backtest runner) with the research rule (19_retail_contrarian.py).

Input: a `pnpm backtest -- --family retail_ls@1.0.0` run folder (argument), its backtest.db signals and trades.csv;
research daily features oi_daily.parquet (gls_z). Compared on coin-days where the coin was a perp_core member that day
(the runner scans point-in-time perp_core; the research used the frozen top-30 list):
  z: the signal's globalLsZ90d vs research gls_z on the same coin-day (the archive feeds both);
  signal days: research gls_z <= -1 days vs runner signals (both directions);
  trades: n, mean net R, per year, vs the research stream on the same coins.
Writes tables/retail_ls_parity.csv.
Usage: python 21_retail_ls_parity.py <run dir>
"""
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from common import OUT, ROOT, TABLES

DAY = 86_400_000


def main(run: Path):
    sig = pd.read_sql_query("SELECT symbol, bar_close_time, payload_json FROM signals", sqlite3.connect(run / "backtest.db"))
    sig["z_ts"] = [json.loads(p)["features"]["globalLsZ90d"] for p in sig.payload_json]
    sig["symbol"] = sig.symbol.str.replace("binance-usdm:", "", regex=False)
    D = pd.read_parquet(OUT / "oi_daily.parquet")[["symbol", "close_time", "gls_z"]]
    mk = sqlite3.connect(f"file:{ROOT / 'data' / 'market.db'}?mode=ro", uri=True)
    mem = pd.read_sql_query("SELECT instrument_id, valid_from, valid_to FROM universe_members WHERE universe='perp_core@binance-usdm'", mk)
    mem["symbol"] = mem.instrument_id.str.replace("binance-usdm:", "", regex=False)
    lo, hi = int(sig.bar_close_time.min()), int(sig.bar_close_time.max())
    D = D[(D.close_time >= lo) & (D.close_time <= hi)].merge(mem[["symbol", "valid_from", "valid_to"]], on="symbol")
    D = D[(D.close_time >= D.valid_from) & (D.valid_to.isna() | (D.close_time < D.valid_to))].drop_duplicates(["symbol", "close_time"])
    m = sig.merge(D, left_on=["symbol", "bar_close_time"], right_on=["symbol", "close_time"], how="left")
    zd = (m.z_ts - m.gls_z).abs()
    research_days = set(zip(D[D.gls_z <= -1].symbol, D[D.gls_z <= -1].close_time))
    runner_days = set(zip(sig.symbol, sig.bar_close_time))
    common_syms = set(D.symbol)
    only_research = {k for k in research_days - runner_days}
    only_runner = {k for k in runner_days - research_days if k[0] in common_syms}
    tr = pd.read_csv(run / "trades.csv")
    out = {
        "runner_signals": len(sig), "signals_on_research_coins": int(m.gls_z.notna().sum()),
        "z_abs_diff_median": float(zd.median()), "z_abs_diff_p99": float(zd.quantile(0.99)), "z_abs_diff_max": float(zd.max()),
        "research_signal_days_in_perp_core": len(research_days), "only_research": len(only_research), "only_runner": len(only_runner),
        "trades": len(tr),
    }
    print(pd.Series(out).to_string())
    print("only research (first 10):", sorted(only_research)[:10])
    print("only runner (first 10):", sorted(only_runner)[:10])
    rcol = "net_r"
    ocol = "opened_at"
    tr["year"] = pd.to_datetime(tr[ocol], utc=True).dt.year
    by = tr.groupby("year")[rcol].agg(["size", "mean", "sum"]).round(3)
    print(by.to_string())
    print("all: n", len(tr), "mean", round(tr[rcol].mean(), 4), "t", round(tr[rcol].mean() / (tr[rcol].std(ddof=1) / np.sqrt(len(tr))), 2))
    rows = [{"metric": k, "value": v} for k, v in out.items()] + [
        {"metric": f"mean_net_r_{y}", "value": r["mean"]} for y, r in by.iterrows()] + [
        {"metric": "mean_net_r_all", "value": tr[rcol].mean()}]
    pd.DataFrame(rows).to_csv(TABLES / "retail_ls_parity.csv", index=False, float_format="%.4f")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
