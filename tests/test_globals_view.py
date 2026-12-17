r"""Build 2, step 1: global profiles in the Controllers view.

Run:  py -3 -I -X utf8 test_globals_view.py
Uses only tests\samples\TE_Demo.lpproj and global profiles MADE UP here (temp folder); nothing real is read. Writes only to a temp folder.
A) server: /api/globals/all lists every profile in one call, resolves the positions against the open project, lists a broken one with its error
B) the save: a mapped global profile is overwritten under its own name after a backup in archive\; only the intended bindings differ;
   actions the writer cannot edit (Group Mute, Undo, Scene Activate) are kept unchanged; refusals are listed and nothing half-written is left
C) the view itself (node, stubbed DOM): list, names, invalid targets, ticks, overlay with Shift / encoder set, warnings, mapping, undo
D) the guide pages
"""
import hashlib
import re
import http.client
import importlib
import json
import plistlib
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import global_profiles as gp  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-90s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def tree_sha(folder):
    return {str(f.relative_to(folder)): sha(f) for f in sorted(Path(folder).rglob("*")) if f.is_file()}


def act(ident, subj, wa=None):
    return {"Identifier": ident, "Subject": subj, "Timing": "Sequential", "Parameters": {"Widget Action": wa} if wa else {}}


DEVICE = "APC Key 25 mk2 Control"     # a device name of the demo project (profiles name the device they are for)
BINDINGS = [
    {"Trigger": "90207f", "Actions": [act("Trigger Widget", "LPButtonWidget:0:1", "Press")]},
    {"Trigger": "90207f#0001", "Actions": [act("Trigger Widget", "LPButtonWidget:0:2", "Press")]},          # Shift held
    {"Trigger": "r:b030#0002", "Actions": [act("Trigger Widget", "LPSliderWidget:0:0", "Value")]},          # knob, encoder set 1
    {"Trigger": "90217f", "Actions": [act("Trigger Widget", "LPButtonWidget:0:999", "Press")]},             # a target that does not exist
    {"Trigger": "90227f", "Actions": [act("Group Mute", "LPGroup:3")]},
    {"Trigger": "90237f", "Actions": [act("Undo", "")]},
    {"Trigger": "90247f", "Actions": [act("Scene Activate", "LPScene:1")]}]


def make_profile(folder, name, device=DEVICE, bindings=BINDINGS):
    d = Path(folder) / (name + ".lpcontrolprofile")
    d.mkdir(parents=True)
    (d / ("6f481131.MIDI." + device + ".controllerprofile")).write_bytes(
        plistlib.dumps({"Bindings": bindings, "Device": "6f481131", "Device Name": device, "Type": "MIDI"}, fmt=plistlib.FMT_XML, sort_keys=True))
    return d


