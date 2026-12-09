"""Edge-research bookkeeping for the price action wiki: pre-register, record, judge and attribute experiments.

Run with the falcon env (needs pyyaml, pandas, numpy):
  PY=/opt/miniconda3/envs/falcon/bin/python; E="$PY knowledge/price-action/tools/edge.py"

  $E status                                   experiments, verdicts, trial ledger, open ideas from the log
  $E new --title "..." --rule "..." --hypothesis "..." --idea-from a,b [--family id@ver|none] [--trials 1]
         [--stage research|backtest] [--codability proxy] [--slug short-name]
                                              pre-register: writes wiki/exp-NNN-slug.md (status planned)
  $E record E012 --run data/backtests/<run>   results of a runner backtest (summary.json + trades.csv)
  $E record E012 --check <edgecheck json>     results of a research check (edgecheck.py output)
  $E verdict E012 works|promising|inconclusive|fails --why "one sentence"
  $E attribute data/backtests/<run> [--min-n 30]
  $E attribute <check json> --features <parquet>
                                              where a run makes and loses money: net R by side, year, exit
                                              reason and quintiles of every numeric signal feature, both halves
  $E context E025 --check <json> --features <parquet> [--min-n 50]
                                              the context map: net R per pre-registered context bucket (the page's
                                              `contexts` frontmatter), both halves; < min-n = "too few"

Every command appends to log.md. Numbers are never typed by hand: they come from the run or check files.
"""
import argparse
import datetime as dt
import json
import re
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

WIKI_ROOT = Path(__file__).resolve().parent.parent
WIKI = WIKI_ROOT / "wiki"
REPO = WIKI_ROOT.parent.parent
LOG = WIKI_ROOT / "log.md"
VERDICTS = ("works", "promising", "inconclusive", "fails")
FM = re.compile(r"^---\n(.*?)\n---\n", re.S)
RES = re.compile(r"<!-- results:start -->.*?<!-- results:end -->", re.S)


def today():
    return dt.date.today().isoformat()


def read(path):
    text = path.read_text()
    m = FM.match(text)
    return yaml.safe_load(m.group(1)), text[m.end():]


def write(path, meta, body):
    head = yaml.safe_dump(meta, sort_keys=False, allow_unicode=True, width=1000).strip()
    path.write_text(f"---\n{head}\n---\n{body}")


def experiments():
    out = {}
    for p in sorted(WIKI.glob("exp-*.md")):
        meta, body = read(p)
        out[str(meta["id"])] = (p, meta, body)
    return out


def find(exp_id):
    exps = experiments()
    key = exp_id.upper() if exp_id.upper().startswith("E") else f"E{int(exp_id):03d}"
    if key not in exps:
        sys.exit(f"no experiment {key}; known: {', '.join(exps) or 'none'}")
    return exps[key]


def log(kind, title, lines):
    with LOG.open("a") as f:
        f.write(f"\n## [{today()}] {kind} | {title}\n\n" + "\n".join(f"- {x}" for x in lines) + "\n")


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:48].strip("-")


# ---------------------------------------------------------------------------------------------------- new
TEMPLATE = """
# {id} {title}

**{hypothesis}**

## Hypothesis

- Who is wrong or trapped, and why their exits should move price: {hypothesis}
- Idea from: {idea_links}.
- Metric it should move: net R per trade after costs, and gross R over the placebo (the edge before costs).

## Pre-registered rule

Frozen on {registered}, before any result was seen. A changed number is a new experiment.

- Rule: {rule}
- Every number above: say whether it is the book's (with page) or **our choice**.
- Universe, timeframe, period and the half split: fill in before running.

## Test

- Stage: {stage}. Family: `{family}`. Trials added: {trials}.
- Research check: `docs/evaluation/edge-research/scripts/<script>.py` → `edge.py record {id} --check <json>`.
- Backtest: `pnpm backtest -- --family {family} --from <date> --to <date>` → `edge.py record {id} --run <folder>`.

## Results

<!-- results:start -->
Not run yet.
<!-- results:end -->

## Verdict

Pending.

## What it teaches

To fill after the verdict: which wiki pages were updated, and what changed in them.

## Next

## Related

{related}
"""


