"""The daily Sharpe a family needs for DSR >= 0.95 over T = 2,164 days, by n_trials, at the skew/kurtosis each family
shows now; and the mean net R per trade needed for ci_low > 0 and the sample-size check, at the family's sd and n.
Writes tables/dsr_hurdle.csv and tables/mean_hurdle.csv."""
import math
import pandas as pd
from scipy.optimize import brentq
from common import RUNS, TABLES, summary
from sim import dsr

rows, rows2 = [], []
for fam in RUNS:
    s = summary(fam)["stats"]
    d = s["daily"]
    T, sk, ku = d["days"], d["skew"], d["kurtosis"]
    r = {"family": fam, "sr_annual_now": d["sharpeAnnual"], "skew": sk, "kurt": ku, "dsr_now": s["dsr"]["dsr"], "n_trials_now": s["dsr"]["nTrials"]}
    for N in (1, 2, 3, 4, 6, 10):
        need = brentq(lambda x: dsr(x, T, sk, ku, N)[0] - 0.95, 1e-6, 0.5)
        r[f"sr_annual_needed_N{N}"] = need * math.sqrt(365)
    rows.append(r)
    ds = s["describe"]
    n, sd, mu = ds["n"], ds["stdev"], ds["mean"]
    ci = s["ci"]
    # day-block design effect: the bootstrap half-width vs the iid one
    se_iid = sd / math.sqrt(n)
    se_blk = (ci["hi"] - ci["lo"]) / (2 * 1.96)
    rows2.append({"family": fam, "n": n, "mean": mu, "sd": sd, "se_iid": se_iid, "se_block": se_blk, "design_effect": (se_blk / se_iid) ** 2,
                  "mean_needed_ci_low": 1.96 * se_blk, "mean_needed_sample_size_at_n": 2 * sd / math.sqrt(n),
                  "n_needed_at_current_mean": (2 * sd / mu) ** 2 if mu > 0 else None})
a = pd.DataFrame(rows); b = pd.DataFrame(rows2)
a.to_csv(TABLES / "dsr_hurdle.csv", index=False, float_format="%.4f"); b.to_csv(TABLES / "mean_hurdle.csv", index=False, float_format="%.4f")
pd.set_option("display.width", 250)
print(a.to_string(index=False, float_format=lambda x: f"{x:.3f}")); print(b.to_string(index=False, float_format=lambda x: f"{x:.4f}"))
