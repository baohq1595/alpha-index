"""Side x regime cross-tabs and year-by-year consistency of the candidate filters (runner trades).
Writes tables/crosstab.csv. A filter is worth a trial only if it holds in most years, not just in the pooled sum."""
import numpy as np
import pandas as pd
from common import OUT, TABLES

T = pd.read_parquet(OUT / "trades_enriched.parquet")
T["mvol_hi"] = np.where(T.mkt_vol_pctile > 0.67, "mkt vol high", "mkt vol low/mid")
T["mkt50"] = np.where(T.mkt_ret50 > 0, "mkt 50d up", "mkt 50d down")
T["svol_hi"] = np.where(T.atrPctile180 > 67, "sym vol high", "sym vol low/mid")
T["breadth_hi"] = np.where(T.breadth200 > 0.6, "breadth >60%", "breadth <=60%")
T["myx"] = T.instrument.str.contains("MYXUSDT")
rows = []
def add(fam, label, g):
    by_year = g.groupby("year").net_r.sum()
    x = g.net_r.sort_values(ascending=False).to_numpy()
    k = max(1, len(x) // 100)
    rows.append({"family": fam, "cut": label, "n": len(g), "sum_net": g.net_r.sum(), "mean": g.net_r.mean(),
                 "t": g.net_r.mean() / (g.net_r.std(ddof=1) / np.sqrt(len(g))) if len(g) > 2 else np.nan,
                 "sum_ex_top1pct": x[k:].sum(), "years_pos": int((by_year > 0).sum()), "years": len(by_year),
                 "by_year": " ".join(f"{y}:{v:+.0f}" for y, v in by_year.items())})
for fam, F in T.groupby("family"):
    add(fam, "all", F)
    add(fam, "all ex MYX", F[~F.myx])
    for side, S in F.groupby("side"):
        add(fam, f"{side}", S)
        for dim in ("mkt50", "mvol_hi", "breadth_hi", "svol_hi"):
            for b, g in S.groupby(dim):
                add(fam, f"{side} | {b}", g)
X = pd.DataFrame(rows)
X.to_csv(TABLES / "crosstab.csv", index=False, float_format="%.4f")
pd.set_option("display.width", 250); pd.set_option("display.max_colwidth", 80)
print(X.to_string(index=False, float_format=lambda v: f"{v:.3f}"))
