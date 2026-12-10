"""E042 research check: liquidation flush fade on 1h (pre-registered in
knowledge/price-action/wiki/exp-042-liquidation-flush-1h.md before this script ran).

Signal bar h (1h, 28 top-30 coins less BTC/ETH): move = (close_h - close_h-1) / ATR14_h-1; OI change = oi_h / oi_h-1 - 1
(fg oi_1h, the :55 value of each hour, consecutive hours only); z against the 720 changes ending h-1 (>= 500 values).
Long when move <= -2 and z <= -3; short when move >= +2 and z <= -3. Exit: 2 ATR stop, close of the 24th bar.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e042_liquidation_flush.py
"""
from __future__ import annotations

import os
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import intraday as I  # noqa: E402  (imports ctx first: snapshot path)
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from common import candles  # noqa: E402

EID = os.environ.get("EID", "E042")
N_TRIALS = int(os.environ.get("N_TRIALS", 6))
EXIT = I.sim.Exit(stop=2.0, trail=None, max_bars=24)
MOVE, Z, WIN, MINP = 2.0, -3.0, 720, 500
FROM = int(pd.Timestamp("2021-03-01").value // 1_000_000)
HOUR = 3_600_000


def signals(con) -> pd.DataFrame:
    O = pd.read_parquet(I.ctx.FG / "oi_1h.parquet")
    O["open_time"] = (pd.to_datetime(O.hour).astype("int64") // 1_000_000).astype("int64")
    ev = []
    for sym in I.TOP:
        o = O[O.symbol == sym].sort_values("open_time").drop_duplicates("open_time", keep="last")
        consec = o.open_time.diff() == HOUR
        chg = (o.oi / o.oi.shift(1) - 1).where(consec)
        prior = chg.shift(1)
        z = (chg - prior.rolling(WIN, min_periods=MINP).mean()) / prior.rolling(WIN, min_periods=MINP).std()
        zz = pd.Series(z.to_numpy(), index=o.open_time.to_numpy())
        b = candles(con, "binance-usdm:" + sym, "1h")
        if len(b) < WIN:
            continue
        a = I.atr(b.high, b.low, b.close, 14)
        c, ot, ct = b.close.to_numpy(), b.open_time.to_numpy(), b.close_time.to_numpy()
        for h in range(15, len(b)):
            if ct[h] < FROM or ot[h] != ot[h - 1] + HOUR or not (a[h - 1] > 0):
                continue
            zh = zz.get(int(ot[h]), np.nan)
            if not (zh <= Z):
                continue
            mv = (c[h] - c[h - 1]) / a[h - 1]
            if mv <= -MOVE:
                ev.append(("binance-usdm:" + sym, int(ct[h]), "long", mv, zh))
            elif mv >= MOVE:
                ev.append(("binance-usdm:" + sym, int(ct[h]), "short", mv, zh))
    return pd.DataFrame(ev, columns=["instrument", "bar_close_time", "side", "move_atr", "oi_z"])


def main():
    con = sqlite3.connect(f"file:{I.ctx.MARKET_DB}?mode=ro", uri=True)
    S = signals(con)
    print(f"{EID}: {len(S)} signals {S.side.value_counts().to_dict()}, {S.instrument.nunique()} coins", flush=True)
    I.run(EID, S, N_TRIALS, EXIT, {"rule_numbers": {"move_atr": MOVE, "oi_z": Z, "window_h": WIN}})


if __name__ == "__main__":
    main()
