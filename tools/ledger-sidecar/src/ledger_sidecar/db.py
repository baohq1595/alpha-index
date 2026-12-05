"""Read-only access to trading.db and market.db (design D9: the sidecar reads SQLite and never trades or writes).

Every connection is opened with SQLite's `mode=ro` URI flag plus `PRAGMA query_only`, so a write is refused by SQLite
itself. Trades are rebuilt from their fills and funding payments with decimal arithmetic (the TypeScript ledger reads
the stored trade columns), and the stored columns are reconciled against that rebuild.
"""

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from decimal import ROUND_HALF_EVEN, Context, Decimal, localcontext
from pathlib import Path

import pandas as pd

DAY = 86_400_000
# @alpha/core Decimal: 40 significant digits, half-even
DEC = Context(prec=40, rounding=ROUND_HALF_EVEN)
MIN_SCHEMA = {"trading": 2, "market": 2}


def connect_ro(path: str | Path, kind: str) -> sqlite3.Connection:
    p = Path(path).resolve()
    if not p.is_file():
        raise FileNotFoundError(f"{kind} DB {p} does not exist")
    con = sqlite3.connect(f"{p.as_uri()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA query_only = ON")
    version = con.execute("PRAGMA user_version").fetchone()[0]
    if version < MIN_SCHEMA[kind]:
        con.close()
        raise ValueError(f"{kind} DB {p} is at schema {version}, the sidecar needs >= {MIN_SCHEMA[kind]}")
    return con


@dataclass(frozen=True)
class Version:
    id: str
    family_id: str
    universe: str
    analysis_version: str | None
    created_at: int
    definition: dict
    n_trials: int
    venue: str
    closed_trades: int
    last_closed_at: int


def versions(con: sqlite3.Connection) -> list[Version]:
    """family versions with at least one closed trade"""
    rows = con.execute(
        """SELECT v.id, v.family_id, v.universe, v.analysis_version, v.created_at, v.params_json, f.n_trials,
                  min(t.venue) AS venue, count(*) AS n, max(t.closed_at) AS last_closed
           FROM family_versions v JOIN families f ON f.id = v.family_id
           JOIN trades t ON t.family_version_id = v.id AND t.state = 'closed'
           GROUP BY v.id ORDER BY v.id"""
    ).fetchall()
    return [
        Version(r["id"], r["family_id"], r["universe"], r["analysis_version"], r["created_at"], json.loads(r["params_json"]),
                r["n_trials"], r["venue"], r["n"], r["last_closed"])
        for r in rows
    ]


def taker_fee(con: sqlite3.Connection, venue: str, t: int) -> float | None:
    r = con.execute(
        "SELECT rate FROM fee_schedule WHERE venue=? AND liquidity='taker' AND effective_from<=? ORDER BY effective_from DESC LIMIT 1",
        (venue, t),
    ).fetchone()
    return float(Decimal(r["rate"])) if r else None


def _d(v: str | None) -> Decimal:
    return Decimal(v) if v not in (None, "") else Decimal(0)


