"""Mechanism behind the heat-cap result: net R per trade by how many same-family, same-side positions were already
open when it entered (runner trades). If late entries into a market-wide move are worse, a cap helps.
Writes tables/concurrency.csv."""
import numpy as np
import pandas as pd
from common import OUT, TABLES
T = pd.read_parquet(OUT / "trades_enriched.parquet")
rows = []
for fam, F in T.groupby("family"):
    for side, S in F.groupby("side"):
        o, c = S.opened_at_ms.to_numpy(), S.closed_at_ms.to_numpy()
        n_open = np.array([((o < oi) & (c > oi)).sum() for oi in o])  # opened strictly earlier, still open
        S = S.assign(n_open=n_open, b=pd.cut(n_open, [-1, 3, 7, 14, 1000], labels=["0-3", "4-7", "8-14", "15+"]))
        for b, g in S.groupby("b", observed=True):
            rows.append({"family": fam, "side": side, "already_open": str(b), "n": len(g), "mean_net": g.net_r.mean(),
                         "t": g.net_r.mean() / (g.net_r.std(ddof=1) / np.sqrt(len(g))), "sum_net": g.net_r.sum(), "years_pos": int((g.groupby("year").net_r.sum() > 0).sum())})
X = pd.DataFrame(rows); X.to_csv(TABLES / "concurrency.csv", index=False, float_format="%.4f")
print(X.to_string(index=False, float_format=lambda v: f"{v:.3f}"))
