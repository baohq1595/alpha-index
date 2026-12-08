"""Family statistics on net R and daily returns, from numpy, scipy and statsmodels (definitions: docs/PROGRESS.md,
"Family statistics (WP-18 core)"; design: Ledger -> Statistics per family)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy import stats as st

from .rng import mulberry32

EULER_GAMMA = 0.5772156649015329


def describe(r: np.ndarray) -> dict:
    n = len(r)
    total = float(np.sum(r)) if n else 0.0
    k = max(1, math.ceil(n * 0.05))
    return {
        "n": n,
        "mean": float(np.mean(r)) if n else math.nan,
        "median": float(np.median(r)) if n else math.nan,
        "trimmed_mean_10": float(st.trim_mean(r, 0.1)) if n else math.nan,
        "stdev": float(np.std(r, ddof=1)) if n > 1 else math.nan,
        "win_rate": float(np.mean(r > 0)) if n else math.nan,
        # share of the total from the best 5% of trades (at least one); None when the total is not positive
        "top5_share": float(np.sum(np.sort(r)[::-1][:k]) / total) if n and total > 0 else None,
    }


def block_bootstrap_ci(day: np.ndarray, r: np.ndarray, resamples: int, seed: int, level: float = 0.95) -> dict:
    """
    95% CI of mean net R: whole UTC entry days drawn with replacement (as many as there are), pooled mean per resample,
    numpy's linear percentiles. Draw j of resample i is block floor(u * k) with u the ledger generator's draw i*k + j,
    so both implementations resample the same days.
    """
    g = pd.DataFrame({"day": day, "r": r}).groupby("day", sort=True)["r"].agg(["sum", "count"])
    k = len(g)
    if not k:
        return {"lo": math.nan, "hi": math.nan, "blocks": 0}
    sums, counts = g["sum"].to_numpy(), g["count"].to_numpy()
    means = np.empty(resamples)
    step = max(1, 4_000_000 // k)  # resamples per block, to bound memory
    for i0 in range(0, resamples, step):
        m = min(step, resamples - i0)
        idx = np.floor(mulberry32(seed, i0 * k, m * k) * k).astype(np.int64).reshape(m, k)
        means[i0:i0 + m] = sums[idx].sum(axis=1) / counts[idx].sum(axis=1)
    tail = (1 - level) / 2 * 100
    lo, hi = np.percentile(means, [tail, 100 - tail])
    return {"lo": float(lo), "hi": float(hi), "blocks": k}


def sharpe(ret: np.ndarray) -> float:
    return float(np.mean(ret) / np.std(ret, ddof=1))


def moments(ret: np.ndarray) -> tuple[float, float]:
    """population skew and kurtosis (not excess), as the DSR paper uses them"""
    return float(st.skew(ret, bias=True)), float(st.kurtosis(ret, fisher=False, bias=True))


def deflated_sharpe(sr: float, T: int, skew: float, kurt: float, n_trials: int, var_trials: float | None = None) -> dict:
    """
    Bailey & Lopez de Prado (2014): DSR = Phi((SR - SR0) sqrt(T-1) / sqrt(1 - g3 SR + (g4-1)/4 SR^2)), with
    SR0 = sqrt(V) ((1-gamma) Phi^-1(1 - 1/N) + gamma Phi^-1(1 - 1/(N e))), SR0 = 0 for one trial. V is the variance of
    the trials' Sharpes when given, floored at the estimator's own variance (1 - g3 SR + (g4-1)/4 SR^2)/(T-1), which is
    also V when no trial variance is known (packages/ledger/src/stats.ts deflatedSharpe).
    """
    term = 1 - skew * sr + (kurt - 1) / 4 * sr * sr
    estimator = term / (T - 1)
    trial = var_trials if var_trials is not None and math.isfinite(var_trials) else None
    from_trials = trial is not None and trial >= estimator
    variance = trial if from_trials else estimator
    sr0 = 0.0
    if n_trials > 1:
        sr0 = math.sqrt(variance) * ((1 - EULER_GAMMA) * st.norm.ppf(1 - 1 / n_trials) + EULER_GAMMA * st.norm.ppf(1 - 1 / (n_trials * math.e)))
    return {"dsr": float(st.norm.cdf((sr - sr0) * math.sqrt(T - 1) / math.sqrt(term))), "sr0": float(sr0), "variance": float(variance),
            "variance_source": "trials" if from_trials else "estimator", "trial_variance": None if trial is None else float(trial)}


def trial_sharpe_variance(sharpes: list[float]) -> float | None:
    """V[SR] across trials: the sample variance (n - 1) of the trials' daily Sharpes; None with fewer than two"""
    xs = [x for x in sharpes if math.isfinite(x)]
    return float(np.var(xs, ddof=1)) if len(xs) >= 2 else None


def beta_alpha(y: np.ndarray, x: np.ndarray, periods_per_year: int = 365) -> dict:
    """OLS of family returns on BTC returns; Newey-West (Bartlett) errors, lag floor(4 (T/100)^(2/9)), T/(T-2) correction"""
    n = len(y)
    lags = math.floor(4 * (n / 100) ** (2 / 9))
    fit = sm.OLS(y, sm.add_constant(x, has_constant="add")).fit(cov_type="HAC", cov_kwds={"maxlags": lags, "use_correction": True})
    a, b = (float(v) for v in fit.params)
    return {
        "alpha": a, "alpha_annual": a * periods_per_year, "beta": b, "se_alpha": float(fit.bse[0]),
        "t_alpha": float(fit.tvalues[0]), "t_beta": float(fit.tvalues[1]), "lags": lags, "n": n,
    }


def percentile_of(x: float, xs: np.ndarray) -> float:
    """where x falls among xs, 0-100: the share below it, ties counted half"""
    if not len(xs):
        return math.nan
    return float(100 * (np.sum(xs < x) + np.sum(xs == x) / 2) / len(xs))


def promotion_gate(n: int, mean: float, sd: float, ci_low: float, placebo: float | None, alpha_annual: float | None,
                   dsr: float | None, mean_2x: float) -> dict:
    """design: Family lifecycle. Every check must hold; a missing statistic fails its check."""
    n_req = max(100, math.ceil((2 * sd / mean) ** 2)) if mean > 0 else math.inf

    def ok(v: float | None, f) -> bool:
        return v is not None and math.isfinite(v) and f(v)

    checks = {
        "ci_low": ok(ci_low, lambda v: v > 0),
        "placebo": ok(placebo, lambda v: v >= 95),
        "alpha": ok(alpha_annual, lambda v: v > 0),
        "dsr": ok(dsr, lambda v: v >= 0.95),
        "costs_2x": ok(mean_2x, lambda v: v > 0),
        "sample_size": n >= n_req,
    }
    return {"pass": all(checks.values()), "checks": checks, "n_required": n_req}