def cmd_new(a):
    exps = experiments()
    n = max([int(k[1:]) for k in exps] + [0]) + 1
    eid = f"E{n:03d}"
    ideas = [x.strip() for x in a.idea_from.split(",") if x.strip()]
    missing = [x for x in ideas if not (WIKI / f"{x}.md").exists()]
    if missing:
        sys.exit(f"--idea-from pages not found: {', '.join(missing)}")
    slug = f"exp-{n:03d}-{a.slug or slugify(a.title)}"
    meta = {
        "title": f"{eid} {a.title}", "type": "experiment",
        "summary": a.summary or f"Registered {today()}: {a.hypothesis}",
        "chapter": "", "pages": "n/a", "tags": ["experiment"] + (a.tags.split(",") if a.tags else []),
        "codability": a.codability, "evidence": "pending", "sources": ["exp"], "updated": today(),
        "id": eid, "rule": a.rule, "hypothesis": a.hypothesis, "idea_from": ideas,
        "stage": a.stage, "status": "planned", "verdict": "pending", "family": a.family,
        "trials": a.trials, "registered": today(), "metrics": {}, "run": "",
    }
    links = ", ".join(f"[{x}]({x}.md)" for x in ideas) or "none"
    related = "\n".join(f"- [{x}]({x}.md): where the idea came from." for x in ideas) + "\n- [Rulebook](rulebook.md): every rule tested so far."
    body = TEMPLATE.format(id=eid, title=a.title, hypothesis=a.hypothesis, idea_links=links, registered=today(), rule=a.rule,
                           stage=a.stage, family=a.family, trials=a.trials, related=related)
    path = WIKI / f"{slug}.md"
    write(path, meta, body)
    log("experiment", f"{eid} registered: {a.title}", [f"Rule: {a.rule}", f"Family `{a.family}`, stage {a.stage}, trials {a.trials}.",
                                                        f"Page: `wiki/{path.name}`. Commit it before running anything."])
    print(path)


# ---------------------------------------------------------------------------------------------------- record
def halves(df, tcol, rcol):
    t = pd.to_datetime(df[tcol], utc=True)
    mid = t.min() + (t.max() - t.min()) / 2
    a, b = df[t <= mid][rcol], df[t > mid][rcol]
    return float(a.mean()) if len(a) else None, float(b.mean()) if len(b) else None, mid.date().isoformat()


def from_run(run):
    run = (REPO / run) if not Path(run).is_absolute() else Path(run)
    s = json.loads((run / "summary.json").read_text())
    st = s.get("stats") or {}
    tr = pd.read_csv(run / "trades.csv")
    h1, h2, mid = halves(tr, "opened_at", "net_r")
    gate = st.get("gate") or {}
    placebo = st.get("placebo") or {}
    n = int(s["trades"])
    gross = s["sumGrossR"] / n if n else None
    m = {
        "n": n, "net_r": round(s["avgNetR"], 4), "gross_r": round(gross, 4) if gross is not None else None,
        "cost_r": round(s["avgCostR"]["total"] if isinstance(s.get("avgCostR"), dict) else s["avgCostR"], 4) if s.get("avgCostR") is not None else None,
        "ci_lo": round(st["ci"]["lo"], 4) if st.get("ci") else None, "ci_hi": round(st["ci"]["hi"], 4) if st.get("ci") else None,
        "placebo_pctile": placebo.get("percentile"), "placebo_mean_r": round(placebo["meanOfMeans"], 4) if placebo.get("meanOfMeans") is not None else None,
        "sharpe_annual": round(st["daily"]["sharpeAnnual"], 3) if st.get("daily") else None,
        "dsr": round(st["dsr"]["dsr"], 3) if st.get("dsr") else None, "dsr_trials": st["dsr"]["nTrials"] if st.get("dsr") else None,
        "gate": ("pass" if gate.get("pass") else "fail") if gate else None,
        "first_half": round(h1, 4) if h1 is not None else None, "second_half": round(h2, 4) if h2 is not None else None,
        "split": mid, "period": f"{s.get('from')} to {s.get('to')}",
    }
    rows = [f"| {c['name']} | {c['value']:.3f} | {c.get('threshold')} | {'yes' if c['pass'] else 'no'} |" for c in gate.get("checks", [])]
    years = s.get("byYear") or []
    yrows = [f"| {y.get('year')} | {y.get('trades')} | {y.get('sumNetR')} | {y['sumNetR'] / y['trades']:+.3f} |" for y in years
             if y.get("trades")] if isinstance(years, list) else []
    text = [f"Runner backtest `{s.get('family')}`, {m['period']}, run folder `{run.relative_to(REPO) if run.is_relative_to(REPO) else run}`.", "",
            f"- Trades {n}; net R per trade {m['net_r']:+.3f}; gross {m['gross_r']:+.3f}; costs {m['cost_r']}.",
            f"- 95% CI of net R: {m['ci_lo']} to {m['ci_hi']}. Placebo: real mean at the {m['placebo_pctile']}th percentile (placebo mean {m['placebo_mean_r']}).",
            f"- Halves (split {mid}): {m['first_half']:+.3f} / {m['second_half']:+.3f} net R per trade.",
            f"- Annual Sharpe {m['sharpe_annual']}; DSR {m['dsr']} at {m['dsr_trials']} trials; gate **{m['gate']}**."]
    if rows:
        text += ["", "| Check | Value | Needs | Pass |", "|---|---|---|---|"] + rows
    if yrows:
        text += ["", "| Year | Trades | Sum net R | Net R / trade |", "|---|---|---|---|"] + yrows
    return m, "\n".join(text), str(run.relative_to(REPO) if run.is_relative_to(REPO) else run)


