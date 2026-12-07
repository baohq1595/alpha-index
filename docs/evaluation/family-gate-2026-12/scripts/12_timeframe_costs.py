"""Why not trade 15m / 1h: cost of a round trip as a share of a typical stop, by timeframe (read-only).
ATR(14) as % of price, median over 2024-01-01..2026-12-04 per coin, for the frozen top-30 list (BTC/ETH have bars
from 2025-07 only). Round trip: taker 0.05% + 7 bps slippage a side = 0.24%; all-maker (limit in, limit out) 0.04%.
A structural stop is about 1 ATR of the trading timeframe (Beggs: just beyond the setup's extreme).
15m has bars only from 2026-11-28 (32 coins), so its row is a one-week sample.
Writes tables/timeframe_costs.csv."""
import numpy as np, pandas as pd
from common import TABLES, candles, market
con = market()
top = pd.read_csv(TABLES / "backtest_universe_top30_mcap_2026-12-07.csv")
col = [c for c in top.columns if "instrument" in c or "symbol" in c][0]
insts = [s if s.startswith("binance-usdm:") else f"binance-usdm:{s}" for s in top[col]]
start = int(pd.Timestamp("2024-01-01", tz="UTC").value // 1e6)
rows = []
for tf in ("15m", "1h", "4h", "1d"):
    per = []
    for i in insts:
        b = candles(con, i, tf)
        b = b[b.open_time >= (start if tf != "15m" else 0)]
        if len(b) < 50:
            continue
        pc = b.close.shift()
        tr = np.maximum(b.high - b.low, np.maximum((b.high - pc).abs(), (b.low - pc).abs()))
        atr = tr.rolling(14).mean() / b.close * 100
        per.append(atr.median())
    a = float(np.median(per))
    rows.append(dict(tf=tf, coins=len(per), atr_pct_median=a, taker_cost_r_1atr=0.24 / a, maker_cost_r_1atr=0.04 / a,
                     taker_cost_r_3atr=0.24 / (3 * a)))
T = pd.DataFrame(rows)
T.to_csv(TABLES / "timeframe_costs.csv", index=False, float_format="%.4f")
print(T.to_string())
