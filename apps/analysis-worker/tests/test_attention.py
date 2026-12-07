"""radar@1.0.0 attention features: baselines exclude the current bar, same-hour RVOL, trade counts, errors."""
from __future__ import annotations

import json

import pytest

from analysis_worker.attention import VERSION, compute_attention
from analysis_worker.main import handle

H = 3_600_000
T0 = 1_780_000_000_000 - (1_780_000_000_000 % (24 * H))  # a UTC midnight


def bars(n: int, qv=lambda i: 100.0, trades=lambda i: 50, close=lambda i: 10.0 + (i % 7) * 0.01, tf_ms: int = H, taker=0.5):
    out = []
    for i in range(n):
        c = close(i)
        b = {"openTime": T0 + i * tf_ms, "closeTime": T0 + (i + 1) * tf_ms - 1, "open": f"{c:.4f}", "high": f"{c * 1.002:.4f}",
             "low": f"{c * 0.998:.4f}", "close": f"{c:.4f}", "volume": "1", "quoteVolume": f"{qv(i):.4f}",
             "takerBuyQuote": f"{qv(i) * taker:.4f}"}
        t = trades(i)
        if t is not None:
            b["trades"] = t
        out.append(b)
    return out


def req(b, tf="1h"):
    return {"op": "attention", "instrument": "binance-usdm:XYZUSDT", "tf": tf, "version": VERSION, "bars": b}


def test_spike_against_previous_bars_and_same_hour():
    n = 500
    b = bars(n, qv=lambda i: 800.0 if i == n - 1 else 100.0, trades=lambda i: 400 if i == n - 1 else 50)
    f = compute_attention(req(b))["features"]
    assert f["rvol"] == 8.0
    assert f["rvol_tod"] == 8.0
    assert f["trades_x"] == 8.0
    assert f["avg_trade_x"] == 1.0  # same trade size, many more trades
    assert f["taker_share"] == 0.5
    assert f["qv_24h"] == 23 * 100 + 800


def test_same_hour_baseline_ignores_other_hours():
    # every 14:00 UTC bar is busy (a daily open); the 14:00 bar today is not unusual for 14:00
    n = 24 * 25
    busy = lambda i: 600.0 if (i % 24) == 14 else 100.0  # noqa: E731
    b = bars(n, qv=busy)
    last14 = max(i for i in range(n) if i % 24 == 14)
    f = compute_attention(req(b[: last14 + 1]))["features"]
    assert f["rvol_tod"] == 1.0
    assert f["rvol"] == 6.0  # against the previous 20 bars it looks like a spike


def test_whale_prints_raise_avg_trade_not_trades():
    n = 300
    b = bars(n, qv=lambda i: 500.0 if i == n - 1 else 100.0, trades=lambda i: 50)
    f = compute_attention(req(b))["features"]
    assert f["trades_x"] == 1.0
    assert f["avg_trade_x"] == 5.0


def test_missing_trades_and_short_window_give_nulls():
    f = compute_attention(req(bars(300, trades=lambda i: None)))["features"]
    assert f["trades_x"] is None and f["avg_trade_x"] is None and f["trades"] is None
    f = compute_attention(req(bars(5)))["features"]
    assert f["rvol"] is None and f["move_atr"] is None and f["donchian"] is None


def test_move_atr_and_donchian_break():
    n = 300
    b = bars(n, close=lambda i: 12.0 if i == n - 1 else 10.0 + (i % 7) * 0.01)
    f = compute_attention(req(b))["features"]
    assert f["donchian"] == 1.0
    assert f["move_atr"] is not None and f["move_atr"] > 10
    assert f["chg_pct"] is not None and f["chg_pct"] > 19


def test_daily_bars():
    n = 60
    b = bars(n, qv=lambda i: 400.0 if i == n - 1 else 100.0, tf_ms=24 * H)
    r = compute_attention(req(b, "1d"))
    assert r["features"]["rvol"] == 4.0 and r["features"]["rvol_tod"] is None and r["features"]["qv_24h"] == 400.0
    assert r["closeTime"] == T0 + n * 24 * H - 1


def test_the_answer_depends_only_on_bars_up_to_the_last():
    b = bars(400, qv=lambda i: 100.0 + (i * 37 % 11) * 10)
    a = compute_attention(req(b[:350]))
    again = compute_attention(req(b[:350]))
    assert json.dumps(a, sort_keys=True) == json.dumps(again, sort_keys=True)
    assert compute_attention(req(b[:351]))["closeTime"] > a["closeTime"]


@pytest.mark.parametrize("bad, msg", [
    ({"tf": "4h"}, "defined for"),
    ({"version": "radar@0.9.0"}, "computes"),
    ({"bars": []}, "non-empty"),
])
def test_errors(bad, msg):
    r = handle(json.dumps({**req(bars(30)), "id": 1, **bad}))
    assert r["ok"] is False and msg in r["error"]


def test_bad_trades_value():
    b = bars(30)
    b[3]["trades"] = "12"
    r = handle(json.dumps({**req(b), "id": 1}))
    assert r["ok"] is False and "trades" in r["error"]


def test_protocol_op():
    r = handle(json.dumps({**req(bars(300)), "id": 7}))
    assert r["ok"] is True and r["id"] == 7 and r["result"]["version"] == VERSION
    v = handle(json.dumps({"id": 8, "op": "versions"}))
    assert v["result"]["radar"]["version"] == VERSION and v["result"]["radar"]["spec"]["baselineBars"] == 20


def test_attention_run_counts_hot_bars_back_to_the_start_with_short_gaps():
    n = 600
    start = n - 17  # 17 hot hours, with two quiet hours inside the run
    quiet_inside = {n - 6, n - 5}
    price = lambda i: 10.0 if i < start else 20.0 if i < n - 8 else 15.0  # noqa: E731
    b = bars(n, qv=lambda i: 100.0 if i < start or i in quiet_inside else 1000.0, close=price)
    b[start]["open"] = "10.0000"
    f = compute_attention(req(b))["features"]
    assert f["run_bars"] == 17
    assert f["run_start_open"] == 10.0
    assert f["run_chg_pct"] == pytest.approx(50.0)
    assert f["run_off_high_pct"] == pytest.approx((15.0 / (20.0 * 1.002) - 1) * 100)


def test_attention_run_is_zero_when_quiet_and_null_on_daily_bars():
    f = compute_attention(req(bars(600)))["features"]
    assert f["run_bars"] == 0 and f["run_start_open"] is None
    # a run that ended more than runGapBars ago does not count
    n = 600
    f = compute_attention(req(bars(n, qv=lambda i: 1000.0 if n - 12 <= i < n - 5 else 100.0)))["features"]
    assert f["run_bars"] == 0
    d = compute_attention(req(bars(60, tf_ms=24 * H), tf="1d"))["features"]
    assert d["run_bars"] is None
