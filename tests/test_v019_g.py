r"""v0.19 build G: TE-96 Problems tab counts (as rebuilt by TE-118), TE-97 Changes list clicks, TE-98 names for action Type codes.
Run: py -3 -I -X utf8 test_v019_g.py [project with one-shot clips and instruments]
Page side: v019_g_harness.js (node, real page, stub DOM). Second project (default TEMPLATES\Base\Editor_Base.lpproj, the argument, or env TE_BASE_PROJECT);
without it that part is skipped and says so. Temp copies only."""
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

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BASE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj")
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


tmp = Path(tempfile.mkdtemp(prefix="te_v019g_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(pagef, mode):
    run = subprocess.run([node, str(HERE / "v019_g_harness.js"), str(pagef), str(HERE), mode], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(mode + ": " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck(mode + ": page harness finished and ran a real number of checks", run.returncode == 0 and n >= 24, (run.stderr or run.stdout)[-800:])


try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "demo.lpproj"
    shutil.copy2(SOURCE, proj)
    print("page side (node), demo project")
    harness(page_of(proj, "page_demo"), "demo")
    if BASE.exists():
        print("page side (node), Editor_Base")
        b = tmp / "base.lpproj"
        shutil.copy2(BASE, b)
        harness(page_of(b, "page_base"), "base")
    else:
        print("skipped: the Editor_Base project is not here (" + BASE.name + ")")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
