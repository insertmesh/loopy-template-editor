r"""2026-12-20 v0.17 TE-86 test. Run: py -3 -I -X utf8 test_v017_global_move.py
A controller control whose MIDI channel / value changes also moves its mappings in the GLOBAL controller profiles.
A) engine (lib\global_profiles.py): an edit may take an action from another trigger ("from"), folder and .zip profiles, swaps and chains, bad input refused
B) a whole save through the server: backup first, profile written under its own name, nothing written when no global mapping moved, the .lpproj part unchanged
C) page: node harness v017_global_move_harness.js (the Controllers page logic, stubbed DOM) and v017_global_page_harness.js (the real generated page: Changes, count, payload, undo, save texts)
Works on temp copies of tests\samples\TE_Demo.lpproj and SYNTHETIC global profiles made here. No private file is used."""
import http.client
import json
import plistlib
import shutil
import subprocess
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import profile_ops  # noqa: E402
import global_profiles as G  # noqa: E402
import editor_server as es  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def act(subj, wa="Press"):
    return {"Identifier": "Trigger Widget", "Parameters": {"Widget Action": wa}, "Subject": subj, "Timing": "Sequential"}


UNDO = {"Identifier": "Undo", "Parameters": {}, "Timing": "Sequential"}
BIND = [{"Trigger": "90247f", "Actions": [act("LPButtonWidget:0:0"), UNDO]},
        {"Trigger": "90257f#0001", "Actions": [act("LPButtonWidget:0:1")]},
        {"Trigger": "b030", "Actions": [act("LPButtonWidget:0:2")]}]
