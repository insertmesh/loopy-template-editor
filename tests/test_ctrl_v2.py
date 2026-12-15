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


def refused_if_nothing_written(r):
    """2026-12-14 save overhaul: a bad item is now SKIPPED and listed (ok, file untouched) instead of refusing the whole
    save. These checks assert "that item is not written, the file is unchanged", so a result that wrote nothing but
    skipped something counts as the old refusal (the reasons are the old messages)."""
    if r.get("ok") and r.get("nothing") and r.get("skipped"):
        raise lp_core.PushError("; ".join(s["why"] for s in r["skipped"]))
    return r


def push(hw):
    p = lp_core.read_project(work)
    try:
        return refused_if_nothing_written(lp_push05.push(work, dict(p.token), {"hw": hw}, log=lambda *_: None))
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
        # deleted shapes: hidden in the view file, the control (and its numbers) stays in <key>.json
        dev_file = sdir / "apc_key25_mk2.json"
        dev_sha0 = sha(dev_file)
        shapes = json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8"))["shapes"]
        gone = ["pad_0", "pad_1", "knob_1"]
        res = ctrl_view.save_shapes(dev_name, shapes, None, gone + ["no_such_shape"])
        back = json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8"))
        ck("hidden: the deleted shapes' ids are stored under 'hidden' (unknown ids dropped, sorted)", back.get("hidden") == sorted(gone) and res["hidden"] == sorted(gone))
        ck("hidden: the shapes keep their place in 'shapes' (Restore needs them)", all(g in back["shapes"] and back["shapes"][g] == shapes[g] for g in gone))
        ck("hidden: the control file (MIDI numbers, mappings) is not touched", sha(dev_file) == dev_sha0)
        fd = ctrl_view.fresh_data([dev_name])
        ck("hidden: a restart / reopen reads the list again (fresh_data, load_views)", fd["views"][dev_name]["hidden"] == sorted(gone)
           and ctrl_view.load_views([dev_name])[dev_name]["hidden"] == sorted(gone))
        ck("hidden: every control is still listed with its number (nothing is removed from the device file)",
           {c["id"] for c in fd["pictures"][dev_name]["controls"]} >= set(gone))
        ctrl_view.save_shapes(dev_name, shapes, None)
        ck("hidden: saving without the list (older page) keeps it", json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8")).get("hidden") == sorted(gone))
        ctrl_view.save_numbers_batch([{"device": dev_name, "controls": [{"id": "pad_0", "type": "note", "number": 99, "channel": 1}], "offsets": None}])
        ck("hidden: saving numbers afterwards keeps the list and the shapes", json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8")).get("hidden") == sorted(gone))
        try:
            ctrl_view.save_shapes(dev_name, shapes, None, "pad_0")
            refused = False
        except ValueError:
            refused = True
        ck("hidden: a list that is not a list of ids is refused", refused)
        ctrl_view.save_shapes(dev_name, shapes, None, [])
        ck("hidden: Restore + save (empty list) removes the key", "hidden" not in json.loads(ctrl_view.view_file(dev_name).read_text(encoding="utf-8")))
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
                       ("unlink a page with no link", [{"link": True, "scene": unlink, "prof": None}])]:
        frozen = sha(work)
        r = push(bad)
        ck("refused: " + label + ", file unchanged", not r.get("ok") and sha(work) == frozen, r.get("error", "")[:40])
    # 2026-12-14 save overhaul: the same page linked twice: the first link is written, the second is skipped and listed
    frozen = sha(work)
    r = push([{"link": True, "scene": free_scene, "prof": profs[0]}, {"link": True, "scene": free_scene, "prof": profs[2]}])
    ck("same page twice: the first link is written, the second is skipped and listed",
       r.get("ok") and len(r.get("skipped") or []) == 1 and "listed twice" in r["skipped"][0]["why"] and sha(work) != frozen, json.dumps(r.get("skipped"))[:120])

    print("H) controller views: MPD232 banks, APC layers unchanged")
    import re as _re
    mv = json.loads((real_dir / "mpd232_view.json").read_text(encoding="utf-8"))
    bank_ids = [k["id"] for b in mv.get("banks", []) for k in b["keys"]]
    ck("MPD232 view has 7 bank shapes (4 pad + 3 control)",
       bank_ids == ["pad_bank_a", "pad_bank_b", "pad_bank_c", "pad_bank_d", "ctrl_bank_a", "ctrl_bank_b", "ctrl_bank_c"]
       and all(i in mv["shapes"] for i in bank_ids))
    ck("banks block parses (regexes compile, 2 banks)", len(mv["banks"]) == 2 and all(_re.compile(b["ids"]) for b in mv["banks"]))
    ck("bank ids match pads / knobs, switches, faders",
       _re.match(mv["banks"][0]["ids"], "pad_16") and _re.match(mv["banks"][1]["ids"], "fader_8") and not _re.match(mv["banks"][0]["ids"], "knob_1"))
    ck("bank buttons are no longer can't-map entries", not {n["id"] for n in mv["nomap"]} & {"pad_bank", "ctrl_bank"})
    ck("every bank shape id is used once (the user may add or delete other shapes)", len(bank_ids) == len(set(bank_ids)))
    av = json.loads((real_dir / "apc_key25_mk2_view.json").read_text(encoding="utf-8"))
    ck("APC view: one shift layerKey + 4 setKeys, no banks block",
       av["layers"]["layerKey"]["id"] == "shift" and len(av["layers"]["setKeys"]) == 4 and "banks" not in av)
    print("I) Save numbers (MIDI type / number / channel, bank offsets) on a copy of the controllers folder")
    all_real = {f.name: sha(f) for f in real_dir.glob("*.json")}
    ndir = tmp / "controllers_n"
    shutil.copytree(real_dir, ndir, ignore=shutil.ignore_patterns("images"))
    ctrl_view.CONTROLLER_DIR = ndir
    try:
        mp = "Akai MPD232"
        mfile, vfile = ndir / "mpd232.json", ndir / "mpd232_view.json"
        before = json.loads(mfile.read_text(encoding="utf-8"))
        old_text = mfile.read_text(encoding="utf-8")
        r = ctrl_view.save_numbers(mp, "pad_2", "cc", 99, 5)
        after = json.loads(mfile.read_text(encoding="utf-8"))
        a2 = next(c for c in after["controls"] if c["id"] == "pad_2")
        b2 = next(c for c in before["controls"] if c["id"] == "pad_2")
        ck("number save: valid write", r["ok"] and a2["message"]["type"] == "cc" and a2["message"]["number"] == 99 and a2["message"]["channel"] == 5)
        ck("  ... other message keys and other controls kept",
           a2["message"]["value"] == b2["message"]["value"] and a2["draw"] == b2["draw"]
           and [c for c in after["controls"] if c["id"] != "pad_2"] == [c for c in before["controls"] if c["id"] != "pad_2"]
           and {k: v for k, v in after.items() if k != "controls"} == {k: v for k, v in before.items() if k != "controls"})
        ck("  ... backup holds the old file byte-identically", (ndir / "mpd232.bak.json").read_text(encoding="utf-8") == old_text)
        ck("  ... same indent as before (1)", mfile.read_text(encoding="utf-8").startswith('{\n "device"'))
        ck("  ... strings '7' / '3' are accepted as numbers", ctrl_view.save_numbers(mp, "pad_2", "note", "7", "3")["ok"])
        ctrl_view.save_numbers(mp, "pad_2", b2["message"]["type"], b2["message"]["number"], b2["message"]["channel"])
        ck("  ... restoring the old values gives the original file text back", mfile.read_text(encoding="utf-8") == old_text)
        for label, args in [("type pc", ("pc", 5, 1)), ("type empty", ("", 5, 1)), ("number 128", ("cc", 128, 1)), ("number -1", ("cc", -1, 1)),
                            ("number 1.5", ("cc", 1.5, 1)), ("number True", ("cc", True, 1)), ("number text", ("cc", "x", 1)),
                            ("channel 0", ("cc", 5, 0)), ("channel 17", ("cc", 5, 17)), ("channel None", ("cc", 5, None))]:
            frozen = sha(mfile)
            try:
                ctrl_view.save_numbers(mp, "pad_2", *args)
                refused = False
            except ValueError:
                refused = True
            ck("refused: " + label + ", file unchanged", refused and sha(mfile) == frozen)
        for label, dev, cid in [("unknown device", "Nope 9000", "pad_2"), ("unknown id", mp, "pad_999"), ("id not a string", mp, 5)]:
            frozen = {f.name: sha(f) for f in ndir.glob("*.json")}
            try:
                ctrl_view.save_numbers(dev, cid, "cc", 5, 1)
                refused = False
            except ValueError:
                refused = True
            ck("refused: " + label + ", nothing written", refused and frozen == {f.name: sha(f) for f in ndir.glob("*.json")})
        # bank offsets
        vbefore = json.loads(vfile.read_text(encoding="utf-8"))
        offs = [[0, 20, 40, 60], [0, 24, 48]]
        r = ctrl_view.save_numbers(mp, "pad_2", b2["message"]["type"], b2["message"]["number"], b2["message"]["channel"], offs)
        vafter = json.loads(vfile.read_text(encoding="utf-8"))
        ck("bank offsets written into the view file", r["ok"] and [[k.get("numOffset", 0) for k in b["keys"]] for b in vafter["banks"]] == offs)
        ck("  ... other keys of the view file kept",
           vafter["shapes"] == vbefore["shapes"] and vafter["crop"] == vbefore["crop"] and vafter["nomap"] == vbefore["nomap"]
           and [[(k["id"], k["label"]) for k in b["keys"]] for b in vafter["banks"]] == [[(k["id"], k["label"]) for k in b["keys"]] for b in vbefore["banks"]]
           and [b["ids"] for b in vafter["banks"]] == [b["ids"] for b in vbefore["banks"]])
        ck("  ... view backup written", (ndir / "mpd232_view.bak.json").is_file())
        for label, bad in [("wrong bank count", [[0, 1, 2, 3]]), ("wrong key count", [[0, 1, 2], [0, 24, 48]]),
                           ("offset 200", [[0, 200, 0, 0], [0, 24, 48]]), ("offset text", [[0, "a", 0, 0], [0, 24, 48]]), ("not a list", "x")]:
            frozen = {f.name: sha(f) for f in ndir.glob("*.json")}
            try:
                ctrl_view.save_numbers(mp, "pad_2", "note", 36, 1, bad)
                refused = False
            except ValueError:
                refused = True
            ck("refused: bank offsets " + label + ", nothing written", refused and frozen == {f.name: sha(f) for f in ndir.glob("*.json")})
        try:
            ctrl_view.save_numbers("APC Key 25 mk2 Control", "knob_1", "cc", 5, 1, [[0]])
            refused = False
        except ValueError:
            refused = True
        ck("refused: offsets for a device without banks", refused)
        apc = ndir / "apc_key25_mk2.json"
        apc_before = json.loads(apc.read_text(encoding="utf-8"))
        first = apc_before["controls"][0]
        ctrl_view.save_numbers("APC Key 25 mk2 Control", first["id"], "note", 10, 2)
        apc_after = json.loads(apc.read_text(encoding="utf-8"))
        ck("APC file: only that control changed", apc_after["controls"][0]["message"]["number"] == 10
           and apc_after["controls"][1:] == apc_before["controls"][1:])
        pics = ctrl_view.load_pictures(["APC Key 25 mk2 Control"])["APC Key 25 mk2 Control"]["controls"]
        ck("matching reads the new number right away (load_pictures)", any(c["id"] == first["id"] and c["num"] == 10 and c["ch"] == 2 for c in pics))
        fd = ctrl_view.fresh_data([mp, "APC Key 25 mk2 Control"])
        ck("fresh_data returns the saved offsets and shapes (stale-copy fix)",
           [k.get("numOffset", 0) for k in fd["views"][mp]["banks"][0]["keys"]] == offs[0] and mp in fd["pictures"])
    finally:
        ctrl_view.CONTROLLER_DIR = real_dir
    ck("the real controller files were not touched", all_real == {f.name: sha(f) for f in real_dir.glob("*.json")})

    print("J) wiring: server routes, editor fields, stale-cache fix, copy / paste")
    srv = (HERE.parent / "editor" / "editor_server.py").read_text(encoding="utf-8")
    js = (HERE.parent / "editor" / "lib" / "ctrl_v2.js").read_text(encoding="utf-8")
    ck("server: no immediate number route any more (numbers travel with the normal save)", '"/api/ctrl_numbers"' not in srv and "/api/ctrl_numbers" not in js)
    ck("server: payload key 'numbers' allowed; numbers_check before, save_numbers_batch after the project push",
       '"numbers")' in srv and srv.count("nums, num_skipped = numbers_check(req)") == 3 and "ctrl_view.save_numbers_batch(" in srv and "ctrl_view.check_numbers(" in srv)
    ck("server: /ctrl2/data route serves fresh_data", '"/ctrl2/data"' in srv and "ctrl_view.fresh_data(" in srv)
    ck("JS: type / number / channel fields and an Apply button, no Save numbers button, no fetch of numbers",
       all(x in js for x in ('id="numType"', 'id="numNum"', 'id="numCh"', 'id="numApply"')) and "numSave" not in js and "saveNumbers" not in js)
    ck("JS: multi-select editor, natural order, fill up / down, over-127 flag, Shift / Ctrl click and marquee add",
       all(x in js for x in ('id="mnApply"', "function naturalCmp", "function multiPlan", 'value="up"', 'value="down"', "over 127", "e.ctrlKey||e.metaKey", "add:ev.shiftKey||ev.ctrlKey||ev.metaKey"))
       and "API.stageNumbers(" in js and "multiEditor()" in js and "!ws.length && !st.mode" in js)
    ck("JS: bank offset inputs and duplicate warning", 'data-bk="' in js and "is used by" in js and "stay on the old number" in js)
    ck("JS: multi editor fields are emptied for another selection and after Apply", "st.multiKey!==selKey" in js and js.count("st.multi=null") == 2)
    ck("JS: fetches fresh views before building DEVICES", "/ctrl2/data" in js and js.index("/ctrl2/data") < js.index("const DEVICES"))
    ck("JS: copy / paste (Ctrl+C, Ctrl+V, menu)", all(x in js for x in ("function copyShapes", "function pasteShapes", 'k==="copy"', 'it("paste"')))
    ck("JS: saved shapes without a control come back as new shapes", "d.shapes0[id].custom=true" in js)
    ck("JS: order choice (click / picture / pad number), picture sort with a row tolerance, new numbers on the picture",
       all(x in js for x in ('id="mnOrder"', "function pictureSort", "function defaultOrder", "function activeNumPrev", "newnum", "st.orderPicked")))
    ck("JS: Delete deletes shapes in every mode (Backspace only in Edit shapes), not while typing; hidden ids saved and restored",
       'function stageOutsideEdit' in js and 'e.key==="Delete"||e.key==="Backspace"' in js and "!typing" in js and "function deleteSelectedShapes" in js
       and "function restoreShapes" in js and "function undoShapes" in js and "hidden:[...st.hidden[d.key]]" in js and 'id="restoreBtn"' in (HERE.parent / "editor" / "lib" / "ctrl_v2.html").read_text(encoding="utf-8"))
    ck("server: /api/ctrl_shapes passes the hidden list on", 'req.get("hidden")' in srv)
    print("K) numbers in the normal save: payload key, server writes them after the project save, page pending state")
    import threading, http.client, importlib
    from http.server import ThreadingHTTPServer
    sys.path.insert(0, str(HERE.parent / "editor"))
    es = importlib.import_module("editor_server")
    real_dir = ctrl_view.CONTROLLER_DIR
    all_real = {f.name: sha(f) for f in real_dir.glob("*.json")}
    kdir = tmp / "controllers_k"
    shutil.copytree(real_dir, kdir, ignore=shutil.ignore_patterns("images"))
    ctrl_view.CONTROLLER_DIR = kdir
    kproj = tmp / "k.lpproj"
    shutil.copy2(SOURCE, kproj)
    mp = "Akai MPD232"
    nums = [{"device": mp, "controls": [{"id": "pad_%d" % i, "type": "note", "number": 35 + i, "channel": 10} for i in range(1, 17)], "offsets": None}]
    srvr = ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srvr.serve_forever, daemon=True).start()
    def post(body, path="/api/push"):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=120)
        c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", "X-TE": "1"})
        r = json.loads(c.getresponse().read()); c.close(); return r
    def kstate():
        pk = lp_core.read_project(kproj)
        es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = kproj, dict(pk.token), 41
    kfiles = lambda: {f.name: sha(f) for f in kdir.glob("*.json")}  # noqa: E731
    try:
        kstate(); pk = lp_core.read_project(kproj)
        ck("a project is open for the in-process server test", pk.build == lp_core.SUPPORTED_BUILD)
        proj0, ctl0 = sha(kproj), kfiles()
        r = post({"loadId": 41, "edits": {}, "actions": {}, "added": [], "deleted": [], "numbers": nums})
        mnow = json.loads((kdir / "mpd232.json").read_text(encoding="utf-8"))
        ck("numbers-only save works (no 'Nothing to write')", r.get("ok") is True and "Nothing to write" not in json.dumps(r), json.dumps(r)[:200])
        ck("  ... report lines like other save steps", any("Controller numbers written: 16 control(s)" in x for x in r.get("steps", [])) and any("Project file" in x for x in r["steps"]))
        ck("  ... pad_1 / pad_16 written (36 / 51, channel 10) in the temp controllers", [(c["message"]["number"], c["message"]["channel"]) for c in mnow["controls"] if c["id"] in ("pad_1", "pad_16")] == [(36, 10), (51, 10)])
        ck("  ... the .lpproj itself is untouched, the old controller file kept as *.bak.json", sha(kproj) == proj0 and (kdir / "mpd232.bak.json").is_file())
        ck("  ... numbers-only save does not move the project's loadId", es.STATE["loadId"] == 41)
        # project change + numbers: numbers are written after the project push
        shutil.copytree(real_dir, tmp / "ctl_reset", ignore=shutil.ignore_patterns("images"), dirs_exist_ok=True)
        for f in (tmp / "ctl_reset").glob("*.json"):
            shutil.copy2(f, kdir / f.name)
        kstate(); proj0, ctl0 = sha(kproj), kfiles()
        key2 = next(k for k in sorted(pk.hw) if k[0] == "01-Clips" and "APC" in k[1])
        btn = next(i for i, (tt, _) in sorted(pk.objs.items()) if tt == "ButtonWidget")
        good = {"set": True, "prof": key2[0], "dev": key2[1], "trig": "90687f#0001", "actions": [{"make": "trigger", "subj": "#%d" % btn, "wa": "Press"}]}
        r = post({"loadId": 41, "hw": [good], "numbers": nums})
        ck("project change + numbers: both written, steps list project steps and the numbers line",
           r.get("ok") is True and sha(kproj) != proj0 and any("Controller numbers written" in x for x in r["steps"]) and any("Build check" in x for x in r["steps"]), json.dumps(r)[:200])
        ck("  ... loadId moves on (the page must reload after a project write)", es.STATE["loadId"] == 42 and r.get("loadId") == 42)
        ck("  ... the controller file really has the numbers", json.loads((kdir / "mpd232.json").read_text(encoding="utf-8"))["controls"][1]["message"]["number"] == 37)
        # a failed project save writes no numbers
        for f in (tmp / "ctl_reset").glob("*.json"):
            shutil.copy2(f, kdir / f.name)
        kstate(); proj0, ctl0 = sha(kproj), kfiles()
        # a save that STOPS as a whole (the project file changed on disk since it was loaded) writes no numbers either
        es.STATE["token"]["size"] += 1
        r = post({"loadId": 41, "hw": [good], "numbers": nums})
        ck("project save stopped (file changed on disk) -> nothing written, numbers NOT written either",
           r.get("ok") is False and r.get("kept") is True and sha(kproj) == proj0 and kfiles() == ctl0, json.dumps(r)[:200])
        kstate()
        # 2026-12-14 save overhaul: a bad hw item is SKIPPED and listed; the numbers still go out (the project save succeeded)
        badp = dict(good, trig="90697f#0002")                       # note with bank suffix: skipped by the writer
        r = post({"loadId": 41, "hw": [badp], "numbers": nums})
        ck("one bad project item is skipped + listed, the save succeeds, numbers are written",
           r.get("ok") is True and r.get("nothing") is True and len(r.get("skipped", [])) == 1 and any("Controller numbers written" in x for x in r["steps"])
           and sha(kproj) == proj0 and kfiles() != ctl0, json.dumps(r)[:300])
        for f in (tmp / "ctl_reset").glob("*.json"):
            shutil.copy2(f, kdir / f.name)
        kstate(); ctl0 = kfiles()
        bad_nums = [{"device": mp, "controls": [{"id": "pad_1", "type": "note", "number": 36, "channel": 10}, {"id": "pad_2", "type": "note", "number": 200, "channel": 10}], "offsets": None}]
        r = post({"loadId": 41, "hw": [good], "numbers": bad_nums})
        mnow = json.loads((kdir / "mpd232.json").read_text(encoding="utf-8"))
        pm = {c["id"]: c["message"]["number"] for c in mnow["controls"] if c["id"] in ("pad_1", "pad_2")}
        ck("one bad number (200) is skipped + listed: the project change and the good number are written",
           r.get("ok") is True and any("pad_2" in s["what"] and s["kind"] == "error" for s in r.get("skipped", []))
           and pm["pad_1"] == 36 and pm["pad_2"] != 200, json.dumps(r)[:300])
        for f in (tmp / "ctl_reset").glob("*.json"):
            shutil.copy2(f, kdir / f.name)
        kstate(); proj0, ctl0 = sha(kproj), kfiles()
        r = post({"loadId": 41, "numbers": [{"device": mp, "controls": [{"id": "pad_1", "type": "note", "number": 36, "channel": 10}], "offsets": None},
                                            {"device": "Nope 9000", "controls": [{"id": "x", "type": "cc", "number": 1, "channel": 1}], "offsets": None}]})
        ck("an unknown device is skipped + listed, the other device's numbers are written", r.get("ok") is True
           and any("Nope 9000" in s["what"] for s in r.get("skipped", [])) and kfiles() != ctl0, json.dumps(r)[:300])
        for f in (tmp / "ctl_reset").glob("*.json"):
            shutil.copy2(f, kdir / f.name)
        kstate(); ctl0 = kfiles()
        r = post({"loadId": 999, "numbers": nums})
        ck("stale page (wrong loadId): refused, numbers not written", r.get("ok") is False and kfiles() == ctl0)
        try:
            ctrl_view.save_numbers_batch([{"device": mp, "controls": [{"id": "pad_1", "type": "note", "number": 36, "channel": 10}], "offsets": None},
                                          {"device": mp, "controls": [], "offsets": None}])
            dup = False
        except ValueError:
            dup = True
        ck("the same controller listed twice is refused", dup and kfiles() == ctl0)
        # bank offsets travel in the same entry
        r = post({"loadId": 41, "numbers": [{"device": mp, "controls": [], "offsets": [[0, 17, 33, 49], [0, 25, 49]]}]})
        vv = json.loads((kdir / "mpd232_view.json").read_text(encoding="utf-8"))
        ck("offsets-only entry writes the view file", r.get("ok") is True and [k.get("numOffset", 0) for k in vv["banks"][0]["keys"]] == [0, 17, 33, 49])
        # save as: the numbers are validated before the native dialog would open
        # Save as: the numbers are checked before the (native) dialog; here the dialog is answered with "cancelled"
        es.native_pick = lambda *a, **k: ""
        r = post({"loadId": 41, "numbers": bad_nums}, "/api/save_as")
        ck("Save as checks the numbers up front, then goes on to the dialog (bad entries are skipped, not refused)", r.get("cancelled") is True)
    finally:
        srvr.shutdown(); srvr.server_close()
        ctrl_view.CONTROLLER_DIR = real_dir
    ck("the real controller files were not touched (hashes before / after)", all_real == {f.name: sha(f) for f in real_dir.glob("*.json")})

    print("L) page side: payload key, changes list, session, undo, discard, Controllers view (node, stubbed DOM)")
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    npg = (HERE.parent / "editor" / "lib" / "ctrl_numbers_page.js").read_text(encoding="utf-8")
    ck("page: generated from make_page.py with the numbers script and the revert case",
       "function teNumStage(" in page and 'c.rev == "num"' in page and "function teNumRevert(" in page and "ctrl_numbers_page.js" in (HERE.parent / "editor" / "lib" / "make_page.py").read_text(encoding="utf-8"))
    ck("page: payload.numbers and Changes rows (a save with numbers only is handled by the draft flow: they are Changes entries)",
       "P.numbers = list" in npg and 'rev:"num"' in npg and "E.ctrlNums" in npg and "go.disabled" not in npg)
    import subprocess, os
    node = shutil.which("node")
    if node:
        dj = tmp / "ctrl_data.json"
        dj.write_text(json.dumps(ctrl_view.fresh_data(["Akai MPD232"])), encoding="utf-8")
        run = subprocess.run([node, str(HERE / "ctrl_numbers_harness.js"), str(dj), str(HERE.parent / "editor" / "lib")], capture_output=True, text=True, encoding="utf-8")
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("node: " + line[5:], line.startswith("PASS "), line)
        ck("node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])
        for name in ("ctrl_v2.js", "ctrl_numbers_page.js"):
            ck("node --check " + name, subprocess.run([node, "--check", str(HERE.parent / "editor" / "lib" / name)], capture_output=True).returncode == 0)
    else:
        ck("node is installed (needed for the stubbed-DOM checks)", False)
finally:
    ck("source file unchanged", sha(SOURCE) == source_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
