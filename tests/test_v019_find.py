r"""v0.19 build A: the new Find & replace popup (TE-85). Run: py -3 -I -X utf8 test_v019_find.py
Types (Targets / Colors), the four filters (page, Loopy Color, widget kind, name in 3 modes), greyed filters, hit rows by name,
Select ticked across pages, page-button counts, the side panel with widgets on several pages (colour, clip colour group, delete,
duplicate, revert, actions), Replace (drafts, one Undo step, hardware bindings). Page side: v019_find_harness.js (node, real page, stub DOM).
Temp copies of tests\samples\TE_Demo.lpproj only."""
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

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_v019f_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    node = shutil.which("node")
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "page_copy.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    pagef = tmp / "page.html"
    pagef.write_bytes(es.render_page())
    for js in ("find_replace_page.js",):
        rr = subprocess.run([node, "--check", str(LIB / js)], capture_output=True, text=True)
        ck("node --check " + js, rr.returncode == 0, rr.stderr[-200:])
    print("page side (node): popup, filters, Select ticked, side panel, Replace")
    run = subprocess.run([node, str(HERE / "v019_find_harness.js"), str(pagef), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck("page: " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and "harness crashed" not in run.stdout and n >= 60, (run.stderr or run.stdout)[-600:])
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
