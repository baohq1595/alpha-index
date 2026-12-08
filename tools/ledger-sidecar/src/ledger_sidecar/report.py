"""Every family statistic for each version in a trading DB, under the same flat names as the TypeScript export
(tools/ledger-check/src/export.ts), plus the settings both sides resolve from the DB and a fill-level reconciliation."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from functools import lru_cache

import numpy as np

from . import db
from .daily import benchmark_returns, daily_series
from .placebo import run_placebo
from .stats import beta_alpha, block_bootstrap_ci, deflated_sharpe, describe, moments, promotion_gate, sharpe, trial_sharpe_variance

# packages/broker/src/costs.ts backtestExtraBps; the runner's half spread is 2 bps
EXTRA_BPS = {"perp_core": 5}
EXTRA_BPS_DEFAULT = 25
HALF_SPREAD_BPS = 2


def _day(s: str) -> int:
    t = datetime.fromisoformat(s if len(s) > 10 else s + "T00:00:00+00:00")
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return int(t.timestamp() * 1000)


def _num(x) -> float | None:
    """non-finite numbers export as None (JSON null), as the TypeScript side does"""
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def settings(v: db.Version, tcon, *, start: str | None = None, end: str | None = None, risk_pct: float | None = None,
             n_trials: int | None = None, placebo: int | None = None, bootstrap: int | None = None, seed: int | None = None,
             trial_sharpes: str | None = None) -> dict:
    """the same rules as export.ts resolveSettings"""
    f = _day(start) if start else v.created_at
    t = _day(end) - 1 if end else ((v.last_closed_at - 60_000) // db.DAY + 1) * db.DAY - 1
    if t <= f:
        raise ValueError(f"bad window {start or f} .. {end or t}")
    fee = db.taker_fee(tcon, v.venue, f)
    return {
        "from": f, "to": t, "risk_pct": 0.5 if risk_pct is None else risk_pct, "n_trials": max(1, v.n_trials if n_trials is None else n_trials),
        "benchmark": f"{v.venue}:BTCUSDT", "fee_rate": 0.0005 if fee is None else fee,
        "slip_bps": HALF_SPREAD_BPS + EXTRA_BPS.get(v.universe, EXTRA_BPS_DEFAULT),
        "placebo": 1000 if placebo is None else placebo, "bootstrap": 10_000 if bootstrap is None else bootstrap, "seed": 1 if seed is None else seed,
        "trial_sharpes": "".join((trial_sharpes or "").split()),
    }


def parse_sharpes(s: str) -> list[float]:
    """the --trial-sharpes list (export.ts parseSharpes): comma-separated numbers; empty for none"""
    if not s:
        return []
    out = []
    for x in s.split(","):
        v = float(x) if x else math.nan
        if not math.isfinite(v):
            raise ValueError(f"--trial-sharpes: '{x}' is not a number")
        out.append(v)
    return out


def version_report(tcon, mcon, v: db.Version, cfg: dict) -> dict:
    trades, recon = db.trades(tcon, v.id)
    net, net2x = trades["net_r"].to_numpy(), trades["net_r_2x"].to_numpy()
    entry_day = trades["opened_at"].to_numpy() // db.DAY
    d, d2 = describe(net), describe(net2x)
    ci = block_bootstrap_ci(entry_day, net, cfg["bootstrap"], cfg["seed"])
    ci2 = block_bootstrap_ci(entry_day, net2x, cfg["bootstrap"], cfg["seed"])

    f, t = cfg["from"], cfg["to"]

    @lru_cache(maxsize=None)
    def closes(instrument: str) -> dict[int, float]:
        c = db.candles(mcon, instrument, "1d", f - 2 * db.DAY, t)
        return dict(zip(c["close_time"].tolist(), c["close"].tolist()))

    days, _, ret = daily_series(trades, lambda i, ct: closes(i).get(ct), f, t, cfg["risk_pct"])
    sr = sharpe(ret)
    skew, kurt = moments(ret)
    # V[SR] across trials: the other versions' Sharpes given in the settings plus this version's own
    trials = parse_sharpes(cfg["trial_sharpes"]) + [sr]
    var_trials = trial_sharpe_variance(trials) if len(trials) >= 2 else None
    dsr = deflated_sharpe(sr, len(ret), skew, kurt, cfg["n_trials"], var_trials)
    bench = benchmark_returns(days, lambda ct: closes(cfg["benchmark"]).get(ct))
    alpha = beta_alpha(ret, bench) if len(ret) >= 3 and np.any(bench != 0) else None

    placebo = None
    tpl = v.definition.get("exitTemplate") or {}
    if isinstance(tpl.get("stop"), dict) and not tpl.get("targets") and v.analysis_version and cfg["placebo"] > 0 and len(trades):
        template = {
            "stop_atr_mult": tpl["stop"]["atrMult"], "trail_atr_mult": (tpl.get("trail") or {}).get("atrMult"),
            "atr_key": tpl.get("atrKey") or "atr14", "max_hold_bars": tpl.get("maxHoldBars"),
        }
        tf = (v.definition.get("timeframes") or ["1d"])[0]  # the family's own timeframe, as export.ts passes it
        placebo = run_placebo(mcon, trades, template, v.analysis_version, f, t, cfg["placebo"], cfg["seed"], cfg["fee_rate"], cfg["slip_bps"], tf=tf)

    gate = promotion_gate(d["n"], d["mean"], d["stdev"], ci["lo"], placebo["percentile"] if placebo else None,
                          alpha["alpha_annual"] if alpha else None, dsr["dsr"], d2["mean"])
    a = alpha or {}
    p = placebo or {}
    stats = {
        "n": d["n"], "mean_r": _num(d["mean"]), "median_r": _num(d["median"]), "trimmed_mean_r": _num(d["trimmed_mean_10"]),
        "stdev_r": _num(d["stdev"]), "win_rate": _num(d["win_rate"]), "top5_share": _num(d["top5_share"]),
        "ci_low": _num(ci["lo"]), "ci_high": _num(ci["hi"]), "ci_blocks": ci["blocks"],
        "mean_r_2x": _num(d2["mean"]), "median_r_2x": _num(d2["median"]), "ci_low_2x": _num(ci2["lo"]), "ci_high_2x": _num(ci2["hi"]),
        "daily_days": len(ret), "sharpe_daily": _num(sr), "sharpe_annual": _num(sr * math.sqrt(365)), "skew": _num(skew),
        "kurtosis": _num(kurt), "mean_return": _num(np.mean(ret)), "total_return": _num(np.prod(1 + ret) - 1),
        "dsr": _num(dsr["dsr"]), "dsr_sr0": _num(dsr["sr0"]), "dsr_variance": _num(dsr["variance"]), "dsr_n_trials": cfg["n_trials"],
        "dsr_variance_source": dsr["variance_source"], "dsr_trial_sharpes": len([x for x in trials if math.isfinite(x)]) if var_trials is not None else 0,
        "dsr_trial_variance": _num(dsr["trial_variance"]),
        "alpha_daily": _num(a.get("alpha")), "alpha_annual": _num(a.get("alpha_annual")), "beta": _num(a.get("beta")),
        "alpha_se": _num(a.get("se_alpha")), "alpha_t": _num(a.get("t_alpha")), "beta_t": _num(a.get("t_beta")), "alpha_lags": a.get("lags"),
        "placebo_percentile": _num(p.get("percentile")), "placebo_mean_of_means": _num(p.get("mean_of_means")),
        "placebo_drawn_per_repeat": _num(p.get("drawn_per_repeat")),
        "gate_pass": gate["pass"], "gate_n_required": _num(gate["n_required"]),
    }
    for name, ok in gate["checks"].items():
        stats[f"gate_{name}"] = ok
    return {"version": v.id, "settings": cfg, "stats": stats, "reconciliation": recon}


def ledger_report(trading_db: str, market_db: str, family: str | None = None, **opts) -> dict:
    tcon, mcon = db.connect_ro(trading_db, "trading"), db.connect_ro(market_db, "market")
    try:
        vs = [v for v in db.versions(tcon) if family is None or v.id == family]
        if family and not vs:
            raise ValueError(f"no closed trades for {family} in {trading_db}")
        return {"side": "py", "versions": [version_report(tcon, mcon, v, settings(v, tcon, **opts)) for v in vs]}
    finally:
        tcon.close()
        mcon.close()
