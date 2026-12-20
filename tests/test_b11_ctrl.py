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
# build 6: a mapping moved to another trigger keeps its action (writer side, hw_set "from")
sys.path.insert(0, str(LIB))
import hw_set  # noqa: E402
_old = [{"Trigger": "90507f", "Actions": [{"Identifier": "Trigger Widget", "Subject": "#5", "Parameters": {"Widget Action": "Press", "x": 1}}]},
        {"Trigger": "90247f", "Actions": [{"Identifier": "Track Play/Stop", "Subject": "#6", "Parameters": {}}]}]
_src = lambda t: [a for b in _old if b["Trigger"] == t for a in b["Actions"]]
_got = hw_set.build_actions([{"keep": 0, "from": "90507f"}], [], {5: ("ButtonWidget", {}), 6: ("Track", {})}, set(), "90517f", _src)
ck("hw_set: a moved mapping keeps its action with all its settings", _got == [_old[0]["Actions"][0]], str(_got))
_sw = hw_set.build_actions([{"keep": 0, "from": "90247f"}], _src("90507f"), {5: ("ButtonWidget", {}), 6: ("Track", {})}, set(), "90507f", _src)
ck("hw_set: a swap reads the OTHER trigger's old action", _sw == [_old[1]["Actions"][0]], str(_sw))
try:
    hw_set.build_actions([{"keep": 3, "from": "90507f"}], [], {}, set(), "90517f", _src); _bad = False
except Exception:
    _bad = True
ck("hw_set: a moved mapping that does not exist is refused", _bad)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
