"""Build the price action wiki: regenerate index.md from page frontmatter, lint, and render site/ as static HTML.

Usage (from anywhere):
  python knowledge/price-action/tools/build.py            # write index.md, check, build site/
  python knowledge/price-action/tools/build.py --check    # lint only; exit 1 on errors
Needs: markdown, pyyaml.
"""
import html
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import markdown
import yaml

ROOT = Path(__file__).resolve().parent.parent
WIKI = ROOT / "wiki"
SITE = ROOT / "site"
REQUIRED = ("title", "type", "summary", "pages", "codability", "evidence", "sources", "updated")
TYPE_ORDER = ["synthesis", "guide", "experiment", "source", "concept", "setup", "process", "glossary"]
TYPE_LABEL = {
    "synthesis": "Start here: syntheses", "guide": "Guides for signal builders", "source": "Sources",
    "concept": "Concepts", "setup": "The five setups", "process": "Processes", "glossary": "Glossary",
    "experiment": "Experiments on the bot",
}
EXP_REQUIRED = ("id", "rule", "hypothesis", "stage", "status", "verdict", "family", "trials", "registered")
VERDICTS = ("works", "promising", "inconclusive", "fails", "pending")
VERDICT_LABEL = {"works": "Works", "promising": "Promising, not proven", "inconclusive": "Inconclusive",
                 "fails": "Does not work", "pending": "Registered, not tested yet"}
START_ORDER = ["overview", "rulebook", "signal-builder-guide", "crypto-backtest-evidence", "codability-map", "setup-environment-map",
               "crypto-adaptation", "trade-examples"]
LINK = re.compile(r"\]\(([a-z0-9-]+)\.md(#[^)]*)?\)")


