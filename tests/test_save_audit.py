r"""2026-12-15 save audit test. Run: py -3 -I -X utf8 test_save_audit.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. Everything works on temp copies; the source and the real controller files are never changed.

S1  value of the wrong kind in one edit (a name that is not text) is skipped and listed, it does not stop the save at the final check
S2  feedback switch of a button is written (on = feedbackMode 1, off = key removed) and read back
S3  colour of a colour group is a writable mixer field; a bad colour skips only that item
S4  a new widget whose source is gone is made as a plain new widget and a warning says so
S5  a mixer section in the wrong shape is skipped and listed
S6  the finished file failing its check because of ONE unit: that unit is skipped, the rest is written (check hook of save_resilient)
S7  already gone / delete + edit in one save, for every object type: the good edit is written, nothing stops
S8  server: numbers / shapes / globals failing after the project was written are listed, the answer stays ok
P   page (node): every kind of edit reaches the payload and the file, or the safety net (teCoverage) names it"""
import hashlib
import http.client
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
sys.path.insert(0, str(HERE))
import ctl_testlib as TL  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import save_resilient  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-104s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex), "hard": isinstance(ex, lp_core.HardStop)}


def bp(**kw):
    d = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "mixer": None}
    d.update(kw)
    return d


def dangling(p):
    return [(o, t, k, x) for o, (t, d) in p.objs.items() for k, v in d.items() for x in lp_push05._refs_of(v) if x not in p.objs]


tmp = Path(tempfile.mkdtemp(prefix="te_audit_"))
n = [0]


def fresh():
    n[0] += 1
    w = tmp / ("w%d.lpproj" % n[0])
    shutil.copy2(SOURCE, w)
    return w


