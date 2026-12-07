"""Decompose each family's runner trades (trades_enriched.parquet from 01_enrich.py) by side, year, market regime,
liquidity, exit reason and hold time; cost terms against gross edge; MAE/MFE. Writes tables/decomp_<family>.csv and
tables/mae_mfe.csv, and prints them.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from common import OUT, TABLES

T = pd.read_parquet(OUT / "trades_enriched.parquet")
mk = pd.read_parquet(OUT / "market_daily.parquet")

T["breadth_b"] = pd.cut(T.breadth200, [-0.01, 0.3, 0.6, 1.01], labels=["bear(<30% >EMA200)", "mixed(30-60%)", "bull(>60%)"])
T["mkt50_b"] = np.where(T.mkt_ret50.isna(), "na", np.where(T.mkt_ret50 > 0, "mkt 50d up", "mkt 50d down"))
T["mvol_b"] = pd.cut(T.mkt_vol_pctile, [-0.01, 0.33, 0.67, 1.01], labels=["mkt vol low", "mkt vol mid", "mkt vol high"])
T["svol_b"] = pd.cut(T.atrPctile180, [-1, 33, 67, 101], labels=["sym ATR pctile low", "mid", "high"])
T["liq_b"] = pd.cut(T.liq_rank, [0, 10, 20, 30], labels=["liq rank 1-10", "11-20", "21-30"])
T["tenure_b"] = pd.cut(T.tenure_d, [-1, 90, 365, 1e9], labels=["in perp_core <90d", "90-365d", ">1y"])
T["listing_b"] = pd.cut(T.listing_age_d, [-1, 180, 730, 1e9], labels=["listed <180d", "180d-2y", ">2y"])
T["trend_b"] = np.where(T.ema200DistAtr.isna(), "na", np.where(T.ema200DistAtr > 0, "sym > EMA200", "sym < EMA200"))
T["adx_b"] = pd.cut(T.adx14, [0, 20, 30, 200], labels=["ADX<20", "ADX 20-30", "ADX>30"])
T["with_trend"] = np.where(T.ema200DistAtr.isna(), "na",
                           np.where((T.ema200DistAtr > 0) == (T.side == "long"), "side with EMA200", "side against EMA200"))
hold_d = T.hold_h / 24
T["hold_b"] = pd.cut(hold_d, [-1, 1, 3, 10, 30, 1e9], labels=["<1d", "1-3d", "3-10d", "10-30d", ">30d"])


def agg(g: pd.DataFrame) -> pd.Series:
    n = len(g)
    se = g.net_r.std(ddof=1) / np.sqrt(n) if n > 1 else np.nan
    return pd.Series({
        "n": n, "sum_net": g.net_r.sum(), "mean_net": g.net_r.mean(), "t": g.net_r.mean() / se if se else np.nan,
        "mean_gross": g.gross_r.mean(), "cost": g.cost_r.mean(), "fee": g.fee_r.mean(), "slip": g.slip_r.mean(),
        "fund": g.funding_r.mean(), "win": (g.net_r > 0).mean(), "hold_d": g.hold_h.mean() / 24,
        "mfe": g.mfe_r.median(), "mae": g.mae_r.median(),
    })


DIMS = ["side", "year", "breadth_b", "mkt50_b", "mvol_b", "svol_b", "trend_b", "with_trend", "adx_b", "liq_b", "tenure_b",
        "listing_b", "exit_reason", "hold_b"]
pd.set_option("display.width", 250)
pd.set_option("display.max_columns", 30)
for fam, F in T.groupby("family"):
    out = [agg(F).to_frame().T.assign(dim="all", bucket="all")]
    for d in DIMS:
        a = F.groupby(d, observed=True).apply(agg)
        a["dim"] = d
        a["bucket"] = a.index.astype(str)
        out.append(a.reset_index(drop=True))
    if fam in ("trend", "dow", "pattern_4h"):  # side x year for two-sided families
        a = F.groupby(["side", "year"]).apply(agg)
        a["dim"] = "side x year"
        a["bucket"] = [f"{s} {y}" for s, y in a.index]
        out.append(a.reset_index(drop=True))
    tab = pd.concat(out, ignore_index=True)[["dim", "bucket", "n", "sum_net", "mean_net", "t", "mean_gross", "cost", "fee", "slip", "fund", "win", "hold_d", "mfe", "mae"]]
    tab.to_csv(TABLES / f"decomp_{fam}.csv", index=False, float_format="%.4f")
    print(f"\n===== {fam}")
    print(tab.to_string(index=False, float_format=lambda x: f"{x:.3f}"))

# ---------- MAE / MFE: are stops too tight, is profit given back
rows = []
for fam, F in T.groupby("family"):
    win = F[F.net_r > 0]
    los = F[F.net_r <= 0]
    rows.append({
        "family": fam, "n": len(F),
        "losers_mfe_ge_1r": (los.mfe_r >= 1).mean(),  # losers that were +1 R first
        "losers_mfe_ge_2r": (los.mfe_r >= 2).mean(),
        "all_mfe_ge_1r": (F.mfe_r >= 1).mean(), "all_mfe_ge_2r": (F.mfe_r >= 2).mean(), "all_mfe_ge_3r": (F.mfe_r >= 3).mean(),
        "winners_mae_gt_0.7r": (win.mae_r > 0.7).mean(),  # winners that nearly stopped out
        "stops_mae_lt_1.1": None,
        "median_giveback_winners": (win.mfe_r - win.gross_r).median(),
        "mean_giveback_all": (F.mfe_r - F.gross_r).mean(),
        "mean_mfe": F.mfe_r.mean(), "mean_gross": F.gross_r.mean(),
        "share_full_stop": (F.gross_r <= -0.95).mean(),
        "median_hours_to_mfe": F.mfe_at_h.median(),
    })
mm = pd.DataFrame(rows).drop(columns=["stops_mae_lt_1.1"])
mm.to_csv(TABLES / "mae_mfe.csv", index=False, float_format="%.4f")
print("\n===== MAE/MFE")
print(mm.to_string(index=False, float_format=lambda x: f"{x:.3f}"))

# MFE distribution: share of trades reaching k R (for what a fixed target would capture)
ks = [0.5, 1, 1.5, 2, 3, 5]
dist = pd.DataFrame({fam: [(F.mfe_r >= k).mean() for k in ks] for fam, F in T.groupby("family")}, index=[f"MFE>={k}R" for k in ks])
dist.to_csv(TABLES / "mfe_reach.csv", float_format="%.4f")
print(dist.to_string(float_format=lambda x: f"{x:.3f}"))

# concentration: share of total net R from the top 1% / 5% of trades
conc = []
for fam, F in T.groupby("family"):
    x = F.net_r.sort_values(ascending=False).to_numpy()
    conc.append({"family": fam, "sum": x.sum(), "top1pct_sum": x[: max(1, len(x) // 100)].sum(), "top5pct_sum": x[: max(1, len(x) // 20)].sum(),
                 "sum_without_top1pct": x[max(1, len(x) // 100):].sum()})
conc = pd.DataFrame(conc)
conc.to_csv(TABLES / "concentration.csv", index=False, float_format="%.3f")
print(conc.to_string(index=False, float_format=lambda x: f"{x:.2f}"))
