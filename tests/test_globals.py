r"""R9 test: global controller profiles (read, edit, write a COPY). Run: py -3 -I -X utf8 test_globals.py
Uses the two exports in TEMPLATES\ (Globals Apc25, GlobalNanoKorg) and Lp8x5_Test_R8.lpproj for names. Writes only to a temp folder."""
import hashlib
import plistlib
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import global_profiles as gp  # noqa: E402

T = HERE.parent.parent / "TEMPLATES"
APC, NANO, PROJ = T / "Globals Apc25.lpcontrolprofile.zip", T / "GlobalNanoKorg.lpcontrolprofile.zip", T / "Lp8x5_Test_R8.lpproj"
# 25_fixes: this suite needs private sample files (not in the repo, not in tests\samples): skip cleanly without them
_missing = [f.name for f in (APC, NANO, PROJ) if not f.exists()]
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


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def refuses(fn, label):
    try:
        fn()
    except lp_core.PushError as ex:
        ck("refused: " + label, True, str(ex)[:55])
    else:
        ck("refused: " + label, False)


shas = {p: sha(p) for p in (APC, NANO, PROJ)}
tmp = Path(tempfile.mkdtemp(prefix="te_glob_"))
try:
    proj = lp_core.read_project(PROJ)
    g = gp.load(APC)
    rows = gp.describe(g, proj)
    ck("Apc25: name + device read", g["name"] == "Globals Apc25" and "APC" in g["device"], g["device"])
    ck("Apc25: %d bindings read" % len(rows), len(rows) == 18)
    shift = [r for r in rows if r["trig"].endswith("#0001")]
    ck("Apc25: %d Shift bindings (top row)" % len(shift), len(shift) >= 10)
    r24 = next(r for r in rows if r["trig"] == "90247f#0001")
    t = r24["actions"][0]["target"]
    ck("90247f#0001 -> LPButtonWidget:0:2 resolves to the 3rd button of page 1", t["pos"] == ["ButtonWidget", 0, 2] and t["id"] == 11822, str(t))
    ck("  its title is read from the project", t["title"] == "Retro record", t["title"])
    sc = [r for r in rows if r["actions"][0]["id"] == "Scene Activate"]
    ck("Scene Activate bindings shown read-only", sc and not sc[0]["actions"][0]["editable"])
    gn = gp.load(NANO)
    ck("NanoKorg: read (%d bindings)" % len(gn["plist"]["Bindings"]), len(gn["plist"]["Bindings"]) > 20 and "nano" in gn["device"].lower())

    out, lines = gp.write_copy(g, [{"trig": "90247f#0001", "actions": [{"keep": 0, "pos": ["ButtonWidget", 0, 4], "wa": "Toggle"}]}], tmp, proj)
    ck("written as the package folder 'Globals Apc25_edited.lpcontrolprofile', no zip",
       out.is_dir() and out.name == "Globals Apc25_edited.lpcontrolprofile"
       and not (tmp / "Globals Apc25_edited.lpcontrolprofile.zip").exists(), out.name)
    with zipfile.ZipFile(APC) as zo:
        dev = zo.namelist()[1].split("/", 1)[1]
    ck("  folder holds exactly the one device file, same file name as Loopy's", [x.name for x in out.iterdir()] == [dev])
    g2 = gp.load(out)
    ck("  read back: profile name = the folder name", g2["name"] == "Globals Apc25_edited")
    b = next(b for b in g2["plist"]["Bindings"] if b["Trigger"] == "90247f#0001")
    ck("  target + widget action changed", b["Actions"][0]["Subject"] == "LPButtonWidget:0:4" and b["Actions"][0]["Parameters"]["Widget Action"] == "Toggle")
    others_same = [x for x in g["plist"]["Bindings"] if x["Trigger"] != "90247f#0001"] == [x for x in g2["plist"]["Bindings"] if x["Trigger"] != "90247f#0001"]
    ck("  every other binding identical", others_same)
    ck("  header keys (Device, Device Name, Type) identical", all(g["plist"][k] == g2["plist"][k] for k in ("Device", "Device Name", "Type")))
    refuses(lambda: gp.write_copy(g, [{"trig": "90247f#0001", "remove": True}], tmp, proj), "same name again (never overwrites)")
    refuses(lambda: gp.write_copy(g, [], tmp, proj, target="Globals Apc25"), "the original's own name")
    refuses(lambda: gp.write_copy(g, [], tmp, proj, target="a/b"), "a name with a slash")
    out2, _ = gp.write_copy(g, [{"trig": "90247f#0001", "remove": True}], tmp, proj, target="Apc Remove Test")
    ck("binding removed (own target name)", all(x["Trigger"] != "90247f#0001" for x in gp.load(out2)["plist"]["Bindings"]))
    out3, _ = gp.write_copy(g, [{"trig": "90007f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 0], "wa": "Press"}]}], tmp, proj, target="Apc Add Test")
    nb = [x for x in gp.load(out3)["plist"]["Bindings"] if x["Trigger"] == "90007f#0001"]
    ck("new Shift binding on a free pad added", len(nb) == 1 and nb[0]["Actions"][0]["Subject"] == "LPButtonWidget:0:0")
    out4, _ = gp.write_copy(gn, [{"trig": "b0297f", "actions": [{"keep": 0}]}], tmp, proj)
    ck("NanoKorg: a no-change 'keep' edit gives an identical plist", gp.load(out4)["plist"] == gn["plist"])
    ck("NanoKorg: written plist bytes = Loopy's own bytes (same XML layout)",
       next(out4.iterdir()).read_bytes() == zipfile.ZipFile(NANO).read(zipfile.ZipFile(NANO).namelist()[1]))
    g5 = gp.load(out4)
    ck("a package folder reads back like the zip (name from the folder)", g5["name"] == "GlobalNanoKorg_edited" and g5["plist"] == gn["plist"])

    print("Index rule against Samuel's ground truth (R11)")
    a34 = next(r for r in rows if r["trig"] == "90227f#0001")["actions"][0]["target"]
    ck("A#1 + Shift (90227f#0001) -> the bell", a34["title"] == "🔔", a34["title"])
    ck("C2 + Shift (90247f#0001) -> Retro record", t["title"] == "Retro record")
    rn = gp.describe(gn, proj)
    faders = [r["actions"][0]["target"]["title"] for r in rn if r["trig"] in ["b00%d" % k for k in range(8)]]
    ck("nanoKONTROL faders 1-8 -> the group faders Pads..Perc on page 2, in order",
       faders == ["Pads", "Keys", "Vox", "Guit", "Lead", "Bass", "Drums", "Perc"], str(faders))
    E = lambda edits: gp.apply_edits(g, edits, proj)  # noqa: E731
    refuses(lambda: E([{"trig": "90247f#0001", "actions": [{"keep": 0, "pos": ["ButtonWidget", 0, 99]}]}]), "page has no 100th button")
    refuses(lambda: E([{"trig": "90247f#0001", "actions": [{"keep": 0, "pos": ["ButtonWidget", 99, 0]}]}]), "no such page")
    refuses(lambda: E([{"trig": "90247f#0001", "actions": [{"keep": 0, "wa": "Value"}]}]), "Value on a button")
    refuses(lambda: E([{"trig": "90247f#0001", "actions": [{"keep": 5}]}]), "action that does not exist")
    refuses(lambda: E([{"trig": "9000ff#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 0], "wa": "Press"}]}]), "a trigger form it may not create")
    refuses(lambda: E([{"trig": "90247f#0001", "remove": True}, {"trig": "90247f#0001", "remove": True}]), "same trigger twice")
    refuses(lambda: E([{"trig": "90527f", "actions": [{"keep": 0, "pos": ["ButtonWidget", 0, 0]}]}]), "retarget a Scene Activate")
    refuses(lambda: E([{"trig": "90727f#0001", "remove": True}]), "remove a binding that is not there")
    refuses(lambda: E([{"trig": "90247f#0001", "actions": [{"keep": 0, "pos": ["TrackWidget", 0, 0]}]}]), "target type that is not a widget")
finally:
    ck("originals + project unchanged", all(sha(p) == s for p, s in shas.items()))
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
