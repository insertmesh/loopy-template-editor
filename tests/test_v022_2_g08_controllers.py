r"""v0.22.002 g08, Controllers view: no developer notes, "Double Tap" / "Long Press" everywhere shown, "Duplicate…", "Export mappings (CSV)…";
a mapping to one button-grid cell or one clip-slicer slice is saved and read back; the shown words change nothing that is written
(the same edits give a byte-identical project file with the untouched program, when a copy of it lies in ..\..\base).
Run: py -3 -I -X utf8 test_v022_2_g08_controllers.py [project.lpproj]   (default: samples\TE_Demo.lpproj; cell and slice need a project with a grid / slicer)"""
import hashlib
import json
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
LIB = APP / "editor" / "lib"
BASE = next((c for c in (APP.parent / "base", APP.parent.parent / "base") if (c / "editor" / "lib" / "lp_push05.py").is_file()), None)
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
fails = []


def ck(label, cond, extra=""):
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:600]))
    if not cond:
        fails.append(label)


def page(double, long_):
    r = subprocess.run(["node", str(HERE / "v022_2_g08_harness.js"), str(LIB), double, long_], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise SystemExit(r.stderr[-1500:])
    return json.loads(r.stdout)


# ---- the page
g = page("Double Tap", "Long Press")
ck("one grid cell -> widget action Press#2", g["cell"]["spec"] == {"make": "trigger", "subj": "#101", "wa": "Press#2"} and not g["cell"]["why"], g["cell"])
ck("one slice -> widget action Press#7", g["slice"]["spec"] == {"make": "trigger", "subj": "#102", "wa": "Press#7"} and not g["slice"]["why"], g["slice"])
ck("Double Tap writes d: and 'Double-Tap'", g["double"]["trig"].startswith("d:") and g["double"]["gesture"] == "double-tap" and g["double"]["spec"]["wa"] == "Double-Tap", g["double"])
ck("Long Press writes h: and 'Long Press'", g["long"]["trig"].startswith("h:") and g["long"]["gesture"] == "hold" and g["long"]["spec"]["wa"] == "Long Press", g["long"])
ck("the widget's on-screen gesture reads 'Double Tap'", "Double Tap" in g["sideButton"] and "Double-Tap<" not in g["sideButton"], g["sideButton"][:300])
ck("no developer note, no parked, no old words in what is drawn", not any(w in g["text"] for w in ("not known yet", "probe", "parked", "Double press", "Long press")), g["text"][:300])

# ---- the texts in the sources
js = (LIB / "ctrl_v2.js").read_text(encoding="utf-8")
html = (LIB / "ctrl_v2.html").read_text(encoding="utf-8")
for w in ("How Loopy stores", "were not found in a real file", "parked", "Double press", "Long press", "copy of"):
    ck("gone from the Controllers view: " + w, w not in js.replace("d.copy", "") and w not in html)
ck("button 'Duplicate…' and 'Export mappings (CSV)…'", ">Duplicate…</button>" in html and ">Export mappings (CSV)…</button>" in html and "Copy…" not in html)
sys.path.insert(0, str(LIB))
import ctrl_csv  # noqa: E402
import decode_actions  # noqa: E402
ck("CSV words", ctrl_csv.GESTURE["double-tap"] == "Double Tap" and ctrl_csv.GESTURE["hold"] == "Long Press" and decode_actions.gesture_word("Double-Tap") == "Double Tap")

# ---- saved and read back; byte for byte like before
CODE = r"""
import json, sys, plistlib
sys.path.insert(0, sys.argv[1])
import lp_core, lp_push05
work, hw = sys.argv[2], json.loads(sys.argv[3])
p = lp_core.read_project(work)
r = lp_push05.push(work, dict(p.token), {"hw": hw}, log=lambda *_: None)
print(json.dumps({"ok": r.get("ok"), "skipped": r.get("skipped")}))
"""


def entries(path):
    with zipfile.ZipFile(path) as z:
        return {n: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.endswith(".controllerprofile")}


sys.path.insert(0, str(APP / "editor"))
import lp_core  # noqa: E402

p0 = lp_core.read_project(SOURCE)
key = next((k for k in sorted(p0.hw) if "APC" in k[1]), None)
widgets = {t: i for i, (t, _) in sorted(p0.objs.items(), reverse=True)}
if key is None or not zipfile.is_zipfile(SOURCE):
    print("skipped: saving needs a zipped project with an APC profile")
else:
    used = {b["Trigger"] for b in plistlib.loads(p0.hw[key])["Bindings"]}
    free = iter(n for n in range(100, 128) if not any("%02x" % n in t for t in used))
    wanted = []
    for typ, wa, pre in (("ButtonGridWidget", "Press#2", ""), ("ClipSlicerWidget", "Press#3", ""), ("ButtonWidget", "Double-Tap", "d:"), ("ButtonWidget", "Long Press", "h:")):
        if typ not in widgets:
            print("skipped: no " + typ + " in this project")
            continue
        trig = pre + "90%02x" % next(free) + ("" if pre else "7f")
        wanted.append((trig, widgets[typ], wa))
    hw = [{"set": True, "prof": key[0], "dev": key[1], "trig": t, "actions": [{"make": "trigger", "subj": "#%d" % i, "wa": wa}]} for t, i, wa in wanted]
    with tempfile.TemporaryDirectory() as td:
        out = {}
        for name, app in (("new", APP), ("base", BASE)):
            if app is None:
                print("skipped: no untouched copy to compare with")
                continue
            d = Path(td) / name
            d.mkdir()
            work = d / "w.lpproj"
            shutil.copy2(SOURCE, work)
            r = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", "-c", CODE, str(app / "editor" / "lib"), str(work), json.dumps(hw)], capture_output=True, text=True, encoding="utf-8")
            if r.returncode:
                raise SystemExit(r.stderr[-1500:])
            out[name] = (work, entries(work))
        work = out["new"][0]
        p1 = lp_core.read_project(work)
        got = {b["Trigger"]: b["Actions"][0] for b in plistlib.loads(p1.hw[key])["Bindings"]}
        for trig, oid, wa in wanted:
            a = got.get(trig, {})
            ck("saved and read back: %s -> #%d %s" % (trig, oid, wa), a.get("Subject") == "#%d" % oid and (a.get("Parameters") or {}).get("Widget Action") == wa, a)
        if "base" in out:
            ck("the same edits: every controller profile byte for byte as with the untouched program", out["new"][1] == out["base"][1])
            with zipfile.ZipFile(out["new"][0]) as a, zipfile.ZipFile(out["base"][0]) as b:
                diff = [n for n in a.namelist() if n.endswith((".controllerprofile", ".sqlite")) and a.read(n) != b.read(n)]
            ck("... and the project database", a.filename and not diff, diff)
print("FAILED: %d" % len(fails) if fails else "ok")
sys.exit(1 if fails else 0)
