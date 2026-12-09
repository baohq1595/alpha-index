"""Research check for a candidate rule: trade its signals with the runner's cost model and compare with a placebo.

The first gate of the edge-research workflow, before anything becomes a family. It answers three questions:
  1. Is there an edge before costs? gross R of the signals minus gross R of random entries on the same coins, same
     side, same exits (the placebo).
  2. Does it survive costs? net R, its block-bootstrap CI and t.
  3. Is it stable? both numbers in the first and the second half of the period.

Trades use the family-gate simulator (docs/evaluation/family-gate-2026-12/scripts/sim.py, a replica of the backtest
runner: next-bar-open entry, 7 bps slippage, taker fees, funding, 1h fills, one position per coin).

As a library (from a signal script in docs/evaluation/edge-research/scripts/):
    sys.path.insert(0, str(Path.home() / "workspace/alpha-index/knowledge/price-action/tools"))
    from edgecheck import Exit, check
    res = check(signals_df, tf="1d", atr="atr20", exit=Exit(stop=3, trail=None, max_bars=7), out="data/.../E005.json")
signals_df columns: instrument ("binance-usdm:BTCUSDT"), bar_close_time (ms, the signal bar's close), side.

From the shell (signals saved as csv or parquet with those columns):
    $PY knowledge/price-action/tools/edgecheck.py signals.parquet --tf 1d --atr atr20 --stop 3 --max-bars 7 --out res.json

Then: edge.py record E005 --check res.json
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pandas as pd

FG = Path(__file__).resolve().parents[3] / "docs" / "evaluation" / "family-gate-2026-12" / "scripts"
sys.path.insert(0, str(FG))
from common import MARKET_DB, block_ci  # noqa: E402
from sim import Exit, load_series, replay  # noqa: E402

DAY = 86_400_000
ADVANCE_RULE = "n >= 100, net R > 0 in both halves, edge vs placebo > 0 in both halves"


def _placebo(s, sigs: pd.DataFrame, ex: Exit, lo: int, hi: int, rng) -> list[dict]:
    """random bar closes of the same coin inside [lo, hi], same count and sides as the real signals"""
    ok = np.where((s.ct >= lo) & (s.ct <= hi) & (s.atr > 0))[0]
    if len(ok) == 0:
        return []
    k = rng.choice(ok, size=len(sigs), replace=len(sigs) > len(ok))
    fake = pd.DataFrame({"bar_close_time": s.ct[np.sort(k)], "side": rng.permutation(sigs.side.to_numpy())})
    return replay(s, fake, ex, hi + 30 * DAY)


def _tstat(x) -> float:
    x = np.asarray(x, float)
    return float(x.mean() / (x.std(ddof=1) / np.sqrt(len(x)))) if len(x) > 2 and x.std(ddof=1) > 0 else float("nan")


def check(signals: pd.DataFrame, tf: str, atr: str, exit: Exit, out: str | Path | None = None, placebo_repeats: int = 20,
          split_ms: int | None = None, to_ms: int | None = None, seed: int = 7) -> dict:
    sig = signals.copy()
    sig["bar_close_time"] = sig["bar_close_time"].astype("int64")
    sig = sig.sort_values(["instrument", "bar_close_time"])
    lo, hi = int(sig.bar_close_time.min()), int(sig.bar_close_time.max())
    to_ms = to_ms or hi + 30 * DAY
    con = sqlite3.connect(f"file:{MARKET_DB}?mode=ro", uri=True)
    rng = np.random.default_rng(seed)
    real, fake = [], []
    skipped = []
    for inst, g in sig.groupby("instrument"):
        try:
            s = load_series(con, inst, tf, atr)
        except (IndexError, ValueError):
            skipped.append(inst)
            continue
        for t in replay(s, g[["bar_close_time", "side"]], exit, to_ms):
            real.append(t)
        for r in range(placebo_repeats):
            for t in _placebo(s, g, exit, lo, hi, rng):
                t["repeat"] = r
                fake.append(t)
    R, P = pd.DataFrame(real), pd.DataFrame(fake)
    if R.empty:
        raise SystemExit("no trades: check instrument names, tf and the atr key")
    split_ms = split_ms or lo + (hi - lo) // 2
    R["cost_r"] = R.fee_r + R.slip_r + R.fund_r
    h1, h2 = R[R.signal_at <= split_ms], R[R.signal_at > split_ms]
    p1, p2 = P[P.opened_at <= split_ms], P[P.opened_at > split_ms]
    ci = block_ci((R.opened_at // DAY).to_numpy(), R.net_r.to_numpy())
    res = {
        "n": int(len(R)), "signals": int(len(sig)), "skipped_instruments": skipped,
        "period": f"{pd.Timestamp(lo, unit='ms').date()} to {pd.Timestamp(hi, unit='ms').date()}",
        "split": str(pd.Timestamp(split_ms, unit="ms").date()), "split_ms": int(split_ms), "tf": tf, "atr": atr, "exit": exit.__dict__,
        "gross_r": float(R.gross_r.mean()), "placebo_gross_r": float(P.gross_r.mean()) if len(P) else float("nan"),
        "cost_r": float(R.cost_r.mean()), "net_r": float(R.net_r.mean()), "net_r_2x": float(R.net_r2x.mean()),
        "t": _tstat(R.net_r), "ci_lo": ci[0], "ci_hi": ci[1], "win_rate": float((R.net_r > 0).mean()),
        "first_half": float(h1.net_r.mean()) if len(h1) else float("nan"),
        "second_half": float(h2.net_r.mean()) if len(h2) else float("nan"),
        "n_first_half": int(len(h1)), "n_second_half": int(len(h2)),
        "edge_first_half": float(h1.gross_r.mean() - p1.gross_r.mean()) if len(h1) and len(p1) else float("nan"),
        "edge_second_half": float(h2.gross_r.mean() - p2.gross_r.mean()) if len(h2) and len(p2) else float("nan"),
        "by_side": {k: {"n": int(len(g)), "net_r": float(g.net_r.mean())} for k, g in R.groupby("side")},
        "by_year": {int(k): {"n": int(len(g)), "net_r": float(g.net_r.mean())}
                    for k, g in R.groupby(pd.to_datetime(R.opened_at, unit="ms").dt.year)},
        "placebo_repeats": placebo_repeats, "advance_rule": ADVANCE_RULE,
    }
    res["edge_vs_placebo"] = res["gross_r"] - res["placebo_gross_r"]
    res["advance"] = bool(res["n"] >= 100 and res["first_half"] > 0 and res["second_half"] > 0
                          and res["edge_first_half"] > 0 and res["edge_second_half"] > 0)
    if out:
        out = Path(out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(res, indent=1, default=float))
        R.to_parquet(out.with_suffix(".trades.parquet"))
    return res


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("signals")
    p.add_argument("--tf", required=True, choices=["1h", "4h", "1d"])
    p.add_argument("--atr", required=True, help="ATR key in ta_frames, e.g. atr20 (1d) or atr14")
    p.add_argument("--stop", type=float, required=True, help="stop distance in ATR")
    p.add_argument("--trail", type=float)
    p.add_argument("--target-r", type=float)
    p.add_argument("--max-bars", type=int)
    p.add_argument("--placebo", type=int, default=20)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    f = Path(a.signals)
    sig = pd.read_parquet(f) if f.suffix == ".parquet" else pd.read_csv(f)
    res = check(sig, a.tf, a.atr, Exit(stop=a.stop, trail=a.trail, target_r=a.target_r, max_bars=a.max_bars), a.out, a.placebo)
    print(json.dumps({k: v for k, v in res.items() if k not in ("by_year",)}, indent=1, default=float))


if __name__ == "__main__":
    main()
