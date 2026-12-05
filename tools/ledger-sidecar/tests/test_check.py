"""The WP-19 check on the fixture DB: the TS ledger and the sidecar agree on every statistic, the sidecar never writes,
and the comparison and the reconciliation catch a difference."""

from __future__ import annotations

import copy
import hashlib
import shutil
import sqlite3

import pytest

from ledger_sidecar import db
from ledger_sidecar.cli import main, run_ts
from ledger_sidecar.compare import compare
from ledger_sidecar.report import ledger_report


def sha(p) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


class Args:
    def __init__(self, dbs, **kw):
        self.trading_db, self.market_db, self.node = str(dbs["trading"]), str(dbs["market"]), "node"
        for k in ("family", "from_", "to", "risk_pct", "n_trials", "placebo", "bootstrap", "seed"):
            setattr(self, k, kw.get(k))


def test_every_statistic_matches_on_the_fixture(fixture_dbs, capsys):
    before = {k: sha(p) for k, p in fixture_dbs.items()}
    code = main(["check", "--trading-db", str(fixture_dbs["trading"]), "--market-db", str(fixture_dbs["market"])])
    out = capsys.readouterr().out
    assert code == 0, out
    assert "55/55 pass" in out
    assert {k: sha(p) for k, p in fixture_dbs.items()} == before  # neither side wrote to the DBs


def test_matches_with_other_settings(fixture_dbs):
    # several trials (SR0 > 0), another seed, fewer draws, an explicit window and risk
    kw = {"n_trials": 5, "seed": 7, "placebo": 200, "bootstrap": 2000, "from_": "2021-06-01", "to": "2025-11-01", "risk_pct": 1.0}
    ts = run_ts(Args(fixture_dbs, **kw))
    py = ledger_report(str(fixture_dbs["trading"]), str(fixture_dbs["market"]), start=kw["from_"], end=kw["to"],
                       **{k: kw[k] for k in ("n_trials", "seed", "placebo", "bootstrap", "risk_pct")})
    rows = compare(ts, py)
    assert all(r["pass"] for r in rows), [r for r in rows if not r["pass"]]
    stats = py["versions"][0]["stats"]
    assert stats["dsr_sr0"] > 0
    assert 0 < stats["placebo_drawn_per_repeat"] <= stats["n"]


def test_a_difference_beyond_rounding_fails(fixture_dbs):
    py = ledger_report(str(fixture_dbs["trading"]), str(fixture_dbs["market"]), placebo=50, bootstrap=500)
    ts = copy.deepcopy(py)
    assert all(r["pass"] for r in compare(ts, py))
    ts["versions"][0]["stats"]["ci_low"] += 1e-6
    ts["versions"][0]["stats"]["gate_dsr"] = not ts["versions"][0]["stats"]["gate_dsr"]
    failed = {r["name"] for r in compare(ts, py) if not r["pass"]}
    assert failed == {"ci_low", "gate_dsr"}


def test_the_sidecar_cannot_write(fixture_dbs):
    con = db.connect_ro(fixture_dbs["trading"], "trading")
    with pytest.raises(sqlite3.OperationalError):
        con.execute("UPDATE trades SET net_r = 0")
    con.close()


def test_reconciliation_catches_a_stored_net_r_that_disagrees_with_the_fills(fixture_dbs, tmp_path):
    copy_db = tmp_path / "trading.db"
    shutil.copy(fixture_dbs["trading"], copy_db)
    rw = sqlite3.connect(copy_db)
    rw.execute("UPDATE trades SET net_r = net_r + 0.01 WHERE id = (SELECT id FROM trades WHERE state = 'closed' LIMIT 1)")
    rw.commit()
    rw.close()
    con = db.connect_ro(copy_db, "trading")
    _, recon = db.trades(con, "trend@1.0.0")
    con.close()
    assert recon["max_net_r_diff"] == pytest.approx(0.01, abs=1e-9)
