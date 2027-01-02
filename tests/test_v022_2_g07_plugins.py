r"""v0.22.002 g07: removing an effect is called Remove from this strip, the Library hides the State column and the internal sample
code, Chains has a search box. Page side: v022_2_g07_harness.js (node, real page, stub DOM).
Run: py -3 -I -X utf8 test_v022_2_g07_plugins.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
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
import plugin_lib  # noqa: E402

BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
SOURCE = Path(BIG) if BIG and Path(BIG).exists() else HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


names = [e["name"] for e in plugin_lib.load()["entries"]] + [e["orig"] for e in plugin_lib.load()["entries"]]
ck("library names carry no internal code", "BYOD (second state)" in names and not [n for n in names if "saved state" in str(n) or "T04" in str(n)], names[:5])
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project (samples not in repo)")
else:
    tmp = Path(tempfile.mkdtemp(prefix="te_v022_2_g07_"))
    real_recent = es.RECENT_FILE
    try:
        r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
        ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
        es.RECENT_FILE = tmp / "recent.json"
        proj = tmp / "Test.lpproj"
        shutil.copy2(SOURCE, proj)
        es.STATE["path"] = proj
        page = tmp / "page.html"
        page.write_bytes(es.render_page())
        r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g07_harness.js"), str(page), str(HERE)], capture_output=True, text=True,
                           encoding="utf-8", timeout=560)
        n = 0
        for line in r.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck(line[5:], line.startswith("PASS "))
                n += 1
            elif line.startswith("     "):
                print(line)
        ck("the page harness ran to its end", r.returncode == 0 and n >= 15, (n, r.stderr[-1500:]))
    finally:
        es.RECENT_FILE = real_recent
        shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