def from_check(path):
    path = (REPO / path) if not Path(path).is_absolute() else Path(path)
    c = json.loads(path.read_text())
    m = {k: c.get(k) for k in ("n", "net_r", "gross_r", "placebo_gross_r", "edge_vs_placebo", "cost_r", "ci_lo", "ci_hi", "t",
                               "first_half", "second_half", "split", "period", "advance")}
    text = [f"Research check (`edgecheck`), {c.get('period')}, result file `{path.relative_to(REPO) if path.is_relative_to(REPO) else path}`.", "",
            f"- Signals {c['n']}; gross R {c['gross_r']:+.3f} vs placebo {c['placebo_gross_r']:+.3f}: edge before costs {c['edge_vs_placebo']:+.3f} R.",
            f"- Costs {c['cost_r']:.3f} R; net R {c['net_r']:+.3f} (t {c['t']:.2f}); 95% CI {c['ci_lo']:+.3f} to {c['ci_hi']:+.3f}.",
            f"- Halves (split {c['split']}): net {c['first_half']:+.3f} / {c['second_half']:+.3f}; edge vs placebo {c['edge_first_half']:+.3f} / {c['edge_second_half']:+.3f}.",
            f"- Advance to a family backtest: **{'yes' if c['advance'] else 'no'}** ({c['advance_rule']})."]
    if "base_net_r" in c:  # a filter check: the family without the filter, and the signals the filter drops
        text.insert(2, f"- Filter check. Without the filter: net {c['base_net_r']:+.3f} (halves {c['base_first_half']:+.3f} / "
                       f"{c['base_second_half']:+.3f}). Dropped signals traded alone: n {c['dropped_n']}, net {c['dropped_net_r']:+.3f} "
                       f"(t {c['dropped_t']:.2f}; halves {c['dropped_first_half']:+.3f} / {c['dropped_second_half']:+.3f}). The lines below are the kept signals.")
        m.update({k: c[k] for k in ("base_net_r", "dropped_n", "dropped_net_r")})
    if "capped" in c:  # the same signals under the risk engine's portfolio limits (research replica, E018)
        k = c["capped"]
        text.append(f"- With portfolio limits ({k['rule']}; median of {k['seeds']} tie-break orders): n {k['n']}, net {k['net_r']:+.3f} "
                    f"(halves {k['first_half']:+.3f} / {k['second_half']:+.3f}), annual Sharpe {k['sr_annual']:.2f}, DSR {k['dsr']:.3f} at N {k['n_trials']}. "
                    f"Without limits: annual Sharpe {c['relaxed_sr_annual']:.2f}, DSR {c['relaxed_dsr']:.3f}.")
        m.update({"capped_n": k["n"], "capped_net_r": round(k["net_r"], 4), "capped_dsr": round(k["dsr"], 3)})
    return m, "\n".join(text), str(path.relative_to(REPO) if path.is_relative_to(REPO) else path)


