r"""Build 3, step 1: View profiles / Active profile on the Controllers page.

Run:  py -3 -I -X utf8 test_view_profiles.py
No files are read or written (node, stubbed DOM, made-up controller and profiles).
Checks: several viewed profiles on one control (one badge, no overlapping labels), Remove / Move for a mapping in a viewed but not edited profile
(project and global), a global profile edited like a project profile, remembered ticks, the warning, and the page markup (no global bar any more).
"""
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
total = failed = 0


def ck(label, cond, extra=""):
    global total, failed
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        failed += 1


html = (LIB / "ctrl_v2.html").read_text(encoding="utf-8")
js = (LIB / "ctrl_v2.js").read_text(encoding="utf-8")
ck("page: the global bar, its overlay switch and the Global profiles link are gone", all(x not in html for x in ('id="globBar"', 'id="globOv"', 'id="globLink"')) and "globBar" not in js)
ck("page: View profiles dropdown and Active profile selector sit in the controller row", 'id="viewBtn"' in html and 'id="viewPanel"' in html and 'Active profile <select id="profSel"' in html)
ck("page: 'Open another file' has its own small form", 'id="openForm"' in html and 'id="ofPath"' in html)
node = shutil.which("node")
if node:
    run = subprocess.run([node, str(HERE / "view_profiles_harness.js"), str(LIB)], capture_output=True, text=True, encoding="utf-8")
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            n += 1
            ck("node: " + line[5:], line.startswith("PASS "), line if line.startswith("FAIL") else "")
    ck("node harness ran %d checks, exit code 0" % n, run.returncode == 0 and n >= 25, (run.stderr or "")[-300:])
else:
    ck("node is installed (needed for the stubbed-DOM checks)", False)
print("\n%d checks, %d failed" % (total, failed))
sys.exit(1 if failed else 0)