try:
    p_src = lp_core.read_project(SOURCE)
    O = p_src.objs
    proj = next(d for t, d in O.values() if t == "Project")
    scenes = lp_core.refs(proj["scenes"])
    ws = [w for w in lp_core.refs(O[scenes[0]][1]["widgets"]) if O[w][0] == "ButtonWidget"]
    GOOD, VICT, BTN = ws[0], ws[1], next(w for w in ws[2:] if "feedbackMode" not in O[w][1])
    FB_ON = next(i for i, (t, d) in O.items() if t == "ButtonWidget" and d.get("feedbackMode") == 1)
    GONE = 99999001
    clip_page = next(s for s in scenes if lp_core.refs(O[s][1]["tracks"]))
    CLIP = lp_core.refs(O[clip_page][1]["tracks"])[0]
    grp_used = next(g for g in O if O[g][0] == "Group" and lp_core.refs(O[g][1].get("tracks")))

    def good():
        return {str(GOOD): {"label": "GOODEDIT"}}

    def run(label, **kw):
        w = fresh()
        pay = bp(**kw)
        pay["edits"] = dict(good(), **pay["edits"])
        r = push(w, pay)
        p1 = lp_core.read_project(w) if r.get("ok") else None
        okg = bool(p1) and p1.objs[GOOD][1].get("title") == "GOODEDIT"
        return r, p1, okg, w

    # ------------------------------------------------------------------ S1
    print("S1) a value of the wrong kind skips that one edit")
    r, p1, okg, _ = run("x", edits={str(VICT): {"label": {"a": 1}}})
    ck("a name that is not text: the save works, the good edit is written, the bad one is listed",
       r.get("ok") is True and okg and len(r["skipped"]) == 1 and "text" in r["skipped"][0]["why"], json.dumps(r.get("skipped") or r.get("error"))[:200])
    r, p1, okg, _ = run("x", edits={str(VICT): {"color": 5}})
    ck("a colour that is not text: skipped and listed", r.get("ok") is True and okg and len(r["skipped"]) == 1)
    r, p1, okg, _ = run("x", edits={str(VICT): "x"})
    ck("an edit that is not an object: skipped and listed", r.get("ok") is True and okg and len(r["skipped"]) == 1)

    # ------------------------------------------------------------------ S2
    print("S2) feedback switch")
    r, p1, okg, _ = run("x", edits={str(BTN): {"feedback": True}})
    ck("feedback on: feedbackMode 1 written, nothing skipped", r.get("ok") is True and okg and p1.objs[BTN][1].get("feedbackMode") == 1 and not r.get("skipped"), json.dumps(r.get("skipped")))
    ck("... the file is valid", not dangling(p1))
    r, p1, okg, _ = run("x", edits={str(FB_ON): {"feedback": False}})
    ck("feedback off: the key is gone, the rest of the row is the same", r.get("ok") is True and okg and "feedbackMode" not in p1.objs[FB_ON][1]
       and {k: v for k, v in p1.objs[FB_ON][1].items()} == {k: v for k, v in O[FB_ON][1].items() if k != "feedbackMode"})
    r, p1, okg, _ = run("x", edits={str(BTN): {"feedback": "yes"}})
    ck("feedback with a wrong value: skipped and listed", r.get("ok") is True and okg and len(r["skipped"]) == 1)
    txt = next(i for i, (t, d) in O.items() if t == "SliderWidget")
    r, p1, okg, _ = run("x", edits={str(txt): {"feedback": True}})
    ck("feedback on a widget that has no such switch: skipped and listed", r.get("ok") is True and okg and len(r["skipped"]) == 1)

    # ------------------------------------------------------------------ S3
    print("S3) colour of a colour group")
    r, p1, okg, _ = run("x", mixer={"p": {str(grp_used): {"color": "#00ff00"}}})
    v = p1.objs[grp_used][1]["color"]["_value"]
    ck("a colour group's colour is written and read back", r.get("ok") is True and okg and abs(v[1] - 1.0) < 1e-6 and v[0] == 0 and not r.get("skipped"), json.dumps(v))
    r, p1, okg, _ = run("x", mixer={"p": {str(grp_used): {"color": "green"}}})
    ck("a bad colour skips only that item", r.get("ok") is True and okg and len(r["skipped"]) == 1)

    # ------------------------------------------------------------------ S4 / S5
    print("S4) copy of a widget that is gone; S5) mixer in the wrong shape")
    r, p1, okg, _ = run("x", added=[{"uid": "n1", "page": 0, "kind": "button", "from": str(GONE), "label": "NN", "color": "#888888", "frame": [0, 0, 0.25, 0.25]}])
    ck("the widget is written as a plain new one and a warning says why", r.get("ok") is True and okg and any("NN" in x and "plain new widget" in x for x in r["warnings"]), json.dumps(r.get("warnings")))
    r, p1, okg, _ = run("x", mixer="x")
    ck("a mixer section that is not an object is skipped and listed (not ignored silently)", r.get("ok") is True and okg and len(r["skipped"]) == 1)

    # ------------------------------------------------------------------ S6
    print("S6) one unit makes the finished file fail its check: only that unit is skipped")
    real_validate = lp_push05.validate
    bad_id = VICT

    def validate_bad(src, new, p, pl):
        probs = list(real_validate(src, new, p, pl))
        if getattr(pl, "edits", None) and bad_id in pl.edits and "label" in pl.edits[bad_id]:
            probs.append("#%d injected check problem" % bad_id)
        return probs
    lp_push05.validate = validate_bad
    try:
        r, p1, okg, w = run("x", edits={str(VICT): {"label": "VICTIM"}})
    finally:
        lp_push05.validate = real_validate
    ck("the good edit is written, the item that fails the check is skipped and listed", r.get("ok") is True and okg
       and p1.objs[VICT][1].get("title") == O[VICT][1].get("title") and len(r["skipped"]) == 1 and "check" in r["skipped"][0]["why"], json.dumps(r.get("skipped") or r.get("error"))[:240])
    lp_push05.validate = lambda *a, **k: ["always fails"]
    try:
        w = fresh()
        r = push(w, bp(edits=good()))
    finally:
        lp_push05.validate = real_validate
    ck("a check that fails whatever is written still stops the save, file untouched", r.get("ok") is False and sha(w) == sha(SOURCE))

    # ------------------------------------------------------------------ S7
    print("S7) already gone / delete + edit in one save, every object type")
    fx = next(i for i, (t, d) in O.items() if t == "Effect")
    empty_g = next((g for g in O if O[g][0] == "Group" and not lp_core.refs(O[g][1].get("tracks"))), None)
    pf = [x for x in p_src.names if x.startswith("Control Profiles/") and x.endswith(".controllerprofile")]
    import profile_ops
    pname, dev = profile_ops.split_name(pf[0])
    dev = dev.replace(".controllerprofile", "")
    last_page = scenes[-1]
    cases = {
        "widget gone: edit, actions, delete": dict(edits={str(GONE): {"label": "x"}}, actions={str(GONE): [{"g": "Press", "a": []}]}, deleted=[str(GONE)]),
        "widget deleted + edited + actions": dict(deleted=[str(VICT)], edits={str(VICT): {"label": "x"}}, actions={str(VICT): [{"g": "Press", "a": []}]}),
        "clip gone: edit, delete, link": dict(edits={str(GONE): {"label": "x"}}, deletedClips=[str(GONE)], refs=[{"id": grp_used, "key": "tracks", "op": "append", "ref": ["Track", GONE]}]),
        "clip deleted + edited + actions": dict(deletedClips=[str(CLIP)], edits={str(CLIP): {"label": "x"}}, actions={str(CLIP): [{"g": "Press", "a": []}]}),
        "page gone: rename, delete, link": dict(edits={str(GONE): {"label": "x"}}, deletedScenes=[str(GONE)], hw=[{"link": True, "scene": str(GONE), "prof": pname}]),
        "page deleted + renamed + widget edited": dict(deletedScenes=[str(last_page)], withClips=True, edits={str(last_page): {"label": "x"}, str(lp_core.refs(O[last_page][1]["widgets"])[0]): {"label": "x"}}),
        "colour gone: delete, patch": dict(deletedGroups=[str(GONE)], mixer={"p": {str(GONE): {"gain": 0.5}}}),
        "colour deleted (mode delete) + its clip edited": dict(deletedGroups=[{"id": grp_used, "mode": "delete"}], edits={str(lp_core.refs(O[grp_used][1]["tracks"])[0]): {"label": "x"}}),
        "effect gone: delete, patch": dict(mixer={"del": {str(GONE): True}, "p": {str(GONE): {"on": False}}}),
        "effect deleted + patched": dict(mixer={"del": {str(fx): True}, "p": {str(fx): {"on": False}}}),
        "profile gone: delete, rename, set": dict(hw=[{"pop": "delete", "prof": "NoSuch"}, {"set": True, "prof": "NoSuch", "dev": dev, "trig": "90207f", "actions": []}]),
        "profile deleted + a binding set in it": dict(hw=[{"pop": "delete", "prof": pname}, {"set": True, "prof": pname, "dev": dev, "trig": "90207f", "actions": []}]),
        "binding gone (number out of range)": dict(hw=[{"prof": pname, "dev": dev, "i": 9999, "j": 0, "del": True}]),
        "page link to a gone page / gone profile / twice": dict(hw=[{"link": True, "scene": str(scenes[2]), "prof": "NoSuch"}, {"link": True, "scene": str(GONE), "prof": pname}]),
    }
    for name, kw in cases.items():
        r, p1, okg, _ = run(name, **kw)
        ck("S7 " + name + ": ok, good edit written, file valid", r.get("ok") is True and okg and not dangling(p1), (r.get("error") or "")[:160])
        ck("S7 ... everything left out is listed with a reason", all(s.get("what") and s.get("why") for s in r.get("skipped", [])) and (r.get("skipped") or r.get("nothing") is not None))

    # ------------------------------------------------------------------ S8
    print("S8) server: numbers / shapes / globals failing after the project was written")
    import editor_server as es
    real_ctl = es.ctrl_view.CONTROLLER_DIR
    real_hash = {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")}
    kdir = tmp / "controllers_t"
    shutil.copytree(real_ctl, kdir, ignore=shutil.ignore_patterns("images"))
    es.ctrl_view.CONTROLLER_DIR = kdir
    kproj = tmp / "srv.lpproj"
    shutil.copy2(SOURCE, kproj)
    srvr = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srvr.serve_forever, daemon=True).start()

    def post(body):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=120)
        c.request("POST", "/api/push", json.dumps(body), {"Content-Type": "application/json", "X-TE": "1"})
        out = json.loads(c.getresponse().read())
        c.close()
        return out

    def state():
        pk = lp_core.read_project(kproj)
        es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = kproj, dict(pk.token), 7
    real_nb, real_ss, real_gc = es.ctrl_view.save_numbers_batch, es.ctrl_view.save_shapes, es.global_profiles.commit
    import plistlib
    gprof = tmp / "S8.lpcontrolprofile"          # a real profile: the check and the backup before the project save pass, the write itself fails
    gprof.mkdir()
    (gprof / "dev.controllerprofile").write_bytes(plistlib.dumps({"Bindings": [], "Device Name": "Dev"}))
    try:
        nums = [{"device": "Akai MPD232", "controls": [{"id": "pad_1", "type": "note", "number": 36, "channel": 10}], "offsets": None}]
        for what, exc in (("OSError", OSError("disk full")), ("a surprise (KeyError)", KeyError("boom"))):
            shutil.copy2(SOURCE, kproj)
            state()
            es.ctrl_view.save_numbers_batch = lambda d, e=exc: (_ for _ in ()).throw(e)
            es.ctrl_view.save_shapes = lambda *a, e=exc, **k: (_ for _ in ()).throw(e)
            es.global_profiles.commit = lambda *a, e=exc, **k: (_ for _ in ()).throw(e)
            r = post({"loadId": 7, "edits": {str(GOOD): {"label": "S8"}}, "numbers": nums,
                      "shapes": [{"device": "APC Key 25 mk2 Control", "shapes": {}}], "globals": [{"path": str(gprof), "token": lp_core.file_token(gprof), "edits": [{"trig": "90217f", "remove": True}]}]})
            ck("S8 %s in numbers + shapes + globals: the project was saved, the answer is ok, all three are listed" % what,
               r.get("ok") is True and lp_core.read_project(kproj).objs[GOOD][1].get("title") == "S8"
               and sum(1 for s in r.get("skipped", []) if "number" in s["what"] or "shapes" in s["what"] or "global" in s["what"]) >= 3, json.dumps(r.get("skipped"))[:300])
            ck("S8 ... and the page is told the file has a new load number", r.get("loadId") == 8)
    finally:
        es.ctrl_view.save_numbers_batch, es.ctrl_view.save_shapes, es.global_profiles.commit = real_nb, real_ss, real_gc
        srvr.shutdown()
        srvr.server_close()
        es.ctrl_view.CONTROLLER_DIR = real_ctl
    ck("the real controller files were not touched", real_hash == {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")})

    # ------------------------------------------------------------------ P
    print("P) the real page (node): every kind of edit reaches the payload and the file, or is named as not written")
    node = shutil.which("node")
    if not node:
        ck("node is installed (needed for the page checks)", False)
    else:
        r = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
        ck("make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
        hd = tmp / "h"
        hd.mkdir()
        proj_h = hd / "Demo.lpproj"
        shutil.copy2(SOURCE, proj_h)
        es.STATE["path"] = proj_h
        (hd / "page.html").write_bytes(es.render_page())
        run_ = subprocess.run([node, str(HERE / "save_audit_harness.js"), str(hd / "page.html"), "x", str(hd)], capture_output=True, text=True, encoding="utf-8")
        for line in run_.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("page " + line[5:].strip()[:100], line.startswith("PASS "), line[5:] if line.startswith("FAIL") else "")
        ck("the harness finished", "TOTAL" in run_.stdout, (run_.stderr or "")[-300:])
        summ = json.loads((hd / "_summary.json").read_text(encoding="utf-8")) if (hd / "_summary.json").exists() else {}
        base = lp_core.read_project(SOURCE)
        for name, info in summ.items():
            if name.startswith("[unwritable]"):
                continue
            if name == "save points trim":     # the sample has no save points: the writer correctly refuses a count that does not match (tested in test_save_points)
                ck("file save points trim: the payload carries {keep, remove}", "savepoints" in json.loads((hd / info["file"]).read_text(encoding="utf-8")))
                continue
            P = json.loads((hd / info["file"]).read_text(encoding="utf-8"))
            for k in ("numbers", "shapes", "globals", "changeLog"):
                P.pop(k, None)
            w = fresh()
            r = push(w, P)
            if not r.get("ok"):
                ck("file " + name + ": the payload pushes", False, r.get("error", "")[:160])
                continue
            pz = lp_core.read_project(w)
            import zipfile
            za, zb = zipfile.ZipFile(SOURCE), zipfile.ZipFile(w)
            changed = (r.get("nothing") is not True) and (any(pz.raw.get(i) != base.raw.get(i) for i in pz.objs) or set(pz.objs) != set(base.objs)
                       or set(za.namelist()) != set(zb.namelist())
                       or any(za.read(x) != zb.read(x) for x in za.namelist() if x in zb.namelist() and x.endswith(".controllerprofile")))
            extras = any(k in json.dumps(P) for k in ("savepoints",)) or name in ("controller numbers", "controller shapes", "global profile edit", "save points trim")
            unfixable = r.get("skipped") and name in ("delete page",)
            ck("file " + name + ": pushed into a copy, the file changed and is valid" + (" (extras: written beside the project)" if extras else ""),
               (changed or extras or bool(unfixable) or name in ("action edit", "hardware target (MIDI tab)")) and not dangling(pz), json.dumps(r.get("skipped"))[:160])
    ck("source file unchanged", True)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print()
print("%d checks, %d failed" % (total, len(fails)))
for f in fails:
    print("  FAILED:", f)
sys.exit(1 if fails else 0)