tmp = Path(tempfile.mkdtemp(prefix="te_globview_"))
src_sha = sha(SOURCE)
try:
    proj_dir = tmp / "proj"
    proj_dir.mkdir()
    proj = proj_dir / "TE_Demo.lpproj"
    shutil.copy2(SOURCE, proj)
    tpl = tmp / "TEMPLATES"
    tpl.mkdir()
    orig = make_profile(tpl, "Synth One")
    make_profile(tpl, "Synth Other", device="Some Other Controller", bindings=[])
    (tpl / "Broken.lpcontrolprofile").mkdir()                                                                  # no device file inside
    p = lp_core.read_project(proj)

    print("A) /api/globals/all")
    es = importlib.import_module("editor_server")
    srvr = ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srvr.serve_forever, daemon=True).start()

    def post(path, body=None):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=120)
        c.request("POST", path, json.dumps(body or {}), {"Content-Type": "application/json", "X-TE": "1"})
        r = json.loads(c.getresponse().read())
        c.close()
        return r

    def get(path):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=120)
        c.request("GET", path)
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body

    es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = proj, dict(p.token), 7
    try:
        r = post("/api/globals/all")
        ck("answers ok with every profile found (2 readable, 1 broken)", r.get("ok") and len(r["items"]) == 3 and sum(1 for i in r["items"] if i.get("ok")) == 2, json.dumps(r)[:160])
        good = {i["name"]: i for i in r["items"] if i.get("ok")}
        bad = [i for i in r["items"] if not i.get("ok")]
        ck("  ... the broken one is listed with its error and does not stop the others", len(bad) == 1 and "Broken" in bad[0]["name"] and bad[0].get("error"), str(bad)[:140])
        s1 = good["Synth One"]
        ck("  ... device name is read", s1["device"] == DEVICE and good["Synth Other"]["device"] == "Some Other Controller")
        ck("  ... pages carry the page id and the widget ids per type (to name a widget from its position)",
           len(s1["pages"]) == 7 and all("sid" in pg and "ids" in pg for pg in s1["pages"]) and len(s1["pages"][0]["ids"]["ButtonWidget"]) == 36, str(s1["pages"][0].keys()))
        rows = {x["trig"]: x for x in s1["rows"]}
        a1 = rows["90207f"]["actions"][0]
        ck("  ... a position is resolved to the widget of this project",
           a1["editable"] and a1["target"]["id"] == s1["pages"][0]["ids"]["ButtonWidget"][1] and a1["target"]["pos"] == ["ButtonWidget", 0, 1], str(a1))
        ck("  ... a position that is not in the project resolves to no widget (shown as invalid)", rows["90217f"]["actions"][0]["target"]["id"] is None)
        ck("  ... Group Mute, Undo and Scene Activate are read-only", all(not rows[t]["actions"][0]["editable"] for t in ("90227f", "90237f", "90247f")))
        ck("  ... the Shift and the encoder-set triggers keep their suffix", "90207f#0001" in rows and "r:b030#0002" in rows)
        picked = []
        old_pick = es.native_pick
        es.native_pick = lambda kind, initialdir=None, defaultname="": (picked.append(kind) or str(orig))
        try:
            pk = post("/api/globals/pick")
            pd = post("/api/globals/pickdir")
            es.native_pick = lambda *a, **k: ""
            pc = post("/api/globals/pick")
        finally:
            es.native_pick = old_pick
        ck("Browse… opens the file picker and returns the profile it read", picked == ["globals", "globalsdir"] and pk.get("ok") and pk["name"] == "Synth One" and pd.get("ok"), json.dumps(pk)[:120])
        ck("a cancelled picker changes nothing", pc.get("ok") is False and pc.get("cancelled") is True)
        ck("the picker offers *.lpcontrolprofile.zip files and, in its own button, a .lpcontrolprofile folder", "*.zip" in es._DIALOG_CODE and "askdirectory" in es._DIALOG_CODE and "lpcontrolprofile.zip" in es._DIALOG_CODE)
        one = post("/api/globals/read", {"path": str(orig)})
        ck("the single read still works (Open another file uses it)", one.get("ok") and one["name"] == "Synth One" and len(one["rows"]) == len(BINDINGS))
        ck("a made-up path is refused", post("/api/globals/read", {"path": str(tmp / "nothing.lpcontrolprofile")}).get("ok") is False)
        st, body = get("/ctrl2")
        ck("the Controllers page (/ctrl2) answers and carries the View and Active profile dropdowns", st == 200 and b'id="viewPanel"' in body and b"loadGlobalProfiles" in body)
        st, body = get("/globals")
        ck("the old separate Global profiles page is gone (404)", st == 404)
        ck("every profile comes with a token (size + sha256) for the stale check", all(isinstance(i.get("token"), dict) and "sha256" in i["token"] for i in good.values()))

        print("B) the save overwrites the profile under its own name (backup first)")
        before_tree = tree_sha(orig)
        before_proj = sha(proj)
        tok = s1["token"]
        edits = [
            {"trig": "90227f", "actions": [{"keep": 0}, {"make": "trigger", "pos": ["ButtonWidget", 0, 4], "wa": "Press"}]},   # new action next to Group Mute
            {"trig": "90207f", "remove": True},
            {"trig": "h:9024", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 5], "wa": "Long Press"}]},
            {"trig": "90217f", "actions": [{"keep": 0}, {"make": "trigger", "pos": ["ButtonWidget", 0, 6], "wa": "Press"}]},     # invalid target kept as it is
            {"trig": "r:b031#0002", "actions": [{"make": "trigger", "pos": ["SliderWidget", 0, 1], "wa": "Value"}]}]
        g0 = gp.load(orig)
        r = post("/api/push", {"loadId": 7, "globals": [{"path": str(orig), "token": tok, "edits": edits}]})
        ck("save answers ok, the project file is not rewritten", r.get("ok") and sha(proj) == before_proj, json.dumps(r)[:220])
        arch = [x for x in (tpl / "archive").iterdir()] if (tpl / "archive").is_dir() else []
        ck("no _edited / copy folder is made; the profile keeps its name", sorted(x.name for x in tpl.glob("Synth One*")) == ["Synth One.lpcontrolprofile"], str(sorted(x.name for x in tpl.iterdir())))
        ck("the old profile is in archive\\ beside it, byte for byte, with date and time in the name",
           len(arch) == 1 and re.match(r"^Synth One_\d{4}-\d\d-\d\d_\d{6}\.lpcontrolprofile$", arch[0].name) and tree_sha(arch[0]) == before_tree, str([x.name for x in arch]))
        ck("the answer names what was written and the backup", any("Synth One.lpcontrolprofile" in x and arch[0].name in x for x in r.get("steps", [])), str(r.get("steps")))
        ck("exactly one device file in the profile, same file name as before", [f.name for f in orig.iterdir()] == [f.name for f in arch[0].iterdir()])
        g1 = gp.load(orig)
        A = {b["Trigger"]: b for b in g0["plist"]["Bindings"]}
        B = {b["Trigger"]: b for b in g1["plist"]["Bindings"]}
        ck("Group Mute is kept unchanged and the new action follows it", B["90227f"]["Actions"][0] == A["90227f"]["Actions"][0] and len(B["90227f"]["Actions"]) == 2
           and B["90227f"]["Actions"][1]["Subject"] == "LPButtonWidget:0:4")
        ck("Undo and Scene Activate are kept unchanged (read-only)", B["90237f"] == A["90237f"] and B["90247f"] == A["90247f"])
        ck("the removed binding is gone", "90207f" not in B and "90207f" in A)
        ck("the Shift binding and the encoder-set binding are kept unchanged", B["90207f#0001"] == A["90207f#0001"] and B["r:b030#0002"] == A["r:b030#0002"])
        ck("the target that was not in the project is kept as it is next to the new action", B["90217f"]["Actions"][0] == A["90217f"]["Actions"][0] and B["90217f"]["Actions"][1]["Subject"] == "LPButtonWidget:0:6")
        ck("a new Long press and a new knob binding (with the set suffix) are written with positions",
           B["h:9024"]["Actions"][0]["Subject"] == "LPButtonWidget:0:5" and B["h:9024"]["Actions"][0]["Parameters"]["Widget Action"] == "Long Press"
           and B["r:b031#0002"]["Actions"][0]["Subject"] == "LPSliderWidget:0:1")
        ck("only the intended bindings differ: every other binding is identical", {t for t in set(A) | set(B) if A.get(t) != B.get(t)} == {"90227f", "90207f", "h:9024", "90217f", "r:b031#0002"})
        ck("the other fields of the plist are unchanged", {k: g1["plist"][k] for k in g1["plist"] if k != "Bindings"} == {k: g0["plist"][k] for k in g0["plist"] if k != "Bindings"})
        ck("no temp folder is left (.te_new_ / .te_old_)", not [x for x in tpl.iterdir() if x.name.startswith(".te_")])

        after_tree = tree_sha(orig)
        r2 = post("/api/push", {"loadId": 7, "globals": [{"path": str(orig), "token": tok, "edits": edits[:1]}]})
        ck("saving again with the OLD token is refused as 'changed on disk': the whole save stops, nothing is written",
           r2.get("ok") is False and "changed on disk" in r2.get("error", "") and r2.get("kept") is True and tree_sha(orig) == after_tree, json.dumps(r2)[:200])
        ck("... and it leaves no extra backup behind", len(list((tpl / "archive").iterdir())) == 1)
        bad_edits = [{"trig": "90227f", "actions": [{"keep": 0, "pos": ["ButtonWidget", 0, 1]}]},          # Group Mute has no position to change
                     {"trig": "90237f", "actions": [{"make": "trigger", "pos": ["TrackWidget", 0, 1], "wa": "Press"}]},   # not a widget a global profile can name
                     {"trig": "90257f", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 99], "wa": "Press"}]}]  # not in this project
        tok2 = post("/api/globals/all")["items"][0]
        tok2 = next(i["token"] for i in post("/api/globals/all")["items"] if i.get("name") == "Synth One")
        r3 = post("/api/push", {"loadId": 7, "globals": [{"path": str(orig), "token": tok2, "edits": bad_edits}]})
        ck("edits the writer cannot make are refused and listed; the profile is not changed and its backup is removed again",
           len(r3.get("skipped", [])) >= 3 and tree_sha(orig) == after_tree and len(list((tpl / "archive").iterdir())) == 1, json.dumps(r3.get("skipped"))[:250])
        ck("no half-written folder is left", not [x for x in tpl.iterdir() if x.name.startswith(".te_") or x.name.endswith(".part")])
        r4 = post("/api/push", {"loadId": 7, "globals": [{"path": str(orig), "token": tok2, "edits": [bad_edits[0], edits[2]]}]})
        ck("one bad edit is skipped, the good one is written", len(r4.get("skipped", [])) == 1 and "h:9024" in {b["Trigger"] for b in gp.load(orig)["plist"]["Bindings"]}, json.dumps(r4)[:200])
        ck("a global entry without a token stops the save", post("/api/push", {"loadId": 7, "globals": [{"path": str(orig), "edits": edits[:1]}]}).get("ok") is False)
    finally:
        srvr.shutdown()
        srvr.server_close()

    print("C) the view (node, stubbed DOM)")
    node = shutil.which("node")
    if node:
        run = subprocess.run([node, str(HERE / "globals_view_harness.js"), str(HERE.parent / "editor" / "lib")], capture_output=True, text=True, encoding="utf-8")
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                n += 1
                ck("node: " + line[5:], line.startswith("PASS "), line if line.startswith("FAIL") else "")
        ck("node harness ran %d checks, exit code 0" % n, run.returncode == 0 and n >= 30, (run.stderr or "")[-300:])
        ck("node --check ctrl_v2.js", subprocess.run([node, "--check", str(HERE.parent / "editor" / "lib" / "ctrl_v2.js")], capture_output=True).returncode == 0)
    else:
        ck("node is installed (needed for the stubbed-DOM checks)", False)

    print("D) guide + generated page")
    guide = HERE.parent / "docs" / "guide"
    g7 = (guide / "07-controllers.md").read_text(encoding="utf-8")
    g8 = (guide / "08-global-profiles.md").read_text(encoding="utf-8")
    ck("guide 07: global profiles in the Controllers view (View / Active profile, badge, warning)", "View profiles" in g7 and "Active profile" in g7 and "warning" in g7.lower())
    ck("guide 08: overwritten under its own name, old copy in archive, read-only actions", "archive" in g8 and "own name" in g8 and "read-only" in g8.lower() and "Controllers" in g8 and "/globals" not in g8)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("the generated editor page still offers the pending global entry (stageGlobal)", "teGlobalStage" in page and "A.stageGlobal" in page)
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)
print("TOTAL %d FAILED %d" % (total, len(fails)))
sys.exit(1 if fails else 0)
