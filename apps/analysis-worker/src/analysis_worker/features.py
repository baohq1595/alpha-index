"""Feature set analysis@1.0.0 on one closed-bar window.

Every indicator, pattern and structure output comes from TA-Lib, smartmoneyconcepts or marketprofile. The code here
only prepares their inputs, reads their outputs at the last bar, applies the timing rule (newer half of the window,
finalAt = last close) and formats numbers. Session VWAP is the one formula we write (design: Libraries).
"""
from __future__ import annotations

import hashlib
import math
import warnings
from dataclasses import dataclass
from typing import Any

from .libs import MarketProfile, np, pd, smc, talib

VERSION = "analysis@1.0.0"
WINDOW = 1000  # L: bars per request, part of the version

MIN = 60_000
TF_MS = {"15m": 15 * MIN, "1h": 60 * MIN, "4h": 240 * MIN, "1d": 1440 * MIN, "1w": 7 * 1440 * MIN}
DAY_MS = 1440 * MIN
WEEK_MS = 7 * DAY_MS
MONDAY_OFFSET = 4 * DAY_MS  # 1970-01-01 was a Thursday

# Parameters of analysis@1.0.0 (frozen; any change is a new version).
SPEC: dict[str, Any] = {
    "window": WINDOW,
    "ema": [20, 50, 200],
    "adx": 14, "rsi": 14, "macd": [12, 26, 9],
    "atr": [14, 20], "atrPctileLookback": 180,
    "bbands": {"period": 20, "nbdev": 2.0, "matype": "SMA"}, "bbWidthPctileLookback": 180,
    "donchian": [20, 50], "volAvg": 20,
    "vwap": "UTC-day session, typical price",
    "swingLength": {"15m": 3, "1h": 3, "4h": 3, "1d": 5, "1w": 3},
    "fvg": {"join_consecutive": False},
    "bosChoch": {"close_break": True},
    # S15: 41-46% of sweeps on 1h were withdrawn by a later window (the library scales liquidity by the window's
    # range and regroups swings), so analysis@1.0.0 does not emit them. The code path stays for a later version.
    "liquidity": {"emit": False, "range_percent": 0.01, "sweep": "swept bar closes back inside the level"},
    "volumeProfile": {"mode": "vol", "session": "prior UTC day", "rowSize": "10^(floor(log10(price))-2)", "valueArea": 0.70},
    "acceptEvents": "drawnAt in the newer half of the window",
}

INDICATOR_KEYS = [
    "ema20", "ema50", "ema200", "ema20DistAtr", "ema50DistAtr", "ema200DistAtr", "ema50SlopePct", "adx14", "rsi14",
    "macdHist", "atr14", "atr20", "atrPct", "atrPctile180", "bbWidthPctile", "donchHi20", "donchLo20", "donchHi50",
    "donchLo50", "donchPos20", "donchPos50", "volXAvg", "vwap", "vwapDistPct", "chgPct",
]
# Reference prices for the TS levels builder. Not part of `warm`.
LEVEL_KEYS = ["pdh", "pdl", "pwh", "pwl", "sessOpen", "poc", "vah", "val"]

CDL_FUNCS = sorted(f for f in talib.get_functions() if f.startswith("CDL"))


class RequestError(ValueError):
    pass


@dataclass
class Window:
    open_t: np.ndarray
    close_t: np.ndarray
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray  # noqa: E741
    c: np.ndarray
    v: np.ndarray
    s_o: list[str]
    s_h: list[str]
    s_l: list[str]
    s_c: list[str]

    @property
    def n(self) -> int:
        return len(self.c)


def _dec(s: Any, field: str) -> str:
    if isinstance(s, (int,)) and not isinstance(s, bool):
        s = str(s)
    if not isinstance(s, str):
        raise RequestError(f"{field} must be a decimal string")
    try:
        x = float(s)
    except ValueError as e:
        raise RequestError(f"{field} is not a decimal: {s!r}") from e
    if not math.isfinite(x):
        raise RequestError(f"{field} is not finite")
    return s


