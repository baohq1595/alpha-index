"""Intraday research helpers (15m / 1h), from E042 on.

- atr(): ATR(n) with TA-Lib's definition (true range from the 2nd bar, first value = mean of the first n true ranges,
  then Wilder smoothing), so research on 1h history matches the analysis worker's atr14 (crosscheck() below).
- load_series(): a sim.Series for a 1h instrument with that ATR, so edgecheck and the family-gate simulator run on 1h
  bars whose worker frames only exist for the last days. Stops fill on the same 1h path (a stop and a target in the
  same hour: the stop first, as sim does). Use: `edgecheck.load_series = intraday.load_series` before check().
- costs(): the cost hurdle by timeframe (one round trip in bps and in R for stops of k ATR).
Run alone: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/intraday.py
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import ctx  # noqa: E402  (sets the snapshot path first)
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import sim  # noqa: E402  (family-gate simulator, on the path through ctx)
from common import candles, frames, funding  # noqa: E402

TOP = sorted(set(pd.read_parquet(ctx.FG / "oi_1h.parquet").symbol) - {"BTCUSDT", "ETHUSDT"})  # BTC/ETH: 1h only from Nov 2026
TAKER_RT_BPS = 2 * (sim.FEE_TAKER + sim.SLIP) * 1e4   # 24 bps: taker in and out, 7 bps slippage each side
MAKER_RT_BPS = 2 * sim.FEE_MAKER * 1e4                # 4 bps: limit in and out, filled, no slippage
MIXED_RT_BPS = (sim.FEE_MAKER + sim.FEE_TAKER + sim.SLIP) * 1e4  # 14 bps: limit in, stop out


def atr(h, l, c, n: int = 14) -> np.ndarray:
    h, l, c = (np.asarray(x, float) for x in (h, l, c))
    tr = np.full(len(c), np.nan)
    tr[1:] = np.maximum(h[1:], c[:-1]) - np.minimum(l[1:], c[:-1])
    out = np.full(len(c), np.nan)
    if len(c) <= n:
        return out
    out[n] = tr[1:n + 1].mean()
    for i in range(n + 1, len(c)):
        out[i] = (out[i - 1] * (n - 1) + tr[i]) / n
    return out


def load_series(con, inst: str, tf: str, atr_key: str = "atr14") -> sim.Series:
    assert tf == "1h", "intraday.load_series is for 1h bars"
    b = candles(con, inst, "1h")
    if len(b) < 50:
        raise ValueError("too few bars")
    a = atr(b.high, b.low, b.close, 14)
    fu = funding(con, inst)
    fpos = np.clip(np.searchsorted(b.close_time.to_numpy() + 1, fu.funding_time.to_numpy(), "left"), 0, len(b) - 1)
    mark = fu.mark_price.to_numpy()
    mark = np.where(np.isnan(mark), b.close.to_numpy()[fpos], mark)
    d = candles(con, inst, "1d")
    s = sim.Series(inst, "1h", b.open_time.to_numpy(), b.close_time.to_numpy(), b.open.to_numpy(), b.high.to_numpy(),
                   b.low.to_numpy(), b.close.to_numpy(), a, b.open_time.to_numpy(), b.open.to_numpy(), b.high.to_numpy(),
                   b.low.to_numpy(), fu.funding_time.to_numpy(), fu.rate.to_numpy() * mark, d.close_time.to_numpy(),
                   d.close.to_numpy())
    s.by_close = {int(t): i for i, t in enumerate(s.ct)}
    return s


def crosscheck(con) -> dict:
    """this ATR against the worker's stored 1h atr14 frames (they exist for the last days only)"""
    rel = []
    for (inst,) in con.execute("SELECT DISTINCT instrument_id FROM ta_frames WHERE tf='1h' AND version='analysis@1.0.0'"):
        fr = frames(con, inst, "1h", ["atr14"]).dropna()
        b = candles(con, inst, "1h")
        if fr.empty or len(b) < 200:
            continue
        a = pd.Series(atr(b.high, b.low, b.close, 14), index=b.close_time.to_numpy())
        m = fr.set_index("close_time").atr14.to_frame().join(a.rename("mine"), how="inner").dropna()
        rel.extend((m.mine / m.atr14 - 1).abs().tolist())
    rel = np.asarray(rel)
    return {"frames": int(len(rel)), "median_abs_rel_diff": float(np.median(rel)), "p99_abs_rel_diff": float(np.quantile(rel, 0.99))}


