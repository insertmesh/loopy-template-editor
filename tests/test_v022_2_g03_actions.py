r"""v0.22: Copy / Remove all actions and the two Replace buttons in the Actions tab; right-click menu of a gesture (one and several widgets).
Node, real page, stub DOM; nothing is written to the project.
Run: py -3 -I -X utf8 test_v022_2_g03_actions.py [project.lpproj]   (default: samples\TE_Demo.lpproj)"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
sys.path.insert(0, str(EDITOR / "lib"))
sys.path.insert(0, str(EDITOR))
import editor_server as es  # noqa: E402

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(EDITOR / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project (samples not in repo)")
else:
    real_recent = es.RECENT_FILE
    with tempfile.TemporaryDirectory(prefix="te_g03_") as tmp:
        tmp = Path(tmp)
        try:
            es.RECENT_FILE = tmp / "recent.json"
            proj = tmp / "Test.lpproj"
            shutil.copy2(SOURCE, proj)
            es.STATE["path"] = proj
            page = tmp / "page.html"
            page.write_bytes(es.render_page())
            r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g03_harness.js"), str(page), str(HERE)], capture_output=True, text=True,
                               encoding="utf-8", timeout=300)
            n = 0
            for line in r.stdout.splitlines():
                if line.startswith(("PASS ", "FAIL ")):
                    ck(line[5:], line.startswith("PASS "))
                    n += 1
                elif line.startswith("     "):
                    print(line)
            ck("the page harness ran to its end", r.returncode == 0 and n >= 20, (n, r.stderr[-1500:]))
        finally:
            es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
