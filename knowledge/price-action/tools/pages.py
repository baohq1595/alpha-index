"""Print PDF pages of a raw book text. Usage: python tools/pages.py <from> [<to>] [--src raw/ytc-clean.txt]

The text has one '=== pN (Mc)' header per PDF page (built by raw/README.md's extract step)."""
import re
import sys
from pathlib import Path

args = [a for a in sys.argv[1:] if not a.startswith("--")]
src = Path(__file__).resolve().parent.parent / "raw" / "ytc-clean.txt"
if "--src" in sys.argv:
    src = Path(sys.argv[sys.argv.index("--src") + 1])
lo = int(args[0])
hi = int(args[1]) if len(args) > 1 else lo
parts = re.split(r"^=== p(\d+) \(\d+c\)\n", src.read_text(), flags=re.M)
for n, body in zip(parts[1::2], parts[2::2]):
    if lo <= int(n) <= hi:
        print(f"=== p{n}\n{body.rstrip()}\n")
