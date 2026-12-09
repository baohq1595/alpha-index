# Raw sources

Read only. The LLM reads these and never edits them. Book files are git-ignored: they are copyrighted, so each
person keeps their own copy here.

| Id | File(s) | What it is | Rebuild |
|---|---|---|---|
| `ytc` | `ytc.pdf`, `ytc-clean.txt` | Lance Beggs, *The YTC Price Action Trader* (2010), 624 PDF pages, six volumes in one PDF | See below |
| `fg` | not copied: `docs/evaluation/family-gate-2026-12/` in this repo | Our family-gate evaluation report, scripts and tables (7 Dec 2026) | Already in git |

## Rebuilding `ytc-clean.txt` from your own PDF

The wiki's page references are PDF page numbers. The text file has one `=== pN (Mc)` header per page, then that
page's text with the watermark and running-header lines removed.

```bash
pdftotext -layout ytc.pdf ytc.txt        # one form feed per page
python - <<'PY'
import re
pages = open("ytc.txt").read().split("\f")
junk = re.compile(r"ForexWinners|YourTradingCoach\.com|© Copyright 2010", re.I)
out = []
for i, p in enumerate(pages, 1):
    lines = [l.strip() for l in p.splitlines() if l.strip() and not junk.search(l)]
    body = "\n".join(lines)
    out.append(f"=== p{i} ({len(body)}c)\n{body}\n")
open("ytc-clean.txt", "w").write("\n".join(out))
PY
```

Print pages: `python ../tools/pages.py 225 233`.