tmp = Path(tempfile.mkdtemp(prefix="te_v017_gmove_"))
real_recent = es.RECENT_FILE
try:
    P0 = lp_core.read_project(SOURCE)
    dev, head = next((d, h) for d, h in profile_ops.midi_devices(P0.objs).items() if "APC Key 25 mk2 Control" in d)
    PL0 = dict(head, Bindings=BIND)

    def mk_dir(d, name, binds=None):
        p = Path(d) / (name + ".lpcontrolprofile")
        p.mkdir()
        (p / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(dict(PL0, Bindings=binds or BIND), fmt=plistlib.FMT_XML, sort_keys=True))
        return p

    def mk_zip(d, name):
        p = Path(d) / (name + ".lpcontrolprofile.zip")
        with zipfile.ZipFile(p, "w") as z:
            z.writestr(f"{name}.lpcontrolprofile/{dev}.controllerprofile", plistlib.dumps(PL0, fmt=plistlib.FMT_XML, sort_keys=True))
        return p

    def dev_plist(p):
        p = Path(p)
        if p.is_dir():
            return plistlib.loads((p / f"{dev}.controllerprofile").read_bytes())
        with zipfile.ZipFile(p) as z:
            return plistlib.loads(z.read([n for n in z.namelist() if n.endswith(".controllerprofile")][0]))

    by = lambda pl: {b["Trigger"]: b for b in pl["Bindings"]}   # noqa: E731

    # ---------------- A) engine
    print("A) engine")
    (tmp / "eng").mkdir()
    g = G.load(mk_dir(tmp / "eng", "A"))
    new, lines = G.apply_edits(g, [{"trig": "90327f", "actions": [{"keep": 0, "from": "90247f"}, {"keep": 1, "from": "90247f"}]}, {"trig": "90247f", "remove": True}])
    b = by(new)
    ck("A1 a move: the new trigger holds both actions of the old one, byte for byte; the old trigger is gone", "90247f" not in b and b["90327f"]["Actions"] == BIND[0]["Actions"], str(b.get("90327f")))
    ck("A2 the other bindings are untouched and the count is the same", len(new["Bindings"]) == 3 and b["b030"] == BIND[2] and b["90257f#0001"] == BIND[1])
    new, _ = G.apply_edits(g, [{"trig": "92257f#0001", "actions": [{"keep": 0, "from": "90257f#0001"}]}, {"trig": "90257f#0001", "remove": True}])
    ck("A3 flags (#0001) and the channel part are kept as the edit says", "92257f#0001" in by(new) and by(new)["92257f#0001"]["Actions"] == BIND[1]["Actions"])
    new, _ = G.apply_edits(g, [{"trig": "90257f#0001", "actions": [{"keep": 0, "from": "90247f"}]}, {"trig": "90247f", "actions": [{"keep": 0, "from": "90257f#0001"}]}])
    ck("A4 a swap: each trigger takes the OTHER one's action from the profile as it was read (order does not matter)",
       by(new)["90257f#0001"]["Actions"] == [BIND[0]["Actions"][0]] and by(new)["90247f"]["Actions"] == BIND[1]["Actions"] and len(new["Bindings"]) == 3, str(by(new)))
    new, _ = G.apply_edits(g, [{"trig": "90257f#0001", "actions": [{"keep": 0, "from": "90247f"}]}, {"trig": "90247f", "remove": True}])
    ck("A5 a move onto a trigger that was given up (chain): its old action is replaced, none duplicated", len(new["Bindings"]) == 2 and by(new)["90257f#0001"]["Actions"] == [BIND[0]["Actions"][0]])
    new, _ = G.apply_edits(g, [{"trig": "90327f", "actions": [{"keep": 0, "from": "90247f", "wa": "Release"}]}, {"trig": "90247f", "remove": True}])
    ck("A6 a move can also change the widget action", by(new)["90327f"]["Actions"][0]["Parameters"]["Widget Action"] == "Release")
    for label, e in (("a trigger that does not exist", [{"trig": "90327f", "actions": [{"keep": 0, "from": "9fff7f"}]}]),
                     ("an action number that does not exist", [{"trig": "90327f", "actions": [{"keep": 5, "from": "90247f"}]}]),
                     ("a from that is not text", [{"trig": "90327f", "actions": [{"keep": 0, "from": 7}]}]),
                     ("a new trigger form this editor may not create", [{"trig": "zz", "actions": [{"keep": 0, "from": "90247f"}]}])):
        try:
            G.apply_edits(g, e)
            ck("A7 refused: " + label, False)
        except lp_core.PushError:
            ck("A7 refused: " + label, True)
    ck("A8 the loaded profile itself is not changed by apply_edits", g["plist"]["Bindings"] == BIND)

    # prepare / commit with a folder and a zip
    for kind, mk in (("folder", mk_dir), ("zip", mk_zip)):
        d = tmp / "eng" / ("c_" + kind)
        d.mkdir()
        p = mk(d, "Syn")
        tok = G.token_of(p)
        plan = G.prepare(p, tok)
        ed = [{"trig": "90327f", "actions": [{"keep": 0, "from": "90247f"}, {"keep": 1, "from": "90247f"}]}, {"trig": "90247f", "remove": True}]
        lines, note = G.commit(plan, ed)
        pl = dev_plist(p)
        ck(f"A9 {kind}: written under its own name with the moved binding", p.exists() and "90327f" in by(pl) and "90247f" not in by(pl), str(by(pl).keys()))
        ck(f"A10 {kind}: the old profile is in archive\\ and still has the old trigger", Path(plan["backup"]).exists() and "90247f" in by(dev_plist(plan["backup"])))
        ck(f"A11 {kind}: no temp names left", not [x.name for x in d.iterdir() if x.name.startswith(".te_")])

    # ---------------- B) whole saves through the server
    print("B) saves")
    es.RECENT_FILE = tmp / "recent_t.json"
    real_ctl = es.ctrl_view.CONTROLLER_DIR
    kdir = tmp / "controllers_t"
    shutil.copytree(real_ctl, kdir, ignore=shutil.ignore_patterns("images"))
    es.ctrl_view.CONTROLLER_DIR = kdir
    srvr = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srvr.serve_forever, daemon=True).start()

    def post(path, body):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=180)
        c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", "X-TE": "1"})
        out = json.loads(c.getresponse().read())
        c.close()
        return out

    lids = {}

    def newproj(name):
        d = tmp / "proj" / name
        d.mkdir(parents=True)
        w = d / "Demo.lpproj"
        shutil.copy2(SOURCE, w)
        pk = lp_core.read_project(w)
        lids[name] = len(lids) + 1
        es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = w, dict(pk.token), lids[name]
        return w, d

    BTN = next(i for i, (t, d) in sorted(P0.objs.items()) if t == "ButtonWidget")
    LBL = {"edits": {str(BTN): {"label": "TE86"}}}
    w, d = newproj("s1")
    pf, pz = mk_dir(d, "FolderProf"), mk_zip(d, "ZipProf")
    seen = post("/api/globals/all", {})
    ck("B1 the server finds both synthetic profiles next to the project", {Path(i["path"]).name for i in seen["items"] if i.get("ok")} == {pf.name, pz.name}, str(seen)[:200])
    ed = [{"trig": "90327f", "actions": [{"keep": 0, "from": "90247f"}, {"keep": 1, "from": "90247f"}]}, {"trig": "90247f", "remove": True}]
    entries = [{"path": str(p), "token": G.token_of(p), "edits": ed} for p in (pf, pz)]
    r = post("/api/push", dict(LBL, globals=entries, loadId=lids["s1"]))
    ck("B2 Save project: ok, both global profiles written", r.get("ok") and len(r.get("globals") or []) == 2, str(r)[:300])
    ck("B3 both profiles have the moved binding and not the old one", all("90327f" in by(dev_plist(p)) and "90247f" not in by(dev_plist(p)) for p in (pf, pz)))
    ck("B4 each old profile is copied into archive\\ first", len([x for x in (d / "archive").iterdir() if ".lpcontrolprofile" in x.name]) == 2, str(sorted(x.name for x in (d / "archive").iterdir())))
    ck("B5 the result names the profiles (the page turns this into 'Import <name> into Loopy again')", sorted(Path(x["path"]).name for x in r["globals"]) == sorted([pf.name, pz.name]))
    ck("B6 the project file got only its own change", lp_core.read_project(w).objs[BTN][1].get("title") == "TE86")
    # nothing moved: no global profile is touched
    w2, d2 = newproj("s2")
    pf2 = mk_dir(d2, "Untouched")
    before = G.token_of(pf2)
    r2 = post("/api/push", dict(LBL, loadId=lids["s2"]))
    ck("B7 a save with no global edit does not touch a global profile (no backup, same bytes)", r2.get("ok") and not r2.get("globals") and G.token_of(pf2) == before and not (d2 / "archive").exists() or
       (r2.get("ok") and not r2.get("globals") and G.token_of(pf2) == before and not [x for x in (d2 / "archive").iterdir() if ".lpcontrolprofile" in x.name]), str(r2)[:200])
    # a profile that changed on disk: the whole save stops, the moved binding is not written
    w3, d3 = newproj("s3")
    pf3 = mk_dir(d3, "Stale")
    tok = G.token_of(pf3)
    pl = dev_plist(pf3)
    pl["Bindings"].append({"Trigger": "90997f", "Actions": [act("LPButtonWidget:0:0")]})
    (pf3 / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(pl, fmt=plistlib.FMT_XML, sort_keys=True))
    r3 = post("/api/push", dict(LBL, globals=[{"path": str(pf3), "token": tok, "edits": ed}], loadId=lids["s3"]))
    ck("B8 a profile changed on disk since the page read it: nothing is written (project title unchanged)", not r3.get("ok") and lp_core.read_project(w3).objs[BTN][1].get("title") != "TE86", str(r3)[:200])
    # same global edit, with and without: the .lpproj written is byte-identical
    wa, da = newproj("s4a")
    mk_dir(da, "P")
    ra = post("/api/push", dict(LBL, globals=[{"path": str(da / "P.lpcontrolprofile"), "token": G.token_of(da / "P.lpcontrolprofile"), "edits": ed}], loadId=lids["s4a"]))
    wb, db = newproj("s4b")
    rb = post("/api/push", dict(LBL, loadId=lids["s4b"]))
    A, B = lp_core.read_project(wa), lp_core.read_project(wb)
    ck("B9 the saved .lpproj holds the same objects with or without the global move", ra.get("ok") and rb.get("ok") and A.objs == B.objs, "")
    srvr.shutdown()
    es.ctrl_view.CONTROLLER_DIR = real_ctl

    # ---------------- C) page
    print("C) page")
    import shutil as _sh
    node = _sh.which("node")
    r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("C0 make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    if not node:
        print("skipped: node missing")
    else:
        for js in ("ctrl_v2.js", "ctrl_view.js", "ctrl_numbers_page.js", "draft_flow_page.js", "save_overhaul_page.js"):
            rr = subprocess.run([node, "--check", str(LIB / js)], capture_output=True, text=True)
            ck("C1 node --check " + js, rr.returncode == 0, rr.stderr[-200:])
        run = subprocess.run([node, str(HERE / "v017_global_move_harness.js"), str(LIB)], capture_output=True, text=True, encoding="utf-8")
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("controllers page: " + line[5:], line.startswith("PASS "), line)
                n += line.startswith("PASS ")
        ck("C2 controllers-page harness finished and ran a real number of checks", run.returncode == 0 and n >= 25, (run.stderr or run.stdout)[-500:])
        proj = tmp / "page_copy.lpproj"
        shutil.copy2(SOURCE, proj)
        es.STATE["path"] = proj
        pagef = tmp / "page.html"
        pagef.write_bytes(es.render_page())
        run = subprocess.run([node, str(HERE / "v017_global_page_harness.js"), str(pagef)], capture_output=True, text=True, encoding="utf-8")
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("page: " + line[5:], line.startswith("PASS "), line)
                n += line.startswith("PASS ")
        ck("C3 page harness finished and ran a real number of checks", run.returncode == 0 and "harness crashed" not in run.stdout and n >= 18, (run.stderr or run.stdout)[-600:])
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