def cmd_record(a):
    path, meta, body = find(a.id)
    m, text, src = from_run(a.run) if a.run else from_check(a.check)
    meta["metrics"] = {k: v for k, v in m.items() if v is not None}
    meta["run"] = src
    meta["status"] = "running" if meta.get("verdict") == "pending" else meta["status"]
    meta["updated"] = today()
    if a.stage:
        meta["stage"] = a.stage
    block = f"<!-- results:start -->\n{text}\n<!-- results:end -->"
    body = RES.sub(lambda _: block, body) if RES.search(body) else body + "\n## Results\n\n" + block + "\n"
    write(path, meta, body)
    log("experiment", f"{meta['id']} results recorded", [f"Source: `{src}`.", f"net R {m.get('net_r')}, halves {m.get('first_half')} / {m.get('second_half')}, "
                                                         f"gate {m.get('gate', '—')}, edge vs placebo {m.get('edge_vs_placebo', '—')}."])
    print(text)


# ---------------------------------------------------------------------------------------------------- verdict
def cmd_verdict(a):
    path, meta, body = find(a.id)
    if not meta.get("metrics") and a.verdict != "fails":
        sys.exit("record results first (edge.py record); only 'fails' may be set without numbers")
    meta.update({"verdict": a.verdict, "status": "done", "updated": today(), "summary": a.why})
    mt = meta.get("metrics") or {}
    meta["evidence"] = f"{a.verdict}: net R {mt.get('net_r', '—')}, halves {mt.get('first_half', '—')} / {mt.get('second_half', '—')}" + (
        f", gate {mt['gate']}" if mt.get("gate") else "")
    body = re.sub(r"## Verdict\n\n.*?(?=\n## )", lambda _: f"## Verdict\n\n**{a.verdict}.** {a.why}\n", body, count=1, flags=re.S)
    write(path, meta, body)
    log("experiment", f"{meta['id']} verdict: {a.verdict}", [a.why, "Update the Crypto notes / evidence of: " +
                                                             ", ".join(f"`{x}`" for x in meta.get("idea_from", [])) + ", then rebuild."])
    print(f"{meta['id']} -> {a.verdict}. Now update these pages' Crypto notes and evidence field, linking {path.stem}: "
          + ", ".join(meta.get("idea_from", [])))


# ---------------------------------------------------------------------------------------------------- status
def cmd_status(a):
    exps = experiments()
    print(f"{len(exps)} experiments")
    for k, (p, m, _) in exps.items():
        mt = m.get("metrics") or {}
        print(f"  {k}  {m['verdict']:<12} {m['stage']:<9} {str(m['family']):<18} net {mt.get('net_r', '—')!s:<8} {m['rule'][:70]}")
    ledger = {}
    for _, m, _ in exps.values():
        line = str(m["family"]).split("@")[0] if m["family"] != "none" else "research"
        ledger[line] = ledger.get(line, 0) + int(m.get("trials") or 0)
    print("trial ledger:", ", ".join(f"{k} {v}" for k, v in sorted(ledger.items())))
    text = LOG.read_text()
    m = re.findall(r"\*\*Pages worth adding\*\*.*?(?=\n## |\Z)", text, re.S)
    if m:
        print("\nopen ideas (latest lint):")
        print("\n".join(l for l in m[-1].splitlines()[1:12] if l.strip()))


# ---------------------------------------------------------------------------------------------------- attribute
def tstat(x):
    x = np.asarray(x, float)
    return float(x.mean() / (x.std(ddof=1) / np.sqrt(len(x)))) if len(x) > 2 and x.std(ddof=1) > 0 else float("nan")


