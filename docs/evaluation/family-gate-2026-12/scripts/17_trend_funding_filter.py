"""trend + crowded gate, with and without a funding filter: skip a signal when the coin's 3-day funding is in the top
third of perp_core that day (16_funding.py found those trend trades earn ~0 in both periods). One more trial: N = 19.
Plain and heat cap K = 4 (median of 20 tie-break orders). Writes tables/trend_funding_filter_portfolio.csv."""
import importlib
import pickle

import numpy as np
import pandas as pd

from common import FROM_MS, OUT, TABLES, TO_MS

Y = importlib.import_module("13_ytc_book")
S = pickle.loads((OUT / "series_trend.pkl").read_bytes())
closes = {k: (v.d_ct, v.d_c) for k, v in S.items()}
D = pd.read_parquet(OUT / "funding_features.parquet").set_index(["instrument", "t"]).pct
T = pd.read_parquet(OUT / "ytc_trades.parquet").query("setup == 'breakout'").copy()
T["fpct"] = [D.get((i, int(t)), np.nan) for i, t in zip(T.instrument, T.signal_at)]
base = T[~T.crowded_long]
cfg = {"trend + crowded": base, "trend + crowded + funding filter": base[~(base.fpct > 2 / 3)]}
out = []
for name, d in cfg.items():
    for K in (None, 4):
        res = []
        for sd in ([None] if K is None else range(20)):
            pt = Y.portfolio(d, K, sd)
            for per, lo, hi in (("all", FROM_MS, TO_MS), ("2021-23", FROM_MS, Y.SPLIT_MS - 1), ("2024-26", Y.SPLIT_MS, TO_MS)):
                res.append({"config": name, "K": K or 0, "period": per, **Y.stats(pt, closes, 19, lo, hi)})
        out.append(pd.DataFrame(res).groupby(["config", "K", "period"]).median(numeric_only=True).reset_index())
R = pd.concat(out, ignore_index=True)
R.to_csv(TABLES / "trend_funding_filter_portfolio.csv", index=False, float_format="%.4f")
pd.set_option("display.width", 250)
print(R[["config", "K", "period", "n", "sum_net", "mean", "t", "sr_annual", "dsr"]].round(3).to_string())