def parse_window(bars: list[dict[str, Any]], tf: str) -> Window:
    if not isinstance(bars, list) or not bars:
        raise RequestError("bars must be a non-empty list")
    if len(bars) > WINDOW:
        raise RequestError(f"window has {len(bars)} bars; the version allows at most {WINDOW}")
    cols: dict[str, list[str]] = {k: [] for k in ("open", "high", "low", "close", "volume")}
    ot: list[int] = []
    ct: list[int] = []
    for i, b in enumerate(bars):
        if not isinstance(b.get("openTime"), int) or not isinstance(b.get("closeTime"), int):
            raise RequestError(f"bar {i}: openTime/closeTime must be integers (UTC ms)")
        ot.append(b["openTime"])
        ct.append(b["closeTime"])
        for k in cols:
            cols[k].append(_dec(b.get(k), f"bar {i}.{k}"))
    for a, b in zip(ot, ot[1:]):
        if b <= a:
            raise RequestError("bars must be strictly increasing in openTime")
    for i, (a, b) in enumerate(zip(ot, ct)):
        if b - a + 1 != TF_MS[tf]:
            raise RequestError(f"bar {i}: closeTime - openTime does not match tf {tf}")
    f = lambda k: np.array([float(x) for x in cols[k]], dtype=np.float64)  # noqa: E731
    return Window(np.array(ot, dtype=np.int64), np.array(ct, dtype=np.int64), f("open"), f("high"), f("low"),
                  f("close"), f("volume"), cols["open"], cols["high"], cols["low"], cols["close"])


# ---------- number formatting (determinism) ----------

def num(v: Any) -> float | None:
    """Fixed formatting: 10 significant digits, NaN/inf -> None."""
    if v is None:
        return None
    x = float(v)
    if not math.isfinite(x):
        return None
    r = float(f"{x:.10g}")
    return 0.0 if r == 0 else r


def canon(s: str) -> str:
    if "e" in s or "E" in s:
        s = np.format_float_positional(float(s), trim="-")
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    if s in ("", "-0", "-"):
        return "0"
    return s


def f32_str(v: float) -> str:
    """Shortest decimal that round-trips a float32 library output (smartmoneyconcepts stores levels as float32)."""
    return canon(np.format_float_positional(np.float32(v), unique=True, trim="-"))


def exact_price(v: float, cand_f: np.ndarray, cand_s: list[str]) -> str:
    """Map a float32-rounded library price back to the input bar price it came from, when there is one."""
    if len(cand_f) == 0:
        return f32_str(v)
    hit = np.nonzero(cand_f.astype(np.float32) == np.float32(v))[0]
    if len(hit) == 0:
        return f32_str(v)
    return canon(cand_s[int(hit[-1])])


def event_id(instrument: str, tf: str, kind: str, drawn_at: int) -> str:
    return "E" + hashlib.sha256(f"{instrument}|{tf}|{kind}|{drawn_at}".encode()).hexdigest()[:12]


# ---------- indicators (TA-Lib) ----------

def _safe(fn, n: int, *args, outputs: int = 1, **kw):
    """TA-Lib raises on an all-NaN input (short window); that is 'not warm yet', not an error."""
    try:
        return fn(*args, **kw)
    except Exception:  # noqa: BLE001
        if outputs == 1:
            return np.full(n, np.nan)
        return tuple(np.full(n, np.nan) for _ in range(outputs))


