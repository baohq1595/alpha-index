"""E043 research check: prior-day high or low failed break on 1h (pre-registered in
knowledge/price-action/wiki/exp-043-pdh-pdl-failed-break-1h.md before this script ran).

Levels: the previous UTC day's 1d high (PDH) and low (PDL); the previous day's candle must be the day right before.
Short: on day D, the first 1h bar with high > PDH; if it closes < PDH, short at the next open (else no short that day).
Long: the mirror at PDL. At most one of each per coin per day. Exit: 2 ATR(14, 1h) stop, close of the 24th bar.
Run: ALPHA_MARKET_DB=data/research/market.db $PY docs/evaluation/edge-research/scripts/e043_pdh_pdl_bof.py
"""
from __future__ import annotations

import os
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import intraday as I  # noqa: E402  (imports ctx first: snapshot path)
import pandas as pd  # noqa: E402
from common import DAY, candles  # noqa: E402

EID = os.environ.get("EID", "E043")
N_TRIALS = int(os.environ.get("N_TRIALS", 12))  # intraday line: 6 (E042) + 6
EXIT = I.sim.Exit(stop=2.0, trail=None, max_bars=24)
FROM = int(pd.Timestamp("2021-03-01").value // 1_000_000)


def signals(con) -> pd.DataFrame:
    ev = []
    for sym in I.TOP:
        inst = "binance-usdm:" + sym
        d = candles(con, inst, "1d", "open_time, close_time, high, low")
        lvl = {int(ot // DAY) + 1: (hi, lo) for ot, hi, lo in zip(d.open_time, d.high, d.low)}  # day D -> previous day's range
        b = candles(con, inst, "1h", "open_time, close_time, high, low, close")
        b = b[b.close_time >= FROM]
        for day, g in b.groupby(b.open_time // DAY):
            if int(day) not in lvl:
                continue
            pdh, pdl = lvl[int(day)]
            up = g[g.high > pdh]
            if len(up) and up.close.iloc[0] < pdh:
                ev.append((inst, int(up.close_time.iloc[0]), "short"))
            dn = g[g.low < pdl]
            if len(dn) and dn.close.iloc[0] > pdl:
                ev.append((inst, int(dn.close_time.iloc[0]), "long"))
    return pd.DataFrame(ev, columns=["instrument", "bar_close_time", "side"])


def main():
    con = sqlite3.connect(f"file:{I.ctx.MARKET_DB}?mode=ro", uri=True)
    S = signals(con)
    print(f"{EID}: {len(S)} signals {S.side.value_counts().to_dict()}, {S.instrument.nunique()} coins", flush=True)
    I.run(EID, S, N_TRIALS, EXIT)


if __name__ == "__main__":
    main()
