r"""R9 test: Value Range + Relative Control Speed writing, page (scene) delete.

Run:  py -3 -I -X utf8 test_r9.py [project.lpproj]
Works on temporary copies; the source is never written. Source default: TEMPLATES\Lp8x5_Test_R8.lpproj (needs the
01-Clips profile with r:b030#0008 and hidden old pages). The probe file Lp8x5_Test_R8_edit.lpproj, if present, is
the real Loopy-written reference for the two keys.
"""
import hashlib
import plistlib
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

T = HERE.parent.parent / "TEMPLATES"
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else T / "Lp8x5_Test_R8.lpproj"
PROBE = T / "Lp8x5_Test_R8_edit.lpproj"
# 25_fixes: this suite needs private sample files (not in the repo, not in tests\samples): skip cleanly without them
_missing = [f.name for f in (SOURCE,) if not f.exists()]
if _missing:
    print("skipped: samples not in repo (" + ", ".join(_missing) + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-76s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


tmp = Path(tempfile.mkdtemp(prefix="te_r9_"))
source_sha = sha(SOURCE)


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


def binding(work, key, trig):
    p = lp_core.read_project(work)
    return [b for b in plistlib.loads(p.hw[key])["Bindings"] if b["Trigger"] == trig]


try:
    print("A) Value Range + Relative Control Speed (keys read from Samuel's probe)")
    w = fresh("a.lpproj")
    p0 = lp_core.read_project(w)
    key = next(k for k in sorted(p0.hw) if k[0] == "01-Clips" and "APC" in k[1])
    base = {"set": True, "prof": key[0], "dev": key[1], "trig": "r:b030#0008"}
    r = push(w, {"hw": [dict(base, actions=[{"keep": 0, "range": [0.244, 0.75], "speed": 2.25}])]})
    ck("range + speed written", r.get("ok"), r.get("error", ""))
    got = binding(w, key, "r:b030#0008")
    ck("one binding, one action", len(got) == 1 and len(got[0]["Actions"]) == 1)
    a = got[0]["Actions"][0]
    ck("Value Range = [0.244, 0.75]", a.get("Value Range") == [0.244, 0.75])
    ck("Relative Control Speed = 2.25", a["Parameters"].get("Relative Control Speed") == 2.25)
    ck("Widget Action / Subject kept", a["Parameters"].get("Widget Action") == "Value" and a["Subject"] == "#10816")
    if PROBE.exists():
        pp = lp_core.read_project(PROBE)
        pk = next(k for k in pp.hw if k[0] == "01-Clips" and "APC" in k[1])
        want = [b for b in plistlib.loads(pp.hw[pk])["Bindings"] if b["Trigger"] == "r:b030#0008"]
        ck("identical to the binding Loopy wrote in the probe", want == got)
    r = push(w, {"hw": [dict(base, actions=[{"keep": 0, "range": None, "speed": None}])]})
    got = binding(w, key, "r:b030#0008")[0]["Actions"][0]
    ck("reset removes both keys again", r.get("ok") and "Value Range" not in got and "Relative Control Speed" not in got["Parameters"], r.get("error", ""))
    for label, spec, trig in [
            ("min >= max", {"keep": 0, "range": [0.8, 0.2]}, "r:b030#0008"),
            ("range outside 0..1", {"keep": 0, "range": [0, 2]}, "r:b030#0008"),
            ("speed 0", {"keep": 0, "speed": 0}, "r:b030#0008"),
            ("speed text", {"keep": 0, "speed": "fast"}, "r:b030#0008")]:
        w2 = fresh("b.lpproj")
        before = sha(w2)
        r = push(w2, {"hw": [dict(base, trig=trig, actions=[spec])]})
        ck("refused: " + label + ", file unchanged", not r.get("ok") and sha(w2) == before, r.get("error", "")[:50])
    # speed on a knob that is not relative, range on a button action
    w2 = fresh("c.lpproj")
    p2 = lp_core.read_project(w2)
    absk = next((b["Trigger"] for b in plistlib.loads(p2.hw[key])["Bindings"]
                 if b["Trigger"].startswith("b0") and "#" not in b["Trigger"] and len(b["Trigger"]) == 6), None)
    if absk:
        before = sha(w2)
        r = push(w2, {"hw": [dict(base, trig=absk, actions=[{"keep": 0, "speed": 1.5}])]})
        ck("refused: speed on an absolute knob (%s)" % absk, not r.get("ok") and sha(w2) == before, r.get("error", "")[:50])
    pad = next(b["Trigger"] for b in plistlib.loads(p2.hw[key])["Bindings"] if b["Trigger"].startswith("90") and b["Trigger"].endswith("7f"))
    before = sha(w2)
    r = push(w2, {"hw": [dict(base, trig=pad, actions=[{"keep": 0, "range": [0.1, 0.9]}])]})
    ck("refused: range on a pad button action", not r.get("ok") and sha(w2) == before, r.get("error", "")[:50])

    print("B) Delete pages (scenes)")
    p1 = lp_core.read_project(SOURCE)
    O = p1.objs
    proj = next(d for t, d in O.values() if t == "Project")
    visible = lp_core.refs(proj["scenes"])
    hidden = [i for i, (t, _) in O.items() if t == "Scene" and i not in visible]
    ck("the file holds 7 hidden old pages (not in Project.scenes)", len(hidden) == 7, str(hidden))
    empty_hidden = [i for i in hidden if not lp_core.refs(O[i][1].get("tracks"))]
    with_clips = [i for i in hidden if lp_core.refs(O[i][1].get("tracks"))]
    ck("one hidden page has no clips (#%s)" % empty_hidden, len(empty_hidden) == 1)
    w = fresh("d.lpproj")
    sid = empty_hidden[0]
    wids = lp_core.refs(O[sid][1]["widgets"])
    r = push(w, {"deletedScenes": [sid]})
    ck("hidden page %d deleted" % sid, r.get("ok"), r.get("error", ""))
    p2 = lp_core.read_project(w)
    ck("  page row gone", sid not in p2.objs)
    ck("  its %d widgets gone" % len(wids), all(x not in p2.objs for x in wids))
    ck("  other pages and Project.scenes unchanged",
       lp_core.refs(next(d for t, d in p2.objs.values() if t == "Project")["scenes"]) == visible
       and all(i in p2.objs for i in visible + [h for h in hidden if h != sid]))
    ck("  object count dropped by 1 + widgets (+ labels)", len(O) - len(p2.objs) >= 1 + len(wids))
    # a visible, clip-less page: the settings page
    w = fresh("e.lpproj")
    vis_empty = [i for i in visible if not lp_core.refs(O[i][1].get("tracks"))]
    sid = vis_empty[0]
    cur = lp_core.ref(proj.get("currentScene"))
    r = push(w, {"deletedScenes": [sid]})
    ck("visible page %d deleted" % sid, r.get("ok"), r.get("error", ""))
    p3 = lp_core.read_project(w)
    pj = next(d for t, d in p3.objs.values() if t == "Project")
    ck("  removed from Project.scenes", sid not in lp_core.refs(pj["scenes"]) and len(lp_core.refs(pj["scenes"])) == len(visible) - 1)
    ck("  current page still exists", lp_core.ref(pj["currentScene"]) in p3.objs)
    for label, payload in [("page with clips", {"deletedScenes": [with_clips[0]]}),
                           ("a widget id", {"deletedScenes": [lp_core.refs(O[visible[0]][1]["widgets"])[0]]}),
                           ("page listed twice", {"deletedScenes": [sid, sid]}),
                           ("not a number", {"deletedScenes": ["abc"]}),
                           ("every page", {"deletedScenes": visible})]:
        w2 = fresh("f.lpproj")
        before = sha(w2)
        r = push(w2, payload)
        ck("refused: " + label + ", file unchanged", not r.get("ok") and sha(w2) == before, r.get("error", "")[:50])
finally:
    ck("source file unchanged", sha(SOURCE) == source_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
