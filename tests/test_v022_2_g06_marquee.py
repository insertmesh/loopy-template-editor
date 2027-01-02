r"""v0.22.002 (TE-186): one marquee for the widget page, Mixer, Plugins view and Controllers. Page side: v022_2_g06_marquee_harness.js
(node, real page, stub DOM); the widget page is covered by test_v021_4.py, the Controllers pads by test_ctrl_v2.py.
Run: py -3 -I -X utf8 test_v022_2_g06_marquee.py [project.lpproj]"""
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
import ctrl_view  # noqa: E402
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


js = (LIB / "ctrl_v2.js").read_bytes()
ck("ctrl_v2.js keeps its CRLF line endings", js.count(b"\r\n") == js.count(b"\n"))
ck("Controllers: no marquee of its own left", b'k:"marq"' not in js and b'k==="marq"' not in js and b"ctrlMarquee(" in js)
ck("Controllers frame carries the shared marquee", "function teMarquee(" in ctrl_view.v2_page())

tmp = Path(tempfile.mkdtemp(prefix="te_g06_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    src = Path(BIG) if BIG and Path(BIG).exists() else SOURCE
    proj = tmp / "g06.lpproj"
    shutil.copy2(src, proj)
    es.STATE["path"] = proj
    page = tmp / "g06.html"
    page.write_bytes(es.render_page())
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g06_marquee_harness.js"), str(page), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=560)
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
