"""Two ways of combining the families, measured on the runner-replica base trades (variants_<family>.parquet):
1. agreement: trend trades split by whether another family signalled the same symbol and side within 5 days before
   (signal-level confluence);
2. portfolio: correlation of the families' daily R and the annual Sharpe of equal-risk blends (stream-level combination).
Writes tables/combine_agreement.csv, tables/combine_corr.csv, tables/combine_blends.csv."""
import math
import pickle
import sqlite3
import numpy as np
import pandas as pd
from common import BT, DAY, FROM_MS, OUT, RUNS, TABLES, TO_MS
from sim import daily_r

FAMS = ["trend", "dow", "htf_candle", "pattern_4h", "confluence"]
sig = {}
for f in FAMS:
    bt = sqlite3.connect(f"file:{BT / RUNS[f] / 'backtest.db'}?mode=ro", uri=True)
    sig[f] = pd.read_sql_query("SELECT symbol, side, bar_close_time t FROM signals", bt)
tr = {f: pd.read_parquet(OUT / f"variants_{f}.parquet").query("variant == 'base'") for f in FAMS}

# 1. agreement with trend
rows = []
T = tr["trend"]
for other in FAMS[1:]:
    s = sig[other]
    agree = []
    for r in T.itertuples():
        m = s[(s.symbol == r.instrument) & (s.side == r.side) & (s.t <= r.signal_at) & (s.t >= r.signal_at - 5 * DAY)]
        agree.append(len(m) > 0)
    agree = np.array(agree)
    for flag, g in ((True, T[agree]), (False, T[~agree])):
        rows.append({"other": other, "other_agrees": flag, "n": len(g), "mean_net": g.net_r.mean(), "sum_net": g.net_r.sum(),
                     "t": g.net_r.mean() / (g.net_r.std(ddof=1) / math.sqrt(len(g))) if len(g) > 2 else np.nan})
A = pd.DataFrame(rows)
A.to_csv(TABLES / "combine_agreement.csv", index=False, float_format="%.4f")
print(A.to_string(index=False, float_format=lambda v: f"{v:.3f}"))

# 2. daily R per family and blends
D = {}
for f in FAMS:
    S = pickle.loads((OUT / f"series_{f}.pkl").read_bytes())
    D[f] = daily_r(tr[f], {k: (v.d_ct, v.d_c) for k, v in S.items()}, FROM_MS, TO_MS)
D = pd.DataFrame(D)
C = D.corr()
C.to_csv(TABLES / "combine_corr.csv", float_format="%.3f")
print(C.to_string(float_format=lambda v: f"{v:+.2f}"))
sr = lambda x: x.mean() / x.std() * math.sqrt(365)
blends = {f: D[f] for f in FAMS}
blends["trend + dow"] = D.trend + D.dow
blends["trend + htf_candle"] = D.trend + D.htf_candle
blends["trend + dow + htf_candle"] = D.trend + D.dow + D.htf_candle
B = pd.DataFrame([{"stream": k, "sum_R": v.sum(), "annual_sharpe": sr(v)} for k, v in blends.items()])
B.to_csv(TABLES / "combine_blends.csv", index=False, float_format="%.3f")
print(B.to_string(index=False, float_format=lambda v: f"{v:.3f}"))