def costs(con, from_ms: int) -> pd.DataFrame:
    """median ATR(14) as % of price per timeframe on the top coins, and one round trip in R for stops of 1-3 ATR"""
    rows = []
    for tf in ("15m", "1h", "4h", "1d"):
        vals, n_coins, first = [], 0, None
        for sym in TOP:
            b = candles(con, "binance-usdm:" + sym, tf)
            b = b[b.open_time >= (from_ms if tf != "15m" else 0)]
            if len(b) < 50:
                continue
            a = atr(b.high, b.low, b.close, 14) / b.close.to_numpy()
            vals.extend(a[~np.isnan(a)].tolist())
            n_coins += 1
            first = b.open_time.min() if first is None else min(first, b.open_time.min())
        atr_pct = float(np.median(vals)) * 100
        row = {"tf": tf, "coins": n_coins, "from": str(pd.Timestamp(first, unit="ms").date()), "atr_pct": atr_pct}
        for k in (1, 2, 3):
            row[f"taker_R_{k}atr"] = TAKER_RT_BPS / 100 / (k * atr_pct)
            row[f"mixed_R_{k}atr"] = MIXED_RT_BPS / 100 / (k * atr_pct)
            row[f"maker_R_{k}atr"] = MAKER_RT_BPS / 100 / (k * atr_pct)
        rows.append(row)
    return pd.DataFrame(rows)


if __name__ == "__main__":
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    cc = crosscheck(con)
    print("ATR cross-check vs worker 1h frames:", cc)
    C = costs(con, int(pd.Timestamp("2025-01-01").value // 1_000_000))
    pd.set_option("display.width", 200)
    print(C.round(3).to_string(index=False))
    out = ctx.OUT / "intraday_costs.json"
    out.write_text(json.dumps({"crosscheck": cc, "round_trip_bps": {"taker": TAKER_RT_BPS, "mixed": MIXED_RT_BPS, "maker": MAKER_RT_BPS},
                               "coins": TOP, "table": C.to_dict("records")}, indent=1, default=float))
    print("wrote", out)


def breadth_prev_day(times) -> np.ndarray:
    """breadth200 of the UTC day before each signal time (known at the signal)"""
    mk = pd.read_parquet(ctx.FG / "market_daily.parquet")["breadth200"]
    return np.array([mk.get(int(t) // ctx.DAY - 1, np.nan) for t in times], float)


def run(eid: str, S: pd.DataFrame, n_trials: int, exit_: "sim.Exit", extra: dict | None = None) -> dict:
    """edgecheck on 1h with this module's loader; adds the limit-order bound, the capped replica and the context file"""
    import edgecheck
    edgecheck.load_series = load_series
    con = sqlite3.connect(f"file:{ctx.MARKET_DB}?mode=ro", uri=True)
    S = S.sort_values("bar_close_time").reset_index(drop=True)
    F = S[["instrument", "bar_close_time", "side"]].copy()
    F["breadth200"] = breadth_prev_day(F.bar_close_time)
    F.to_parquet(ctx.OUT / f"{eid}_features.parquet")
    split = int(S.bar_close_time.min() + (S.bar_close_time.max() - S.bar_close_time.min()) // 2)
    res = edgecheck.check(S[["instrument", "bar_close_time", "side"]], "1h", "atr14", exit_, ctx.OUT / f"{eid}.json", split_ms=split)
    R = pd.read_parquet(ctx.OUT / f"{eid}.trades.parquet")
    maker = R.gross_r - sim.FEE_MAKER * (R.entry_px + R.exit_px) / R.dist - R.fund_r
    h1, h2 = R.signal_at <= split, R.signal_at > split
    cap, rel = ctx.capped(R, ctx.daily_closes(con, sorted(set(R.instrument))), split, n_trials)
    res.update({
        "maker_bound": {"rule": "both fills as limit orders: maker fee 0.02% each side, no slippage, funding kept",
                        "net_r": float(maker.mean()), "first_half": float(maker[h1].mean()), "second_half": float(maker[h2].mean())},
        "by_side": {sd: {"n": int(len(g)), "net_r": float(g.net_r.mean()), "first_half": float(g[g.signal_at <= split].net_r.mean()),
                         "second_half": float(g[g.signal_at > split].net_r.mean())} for sd, g in R.groupby("side")},
        "hold_hours_median": float(((R.exit_at - R.opened_at) / 3_600_000).median()),
        "exit_reasons": R.reason.value_counts().to_dict(),
        "capped": cap, "relaxed_sr_annual": float(rel["sr_annual"]), "relaxed_dsr": float(rel["dsr"]),
        "coins": sorted(set(S.instrument)), "market_db": str(ctx.MARKET_DB), **(extra or {})})
    (ctx.OUT / f"{eid}.json").write_text(json.dumps(res, indent=1, default=float))
    keys = ("n", "net_r", "t", "first_half", "second_half", "gross_r", "placebo_gross_r", "edge_vs_placebo", "edge_first_half",
            "edge_second_half", "cost_r", "advance")
    print(json.dumps({k: res.get(k) for k in keys}, default=lambda v: round(v, 4)))
    print("maker bound:", {k: round(v, 4) if isinstance(v, float) else v for k, v in res["maker_bound"].items() if k != "rule"})
    print("by side:", json.dumps(res["by_side"], default=lambda v: round(v, 3)), "| hold h", res["hold_hours_median"], "|", res["exit_reasons"])
    print("capped:", {k: round(v, 3) if isinstance(v, float) else v for k, v in cap.items() if k != "rule"}, "| relaxed SR", round(rel["sr_annual"], 2))
    return res
