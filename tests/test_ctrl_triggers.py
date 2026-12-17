"""Point 11: the triggers written into projects stay byte for byte the same.
The page of the OLD version (old controller files, `layers` block) and of the NEW version (.tecontroller files, banks) each list the trigger of every control
in every state (layer x encoder set x banks; every bank state) for the four gestures; the two lists must be equal.
Run:  py -3 -I -X utf8 test_ctrl_triggers.py [<old app dir>]   (without an argument the old version is looked for in ../../base, else skipped)"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
OLD = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
if OLD is None:
    for cand in (APP.parent / "base", APP.parent.parent / "base"):
        if (cand / "editor" / "lib" / "ctrl_v2.js").is_file():
            OLD = cand
            break
if OLD is None or not (OLD / "controllers" / "apc_key25_mk2.json").is_file():
    print("skipped: no old version (with the old controller files) to compare with")
    sys.exit(0)
fails = 0


def ck(label, cond, extra=""):
    global fails
    if not cond:
        fails += 1
    print(("  ok    " if cond else "  FAIL  ") + label + ((" " + str(extra)) if extra and not cond else ""))


DEVICES = ["APC Key 25 mk2 Control", "nanoKONTROL2 SLIDER/KNOB", "MPD232 Port A", "Circuit Tracks", "Continuum"]


def dump(app, tmp):
    code = ("import sys,json\nsys.path.insert(0,%r)\nimport ctrl_view\nd=ctrl_view.fresh_data(%r)\n"
            "print(json.dumps(d))" % (str(app / "editor" / "lib"), DEVICES))
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", "-c", code], capture_output=True, text=True, cwd=str(app))
    if r.returncode:
        raise SystemExit(r.stderr)
    f = tmp / (app.name + ".json")
    f.write_text(r.stdout, encoding="utf-8")
    return f, json.loads(r.stdout)


def run(app, f, mode):
    r = subprocess.run(["node", str(HERE / "ctrl_triggers_harness.js"), str(app / "editor" / "lib"), str(f), mode], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr[-1500:])
    return json.loads(r.stdout)


with tempfile.TemporaryDirectory() as t:
    tmp = Path(t)
    fo, do = dump(OLD, tmp)
    fn, dn = dump(APP, tmp)
    a, b = run(OLD, fo, "old"), run(APP, fn, "new")
    ck("the old version lists triggers for every controller", a["n"] > 500, a["n"])
    ctrls = {l.split(" | ")[0] for l in a["lines"]}
    ck("... for 4 controllers with a photo (APC, nanoKONTROL2, MPD232 banks); Circuit Tracks / Slim21 have no shapes and no states", len(ctrls) >= 3, ctrls)
    only_old = sorted(set(a["lines"]) - set(b["lines"]))
    only_new = sorted(set(b["lines"]) - set(a["lines"]))
    ck("every trigger of the old version is written the same by the new one (%d compared)" % len(a["lines"]), not only_old, only_old[:5])
    ck("the new version writes no trigger the old one did not (%d compared)" % len(b["lines"]), not only_new, only_new[:5])
    ck("some encoder sets use a suffix: #0002 #0004 #0006 #0008 and Shift #0001 are among them",
       all(any(("#" + s) in l for l in b["lines"]) for s in ("0001", "0002", "0004", "0006", "0008")))
    per = {}
    for l in a["lines"]:
        p = l.split(" | ")
        per.setdefault(p[0], set()).add(p[1])
    print("  compared per controller (shapes): " + ", ".join("%s %d" % (k[:12], len(v)) for k, v in sorted(per.items())))
    print("  lines = control shapes x gestures x distinct triggers: old %d, new %d" % (a["n"], b["n"]))
print("FAILED" if fails else "ok")
sys.exit(1 if fails else 0)