def trades(con: sqlite3.Connection, version_id: str) -> tuple[pd.DataFrame, dict]:
    """
    Closed trades of a version, rebuilt from fills and funding payments (costs.ts tradeResult):
    realized = side x (exit notional - entry notional of the closed qty); net = realized - fees - funding;
    slippage = (fill - mid) x qty on buys, (mid - fill) x qty on sells; gross = net + every cost term;
    2x costs = gross - (every positive cost term doubled). Returns the trades and a reconciliation of the stored columns.
    """
    rows = con.execute(
        """SELECT t.*, CASE WHEN instr(t.symbol, ':') > 0 THEN t.symbol ELSE t.venue || ':' || t.symbol END AS instrument
           FROM trades t WHERE t.family_version_id = ? AND t.state = 'closed' ORDER BY t.opened_at, t.id""",
        (version_id,),
    ).fetchall()
    fills: dict[str, list[sqlite3.Row]] = {}
    for f in con.execute(
        """SELECT o.trade_id, o.role, o.side, f.price, f.qty, f.fee, f.mid_at_decision FROM fills f JOIN orders o ON o.id = f.order_id
           JOIN trades t ON t.id = o.trade_id WHERE t.family_version_id = ? AND t.state = 'closed' ORDER BY f.ts, f.id""",
        (version_id,),
    ):
        fills.setdefault(f["trade_id"], []).append(f)
    funding: dict[str, list[Decimal]] = {}
    for p in con.execute(
        """SELECT p.trade_id, p.amount FROM funding_payments p JOIN trades t ON t.id = p.trade_id
           WHERE t.family_version_id = ? AND t.state = 'closed' ORDER BY p.funding_time""",
        (version_id,),
    ):
        funding.setdefault(p["trade_id"], []).append(Decimal(p["amount"]))  # cash flow, positive = received

    with localcontext(DEC):
        df, recon = _rebuild(rows, fills, funding)
    df["signal_at"] = _signal_times(con, version_id, df)
    return df, recon


def _rebuild(rows: list[sqlite3.Row], fills: dict[str, list[sqlite3.Row]], funding: dict[str, list[Decimal]]) -> tuple[pd.DataFrame, dict]:
    out = []
    worst = {"net_r": 0.0, "money_columns": Decimal(0)}
    for r in rows:
        fs = fills.get(r["id"], [])
        en = [f for f in fs if f["role"] == "en"]
        ex = [f for f in fs if f["role"] != "en"]
        if not en:
            raise ValueError(f"trade {r['id']} is closed but has no entry fills")
        qty = DEC.create_decimal(sum((Decimal(f["qty"]) for f in en), Decimal(0)))
        exit_qty = sum((Decimal(f["qty"]) for f in ex), Decimal(0))
        en_notional = sum((DEC.multiply(Decimal(f["price"]), Decimal(f["qty"])) for f in en), Decimal(0))
        ex_notional = sum((DEC.multiply(Decimal(f["price"]), Decimal(f["qty"])) for f in ex), Decimal(0))
        closed_en = en_notional if exit_qty == qty else DEC.divide(DEC.multiply(en_notional, exit_qty), qty)
        realized = ex_notional - closed_en if r["side"] == "long" else closed_en - ex_notional

        def slip(group: list[sqlite3.Row]) -> Decimal:
            s = Decimal(0)
            for f in group:
                if f["mid_at_decision"]:
                    px, mid, q = Decimal(f["price"]), Decimal(f["mid_at_decision"]), Decimal(f["qty"])
                    s += DEC.multiply(px - mid if f["side"] == "buy" else mid - px, q)
            return s

        terms = {
            "fee_entry": sum((Decimal(f["fee"]) for f in en), Decimal(0)),
            "fee_exit": sum((Decimal(f["fee"]) for f in ex), Decimal(0)),
            "slip_entry": slip(en),
            "slip_exit": slip(ex),
            "funding_total": -sum(funding.get(r["id"], []), Decimal(0)),  # a cost: positive = paid
        }
        net = realized - terms["fee_entry"] - terms["fee_exit"] - terms["funding_total"]
        gross = net + sum(terms.values(), Decimal(0))
        total2x = sum((v * 2 if v > 0 else v for v in terms.values()), Decimal(0))
        risk = Decimal(r["risk_amount"])
        net_r = float(DEC.divide(net, risk))
        avg_entry = DEC.divide(en_notional, qty)
        avg_exit = DEC.divide(ex_notional, exit_qty)

        # reconcile the stored columns with the rebuild
        worst["net_r"] = max(worst["net_r"], abs(net_r - r["net_r"]))
        stored = {"qty": qty, "avg_entry": avg_entry, "avg_exit": avg_exit, "gross_pnl": gross, "net_pnl": net, **terms}
        for k, v in stored.items():
            worst["money_columns"] = max(worst["money_columns"], abs(_d(r[k]) - v))

        out.append({
            "id": r["id"], "instrument": r["instrument"], "side": r["side"], "card_id": r["card_id"],
            "opened_at": r["opened_at"], "closed_at": r["closed_at"],
            "entry": float(avg_entry), "exit": float(avg_exit), "qty": float(qty), "risk": float(risk),
            "net_r": net_r, "net_r_2x": float(DEC.divide(gross - total2x, risk)),
            "funding_r": float(DEC.divide(terms["funding_total"], risk)),
        })
    df = pd.DataFrame(out, columns=["id", "instrument", "side", "card_id", "opened_at", "closed_at", "entry", "exit", "qty",
                                    "risk", "net_r", "net_r_2x", "funding_r"])
    recon = {"trades": len(df), "max_net_r_diff": worst["net_r"], "max_money_column_diff": float(worst["money_columns"])}
    return df, recon


