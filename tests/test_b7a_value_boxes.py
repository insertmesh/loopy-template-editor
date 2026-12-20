r"""Build 7 A test: the MIDI value boxes (CC / note, First value, Channel) on the controller page.
1 clash / old-value warnings are checked only when a value is finished (Enter, Tab, leaving), never while typing
2 a click on the little arrows is one step: the panel is not rebuilt under the pressed arrow, it is finished a moment after the last step
Run: py -3 -X utf8 test_b7a_value_boxes.py   (node harness, stubbed DOM, made-up controller)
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
run = subprocess.run([node, str(HERE / "ctrl_b7a_harness.js"), str(LIB)], capture_output=True, text=True, encoding="utf-8")
for line in run.stdout.splitlines():
    if line.startswith(("PASS ", "FAIL ")):
        ck(line[5:], line.startswith("PASS "))
ck("node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])
js = (LIB / "ctrl_v2.js").read_bytes()
ck("ctrl_v2.js keeps its CRLF line endings", js.count(b"\r\n") == js.count(b"\n"))
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
