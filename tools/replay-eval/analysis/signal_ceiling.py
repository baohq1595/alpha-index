"""Is the outcome after a guardian event predictable from what is known at the event? (WP-28 follow-up.)

If a plain gradient-boosted model on event-time facts cannot beat the class average out of sample, no prompt on the
same facts will, and the verdict should not claim to predict. Target y = exitR - eventR (what holding on gave).
Out of sample = trades that opened on or after 2025-01-01 (train on earlier trades). Value of a policy = mean R
gained per item by closing at the event when the model predicts y < -threshold.

  python tools/replay-eval/analysis/signal_ceiling.py      (writes data/replay/analysis/features.parquet)
"""
import json
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.metrics import roc_auc_score

DATA = Path("data")
OUT = DATA / "replay/analysis"
OUT.mkdir(parents=True, exist_ok=True)
FRAME_KEYS = ["rsi14", "adx14", "atrPct", "ema20DistAtr", "ema50DistAtr", "ema200DistAtr", "ema50SlopePct", "donchPos20", "volXAvg", "chgPct", "bbWidthPctile"]

items = pd.read_json(DATA / "replay/sets/guardian-set@1+labels@1.jsonl", lines=True)
items["y"] = items.exitR - items.eventR
items["kind"] = items.events.map(lambda es: sorted({e["kind"] for e in es})[0])
items["n_events"] = items.events.map(len)
items["family"] = items.run.str.split("_").str[0]
for c in ["mark", "entry", "initialStop", "stop"]:
    items[c] = items[c].astype(float)
d = np.where(items.side == "long", 1, -1)
risk = (items.entry - items.initialStop).abs()
items["room_r"] = d * (items.mark - items.stop) / risk          # distance to the working stop, in R
items["locked_r"] = d * (items.stop - items.entry) / risk       # R locked in by the working stop
items["stop_moved"] = (items.stop != items.initialStop).astype(int)
items["is_long"] = (items.side == "long").astype(int)
items["fund_rate"] = items.events.map(lambda es: next((float(e["detail"].get("rate", "nan")) for e in es if "rate" in e["detail"]), np.nan)) * d

# trade facts: opened_at, mfe so far is not stored per tick, so use hours held
opened = {}
for run in items.run.unique():
    con = sqlite3.connect(f"file:{DATA}/backtests/{run}/backtest.db?mode=ro", uri=True)
    opened.update({(run, i): o for i, o in con.execute("SELECT id, opened_at FROM trades")})
items["hours_held"] = [(t - opened[(r, i)]) / 3.6e6 for r, i, t in zip(items.run, items.tradeId, items.t)]

# market facts at t: the last closed 4h and 1d frames
m = sqlite3.connect(f"file:{DATA}/market.db?mode=ro", uri=True)
q = "SELECT values_json, structure FROM ta_frames WHERE instrument_id=? AND tf=? AND version='analysis@1.0.0' AND close_time<=? ORDER BY close_time DESC LIMIT 1"
for tf in ["4h", "1d"]:
    rows = []
    for i, t in zip(items.instrument, items.t):
        r = m.execute(q, (i, tf, int(t))).fetchone()
        v = json.loads(r[0]) if r else {}
        rows.append([v.get(k, np.nan) for k in FRAME_KEYS] + [{"up": 1, "down": -1}.get(r[1], 0) if r else np.nan])
    f = pd.DataFrame(rows, columns=[f"{tf}_{k}" for k in FRAME_KEYS + ["structure"]], index=items.index)
    # signed by the trade's side, so "with the trade" is positive
    for k in ["ema20DistAtr", "ema50DistAtr", "ema200DistAtr", "ema50SlopePct", "chgPct", "structure"]:
        f[f"{tf}_{k}"] *= d
    f[f"{tf}_donchPos20"] = np.where(d == 1, f[f"{tf}_donchPos20"], 1 - f[f"{tf}_donchPos20"])
    items = pd.concat([items, f], axis=1)

feats = ["eventR", "room_r", "locked_r", "stop_moved", "is_long", "fund_rate", "hours_held", "n_events"] + [c for c in items if c[:3] in ("4h_", "1d_")]
for k in items.kind.unique():
    items[f"k_{k}"] = (items.kind == k).astype(int)
for f_ in items.family.unique():
    items[f"f_{f_}"] = (items.family == f_).astype(int)
feats += [c for c in items if c.startswith(("k_", "f_"))]
items[["id", "run", "tradeId", "t", "kind", "family", "label", "y"] + feats].to_parquet(OUT / "features.parquet")

opened_at = np.array([opened[(r, i)] for r, i in zip(items.run, items.tradeId)])
cut = pd.Timestamp("2025-01-01", tz="UTC").value // 10**6
tr, te = items[opened_at < cut], items[opened_at >= cut]
print(f"train {len(tr)} items / {tr.tradeId.nunique()} trades; test {len(te)} items / {te.tradeId.nunique()} trades")

clf = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, random_state=0)
clf.fit(tr[feats], tr.y < 0)
p = clf.predict_proba(te[feats])[:, 1]
print(f"\nP(holding loses) AUC out of sample: {roc_auc_score(te.y < 0, p):.3f}  (base rate {(te.y < 0).mean():.1%})")
reg = HistGradientBoostingRegressor(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=200, random_state=0, loss="absolute_error")
reg.fit(tr[feats], tr.y.clip(-3, 10))
pred = reg.predict(te[feats])
te = te.assign(p=p, pred=pred)
print("\nclose at the event when the model says so (test, per acted item; edge = vs the class mean y):")
for q_ in [0.5, 0.7, 0.8, 0.9]:
    thr = np.quantile(p, q_)
    acted = te[te.p >= thr]
    cm = te.groupby("kind").y.mean()
    edge = (cm.reindex(acted.kind).values - acted.y.values).mean()
    print(f"  top {1 - q_:.0%} by P(lose): n={len(acted)}, mean y {acted.y.mean():+.3f}, gain -y {-acted.y.mean():+.3f} R, edge vs class {edge:+.3f} R")
print(f"  all items: mean y {te.y.mean():+.3f}")
print("\ndeciles of P(holding loses) on test: mean y, share y<0")
te["dec"] = pd.qcut(te.p, 10, labels=False, duplicates="drop")
print(te.groupby("dec").agg(n=("y", "size"), mean_y=("y", "mean"), lose=("y", lambda s: (s < 0).mean())).round(3).to_string())
imp = pd.Series(np.abs(np.corrcoef(np.c_[te[feats].fillna(0).values, te.y.values].T)[-1, :-1]), index=feats).sort_values(ascending=False)
print("\n|corr(feature, y)| on test, top 10:\n" + imp.head(10).round(3).to_string())
