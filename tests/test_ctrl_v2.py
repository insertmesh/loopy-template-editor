r"""21.6 (R6) test: the write paths the Controllers v2 view uses.

Run:  py -3 -X utf8 test_ctrl_v2.py [project.lpproj]
Works on a temporary copy; the source file is never written. Everything is checked from the WRITTEN file.
The v2 view sends the same "set" entries as R3 (lib\hw_set.py); these tests cover the new uses:
A) Remap: remove + add on several controls in ONE push   B) Automap: 8 new knob mappings in one push
C) grid / slicer cells (Press#n)   D) widget action Toggle   E) encoder-set triggers (#000N)
F) Save shapes (app\controllers\*_view.json) on a temporary copy of that file.
G) page <-> profile links: link, re-link, unlink, remove dead links, refusals.
"""
import hashlib
import json
import plistlib
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import ctrl_view  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"   # 25_fixes: neutral demo file in the repo
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-76s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def bindings(p, key):
    return plistlib.loads(p.hw[key])["Bindings"]


def by_trigger(p, key, trig):
    return [b for b in bindings(p, key) if b["Trigger"] == trig]


same = lp_push05.lp_plist.strict_equal
tmp = Path(tempfile.mkdtemp(prefix="te_ctrl2_"))
work = tmp / "ctrl2.lpproj"
source_sha = sha(SOURCE)
shutil.copy2(SOURCE, work)


