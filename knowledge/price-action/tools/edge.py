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
                                              where a run makes and loses money: net R by side, year, exit
                                              reason and quintiles of every numeric signal feature, both halves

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


def cmd_attribute(a):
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
    at.add_argument("run")
    at.add_argument("--min-n", type=int, default=30)
    a = p.parse_args()
    {"new": cmd_new, "record": cmd_record, "verdict": cmd_verdict, "status": cmd_status, "attribute": cmd_attribute}[a.cmd](a)


if __name__ == "__main__":
    main()
