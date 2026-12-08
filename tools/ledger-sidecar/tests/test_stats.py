"""Hand-checkable cases for the sidecar's statistics (the same cases the TS ledger is tested on)."""

import math

import numpy as np
import pytest

from ledger_sidecar.stats import block_bootstrap_ci, deflated_sharpe, describe, percentile_of, promotion_gate, trial_sharpe_variance


def test_describe_twenty_trades_worked_by_hand():
    r = np.array([-1.0] * 10 + [0.5] * 6 + [2.0, 2.0, 2.0, 10.0])
    d = describe(r)
    assert d["n"] == 20
    assert d["mean"] == pytest.approx(0.45, abs=1e-12)
    assert d["median"] == -0.25
    assert d["trimmed_mean_10"] == pytest.approx((-8 + 3 + 4) / 16, abs=1e-12)
    assert d["win_rate"] == 0.5
    assert d["top5_share"] == pytest.approx(10 / 9, abs=1e-12)
    assert describe(np.array([-1.0, -2.0]))["top5_share"] is None


def test_deflated_sharpe_paper_example():
    # Bailey & Lopez de Prado: annual SR 2.5 over 1,250 days, 100 trials with annual Sharpe variance 0.5, skew -3, kurtosis 10
    out = deflated_sharpe(2.5 / math.sqrt(250), 1250, -3, 10, 100, 0.5 / 250)
    assert out["sr0"] * math.sqrt(250) == pytest.approx(1.7898, abs=5e-4)
    assert out["dsr"] == pytest.approx(0.9004, abs=5e-4)
    assert deflated_sharpe(0.08, 1000, 0, 3, 1)["dsr"] == pytest.approx(0.99421, abs=5e-5)


def test_trial_variance_and_its_estimator_floor_worked_by_hand():
    # the same hand-checked case as packages/ledger/test/stats.test.ts
    assert trial_sharpe_variance([0.02, 0.04, 0.06]) == pytest.approx(0.0004, abs=1e-15)
    assert trial_sharpe_variance([0.05]) is None
    wide = deflated_sharpe(0.05, 1001, 0, 3, 2, trial_sharpe_variance([0.0, 0.1]))
    assert wide["variance_source"] == "trials"
    assert wide["sr0"] == pytest.approx(0.0367523, abs=1e-6)
    assert wide["dsr"] == pytest.approx(0.662271, abs=1e-5)
    close = deflated_sharpe(0.05, 1001, 0, 3, 2, 0.0004)
    assert (close["variance_source"], close["variance"]) == ("estimator", pytest.approx(0.00100125, abs=1e-15))
    assert close["dsr"] == pytest.approx(0.855518, abs=1e-5)


def test_bootstrap_collapses_on_equal_trades_and_counts_days():
    ci = block_bootstrap_ci(np.arange(50) % 7, np.full(50, 0.3), 500, 1)
    assert ci["lo"] == pytest.approx(0.3, abs=1e-12) and ci["hi"] == pytest.approx(0.3, abs=1e-12)
    assert ci["blocks"] == 7


def test_percentile_of_and_gate():
    assert percentile_of(5, np.arange(1, 11)) == 45
    g = promotion_gate(400, 0.2, 1.5, 0.05, 97, 0.04, 0.97, 0.08)
    assert g["pass"] and g["n_required"] == 225
    assert not promotion_gate(400, -0.1, 1.5, 0.05, 97, 0.04, 0.97, 0.08)["pass"]
