r"""v0.20 build 2, Find & replace: fitting targets and parameters (no "Any" as a new target), result headers, colour squares, the filters
Target strip / Profile / Gesture. Run: py -3 -I -X utf8 test_v020_2_find.py [project]. Page side: v020_2_find_harness.js (node, real page, stub DOM).
The project is Editor_Base (the argument, env TE_BASE_PROJECT, or TEMPLATES/Base next to the app); the harness builds its own actions and bindings."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402

cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_BASE_PROJECT"), HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj"]
BASE = next((Path(c) for c in cands if c and Path(c).exists()), None)
if BASE is None:
    print("skipped: Editor_Base not found (set TE_BASE_PROJECT)")
    sys.exit(0)

tmp = Path(tempfile.mkdtemp(prefix="te_v0202_"))
real_recent = es.RECENT_FILE
code = 1
try:
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "base.lpproj"
    shutil.copy2(BASE, proj)
    es.STATE["path"] = proj
    page = tmp / "page.html"
    page.write_bytes(es.render_page())
    run = subprocess.run([shutil.which("node"), str(HERE / "v020_2_find_harness.js"), str(page), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    lines = [x for x in run.stdout.splitlines() if x.startswith(("PASS ", "FAIL "))]
    print("\n".join(lines))
    bad = sum(x.startswith("FAIL ") for x in lines)
    if run.returncode != 0 or len(lines) < 20:
        print("FAIL the page harness ran to its end: " + (run.stderr or run.stdout)[-800:])
        bad += 1
    print("\n%d checks, %d failed" % (len(lines), bad))
    code = 1 if bad else 0
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(code)
