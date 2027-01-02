r"""v0.22: the added right-click entries do what the tab buttons do, and the action cards start collapsed. Page side: v022_2_harness.js
(node, real page, stub DOM). Runs on tests\samples\TE_Demo.lpproj and, when given (TE_BASE_PROJECT), on a bigger project.
Run: py -3 -I -X utf8 test_v022_2.py [project.lpproj]"""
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
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not shutil.which("node") or not (SOURCE.exists() or (BIG and Path(BIG).exists())):
    print("skipped: no node, or no project (samples not in repo)")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def run(source, label, tmp):
    print("page side (%s)" % label)
    proj = tmp / (label + ".lpproj")
    shutil.copy2(source, proj)
    es.STATE["path"] = proj
    page = tmp / (label + ".html")
    page.write_bytes(es.render_page())
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_harness.js"), str(page), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=560)
    n = 0
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck("[%s] %s" % (label, line[5:]), line.startswith("PASS "))
            n += 1
        elif line.startswith("SKIP "):
            print("  skipped: " + line[5:])
        elif line.startswith("     "):
            print(line)
    ck("[%s] the page harness ran to its end" % label, r.returncode == 0 and n >= 30, (n, r.stderr[-1500:]))


tmp = Path(tempfile.mkdtemp(prefix="te_v022_2_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    if SOURCE.exists():
        run(SOURCE, "demo", tmp)
    else:
        print("skipped: samples not in repo")
    if BIG and Path(BIG).exists():
        run(Path(BIG), "big", tmp)
    else:
        print("skipped: no larger project given: the same checks on it did not run")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
