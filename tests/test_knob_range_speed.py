r"""Range and speed of a controller knob (Value Range, Relative Control Speed): written, reset, and wrong values left out.
Run: py -3 -I -X utf8 test_knob_range_speed.py      Uses only tests\samples\TE_Demo.lpproj, on temporary copies."""
import plistlib
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
KNOB = "r:b030#0008"
# this binding was written by Loopy Pro 2.0.5 itself for the same knob (2026-12-06)
FROM_LOOPY = {"Actions": [{"Identifier": "Trigger Widget", "Parameters": {"Relative Control Speed": 2.25, "Widget Action": "Value"},
                           "Subject": "#10816", "Timing": "Sequential", "Value Range": [0.244, 0.75]}], "Trigger": KNOB}
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-70s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return lp_core.file_token(path)["sha256"]


tmp = Path(tempfile.mkdtemp(prefix="te_knob_"))
src_sha = sha(SOURCE)


def fresh(name):
    w = tmp / name
    shutil.copy2(SOURCE, w)
    return w


def push(work, payload):
    p = lp_core.read_project(work)
    try:
        return lp_push05.push(work, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def bindings(work):
    return plistlib.loads(lp_core.read_project(work).hw[key])["Bindings"]


def knob(work):
    return [b for b in bindings(work) if b["Trigger"] == KNOB]


try:
    hw = lp_core.read_project(SOURCE).hw
    key = next(k for k in sorted(hw) if k[0] == "01-Clips" and "APC" in k[1])
    base = {"set": True, "prof": key[0], "dev": key[1], "trig": KNOB}
    before = knob(SOURCE)

    print("Range and speed are written and reset")
    w = fresh("write.lpproj")
    r = push(w, {"hw": [dict(base, actions=[{"keep": 0, "range": [0.244, 0.75], "speed": 2.25}])]})
    ck("saved, nothing left out", r.get("ok") and not r.get("skipped"), str(r.get("error") or r.get("skipped") or ""))
    ck("identical to what Loopy writes", knob(w) == [FROM_LOOPY], str(knob(w)))
    ck("the other knobs and buttons are unchanged",
       [b for b in bindings(w) if b["Trigger"] != KNOB] == [b for b in bindings(SOURCE) if b["Trigger"] != KNOB])
    r = push(w, {"hw": [dict(base, actions=[{"keep": 0, "range": None, "speed": None}])]})
    ck("reset gives the original knob back", r.get("ok") and knob(w) == before, r.get("error", ""))

    print("Wrong values are left out and reported, the file stays as it was")
    pad = next(b["Trigger"] for b in bindings(SOURCE) if b["Trigger"].startswith("90") and b["Trigger"].endswith("7f"))
    nano = next(k for k in sorted(hw) if k[0] == "01-Clips" and "nanoKONTROL2" in k[1])
    absolute = next(b["Trigger"] for b in plistlib.loads(hw[nano])["Bindings"] if not b["Trigger"].startswith("r:"))
    cases = [("range min above max", KNOB, {"range": [0.8, 0.2]}, "range"), ("range outside 0 to 1", KNOB, {"range": [0, 2]}, "range"),
             ("speed 0", KNOB, {"speed": 0}, "speed"), ("speed as text", KNOB, {"speed": "fast"}, "speed"),
             ("range on a pad", pad, {"range": [0.1, 0.9]}, "range"),
             ("speed on a control that is not a relative knob", absolute, {"speed": 1.5}, "speed")]
    for label, trig, spec, word in cases:
        w = fresh("wrong.lpproj")
        r = push(w, {"hw": [dict(base, trig=trig, dev=nano[1] if trig == absolute else key[1], actions=[dict(spec, keep=0)])]})
        why = " ".join(x["why"] for x in r.get("skipped") or [])
        ck(label, len(r.get("skipped") or []) == 1 and word in why and sha(w) == src_sha, why[:70])
finally:
    ck("the sample itself is unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