def push(hw):
    p = lp_core.read_project(work)
    try:
        return lp_push05.push(work, dict(p.token), {"hw": hw}, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


try:
    p0 = lp_core.read_project(work)
    key = next(k for k in sorted(p0.hw) if k[0] == "01-Clips" and "APC" in k[1])
    prof, dev = key
    objs = p0.objs
    of_type = lambda t: [i for i, (tt, _) in sorted(objs.items()) if tt == t]  # noqa: E731
    buttons, sliders, clips = of_type("ButtonWidget"), of_type("SliderWidget"), of_type("Track")
    grids, slicers = of_type("ButtonGridWidget"), of_type("ClipSlicerWidget")
    old = bindings(p0, key)
    used = {b["Trigger"] for b in old}
    base = {"set": True, "prof": prof, "dev": dev}

    print("A) Remap: the selected controls lose their mappings and get new ones, in ONE push")
    pads = [b["Trigger"] for b in old if b["Trigger"].endswith("7f") and b["Trigger"].startswith("90")][:3]
    r = push([dict(base, trig=t, actions=[{"make": "trigger", "subj": "#%d" % buttons[i], "wa": "Press"}])
              for i, t in enumerate(pads)])
    ck("3 pads remapped in one push", r.get("ok") and len(pads) == 3, r.get("error", ""))
    p1 = lp_core.read_project(work)
    ck("each pad now has exactly the one new action",
       all(len(by_trigger(p1, key, t)) == 1 and len(by_trigger(p1, key, t)[0]["Actions"]) == 1 and
           by_trigger(p1, key, t)[0]["Actions"][0]["Subject"] == "#%d" % buttons[i] for i, t in enumerate(pads)))
    ck("every other binding in that file is equal and in the same order",
       same([b for b in old if b["Trigger"] not in pads], [b for b in bindings(p1, key) if b["Trigger"] not in pads]))
    ck("other controller files byte-identical", all(p1.hw[k] == p0.hw[k] for k in p0.hw if k != key))

    print("B) Automap: 8 knobs -> 8 sliders in one push (new bare CC triggers)")
    free_cc = [("b0%02x" % n) for n in range(0x60, 0x78) if ("b0%02x" % n) not in used][:8]
    r = push([dict(base, trig=t, actions=[{"make": "trigger", "subj": "#%d" % sliders[i % len(sliders)], "wa": "Value"}])
              for i, t in enumerate(free_cc)])
    ck("8 knob mappings accepted", r.get("ok") and len(free_cc) == 8, r.get("error", ""))
    p2 = lp_core.read_project(work)
    ck("all 8 written, in the order sent, at the end", [b["Trigger"] for b in bindings(p2, key)][-8:] == free_cc)

    print("C) grid / slicer cells (Press#n) - the file's own format")
    free_note = [("90%02x7f" % n) for n in range(0x50, 0x60) if ("90%02x7f" % n) not in used][:2]
    r = push([dict(base, trig=free_note[0], actions=[{"make": "trigger", "subj": "#%d" % grids[0], "wa": "Press#2"}]),
              dict(base, trig=free_note[1], actions=[{"make": "trigger", "subj": "#%d" % slicers[0], "wa": "Press#5"}])])
    ck("cell mappings accepted", r.get("ok"), r.get("error", ""))
    p3 = lp_core.read_project(work)
    a = by_trigger(p3, key, free_note[0])[0]["Actions"][0]
    ck("grid cell written as Trigger Widget, Widget Action Press#2",
       a["Identifier"] == "Trigger Widget" and a["Parameters"]["Widget Action"] == "Press#2" and a["Subject"] == "#%d" % grids[0])
    cell_file = next((b["Actions"][0] for kk in p0.hw for b in bindings(p0, kk)
                      if b["Actions"] and str(b["Actions"][0].get("Parameters", {}).get("Widget Action", "")).startswith("Press#")), None)
    ck("same keys as a cell mapping Loopy wrote itself",
       cell_file is not None and set(a) == set(cell_file) and set(a["Parameters"]) == set(cell_file["Parameters"]))

    print("D) widget action Toggle on a button (14 file mappings use it)")
    r = push([dict(base, trig="h:90%02x" % int(free_note[0][2:4], 16), actions=[{"make": "trigger", "subj": "#%d" % buttons[0], "wa": "Toggle"}])])
    ck("Toggle accepted for a button", r.get("ok"), r.get("error", ""))
    frozen = sha(work)
    r = push([dict(base, trig="d:90%02x" % int(free_note[0][2:4], 16), actions=[{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Toggle"}])])
    ck("Toggle refused for a slider, file unchanged", not r.get("ok") and sha(work) == frozen)

    print("E) encoder-set triggers (#000N)")
    p4 = lp_core.read_project(work)
    set_trig = next((b["Trigger"] for kk in p4.hw if kk == key for b in bindings(p4, kk) if "#" in b["Trigger"]), None)
    if set_trig:
        before = by_trigger(p4, key, set_trig)[0]["Actions"]
        cur_type = objs[int(before[0]["Subject"][1:])][0]
        tgt = next(i for i in of_type(cur_type) if "#%d" % i != before[0].get("Subject"))
        r = push([dict(base, trig=set_trig, actions=[{"keep": 0, "subj": "#%d" % tgt}] + [{"keep": j} for j in range(1, len(before))])])
        ck("existing set trigger re-pointed (trigger text kept)", r.get("ok"), r.get("error", ""))
        got = by_trigger(lp_core.read_project(work), key, set_trig)
        ck("  ... same trigger, new subject", len(got) == 1 and got[0]["Actions"][0]["Subject"] == "#%d" % tgt)
    else:
        ck("file has an encoder-set trigger in " + prof, False)
    frozen = sha(work)
    r = push([dict(base, trig="b07e#0001", actions=[{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Value"}])])
    ck("set trigger with a wrong suffix (#0001 = Shift, notes only) refused, file unchanged", not r.get("ok") and sha(work) == frozen)
    r = push([dict(base, trig="r:b07e#0003", actions=[{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Value"}])])
    ck("odd bank suffix #0003 refused, file unchanged", not r.get("ok") and sha(work) == frozen)
    r = push([dict(base, trig="r:b07e#0006", actions=[{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Value"}])])
    ck("NEW bank trigger r:b07e#0006 (PAN bank) accepted", r.get("ok"), r.get("error", ""))
    got = by_trigger(lp_core.read_project(work), key, "r:b07e#0006")
    ck("  ... written with exactly that trigger text", len(got) == 1 and got[0]["Actions"][0]["Subject"] == "#%d" % sliders[0])
    r = push([dict(base, trig="90687f#0001", actions=[{"make": "trigger", "subj": "#%d" % buttons[0], "wa": "Press"}])])
    ck("NEW Shift trigger 90687f#0001 accepted", r.get("ok"), r.get("error", ""))
    got = by_trigger(lp_core.read_project(work), key, "90687f#0001")
    ck("  ... written with exactly that trigger text", len(got) == 1 and got[0]["Actions"][0]["Subject"] == "#%d" % buttons[0])
    frozen = sha(work)
    r = push([dict(base, trig="90697f#0002", actions=[{"make": "trigger", "subj": "#%d" % buttons[0], "wa": "Press"}])])
    ck("note with bank suffix #0002 refused, file unchanged", not r.get("ok") and sha(work) == frozen)
    ck("source file unchanged so far", sha(SOURCE) == source_sha)

    print("F) Save shapes (on a copy of the shapes file)")
    real_dir = ctrl_view.CONTROLLER_DIR
    sdir = tmp / "controllers"
    shutil.copytree(real_dir, sdir, ignore=shutil.ignore_patterns("images"))
    real_sha = {f.name: sha(f) for f in real_dir.glob("*_view.json")}
    ctrl_view.CONTROLLER_DIR = sdir
    try:
        dev_name = "APC Key 25 mk2 Control"
        view = json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8"))
        shapes = view["shapes"]
        shapes["knob_1"] = dict(shapes["knob_1"], x=shapes["knob_1"]["x"] + 1)
        shapes["my_new"] = {"x": 10, "y": 10, "w": 5, "h": 5, "type": "button"}
        res = ctrl_view.save_shapes(dev_name, shapes, {"x": 0, "y": 0, "w": 90, "h": 100})
        back = json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8"))
        ck("shapes saved", res["ok"] and back["shapes"]["my_new"]["w"] == 5 and back["crop"]["w"] == 90)
        ck("everything else in the shapes file kept", all(back[k] == view[k] for k in view if k not in ("shapes", "crop")))
        ck("backup written", (sdir / "apc_key25_mk2_view.bak.json").is_file())
        for label, bad in [("unknown shape type", {"a": {"x": 1, "y": 1, "w": 1, "h": 1, "type": "blob"}}),
                           ("not a number", {"a": {"x": "1", "y": 1, "w": 1, "h": 1, "type": "button"}}),
                           ("odd id", {"a/../b": {"x": 1, "y": 1, "w": 1, "h": 1, "type": "button"}}),
                           ("no shapes", {})]:
            frozen = sha(ctrl_view.view_file(dev_name))
            try:
                ctrl_view.save_shapes(dev_name, bad)
                refused = False
            except ValueError:
                refused = True
            ck("refused: " + label, refused and sha(ctrl_view.view_file(dev_name)) == frozen)
        ck("image names: plain file names only",
           ctrl_view.image_path("../x.jpg") is None and ctrl_view.image_path("a/b.jpg") is None)
    finally:
        ctrl_view.CONTROLLER_DIR = real_dir
    ck("the real shapes files were not touched", all(sha(real_dir / n) == h for n, h in real_sha.items()))

    print("G) page <-> profile links (Internal profile, 'Select Scene:<page id>' -> 'Switch Control Profile')")
    internal = lambda pp: plistlib.loads(pp.profile_bytes)["Bindings"]  # noqa: E731
    is_link = lambda b: str(b["Trigger"]).startswith("Select Scene:")  # noqa: E731
    g0 = lp_core.read_project(work)
    i0 = internal(g0)
    links0 = [b["Trigger"].split(":")[1] for b in i0 if is_link(b)]
    scenes = of_type("Scene")
    free_scene = next(str(s) for s in scenes if str(s) not in links0)
    relink, unlink = links0[0], links0[1]
    profs = sorted({k[0] for k in g0.hw})
    old_to = next(a["Subject"] for b in i0 if b["Trigger"] == "Select Scene:" + relink for a in b["Actions"])
    new_to = next(n for n in profs if n != old_to)
    r = push([{"link": True, "scene": free_scene, "prof": profs[1]},
              {"link": True, "scene": relink, "prof": new_to},
              {"link": True, "scene": unlink, "prof": None}])
    ck("link + re-link + unlink accepted in one push", r.get("ok"), r.get("error", ""))
    g1 = lp_core.read_project(work)
    i1 = internal(g1)
    new_b = [b for b in i1 if b["Trigger"] == "Select Scene:" + free_scene]
    ck("new link written in Loopy's own shape",
       len(new_b) == 1 and new_b[0]["Actions"] == [lp_push05._link_action(profs[1])])
    ck("same keys as a link Loopy wrote itself",
       set(new_b[0]["Actions"][0]) == set(next(b for b in i0 if is_link(b))["Actions"][0]))
    old_i = [b["Trigger"] for b in i0].index("Select Scene:" + relink)
    ck("re-link: same place, new profile", i1[old_i]["Trigger"] == "Select Scene:" + relink and
       i1[old_i]["Actions"][0]["Subject"] == new_to)
    ck("unlink: binding removed", not any(b["Trigger"] == "Select Scene:" + unlink for b in i1))
    ck("all other Internal bindings equal and in order",
       same([b for b in i0 if b["Trigger"] not in ("Select Scene:" + relink, "Select Scene:" + unlink)],
            [b for b in i1 if b["Trigger"] != "Select Scene:" + relink and b["Trigger"] != "Select Scene:" + free_scene]))
    ck("controller files byte-identical", all(g1.hw[k] == g0.hw[k] for k in g0.hw))
    rest = [s for s in links0 if s not in (relink, unlink)]
    if rest:
        r = push([{"link": True, "scene": s, "prof": None} for s in rest])
        ck("Remove dead links: %d links removed in one push" % len(rest), r.get("ok"), r.get("error", ""))
    else:
        print("  (this file had only the 2 links used above: no further links to remove)")
    ck("  ... only the new and the re-linked page are left",
       sorted(b["Trigger"] for b in internal(lp_core.read_project(work)) if is_link(b)) ==
       sorted(["Select Scene:" + free_scene, "Select Scene:" + relink]))
    button0 = buttons[0]
    for label, bad in [("unknown profile", [{"link": True, "scene": free_scene, "prof": "No Such Profile"}]),
                       ("id that is not a page", [{"link": True, "scene": str(button0), "prof": profs[0]}]),
                       ("not a number", [{"link": True, "scene": "abc", "prof": profs[0]}]),
                       ("unlink a page with no link", [{"link": True, "scene": unlink, "prof": None}]),
                       ("same page twice", [{"link": True, "scene": free_scene, "prof": profs[0]},
                                            {"link": True, "scene": free_scene, "prof": profs[2]}])]:
        frozen = sha(work)
        r = push(bad)
        ck("refused: " + label + ", file unchanged", not r.get("ok") and sha(work) == frozen, r.get("error", "")[:40])
finally:
    ck("source file unchanged", sha(SOURCE) == source_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
