"""Does closing a trade at a guardian event beat the family's own exit, per trade? (WP-28 follow-up.)

A policy closes the trade at its first flagged event (realised R = event R; the exit fee is paid either way, a stop
exit is a taker order too, so costs are not charged to the early exit). Out of sample = trades opened from 2025 on.
Thresholds are fixed on the training trades only.

  python tools/replay-eval/analysis/exit_policy.py    (needs features.parquet from signal_ceiling.py)
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

f = pd.read_parquet("data/replay/analysis/features.parquet")
items = pd.read_json("data/replay/sets/guardian-set@1+labels@1.jsonl", lines=True)[["id", "eventR", "exitR"]]
f = f.merge(items, on="id", suffixes=("", "_x"))
feats = [c for c in f.columns if c not in ("id", "run", "tradeId", "t", "kind", "family", "label", "y", "eventR_x", "exitR")]
first_t = f.groupby(["run", "tradeId"]).t.transform("min")
cut = pd.Timestamp("2025-01-01", tz="UTC").value // 10**6
f["test"] = first_t >= cut
tr, te = f[~f.test], f[f.test].copy()
clf = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, random_state=0).fit(tr[feats], tr.y < 0)
tr_p = clf.predict_proba(tr[feats])[:, 1]
te["p"] = clf.predict_proba(te[feats])[:, 1]

def run_policy(df, flag):
    df = df.assign(flag=flag).sort_values("t")
    out = []
    for (_, _), g in df.groupby(["run", "tradeId"], sort=False):
        hit = g[g.flag]
        out.append((g.exitR.iloc[0], hit.eventR.iloc[0] if len(hit) else g.exitR.iloc[0], len(hit) > 0))
    o = pd.DataFrame(out, columns=["actual", "policy", "acted"])
    d = o.policy - o.actual
    return len(o), o.acted.mean(), o.actual.sum(), o.policy.sum(), d.mean(), d.std() / np.sqrt(len(d))

print("test trades: those with at least one guardian event (the rest are unchanged by any policy)\n")
print(f"{'policy':55s} {'trades':>6s} {'acted':>6s} {'sum R actual':>12s} {'sum R policy':>12s} {'mean dR/trade':>13s} {'se':>6s}")
for q in [0.6, 0.8, 0.9, 0.95]:
    thr = np.quantile(tr_p, q)
    r = run_policy(te, te.p >= thr)
    print(f"{'model: close when P(lose) >= train q' + str(q):55s} {r[0]:6d} {r[1]:6.1%} {r[2]:12.1f} {r[3]:12.1f} {r[4]:+13.3f} {r[5]:6.3f}")
rules = {
    "close on invalidation_hit": te.kind == "invalidation_hit",
    "close on stop_near": te.kind == "stop_near",
    "close on any event": np.ones(len(te), bool),
    "close when R open >= 2 and room to stop >= 1 R": (te.eventR >= 2) & (te.room_r >= 1),
    "close when R open >= 3 and room to stop >= 1.5 R": (te.eventR >= 3) & (te.room_r >= 1.5),
    "close when R open <= -0.5 (losing) on any event": te.eventR <= -0.5,
}
for name, flag in rules.items():
    r = run_policy(te, np.asarray(flag))
    print(f"{name:55s} {r[0]:6d} {r[1]:6.1%} {r[2]:12.1f} {r[3]:12.1f} {r[4]:+13.3f} {r[5]:6.3f}")
