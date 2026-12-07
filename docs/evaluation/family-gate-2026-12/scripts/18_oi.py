"""Open interest and positioning on the top-30 coins (OI archive backfill, 15_oi_download.py). Research only.

Part A: oi_spike@1.0.0 as registered (packages/signals/src/families/oi_spike.ts), 1h bars:
  spike = OI (contracts) +25% over 24 h or +15% over 12 h, and not a spike at the previous 1h close; OI samples at most
  30 min old; regime from the 24 h price change and the last funding settlement scaled to 8 h:
  crowded_long_trap (price >= +10%, funding >= 0.05%) -> short; short_squeeze_fuel (price <= 0, funding < 0) -> long;
  spot_led_build (price > 0, funding <= 0.01%) -> long. Exits: next 1h open, 2 ATR(14, 1h) stop, 2 R target (limit),
  no trail; runner costs. ATR(14, 1h) is Wilder's, computed here (ta_frames has almost no 1h frames).
  Its n_trials is already 1 (registered). Universe is the frozen top-30 list, not perp_all (owner decision).
Part B: information on daily bars (each coin vs its own history, so the 30-coin cross-section is not needed):
  features at the daily close: OI change over 3 days, the global long/short account ratio and top-trader position
  ratio as 90-day z-scores, the 3-day mean taker buy/sell ratio as a 90-day z-score; directional forward move from the
  next open to the close 3 and 7 days later in ATR(20, daily, Wilder); quintiles by period.
Part C: trend@1.0.0 trades on these coins split by the 3-day OI change at the signal (breakout on new positions vs on
  closing positions).
Writes tables/oi_spike_asregistered.csv, oi_information.csv, oi_trend_split.csv.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from common import DAY, FROM_MS, HOUR, OUT, TABLES, TO_MS, candles, funding, market
from sim import Exit, Series, simulate

SPLIT_MS = int(pd.Timestamp("2024-01-01", tz="UTC").value // 1_000_000)
top = pd.read_csv(TABLES / "backtest_universe_top30_mcap_2026-12-07.csv")
SYMS = list(top.binance_usdm_symbol)
OI = pd.read_parquet(OUT / "oi_1h.parquet")
OI["t"] = OI.hour.astype("int64") // 1_000_000
OI["sample_ms"] = OI.ts.astype("int64") // 1_000_000


def wilder_atr(h, l, c, n):
    pc = np.r_[np.nan, c[:-1]]
    tr = np.nanmax(np.c_[h - l, np.abs(h - pc), np.abs(l - pc)], axis=1)
    atr = np.full(len(c), np.nan)
    if len(c) > n:
        atr[n] = np.nanmean(tr[1:n + 1])
        for i in range(n + 1, len(c)):
            atr[i] = (atr[i - 1] * (n - 1) + tr[i]) / n
    return atr


def series_1h(con, inst):
    b = candles(con, inst, "1h")
    if len(b) < 500:
        return None
    fu = funding(con, inst)
    atr = wilder_atr(b.high.to_numpy(), b.low.to_numpy(), b.close.to_numpy(), 14)
    d = candles(con, inst, "1d")
    fpos = np.clip(np.searchsorted(b.close_time.to_numpy() + 1, fu.funding_time.to_numpy(), "left"), 0, len(b) - 1)
    mark = fu.mark_price.to_numpy()
    mark = np.where(np.isnan(mark), b.close.to_numpy()[fpos], mark)
    s = Series(inst, "1h", b.open_time.to_numpy(), b.close_time.to_numpy(), b.open.to_numpy(), b.high.to_numpy(),
               b.low.to_numpy(), b.close.to_numpy(), atr, b.open_time.to_numpy(), b.open.to_numpy(), b.high.to_numpy(),
               b.low.to_numpy(), fu.funding_time.to_numpy(), fu.rate.to_numpy() * mark, d.close_time.to_numpy(), d.close.to_numpy())
    s.by_close = {int(t): i for i, t in enumerate(s.ct)}
    return s, fu


def part_a(con):
    ex = Exit(stop=2.0, trail=None, target_r=2.0)
    rows = []
    for sym in SYMS:
        inst = f"binance-usdm:{sym}"
        r = series_1h(con, inst)
        o = OI[OI.symbol == sym].set_index("t")
        if r is None or o.empty:
            continue
        s, fu = r
        ft = fu.funding_time.to_numpy()
        fr = fu.rate.to_numpy()
        interval = np.r_[8 * HOUR, np.diff(ft)].clip(HOUR, 8 * HOUR)
        f8 = fr * (8 * HOUR / interval)
        # OI reading standing for time `at` (the 1h close = next hour's start): the sample of hour (at - 1h)
        oi = o.oi.reindex(s.ot).to_numpy()  # sample in the hour that ends at ct
        age = (s.ct + 1) - o.sample_ms.reindex(s.ot).to_numpy()
        oi = np.where(age <= 30 * 60_000 + 5 * 60_000, oi, np.nan)  # last 5-min sample of the hour is <= 35 min old at ct
        n = len(s.ct)
        prev_on = False
        last_exit = -1
        for i in range(24, n - 1):
            if not (FROM_MS <= s.ct[i] <= TO_MS):
                continue
            c24 = (oi[i] / oi[i - 24] - 1) * 100 if oi[i] > 0 and oi[i - 24] > 0 else np.nan
            c12 = (oi[i] / oi[i - 12] - 1) * 100 if oi[i] > 0 and oi[i - 12] > 0 else np.nan
            on = (c24 >= 25) or (c12 >= 15)
            fire = on and not prev_on
            prev_on = bool(on)
            if not fire or not (s.atr[i] > 0) or s.ct[i] < last_exit:
                continue
            j = np.searchsorted(ft, s.ct[i], "right") - 1
            if j < 0:
                continue
            fund = f8[j]
            px = (s.c[i] / s.c[i - 24] - 1) * 100
            if px >= 10 and fund >= 0.0005:
                side, regime = "short", "crowded_long_trap"
            elif px <= 0 and fund < 0:
                side, regime = "long", "short_squeeze_fuel"
            elif px > 0 and fund <= 0.0001:
                side, regime = "long", "spot_led_build"
            else:
                continue
            t = simulate(s, i, side, ex, TO_MS)
            if t is None:
                continue
            last_exit = t["exit_at"]
            rows.append({**t, "instrument": inst, "regime": regime, "signal_at": int(s.ct[i]), "oi_c24": c24, "px24": px,
                         "funding8h": fund})
        print(sym, len(rows), flush=True)
    T = pd.DataFrame(rows)
    T["period"] = np.where(T.signal_at < SPLIT_MS, "2021-23", "2024-26")
    T.to_parquet(OUT / "oi_spike_trades.parquet")
    out = []
    for keys, d in list(T.groupby(["regime", "period"])) + [(("all", p), d) for p, d in T.groupby("period")] + [(("all", "all"), T)]:
        x = d.net_r
        out.append(dict(regime=keys[0], period=keys[1], n=len(d), mean=x.mean(),
                        t=x.mean() / (x.std(ddof=1) / math.sqrt(len(x))) if len(x) > 2 else np.nan,
                        gross=d.gross_r.mean(), cost=(d.fee_r + d.slip_r + d.fund_r).mean(), win=(x > 0).mean(),
                        target_rate=(d.reason == "target").mean()))
    A = pd.DataFrame(out)
    A.to_csv(TABLES / "oi_spike_asregistered.csv", index=False, float_format="%.4f")
    print(A.round(3).to_string(), flush=True)


def daily_frame(con):
    rows = []
    for sym in SYMS:
        inst = f"binance-usdm:{sym}"
        b = candles(con, inst, "1d")
        o = OI[OI.symbol == sym].copy()
        if len(b) < 120 or o.empty:
            continue
        o["day_close"] = ((o.t // DAY) + 1) * DAY - 1
        g = o.groupby("day_close").agg(oi=("oi", "last"), gls=("global_ls", "mean"), tls=("top_ls_positions", "mean"),
                                       taker=("taker_ratio", "mean"))
        b = b.set_index("close_time").join(g, how="left")
        b["oi"] = b.oi.where(b.oi > 0)
        b["atr"] = wilder_atr(b.high.to_numpy(), b.low.to_numpy(), b.close.to_numpy(), 20)
        b["oi_chg3"] = np.log(b.oi / b.oi.shift(3))
        b["px_chg3"] = np.log(b.close / b.close.shift(3))
        for c in ("gls", "tls"):
            b[c + "_z"] = (b[c] - b[c].rolling(90).mean()) / b[c].rolling(90).std()
        tk = b.taker.rolling(3).mean()
        b["taker_z"] = (tk - tk.rolling(90).mean()) / tk.rolling(90).std()
        for h in (3, 7):
            b[f"fw{h}"] = (b.close.shift(-h) - b.open.shift(-1)) / b.atr
        b["symbol"] = sym
        rows.append(b.reset_index())
    D = pd.concat(rows, ignore_index=True)
    D = D[(D.close_time >= FROM_MS) & (D.close_time <= TO_MS)]
    D["period"] = np.where(D.close_time < SPLIT_MS, "2021-23", "2024-26")
    return D


def part_b(D):
    out = []
    for feat in ("oi_chg3", "gls_z", "tls_z", "taker_z"):
        d = D.dropna(subset=[feat, "fw3"]).copy()
        d["q"] = d.groupby("period")[feat].transform(lambda x: pd.qcut(x, 5, labels=False, duplicates="drop")) + 1
        g = d.groupby(["period", "q"]).agg(n=("fw3", "size"), feat_median=(feat, "median"), fw3=("fw3", "mean"),
                                           fw7=("fw7", "mean")).reset_index()
        g.insert(0, "feature", feat)
        out.append(g)
    # OI change conditioned on price direction (new longs vs short covering, new shorts vs long liquidation)
    d = D.dropna(subset=["oi_chg3", "px_chg3", "fw3"]).copy()
    d["combo"] = pd.Series(np.where(d.px_chg3 > 0, "price up", "price down"), index=d.index) + pd.Series(np.where(d.oi_chg3 > 0, ", OI up", ", OI down"), index=d.index)
    g = d.groupby(["period", "combo"]).agg(n=("fw3", "size"), fw3=("fw3", "mean"), fw7=("fw7", "mean")).reset_index()
    g.insert(0, "feature", "price x OI (3d)")
    g = g.rename(columns={"combo": "q"})
    out.append(g)
    B = pd.concat(out, ignore_index=True)
    B.to_csv(TABLES / "oi_information.csv", index=False, float_format="%.4f")
    print(B.round(4).to_string(), flush=True)


def part_c(D):
    tr = pd.read_parquet(OUT / "trades_enriched.parquet")
    tr = tr[tr.family == "trend"].copy()
    tr["symbol"] = tr.instrument.str.replace("binance-usdm:", "", regex=False)
    key = D.set_index(["symbol", "close_time"]).oi_chg3
    tr["oi_chg3"] = [key.get((s, int(t)), np.nan) for s, t in zip(tr.symbol, tr.signal_at_ms)]
    tr = tr.dropna(subset=["oi_chg3"])
    tr["oi_dir"] = np.where(tr.oi_chg3 > 0.05, "OI up > 5%", np.where(tr.oi_chg3 < -0.05, "OI down > 5%", "OI flat"))
    tr["period"] = np.where(tr.year < 2024, "2021-23", "2024-26")
    C = tr.groupby(["period", "oi_dir"]).agg(n=("net_r", "size"), mean=("net_r", "mean"), sum=("net_r", "sum")).reset_index()
    C.to_csv(TABLES / "oi_trend_split.csv", index=False, float_format="%.4f")
    print(C.round(3).to_string(), flush=True)


if __name__ == "__main__":
    con = market()
    pd.set_option("display.width", 250)
    import sys
    if "b" not in sys.argv[1:]:
        part_a(con)
    D = daily_frame(con)
    D.to_parquet(OUT / "oi_daily.parquet")
    part_b(D)
    part_c(D)
