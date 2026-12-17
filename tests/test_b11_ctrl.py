r"""Build 5 (b11) test, Part A: the Controllers page (node harness, stubbed DOM, made-up controller, nothing real).
1 no false 'used by 2 controls' for one control's flagged states   2 pressing a control never switches page / profile
3 a new Shift button loses its mappings in one undo step   4 secondaries are exclusive   5 reused button keeps its name
6 guiding text in Edit Shift/Bank Buttons   7 no own Apply buttons in the side panel
Run: py -3 -X utf8 test_b11_ctrl.py
"""
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-96s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


node = shutil.which("node")
if not node:
    print("skipped: node not found")
    sys.exit(0)
run = subprocess.run([node, str(HERE / "ctrl_b11_harness.js"), str(LIB)], capture_output=True, text=True, encoding="utf-8")
for line in run.stdout.splitlines():
    if line.startswith(("PASS ", "FAIL ")):
        ck(line[5:], line.startswith("PASS "))
ck("node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])
ck("node --check ctrl_v2.js", subprocess.run([node, "--check", str(LIB / "ctrl_v2.js")], capture_output=True).returncode == 0)
js = (LIB / "ctrl_v2.js").read_bytes()
ck("ctrl_v2.js keeps its CRLF line endings", js.count(b"\r\n") == js.count(b"\n"))
src = js.decode("utf-8")
ck("no jump to the target's page is left in selectClick", "switched page" not in src and "Target is on page" not in src)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