def check_trades(check, features=None):
    """a research check's trades (edgecheck writes <out>.trades.parquet next to <out>.json), with its half split and,
    when given, the signal features joined on (instrument, signal bar close, side)"""
    path = (REPO / check) if not Path(check).is_absolute() else Path(check)
    c = json.loads(path.read_text())
    tr = pd.read_parquet(path.with_suffix(".trades.parquet"))
    split = c.get("split_ms") or int(pd.Timestamp(c["split"], tz="UTC").value // 1_000_000)
    tr["half"] = np.where(tr.signal_at <= split, "h1", "h2")
    tr["year"] = pd.to_datetime(tr.signal_at, unit="ms", utc=True).dt.year
    tr["exit_reason"] = tr["reason"]
    cols = []
    if features:
        f = pd.read_parquet((REPO / features) if not Path(features).is_absolute() else Path(features))
        f = f.rename(columns={"bar_close_time": "signal_at"})
        cols = [x for x in f.columns if x not in ("instrument", "signal_at", "side")]
        tr = tr.merge(f, on=["instrument", "signal_at", "side"], how="left")
    return path, c, tr, cols, split


def cmd_attribute(a):
    if a.run.endswith(".json"):  # a research check: trades parquet + optional features parquet
        run, _, df, fcols, split = check_trades(a.run, a.features)
        feats = pd.DataFrame(columns=fcols)
        print(f"{run.name}: {len(df)} trades; split {pd.Timestamp(split, unit='ms').date()}")
    else:
        run = (REPO / a.run) if not Path(a.run).is_absolute() else Path(a.run)
        tr = pd.read_csv(run / "trades.csv")
        tr["sig_ms"] = pd.to_datetime(tr["signal_at"], utc=True).astype("int64") // 1_000_000
        tr["year"] = pd.to_datetime(tr["signal_at"], utc=True).dt.year
        t = pd.to_datetime(tr["opened_at"], utc=True)
        mid = t.min() + (t.max() - t.min()) / 2
        tr["half"] = np.where(t <= mid, "h1", "h2")
        con = sqlite3.connect(f"file:{run / 'backtest.db'}?mode=ro", uri=True)
        sg = pd.read_sql_query("SELECT symbol, bar_close_time, side, payload_json FROM signals", con)
        feats = pd.json_normalize([json.loads(p).get("features", {}) for p in sg.payload_json])
        sg = pd.concat([sg[["symbol", "bar_close_time", "side"]], feats], axis=1)
        sg["symbol"] = np.where(sg.symbol.str.contains(":"), sg.symbol, "binance-usdm:" + sg.symbol)
        df = tr.merge(sg, left_on=["instrument", "sig_ms", "side"], right_on=["symbol", "bar_close_time", "side"], how="left")
        print(f"{run.name}: {len(tr)} trades, {df[feats.columns].notna().any(axis=1).sum()} joined to signal features; split {mid.date()}")
    rows = []

    def add(dim, key, g):
        if len(g) < a.min_n:
            return
        h1, h2 = g[g.half == "h1"].net_r, g[g.half == "h2"].net_r
        rows.append({"dimension": dim, "bucket": str(key), "n": len(g), "net_r": g.net_r.mean(), "t": tstat(g.net_r),
                     "h1": h1.mean() if len(h1) else np.nan, "h2": h2.mean() if len(h2) else np.nan,
                     "sum_r": g.net_r.sum()})

    for dim in ("side", "year", "exit_reason"):
        for k, g in df.groupby(dim):
            add(dim, k, g)
    for col in feats.columns:
        x = pd.to_numeric(df[col], errors="coerce")
        if x.notna().sum() < a.min_n * 2 or x.nunique() < 5:
            continue
        for side, gs in df.assign(_x=x).dropna(subset=["_x"]).groupby("side"):
            if len(gs) < a.min_n * 2:
                continue
            q = pd.qcut(gs["_x"], 5, duplicates="drop")
            for k, g in gs.groupby(q, observed=True):
                add(f"{col} ({side})", f"{k.left:.4g}..{k.right:.4g}", g)
    R = pd.DataFrame(rows)
    if R.empty:
        print("no bucket with enough trades")
        return
    R["same_sign"] = np.sign(R.h1) == np.sign(R.h2)
    pd.set_option("display.width", 200)
    print(R.round(3).to_string(index=False))
    loss = R[(R.dimension.str.contains(r"\(")) & R.same_sign & (R.net_r < 0)].sort_values("sum_r")
    print("\nlosing buckets with the same sign in both halves (candidate filters, each a new trial):")
    print(loss.head(8).round(3).to_string(index=False) if len(loss) else "  none")


# ---------------------------------------------------------------------------------------------------- context
CTX = re.compile(r"<!-- context:start -->.*?<!-- context:end -->", re.S)


def ctx_buckets(spec, x):
    """bucket labels for one pre-registered context dimension: `values` (categorical) or `cuts` + `labels` (numeric,
    left-closed: x < cuts[0] -> labels[0], cuts[0] <= x < cuts[1] -> labels[1], ...). Missing -> None."""
    if "values" in spec:
        return x.where(x.isin(spec["values"]), None), list(spec["values"])
    v = pd.to_numeric(x, errors="coerce")
    labels = spec["labels"]
    if len(labels) != len(spec["cuts"]) + 1:
        sys.exit(f"context {spec['name']}: needs len(cuts) + 1 labels")
    idx = np.digitize(v.fillna(0), spec["cuts"], right=False)
    out = pd.Series([labels[i] for i in idx], index=x.index, dtype=object)
    return out.where(v.notna(), None), list(labels)


def cmd_context(a):
    """the context map: net R of every pre-registered context bucket, both halves. A bucket counts only with
    n >= min_n and the same sign in both halves; every bucket is a trial (the page's `trials` must cover them)."""
    path, meta, body = find(a.id)
    specs = meta.get("contexts")
    if not specs:
        sys.exit(f"{meta['id']} has no pre-registered `contexts` in its frontmatter; add them before looking at results")
    cpath, c, tr, _, split = check_trades(a.check, a.features)
    rows = []
    for sp in specs:
        lab, order = ctx_buckets(sp, tr[sp["col"]])
        for b in order + [None]:
            g = tr[lab.isna()] if b is None else tr[lab == b]
            if b is None and len(g) == 0:
                continue
            h1, h2 = g[g.half == "h1"].net_r, g[g.half == "h2"].net_r
            r = {"context": sp["name"], "bucket": "missing" if b is None else str(b), "n": len(g), "n_h1": len(h1), "n_h2": len(h2),
                 "net_r": g.net_r.mean() if len(g) else np.nan, "gross_r": g.gross_r.mean() if len(g) else np.nan,
                 "t": tstat(g.net_r), "h1": h1.mean() if len(h1) else np.nan, "h2": h2.mean() if len(h2) else np.nan,
                 "sum_r": g.net_r.sum()}
            if b is None:
                r["status"] = "not tested (missing data)"
            elif len(g) < a.min_n:
                r["status"] = "too few"
            elif r["h1"] > 0 and r["h2"] > 0:
                r["status"] = "wins in both halves"
            elif r["h1"] < 0 and r["h2"] < 0:
                r["status"] = "loses in both halves"
            else:
                r["status"] = "mixed"
            rows.append(r)
    R = pd.DataFrame(rows)
    tested = int((R.bucket != "missing").sum())
    pd.set_option("display.width", 220)
    print(f"{meta['id']} context map: {len(tr)} trades, split {pd.Timestamp(split, unit='ms').date()}, {tested} buckets tested")
    print(R.round(3).to_string(index=False))
    if int(meta.get("trials") or 0) < 1 + tested:
        print(f"WARNING: the page registers {meta.get('trials')} trials but the map tests {tested} buckets (+1 for the rule)")
    f = lambda v: "—" if pd.isna(v) else f"{v:+.3f}"
    md = [f"Context map of the research check `{cpath.relative_to(REPO) if cpath.is_relative_to(REPO) else cpath}`: every signal traded "
          f"(no portfolio caps), {len(tr)} trades, halves split {pd.Timestamp(split, unit='ms').date()}. Buckets were fixed at registration; "
          f"a bucket counts only with n >= {a.min_n} and the same sign in both halves. {tested} buckets tested, each a trial.", "",
          "| Context | Bucket | n (h1 / h2) | Net R | Net R h1 / h2 | Gross R | t | Status |", "|---|---|---|---|---|---|---|---|"]
    for r in R.itertuples():
        md.append(f"| {r.context} | {r.bucket} | {r.n} ({r.n_h1} / {r.n_h2}) | {f(r.net_r)} | {f(r.h1)} / {f(r.h2)} | {f(r.gross_r)} | "
                  f"{'—' if pd.isna(r.t) else f'{r.t:.2f}'} | {r.status} |")
    block = "<!-- context:start -->\n" + "\n".join(md) + "\n<!-- context:end -->"
    if CTX.search(body):
        body = CTX.sub(lambda _: block, body)
    else:
        body = re.sub(r"\n## Verdict\n", lambda _: f"\n## Context map\n\n{block}\n\n## Verdict\n", body, count=1)
    meta["context_map"] = {f"{r.context}={r.bucket}": {"n": int(r.n), "h1": None if pd.isna(r.h1) else round(float(r.h1), 4),
                                                        "h2": None if pd.isna(r.h2) else round(float(r.h2), 4), "status": r.status}
                           for r in R.itertuples() if r.bucket != "missing"}
    meta["updated"] = today()
    write(path, meta, body)
    out = cpath.with_suffix(".context.csv")
    R.to_csv(out, index=False, float_format="%.4f")
    wins = R[R.status == "wins in both halves"]
    loses = R[R.status == "loses in both halves"]
    log("experiment", f"{meta['id']} context map", [f"{tested} buckets tested (each a trial); table `{out.relative_to(REPO)}`.",
        "Wins in both halves: " + (", ".join(f"{r.context}={r.bucket} ({r.h1:+.3f} / {r.h2:+.3f}, n {r.n})" for r in wins.itertuples()) or "none") + ".",
        "Loses in both halves: " + (", ".join(f"{r.context}={r.bucket} ({r.h1:+.3f} / {r.h2:+.3f}, n {r.n})" for r in loses.itertuples()) or "none") + "."])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    n = sub.add_parser("new")
    n.add_argument("--title", required=True)
    n.add_argument("--rule", required=True)
    n.add_argument("--hypothesis", required=True)
    n.add_argument("--idea-from", required=True, help="comma-separated wiki slugs")
    n.add_argument("--family", default="none")
    n.add_argument("--trials", type=int, default=1)
    n.add_argument("--stage", default="research", choices=["research", "backtest", "paper", "live"])
    n.add_argument("--codability", default="proxy", choices=["codable", "proxy", "judgement"])
    n.add_argument("--summary")
    n.add_argument("--tags")
    n.add_argument("--slug")
    r = sub.add_parser("record")
    r.add_argument("id")
    g = r.add_mutually_exclusive_group(required=True)
    g.add_argument("--run")
    g.add_argument("--check")
    r.add_argument("--stage", choices=["research", "backtest", "paper", "live"])
    v = sub.add_parser("verdict")
    v.add_argument("id")
    v.add_argument("verdict", choices=VERDICTS)
    v.add_argument("--why", required=True)
    sub.add_parser("status")
    at = sub.add_parser("attribute")
    at.add_argument("run", help="a runner backtest folder, or a research check's json")
    at.add_argument("--features", help="for a research check: parquet of signal features (instrument, bar_close_time, side, ...)")
    at.add_argument("--min-n", type=int, default=30)
    cx = sub.add_parser("context")
    cx.add_argument("id")
    cx.add_argument("--check", required=True, help="the research check's json (its .trades.parquet sits next to it)")
    cx.add_argument("--features", required=True, help="parquet of context fields per signal (instrument, bar_close_time, side, ...)")
    cx.add_argument("--min-n", type=int, default=50)
    a = p.parse_args()
    {"new": cmd_new, "record": cmd_record, "verdict": cmd_verdict, "status": cmd_status, "attribute": cmd_attribute,
     "context": cmd_context}[a.cmd](a)


if __name__ == "__main__":
    main()