def _signal_times(con: sqlite3.Connection, version_id: str, df: pd.DataFrame) -> list[int]:
    """the card's signal bar, else the version's latest signal on the symbol before the entry, else entry - 1 ms"""
    sig: dict[str, list[int]] = {}
    for s in con.execute("SELECT symbol, bar_close_time FROM signals WHERE family_version_id=? ORDER BY bar_close_time", (version_id,)):
        sig.setdefault(s["symbol"], []).append(s["bar_close_time"])
    card = {c["id"]: c["t"] for c in con.execute(
        "SELECT c.id, s.bar_close_time AS t FROM plan_cards c JOIN signals s ON s.id = c.signal_id")}
    out = []
    for row in df.itertuples():
        if row.card_id is not None and row.card_id in card:
            out.append(card[row.card_id])
            continue
        prior = [t for t in sig.get(row.instrument, []) if t < row.opened_at]
        out.append(prior[-1] if prior else row.opened_at - 1)
    return out


def candles(con: sqlite3.Connection, instrument: str, tf: str, from_close: int, to_close: int) -> pd.DataFrame:
    """point-in-time bars as last ingested: each open_time's latest row, close_time in [from_close, to_close]"""
    rows = con.execute(
        """SELECT c.open_time, c.close_time, c.open, c.high, c.low, c.close FROM candles c
           JOIN (SELECT open_time, max(ingested_at) AS ia FROM candles
                 WHERE instrument_id=? AND tf=? AND close_time BETWEEN ? AND ? GROUP BY open_time) l
           ON c.open_time = l.open_time AND c.ingested_at = l.ia
           WHERE c.instrument_id=? AND c.tf=? ORDER BY c.open_time""",
        (instrument, tf, from_close, to_close, instrument, tf),
    ).fetchall()
    df = pd.DataFrame([dict(r) for r in rows], columns=["open_time", "close_time", "open", "high", "low", "close"])
    for k in ("open", "high", "low", "close"):
        df[k] = df[k].map(float)
    return df


def frames(con: sqlite3.Connection, instrument: str, tf: str, version: str, to: int) -> list[tuple[int, dict]]:
    rows = con.execute(
        "SELECT close_time, values_json FROM ta_frames WHERE instrument_id=? AND tf=? AND version=? AND close_time<=? ORDER BY close_time",
        (instrument, tf, version, to),
    ).fetchall()
    return [(r["close_time"], json.loads(r["values_json"])) for r in rows]


def funding_rates(con: sqlite3.Connection, instrument: str, start: int, end: int) -> list[tuple[int, float, float | None]]:
    rows = con.execute(
        "SELECT funding_time, rate, mark_price FROM funding_rates WHERE instrument_id=? AND funding_time BETWEEN ? AND ? ORDER BY funding_time",
        (instrument, start, end),
    ).fetchall()
    return [(r["funding_time"], float(Decimal(r["rate"])), float(Decimal(r["mark_price"])) if r["mark_price"] else None) for r in rows]
