"""One file per controller (.tecontroller): the converter keeps all data, a broken file gives a message, the list of shown controllers
and the Add / Remove routes of the server work on a temporary copy of the controllers folder (the real folder is never written)."""
import json, shutil, sys, tempfile
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import ctl_testlib as TL  # noqa: E402
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import controller_files as CF, convert_controllers as CC, ctrl_view  # noqa: E402

fails = 0
def ck(name, ok, info=""):
    global fails
    print(("  ok    " if ok else "  FAIL  ") + name + ("" if ok else "   " + str(info)[:300]))
    if not ok:
        fails += 1

SRC = HERE.parent / "controllers"
tmp = Path(tempfile.mkdtemp(prefix="te_ctl_"))
try:
    old = tmp / "old"; old.mkdir()
    for f in SRC.iterdir():                       # only the old json pairs and the images: the converter must make every file from them
        if f.is_file() and f.suffix == ".json" and f.name != "controllers.list.json":   # the list of loaded controllers is no controller
            shutil.copy2(f, old / f.name)
    shutil.copytree(SRC / "images", old / "images")
    before = {f.name: TL.sha(f) for f in old.glob("*.json")}
    new = tmp / "new"
    done, skipped = CC.main(old, new)
    print("A) the converter")
    keys = sorted(f.stem for f in old.glob("*.json") if not f.name.endswith("_view.json") and ".bak." not in f.name)
    ck("every controller of the folder gets a file", sorted(d[:-len(CF.EXT)] for d in done) == keys, done)
    ck("the old files are not changed", before == {f.name: TL.sha(f) for f in old.glob("*.json")})
    for k in keys:
        e = TL.read(new, k)
        oc = json.loads((old / (k + ".json")).read_text(encoding="utf-8"))
        ck(k + ": the controller data is carried over unchanged", e["ctl"] == oc)
        vp = old / (k + "_view.json")
        if vp.is_file():
            ov = json.loads(vp.read_text(encoding="utf-8")); layers = ov.pop("layers", None); nv = dict(e["view"])
            nb = nv.pop("banks", None)
            if not layers:
                ck(k + ": the view data is carried over unchanged", e["view"] == ov)
            else:
                ck(k + ": the view data is carried over; the layers became banks", nv == ov and nb and not e["view"].get("layers"))
            ck(k + ": the photo is inside", ov.get("img") in e["photos"] and e["photos"][ov["img"]] == (old / "images" / ov["img"]).read_bytes())
        else:
            ck(k + ": no view, no photo", e["view"] is None)
        ck(k + ": it names the MIDI device it answers to", bool(e["match"]))
    ck("the converter can run again on its own output folder and gives the same bytes", CC.main(old, new)[0] == done and
       all(TL.sha(new / d) for d in done))

    print("B) reading, broken and missing files")
    f = new / "broken.tecontroller"; f.write_bytes(b"not a zip")
    CF._CACHE.clear(); CF._PROBLEMS.clear()
    ents = CF.entries(new); pr = CF.problems(new)
    ck("a broken file is left out of the list and has a short message (no crash)", "broken" not in ents and "broken.tecontroller" in pr and len(pr["broken.tecontroller"]) < 90, pr)
    try:
        CF.parse(b"")
        ck("an empty file raises the short error", False)
    except CF.ControllerFileError as ex:
        ck("an empty file raises the short error", "not a readable" in str(ex), ex)
    ck("an unknown device finds no file", CF.find(new, "no such device") is None)
    f.unlink()
    e = CF.find(new, "mpd232")
    CF.write(e, e["ctl"], e["view"])
    ck("... the backup is a .bak.tecontroller", (new / "mpd232.bak.tecontroller").is_file())

    print("C) the list of shown controllers and Add / Remove")
    ctrl_view.CONTROLLER_DIR = new
    CF._CACHE.clear(); CF._PROBLEMS.clear()
    allk = sorted(CF.entries(new))
    ck("no list file: every controller of the folder is shown", sorted(ctrl_view.shown_keys()) == allk)
    m = ctrl_view.list_remove("nanokontrol2")
    ck("Remove takes it off the list only, the file stays", "nanokontrol2" not in [x["key"] for x in m["shown"]] and (new / "nanokontrol2.tecontroller").is_file() and
       "nanokontrol2" in [x["key"] for x in m["available"]])
    ck("... the list is kept in a small file beside the controllers", json.loads((new / ctrl_view.LIST_FILE).read_text(encoding="utf-8"))["shown"] == [k for k in allk if k != "nanokontrol2"])
    ck("a removed controller gives no row (not even for its MIDI device), a listed one keeps its device row", "nanokontrol2" not in ctrl_view.visible_names(["nanoKONTROL2 SLIDER/KNOB"]) and "nanoKONTROL2 SLIDER/KNOB" not in ctrl_view.visible_names(["nanoKONTROL2 SLIDER/KNOB"]) and ctrl_view.visible_names(["MPD232 Port A"]) == ["MPD232 Port A", "apc_key25_mk2"], ctrl_view.visible_names(["MPD232 Port A"]))
    m = ctrl_view.list_add("nanokontrol2")
    ck("Add puts a controller of the folder back on the list", "nanokontrol2" in [x["key"] for x in m["shown"]] and [x["key"] for x in m["available"]] == ["circuit_tracks", "haken_slim21"], m["available"])
    ck("Add lists the controllers of the folder that are not in the dropdown, also those without a photo", [x["key"] for x in ctrl_view.controller_menu([])["available"]] == ["circuit_tracks", "haken_slim21"])
    ck("... also when a project device answers to it (a controller without a photo has no row yet)", "circuit_tracks" in [x["key"] for x in ctrl_view.controller_menu(["Circuit Tracks"])["available"]])
    m = ctrl_view.list_add("circuit_tracks")
    ck("... once added, the project device gets its row and it is not offered again", "Circuit Tracks" in ctrl_view.visible_names(["Circuit Tracks"]) and "circuit_tracks" not in [x["key"] for x in ctrl_view.controller_menu(["Circuit Tracks"])["available"]] and "Circuit Tracks" in ctrl_view.load_views(ctrl_view.visible_names(["Circuit Tracks"])))
    ck("a controller without a photo can be added: it gets a row (by file key), without photo and shapes", "circuit_tracks" in ctrl_view.visible_names([]) and "circuit_tracks" not in [x["key"] for x in m["available"]])
    v = ctrl_view.load_views(ctrl_view.visible_names([])).get("circuit_tracks")
    ck("... its view is empty (no photo, no shapes, no banks) and its controller data is there", v and v["img"] == "" and v["shapes"] == {} and v["banks"] == [] and v["ctl"] == "circuit_tracks" and "circuit_tracks" in ctrl_view.load_pictures(["circuit_tracks"]))
    m = ctrl_view.list_remove("circuit_tracks")
    ck("... and Remove takes it out again", "circuit_tracks" not in ctrl_view.visible_names([]) and "circuit_tracks" in [x["key"] for x in m["available"]])
    try:
        ctrl_view.list_add("nothing")
        ck("adding a file that is not in the folder is refused", False)
    except ValueError as ex:
        ck("adding a file that is not in the folder is refused", "not in the controllers folder" in str(ex))
    raw = (new / "mpd232.tecontroller").read_bytes()
    r = ctrl_view.add_controller_file(raw, "mpd232.tecontroller")
    ck("a file with an existing name is not copied without being told to", r["ok"] and r["existed"] and not r["replaced"] and (new / "mpd232.tecontroller").read_bytes() == raw, r)
    r = ctrl_view.add_controller_file(raw, "mpd232.tecontroller", True)
    ck("... with replace it is", r["ok"] and r["replaced"], r)
    other = CF.build("Mine", ["my box"], {"device": "Mine", "controls": []}, None, {})
    r = ctrl_view.add_controller_file(other, "mine.tecontroller")
    ck("a new file is copied into the folder and listed", r["ok"] and not r["existed"] and (new / "mine.tecontroller").is_file() and "mine" in ctrl_view.shown_keys(), r)
    r = ctrl_view.add_controller_file(b"junk", "junk.tecontroller")
    ck("a file that is no controller is refused with a message, nothing is copied", not r["ok"] and r.get("error") and not (new / "junk.tecontroller").exists(), r)
    ck("a listed controller with a photo that no project device matches appears under its file key", ctrl_view.visible_names([]) == ["apc_key25_mk2", "mpd232", "nanokontrol2", "mine"], ctrl_view.visible_names([]))
    ck("a device the controller file names finds its file", (CF.find(new, "my box") or {}).get("key") == "mine")
finally:
    shutil.rmtree(tmp, ignore_errors=True)
print("%d failed" % fails)
sys.exit(1 if fails else 0)
