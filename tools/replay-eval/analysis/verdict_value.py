"""What following a guardian verdict was worth, in R (WP-28 follow-up).

For each replay item, y = exitR - eventR: what holding from the event to the trade's own exit gave. Closing at the
event instead gives 0 (before costs). A verdict that says "get out" is worth -y on that item. Compared per alert class
against the class average, so a verdict only earns credit for picking the worse items, not for the class being bad.

  python tools/replay-eval/analysis/verdict_value.py data/replay/run_20261205T100304
"""
import json
import sys
from pathlib import Path

import pandas as pd

run = Path(sys.argv[1])
items = pd.read_json("data/replay/sets/guardian-set@1+labels@1.jsonl", lines=True)
items["y"] = items.exitR - items.eventR
items["kind"] = items.events.map(lambda es: sorted({e["kind"] for e in es})[0])
out = [json.loads(l) for l in open(run / "outputs.jsonl") if '"suite":"guardian"' in l]
v = pd.DataFrame(out)[["itemId", "rep", "verdict"]].merge(items[["id", "kind", "y", "label"]], left_on="itemId", right_on="id")

print(f"items in set {len(items)}; mean y {items.y.mean():.3f} R; share y<0 {(items.y < 0).mean():.1%}")
print("\nmean y by class (whole set):")
print(items.groupby("kind").y.agg(["count", "mean", "median"]).round(3).to_string())
print("\nsampled verdicts: mean y by class x verdict (n)")
t = v.groupby(["kind", "verdict"]).y.agg(["count", "mean"]).round(3)
t["class_mean"] = v.groupby("kind").y.mean().reindex(t.index.get_level_values(0)).values.round(3)
t["edge_if_exit"] = (t["class_mean"] - t["mean"]).round(3)
print(t.to_string())
ex = v[v.verdict.isin(["INVALIDATED", "TAKE_PARTIAL"])]
print(f"\nexit on INVALIDATED/TAKE_PARTIAL: {len(ex)} verdicts, mean y {ex.y.mean():.3f} vs sample mean {v.y.mean():.3f}")