def split_frontmatter(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return None, text
    return yaml.safe_load(m.group(1)) or {}, text[m.end():]


def registry():
    rows = {}
    for line in (ROOT / "CLAUDE.md").read_text().splitlines():
        m = re.match(r"^\| ([a-z0-9-]+) \| (\w+) \| (.+) \|$", line)
        if m:
            rows[m.group(1)] = {"type": m.group(2), "covers": m.group(3)}
    return rows


def load_pages():
    pages = {}
    for p in sorted(WIKI.glob("*.md")):
        meta, body = split_frontmatter(p.read_text())
        pages[p.stem] = {"meta": meta, "body": body, "path": p}
    return pages


def check(pages, reg):
    errors, warns = [], []
    inbound = defaultdict(set)
    for slug, pg in pages.items():
        if pg["meta"] is None:
            errors.append(f"{slug}: no frontmatter")
            continue
        miss = [k for k in REQUIRED if not pg["meta"].get(k)]
        if miss:
            errors.append(f"{slug}: frontmatter missing {', '.join(miss)}")
        if slug not in reg and not slug.startswith("exp-"):
            errors.append(f"{slug}: not in the CLAUDE.md registry")
        if pg["meta"].get("type") == "experiment":
            miss = [k for k in EXP_REQUIRED if pg["meta"].get(k) in (None, "")]
            if miss:
                errors.append(f"{slug}: experiment frontmatter missing {', '.join(miss)}")
            if pg["meta"].get("verdict") not in VERDICTS:
                errors.append(f"{slug}: verdict must be one of {', '.join(VERDICTS)}")
        for target, _ in LINK.findall(pg["body"]):
            if target not in pages:
                errors.append(f"{slug}: broken link to {target}.md")
            elif target != slug:
                inbound[target].add(slug)
        if "## Related" not in pg["body"] and pg["meta"].get("type") not in ("glossary",):
            warns.append(f"{slug}: no Related section")
    for slug in reg:
        if slug not in pages:
            warns.append(f"registry slug without a page: {slug}")
    for slug in pages:
        if slug != "overview" and not inbound[slug]:
            warns.append(f"orphan (no inbound links): {slug}")
    return errors, warns, inbound


def fmt(v, signed=True):
    if v is None or v == "":
        return "—"
    if isinstance(v, (int, float)):
        return f"{v:+.3f}" if signed and isinstance(v, float) else str(v)
    return str(v)


def exp_key(slug, pages):
    return str(pages[slug]["meta"].get("id", slug))


def write_rulebook(pages):
    """wiki/rulebook.md from the experiment pages' frontmatter: rules by verdict, then the trial ledger"""
    exps = sorted([s for s, p in pages.items() if p["meta"] and p["meta"].get("type") == "experiment"], key=lambda s: exp_key(s, pages))
    by = defaultdict(list)
    for s in exps:
        by[pages[s]["meta"].get("verdict", "pending")].append(s)
    counts = ", ".join(f"{len(by[v])} {v}" for v in VERDICTS if by[v])
    out = ["---", "title: Rulebook", "type: synthesis",
           "summary: Every rule tested on the alpha-index bot, sorted into works, promising, inconclusive and fails, with the numbers and the trial ledger.",
           'chapter: ""', 'pages: "n/a"', "tags: [rulebook, experiments, evidence]", "codability: n/a",
           f'evidence: "{len(exps)} experiments: {counts}"', "sources: [exp, fg]", "updated: generated", "---", "",
           "# Rulebook", "",
           "**What worked and what did not when price-action knowledge was tested on the bot. Generated by `tools/build.py` from the",
           "experiment pages: to change a row, change its experiment with `tools/edge.py`, never this file.**", "",
           f"{len(exps)} experiments: {counts}. Net R is per trade after costs; halves = net R in the first and second half of",
           "the test period; trials = what the experiment adds to its family's DSR count.", ""]
    for v in VERDICTS:
        if not by[v]:
            continue
        out += [f"## {VERDICT_LABEL[v]}", "", "| Exp | Rule | Stage | Family | n | Net R | Halves | Trials | Finding |", "|---|---|---|---|---|---|---|---|---|"]
        for s in by[v]:
            m = pages[s]["meta"]
            mt = m.get("metrics") or {}
            halves = f"{fmt(mt.get('first_half'))} / {fmt(mt.get('second_half'))}" if mt.get("first_half") is not None else "—"
            rule = str(m.get("rule", "")).replace("|", "/")
            out.append(f"| [{m['id']}]({s}.md) | {rule} | {m.get('stage', '')} | {m.get('family', '')} | {fmt(mt.get('n'), False)} | "
                       f"{fmt(mt.get('net_r'))} | {halves} | {m.get('trials', '')} | {str(m.get('summary', '')).replace('|', '/')} |")
        out.append("")
    ledger = defaultdict(lambda: [0, 0])
    for s in exps:
        m = pages[s]["meta"]
        line = str(m.get("family", "none")).split("@")[0] if m.get("family") not in (None, "none") else "research checks (no family)"
        ledger[line][0] += 1
        ledger[line][1] += int(m.get("trials") or 0)
    out += ["## Trial ledger", "", "Every experiment counts, including the ones that failed. Use the family line's total as N in the",
            "deflated Sharpe, not the family's own `designTrials` alone.", "", "| Family line | Experiments | Trials (DSR N) |", "|---|---|---|"]
    for line, (n, t) in sorted(ledger.items()):
        out.append(f"| {line} | {n} | {t} |")
    out += ["", "## Related", "", "- [Signal builder guide](signal-builder-guide.md): where the next idea should come from.",
            "- [Crypto backtest evidence](crypto-backtest-evidence.md): the family-gate numbers behind the first experiments.",
            "- [Codability map](codability-map.md): which parts of the method can be a rule at all.", ""]
    (WIKI / "rulebook.md").write_text("\n".join(out))


def write_index(pages):
    groups = defaultdict(list)
    for slug, pg in pages.items():
        groups[pg["meta"].get("type", "concept")].append(slug)
    out = [
        "# Price action wiki: index",
        "",
        "Catalog of every page, grouped by type. Generated by `tools/build.py` from each page's frontmatter; edit the",
        "pages, not this file. New here? Read [overview](wiki/overview.md), then",
        "[signal-builder-guide](wiki/signal-builder-guide.md) and [crypto-backtest-evidence](wiki/crypto-backtest-evidence.md).",
        "",
        f"{len(pages)} pages. Columns: codability = how far a rule can reproduce it; evidence = what our crypto tests showed.",
        "",
    ]
    for t in TYPE_ORDER:
        slugs = groups.get(t, [])
        if not slugs:
            continue
        if t == "synthesis":
            slugs = sorted(slugs, key=lambda s: (START_ORDER.index(s) if s in START_ORDER else 99, s))
        if t == "experiment":
            slugs = sorted(slugs, key=lambda s: exp_key(s, pages))
        out += [f"## {TYPE_LABEL[t]}", "", "| Page | Summary | Book pages | Codability | Evidence |", "|---|---|---|---|---|"]
        for s in slugs:
            m = pages[s]["meta"]
            ev = str(m.get("evidence", "")).replace("|", "/")
            out.append(f"| [{m['title']}](wiki/{s}.md) | {m['summary']} | {m.get('pages', '')} | {m.get('codability', '')} | {ev} |")
        out.append("")
    (ROOT / "index.md").write_text("\n".join(out))


CSS = """
/* VOICE: a calm reference book for engineers; facts first, no decoration.
   IDEA: a field manual: chapters in the margin, each page a rule card with its evidence.
   PICTURE: the evidence strip (yellow slab) under each title, the one thing to read first.
   COLOUR and TYPE: white and ink, warm yellow only behind evidence; Manrope throughout.
   LAYOUT: sticky chapter rail left, reading column under 72ch, tables scroll on phones. */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#101418);--fg:light-dark(#101418,#e8eaed);--mut:light-dark(#5b636c,#9aa3ad);
--line:light-dark(#e3e6ea,#2a3038);--card:light-dark(#f6f7f9,#161b21);--acc:light-dark(#1d4f91,#8fb8ef);--acc2:light-dark(#eaf1fb,#1b2633);
--code:light-dark(#f2f3f5,#1a2027);--hi:light-dark(#ffd84a,#5c4a00)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--fg);font:16.5px/1.6 Manrope,-apple-system,"Segoe UI",sans-serif;overflow-x:clip}
a{color:var(--acc);text-decoration:none}a:hover{text-decoration:underline}a:focus-visible,#q:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.wrap{display:grid;grid-template-columns:280px minmax(0,1fr);min-height:100vh}
nav{border-right:1px solid var(--line);padding:20px 16px;position:sticky;top:0;height:100vh;overflow:auto;font-size:14px;background:var(--card)}
nav h1{font-size:17px;margin:0 0 4px;font-weight:700}nav .sub{color:var(--mut);font-size:13px;margin-bottom:12px}
nav h2{font-size:13px;color:var(--mut);margin:18px 0 4px;font-weight:600}
nav ul{list-style:none;padding:0;margin:0}nav li a{display:block;padding:3px 8px;border-radius:6px;color:var(--fg)}
nav li a.on{background:var(--acc2);color:var(--acc);font-weight:700}
#q{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);font:16px Manrope,sans-serif}
#hits{margin:6px 0 0;padding:0;list-style:none}#hits li{padding:6px 4px;border-bottom:1px solid var(--line)}#hits small{display:block;color:var(--mut);font-size:13px}
main{padding:32px clamp(18px,4vw,52px) 80px;max-width:980px}
main h1{font-size:clamp(30px,4vw,44px);line-height:1.08;margin:4px 0 12px;text-wrap:balance;font-weight:700}
main h2{font-size:22px;margin:36px 0 8px;padding-top:10px;border-top:1px solid var(--line)}main h3{font-size:17px;margin:22px 0 6px}
main p,main li{max-width:72ch}
.meta{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px;font-size:13px}
.badge{border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--mut);white-space:nowrap}
.badge b{color:var(--fg);font-weight:700}.v-works b{color:light-dark(#1e7a46,#7fd3a1)}.v-promising b{color:light-dark(#1d4f91,#8fb8ef)}.v-inconclusive b{color:light-dark(#9a5b00,#f0b45c)}.v-fails b{color:light-dark(#a8322f,#f08b87)}.badge.codable b{color:light-dark(#1e7a46,#7fd3a1)}.badge.proxy b{color:light-dark(#9a5b00,#f0b45c)}.badge.judgement b{color:light-dark(#a8322f,#f08b87)}
.evidence{background:var(--hi);color:light-dark(#101418,#fff4c2);padding:10px 14px;border-radius:6px;font-size:15px;margin-bottom:20px}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:14px;display:block;overflow-x:auto}
th,td{border:1px solid var(--line);padding:6px 9px;text-align:left;vertical-align:top}th{background:var(--code)}
code{background:var(--code);padding:1px 5px;border-radius:4px;font-size:.88em;overflow-wrap:anywhere}
pre{background:var(--code);padding:12px 14px;border-radius:8px;overflow-x:auto;font-size:13.5px;line-height:1.45}pre code{padding:0;background:none;overflow-wrap:normal}
blockquote{margin:12px 0;padding:4px 14px;border-left:3px solid var(--line);color:var(--mut)}
.back{margin-top:40px;padding-top:12px;border-top:1px solid var(--line);font-size:14px;color:var(--mut)}
.foot{margin-top:30px;font-size:13px;color:var(--mut)}
@media(max-width:820px){.wrap{display:block}nav{position:static;height:auto;border-right:0;border-bottom:1px solid var(--line)}nav ul:not(#hits){columns:2;column-gap:12px}}
@media(max-width:520px){nav ul:not(#hits){columns:1}}
"""

JS = """
const box=document.getElementById('q'),hits=document.getElementById('hits');
box.addEventListener('input',()=>{const q=box.value.trim().toLowerCase();hits.innerHTML='';if(q.length<2)return;
const ws=q.split(/\\s+/);const r=SEARCH.map(p=>{const t=(p.title+' '+p.summary+' '+p.tags+' '+p.text).toLowerCase();
let s=0;for(const w of ws){if(!t.includes(w))return null;s+=(p.title.toLowerCase().includes(w)?5:0)+(p.summary.toLowerCase().includes(w)?2:0)+1}return [s,p]})
.filter(Boolean).sort((a,b)=>b[0]-a[0]).slice(0,12);
for(const [,p] of r){const li=document.createElement('li');li.innerHTML='<a href="'+p.href+'">'+p.title+'</a><small>'+p.summary+'</small>';hits.appendChild(li)}
if(!r.length)hits.innerHTML='<li><small>No match</small></li>'});
"""


def nav_html(pages, current, prefix):
    groups = defaultdict(list)
    for slug, pg in pages.items():
        groups[pg["meta"].get("type", "concept")].append(slug)
    out = [f'<h1><a href="{prefix}index.html">Price action wiki</a></h1>',
           '<div class="sub">From Beggs, <i>The YTC Price Action Trader</i>, and our crypto backtests</div>',
           '<input id="q" placeholder="Search pages…" autocomplete="off"><ul id="hits"></ul>']
    for t in TYPE_ORDER:
        slugs = groups.get(t, [])
        if not slugs:
            continue
        if t == "synthesis":
            slugs = sorted(slugs, key=lambda s: (START_ORDER.index(s) if s in START_ORDER else 99, s))
        elif t == "experiment":
            slugs = sorted(slugs, key=lambda s: exp_key(s, pages))
        else:
            slugs = sorted(slugs, key=lambda s: pages[s]["meta"]["title"].lower())
        out.append(f"<h2>{TYPE_LABEL[t]}</h2><ul>")
        for s in slugs:
            on = ' class="on"' if s == current else ""
            out.append(f'<li><a{on} href="{prefix}{s}.html">{html.escape(pages[s]["meta"]["title"])}</a></li>')
        out.append("</ul>")
    out.append(f'<h2>Wiki</h2><ul><li><a href="{prefix}index.html">Index</a></li><li><a href="{prefix}log.html">Log</a></li></ul>')
    return "\n".join(out)


LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+\.)\s")