def indicators(w: Window) -> dict[str, float | None]:
    n = w.n
    h, l, c, v = w.h, w.l, w.c, w.v  # noqa: E741
    ema = {p: _safe(talib.EMA, n, c, timeperiod=p) for p in (20, 50, 200)}
    atr14 = _safe(talib.ATR, n, h, l, c, timeperiod=14)
    atr20 = _safe(talib.ATR, n, h, l, c, timeperiod=20)
    natr14 = _safe(talib.NATR, n, h, l, c, timeperiod=14)
    adx = _safe(talib.ADX, n, h, l, c, timeperiod=14)
    rsi = _safe(talib.RSI, n, c, timeperiod=14)
    _m, _s, hist = _safe(talib.MACD, n, c, outputs=3, fastperiod=12, slowperiod=26, signalperiod=9)
    slope = _safe(talib.ROC, n, ema[50], timeperiod=1)
    atr_rank = _safe(talib.PERCENTRANK, n, atr14, timeperiod=180)
    up, mid, lo = _safe(talib.BBANDS, n, c, outputs=3, timeperiod=20, nbdevup=2.0, nbdevdn=2.0, matype=0)
    with np.errstate(divide="ignore", invalid="ignore"):
        bbw = (up - lo) / mid
    bbw_rank = _safe(talib.PERCENTRANK, n, bbw, timeperiod=180)
    dh = {p: _safe(talib.MAX, n, h, timeperiod=p) for p in (20, 50)}
    dl = {p: _safe(talib.MIN, n, l, timeperiod=p) for p in (20, 50)}
    vol_avg = _safe(talib.SMA, n, v, timeperiod=20)
    chg = _safe(talib.ROC, n, c, timeperiod=1)
    tp = _safe(talib.TYPPRICE, n, h, l, c)

    # Session VWAP: cumulative typical price x volume / cumulative volume per UTC day (the one formula we write).
    sess = pd.Series(w.open_t // DAY_MS)
    pv = pd.Series(tp * v).groupby(sess).cumsum()
    cv = pd.Series(v).groupby(sess).cumsum()
    with np.errstate(divide="ignore", invalid="ignore"):
        vwap = (pv / cv).to_numpy()

    i = n - 1
    a14 = atr14[i]
    out: dict[str, float | None] = {}
    with np.errstate(divide="ignore", invalid="ignore"):
        for p in (20, 50, 200):
            out[f"ema{p}"] = num(ema[p][i])
            out[f"ema{p}DistAtr"] = num((c[i] - ema[p][i]) / a14) if a14 > 0 else None
        out["ema50SlopePct"] = num(slope[i])
        out["adx14"] = num(adx[i])
        out["rsi14"] = num(rsi[i])
        out["macdHist"] = num(hist[i])
        out["atr14"] = num(a14)
        out["atr20"] = num(atr20[i])
        out["atrPct"] = num(natr14[i])
        out["atrPctile180"] = num(atr_rank[i])
        out["bbWidthPctile"] = num(bbw_rank[i])
        for p in (20, 50):
            hi, lo_ = dh[p][i], dl[p][i]
            out[f"donchHi{p}"] = num(hi)
            out[f"donchLo{p}"] = num(lo_)
            if math.isfinite(hi) and math.isfinite(lo_):
                out[f"donchPos{p}"] = num((c[i] - lo_) / (hi - lo_)) if hi > lo_ else 0.5
            else:
                out[f"donchPos{p}"] = None
        out["volXAvg"] = num(v[i] / vol_avg[i]) if vol_avg[i] > 0 else None
        out["vwap"] = num(vwap[i])
        out["vwapDistPct"] = num((c[i] - vwap[i]) / vwap[i] * 100) if vwap[i] > 0 else None
        out["chgPct"] = num(chg[i])
    return out


def patterns(w: Window) -> list[str]:
    """TA-Lib CDL* functions that fire on the last bar."""
    names = []
    for f in CDL_FUNCS:
        try:
            r = getattr(talib, f)(w.o, w.h, w.l, w.c)
        except Exception:  # noqa: BLE001
            continue
        if len(r) and r[-1] != 0:
            names.append(f)
    return names


# ---------- reference levels (smartmoneyconcepts, marketprofile) ----------

def _dt_frame(w: Window, sl: slice = slice(None)) -> pd.DataFrame:
    # Indexed by close time: smartmoneyconcepts.previous_high_low counts periods that start before each candle's
    # timestamp, so an open-time index would give the first bar of each period the period before last.
    return pd.DataFrame(
        {"open": w.o[sl], "high": w.h[sl], "low": w.l[sl], "close": w.c[sl], "volume": w.v[sl]},
        index=pd.to_datetime(w.close_t[sl], unit="ms"),
    )


def _prev_hl(w: Window, start: int, rule: str, period_start: int, period_end: int) -> tuple[str | None, str | None]:
    r = smc.previous_high_low(_dt_frame(w, slice(start, None)), time_frame=rule)
    ph, pl = r["PreviousHigh"].iloc[-1], r["PreviousLow"].iloc[-1]
    if not (math.isfinite(ph) and math.isfinite(pl)):
        return None, None
    m = (w.open_t >= period_start) & (w.open_t < period_end)
    idx = np.nonzero(m)[0]
    return (exact_price(ph, w.h[idx], [w.s_h[k] for k in idx]),
            exact_price(pl, w.l[idx], [w.s_l[k] for k in idx]))


def _profile(w: Window, tf: str, day0: int) -> tuple[str | None, str | None, str | None]:
    """marketprofile POC / VAH / VAL of the prior UTC session; only on intraday timeframes with a complete session."""
    if tf not in ("15m", "1h", "4h"):
        return None, None, None
    m = (w.open_t >= day0 - DAY_MS) & (w.open_t < day0)
    idx = np.nonzero(m)[0]
    if len(idx) != DAY_MS // TF_MS[tf]:
        return None, None, None
    ref = w.c[idx[-1]]
    if not ref > 0:
        return None, None, None
    exp = math.floor(math.log10(ref)) - 2
    row = 10.0 ** exp
    df = pd.DataFrame(
        {"Open": w.o[idx], "High": w.h[idx], "Low": w.l[idx], "Close": w.c[idx], "Volume": w.v[idx]},
        index=pd.to_datetime(w.open_t[idx], unit="ms"),
    )
    try:
        mp = MarketProfile(df, tick_size=row, prices_per_row=1, mode="vol")
        s = mp[df.index[0]:df.index[-1]]
        poc = s.poc_price
        val, vah = s.value_area
    except Exception:  # noqa: BLE001  (library fails on zero-volume rows)
        return None, None, None
    d = max(0, -exp)
    fmt = lambda x: None if x is None or not math.isfinite(float(x)) else canon(f"{round(float(x), d):.{d}f}")  # noqa: E731
    return fmt(poc), fmt(vah), fmt(val)


def ref_levels(w: Window, tf: str) -> dict[str, float | None]:
    out: dict[str, float | None] = dict.fromkeys(LEVEL_KEYS)
    last_open = int(w.open_t[-1])
    day0 = last_open // DAY_MS * DAY_MS
    week0 = (last_open - MONDAY_OFFSET) // WEEK_MS * WEEK_MS + MONDAY_OFFSET
    first = int(w.open_t[0])

    if tf != "1w":
        k = int(np.searchsorted(w.open_t, day0))
        if k < w.n and w.open_t[k] == day0:
            out["sessOpen"] = float(w.s_o[k])
        if first <= day0 - DAY_MS:
            ph, pl = _prev_hl(w, 0, "1D", day0 - DAY_MS, day0)
            out["pdh"] = float(ph) if ph else None
            out["pdl"] = float(pl) if pl else None
    if first <= week0 - WEEK_MS:
        # pandas '1W' bins are Sunday-ended and right-labelled, which makes the library return the week before last.
        # '7D' bins start at the first day in the frame, so the frame starts at the first Monday 00:00 bar instead.
        mondays = np.nonzero((w.open_t - MONDAY_OFFSET) % WEEK_MS == 0)[0]
        if len(mondays):
            ph, pl = _prev_hl(w, int(mondays[0]), "7D", week0 - WEEK_MS, week0)
            out["pwh"] = float(ph) if ph else None
            out["pwl"] = float(pl) if pl else None
    poc, vah, val = _profile(w, tf, day0)
    out["poc"], out["vah"], out["val"] = (float(x) if x else None for x in (poc, vah, val))
    return out


# ---------- structure (smartmoneyconcepts) ----------

def structure(w: Window, instrument: str, tf: str) -> tuple[list[dict[str, Any]], str]:
    n = w.n
    sl = SPEC["swingLength"][tf]
    if n < 2 * sl + 2:
        return [], "unknown"
    df = pd.DataFrame({"open": w.o, "high": w.h, "low": w.l, "close": w.c, "volume": w.v})
    shl = smc.swing_highs_lows(df, swing_length=sl)
    # The library forces bar 0 and the last bar to be swings so the sequence alternates. Neither is a real pivot
    # (a pivot needs `swing_length` bars after it), and the last one moves every bar, so both are removed before
    # the swings feed bos_choch and liquidity.
    shl.loc[0, ["HighLow", "Level"]] = np.nan
    shl.loc[n - 1, ["HighLow", "Level"]] = np.nan

    half = n // 2
    last_close = int(w.close_t[-1])
    events: list[dict[str, Any]] = []

    def add(kind: str, i: int, price: str, top: str | None = None, bottom: str | None = None) -> None:
        drawn = int(w.close_t[i])
        e: dict[str, Any] = {"id": event_id(instrument, tf, kind, drawn), "instrument": instrument, "tf": tf,
                             "kind": kind, "drawnAt": drawn, "finalAt": last_close, "price": canon(price)}
        if top is not None:
            e["top"] = canon(top)
        if bottom is not None:
            e["bottom"] = canon(bottom)
        events.append(e)

    hl = shl["HighLow"].to_numpy()
    for i in np.nonzero(~np.isnan(hl))[0]:
        i = int(i)
        if i >= half:
            add("swing_high", i, w.s_h[i]) if hl[i] == 1 else add("swing_low", i, w.s_l[i])

    state = "unknown"
    if np.count_nonzero(~np.isnan(hl)) >= 4:
        bc = smc.bos_choch(df, shl, close_break=True)
        bos, choch = bc["BOS"].to_numpy(), bc["CHOCH"].to_numpy()
        level, broken = bc["Level"].to_numpy(), bc["BrokenIndex"].to_numpy()
        latest = -1
        for i in np.nonzero(~np.isnan(bos) | ~np.isnan(choch))[0]:
            i = int(i)
            d = bos[i] if not np.isnan(bos[i]) else choch[i]
            name = "bos" if not np.isnan(bos[i]) else "choch"
            # the broken level is the swing at this row (bos_choch writes the event on the swing it breaks)
            price = exact_price(level[i], np.array([w.h[i] if d == 1 else w.l[i]]), [w.s_h[i] if d == 1 else w.s_l[i]])
            if i >= half:
                add(f"{name}_{'up' if d == 1 else 'down'}", i, price)
            if not np.isnan(broken[i]) and (latest < 0 or broken[i] > broken[latest]):
                latest = i
        if latest >= 0:
            d = bos[latest] if not np.isnan(bos[latest]) else choch[latest]
            lvl = float(level[latest])
            if d == 1:
                state = "up" if w.c[-1] > lvl else "range"
            else:
                state = "down" if w.c[-1] < lvl else "range"

    fv = smc.fvg(df, join_consecutive=False)
    f_dir, f_mit = fv["FVG"].to_numpy(), fv["MitigatedIndex"].to_numpy()
    for i in np.nonzero(~np.isnan(f_dir))[0]:
        i = int(i)
        if i < half or i < 1 or i + 1 >= n:
            continue
        if f_dir[i] == 1:  # bullish gap: previous high .. next low; mitigated when a later low touches the top
            top, bottom, edge, kind = w.s_l[i + 1], w.s_h[i - 1], w.s_l[i + 1], "fvg_up"
        else:  # bearish gap: next high .. previous low; mitigated when a later high touches the bottom
            top, bottom, edge, kind = w.s_l[i - 1], w.s_h[i + 1], w.s_h[i + 1], "fvg_down"
        add(kind, i, edge, top, bottom)
        if f_mit[i] > 0:
            add("fvg_filled", i, edge, top, bottom)

    if SPEC["liquidity"]["emit"] and np.count_nonzero(~np.isnan(hl)) >= 2:
        lq = smc.liquidity(df, shl, range_percent=0.01)
        l_dir, l_lvl, l_swept = lq["Liquidity"].to_numpy(), lq["Level"].to_numpy(), lq["Swept"].to_numpy()
        for i in np.nonzero(~np.isnan(l_dir))[0]:
            i = int(i)
            if i < half or not (l_swept[i] > 0):
                continue
            j = int(l_swept[i])
            lvl = float(np.float32(l_lvl[i]))
            # a sweep is a wick through the level that closes back inside; a close beyond it is a breakout
            if l_dir[i] == 1 and w.c[j] < lvl:
                add("sweep_high", i, f32_str(l_lvl[i]))
            elif l_dir[i] == -1 and w.c[j] > lvl:
                add("sweep_low", i, f32_str(l_lvl[i]))

    events.sort(key=lambda e: (e["drawnAt"], e["kind"]))
    return events, state


# ---------- the request ----------

def compute(req: dict[str, Any]) -> dict[str, Any]:
    instrument, tf, version = req.get("instrument"), req.get("tf"), req.get("version")
    if version != VERSION:
        raise RequestError(f"unsupported version {version!r}; this worker computes {VERSION}")
    if not isinstance(instrument, str) or ":" not in instrument:
        raise RequestError("instrument must be '<venue>:<symbol>'")
    if tf not in TF_MS:
        raise RequestError(f"unsupported tf {tf!r}")
    w = parse_window(req.get("bars"), tf)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        values = indicators(w)
        values.update(ref_levels(w, tf))
        events, state = structure(w, instrument, tf)
        pats = patterns(w)
    warm = all(values[k] is not None for k in INDICATOR_KEYS)
    frame = {"instrument": instrument, "tf": tf, "closeTime": int(w.close_t[-1]), "version": VERSION,
             "values": {k: values[k] for k in sorted(values)}, "structure": state, "warm": warm}
    return {"frame": frame, "events": events, "patterns": pats}