def loosen_lists(text):
    """GitHub renders a list right under a paragraph line; python-markdown needs a blank line first. Add it."""
    out, fence = [], False
    for line in text.split("\n"):
        if line.lstrip().startswith("```"):
            fence = not fence
        indent = len(line) - len(line.lstrip(" "))
        if not fence and 1 <= indent <= 3 and LIST_ITEM.match(line):
            line = "    " + line.lstrip(" ")  # nested item: python-markdown wants 4 spaces
        prev = out[-1] if out else ""
        if (not fence and LIST_ITEM.match(line) and prev.strip() and not LIST_ITEM.match(prev)
                and not prev.startswith((" ", "\t", "|", "#"))):
            out.append("")
        out.append(line)
    return "\n".join(out)


def md_to_html(text, inside_wiki=True):
    text = loosen_lists(text)
    text = LINK.sub(lambda m: f"]({m.group(1)}.html{m.group(2) or ''})", text)
    text = re.sub(r"\]\(wiki/([a-z0-9-]+)\.md\)", r"](\1.html)", text)
    return markdown.markdown(text, extensions=["tables", "fenced_code", "sane_lists", "toc", "attr_list"])


def page(title, nav, content, search_js):
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} · Price action wiki</title>
<meta name="claude:search" content="A study wiki on price action trading built from Lance Beggs's The YTC Price Action Trader and crypto perp backtests. Readers browse linked pages on support and resistance, trends, the five setups, entries, stops, targets and trade management, each with a rule sketch for coding trading signals and the measured evidence. It looks like a documentation site with a chapter sidebar and search.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700&display=swap"><style>{CSS}</style></head><body><div class="wrap"><nav>{nav}</nav><main>{content}
<div class="foot">Source: Lance Beggs, <i>The YTC Price Action Trader</i> (2010), paraphrased with PDF page references, and the
alpha-index family-gate evaluation (Dec 2026). Study notes, not trading advice.</div></main></div>
<script src="search.js"></script><script>{JS}</script></body></html>"""


def build(pages, inbound):
    SITE.mkdir(exist_ok=True)
    search = []
    for slug, pg in pages.items():
        m = pg["meta"]
        plain = re.sub(r"[#*`|>\[\]()_-]+", " ", pg["body"])
        search.append({"href": f"{slug}.html", "title": m["title"], "summary": m.get("summary", ""),
                       "tags": " ".join(map(str, m.get("tags", []))), "text": re.sub(r"\s+", " ", plain)[:6000]})
    (SITE / "search.js").write_text("const SEARCH=" + json.dumps(search) + ";")
    for slug, pg in pages.items():
        m = pg["meta"]
        cod = m.get("codability", "")
        badges = [f'<span class="badge">{html.escape(TYPE_LABEL.get(m["type"], m["type"]).split(":")[0])}</span>']
        if m.get("chapter"):
            badges.append(f'<span class="badge">Chapter <b>{html.escape(str(m["chapter"]))}</b></span>')
        if m.get("pages") and str(m["pages"]) != "n/a":
            badges.append(f'<span class="badge">Book <b>{html.escape(str(m["pages"]))}</b></span>')
        if m.get("type") == "experiment":
            badges.append(f'<span class="badge v-{html.escape(str(m.get("verdict")))}">Verdict <b>{html.escape(VERDICT_LABEL.get(m.get("verdict"), str(m.get("verdict"))))}</b></span>')
            badges.append(f'<span class="badge">Stage <b>{html.escape(str(m.get("stage")))}</b></span>')
            badges.append(f'<span class="badge">Family <b>{html.escape(str(m.get("family")))}</b></span>')
            badges.append(f'<span class="badge">Trials <b>{html.escape(str(m.get("trials")))}</b></span>')
        if cod and cod != "n/a":
            badges.append(f'<span class="badge {cod}">Codability <b>{html.escape(cod)}</b></span>')
        for t in m.get("tags", []):
            badges.append(f'<span class="badge">#{html.escape(str(t))}</span>')
        body = md_to_html(pg["body"])
        h1 = re.search(r"<h1[^>]*>.*?</h1>", body, re.S)
        head = h1.group(0) if h1 else f"<h1>{html.escape(m['title'])}</h1>"
        rest = body[h1.end():] if h1 else body
        ev = m.get("evidence", "")
        evidence = f'<div class="evidence"><b>Crypto evidence:</b> {html.escape(str(ev))}</div>' if ev and ev != "n/a" else ""
        back = sorted(inbound.get(slug, []), key=lambda s: pages[s]["meta"]["title"].lower())
        back_html = ('<div class="back">Linked from: ' + ", ".join(f'<a href="{s}.html">{html.escape(pages[s]["meta"]["title"])}</a>' for s in back) + "</div>") if back else ""
        content = f'{head}<div class="meta">{"".join(badges)}</div>{evidence}{rest}{back_html}'
        (SITE / f"{slug}.html").write_text(page(m["title"], nav_html(pages, slug, ""), content, True))
    idx = (ROOT / "index.md").read_text()
    (SITE / "index.html").write_text(page("Index", nav_html(pages, None, ""), md_to_html(idx), True))
    log = (ROOT / "log.md").read_text() if (ROOT / "log.md").exists() else "# Log\n"
    (SITE / "log.html").write_text(page("Log", nav_html(pages, None, ""), md_to_html(log), True))
    return len(pages) + 2


def main():
    write_rulebook(load_pages())  # derived from the experiment pages; written in --check mode too
    pages = load_pages()
    reg = registry()
    errors, warns, inbound = check(pages, reg)
    for w in warns:
        print("warn ", w)
    for e in errors:
        print("ERROR", e)
    if "--check" in sys.argv:
        print(f"{len(pages)} pages, {len(errors)} errors, {len(warns)} warnings")
        sys.exit(1 if errors else 0)
    if errors:
        sys.exit("fix the errors first")
    write_index(pages)
    n = build(pages, inbound)
    print(f"{len(pages)} pages, {len(warns)} warnings; wrote index.md and {n} HTML files to {SITE}")


if __name__ == "__main__":
    main()
