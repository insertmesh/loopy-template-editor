"""25_fixes item 10: a save can ADD a mapping to a global controller profile (2026-12-15: written under its own name after a backup).

Runs on the neutral demo file (tests/samples/TE_Demo.lpproj), so it also runs in a clean clone:
a scratch global profile is made from the demo's APC CoreMIDISource row (never a user's real profile), then the
Add path (global_profiles.prepare + commit with {"make": "trigger"}) is exercised and its refusals checked.
Run:  py -3 -I -X utf8 test_globals_add.py [project.lpproj]
"""
import plistlib
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
import global_profiles as G  # noqa: E402
import lp_core  # noqa: E402
import profile_ops  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)

fails = 0
n = 0


def ck(label, cond, extra=""):
    global fails, n
    n += 1
    if not cond:
        fails += 1
    print(("  ok    " if cond else "  FAIL  ") + label + (("  " + str(extra)) if extra and not cond else ""))


def refused(fn):
    try:
        fn()
    except lp_core.PushError as e:
        return str(e) or True
    return False


p = lp_core.read_project(SOURCE)
pages = G.page_map(p)
tmp = Path(tempfile.mkdtemp(prefix="te_gadd_"))
try:
    print("A) a scratch global profile from the demo's APC device row")
    dev, head = next((d, h) for d, h in profile_ops.midi_devices(p.objs).items() if "APC Key 25 mk2 Control" in d)
    base = tmp / "Scratch.lpcontrolprofile"
    base.mkdir()
    plist0 = dict(head, Bindings=[{"Trigger": "90207f#0001", "Actions": [{"Identifier": "Trigger Widget",
              "Parameters": {"Widget Action": "Press"}, "Subject": "LPButtonWidget:0:0", "Timing": "Sequential"}]}])
    (base / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(plist0, fmt=plistlib.FMT_XML, sort_keys=True))
    g = G.load(base)
    ck("it loads as a global profile", g["name"] == "Scratch" and g["device"] == "APC Key 25 mk2 Control")
    before = (base / f"{dev}.controllerprofile").read_bytes()

    print("B) Add a mapping (what the page sends)")
    btns = pages[0]["by_type"]["ButtonWidget"]
    grid = next((i for i, pg in enumerate(pages) if pg["by_type"].get("ButtonGridWidget")), None)
    edits = [{"trig": "90217f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 1], "wa": "Press"}]},
             {"trig": "r:b031#0002", "actions": [{"make": "trigger", "pos": ["SliderWidget", 0, 0], "wa": "Value"}]}]
    if grid is not None:
        edits.append({"trig": "h:9022", "actions": [{"make": "trigger", "pos": ["ButtonGridWidget", grid, 0], "wa": "Press#1"}]})
    plan = G.prepare(base, G.token_of(base))
    lines, note = G.commit(plan, edits, p)
    got = plistlib.loads((base / f"{dev}.controllerprofile").read_bytes())
    trig = {b["Trigger"]: b["Actions"] for b in got["Bindings"]}
    ck("written under its own name, no _edited copy, the old file is in archive\\", sorted(x.name for x in tmp.iterdir() if not x.name.startswith(".")) == ["Scratch.lpcontrolprofile", "archive"]
       and (plan["backup"] / f"{dev}.controllerprofile").read_bytes() == before)
    ck("the old mapping is kept", trig.get("90207f#0001") == plist0["Bindings"][0]["Actions"])
    ck("Shift + pad -> button 2 on page 1", trig.get("90217f#0001") == [{"Identifier": "Trigger Widget",
       "Parameters": {"Widget Action": "Press"}, "Subject": "LPButtonWidget:0:1", "Timing": "Sequential"}])
    ck("VOLUME-bank knob -> slider 1 on page 1", trig.get("r:b031#0002", [{}])[0].get("Subject") == "LPSliderWidget:0:0")
    if grid is not None:
        ck("held pad -> grid cell 2", trig.get("h:9022", [{}])[0].get("Parameters") == {"Widget Action": "Press#1"})
    ck("the header (Device, Device Name, Type) is unchanged", {k: got[k] for k in profile_ops.HEADER_KEYS} == {k: head[k] for k in profile_ops.HEADER_KEYS})
    ck("one 'new binding' line per added mapping", sum("new binding" in x for x in lines) == len(edits), lines)
    ck("the new targets resolve to the widgets the page showed",
       G.resolve("LPButtonWidget:0:1", p)["id"] == btns[1])

    print("C) refusals (nothing written)")
    mk = lambda t, pos, wa: [{"trig": t, "actions": [{"make": "trigger", "pos": pos, "wa": wa}]}]
    r = refused(lambda: G.apply_edits(g, mk("9020ff", ["ButtonWidget", 0, 0], "Press"), p))
    ck("a trigger form the writer has not seen", r)
    r = refused(lambda: G.apply_edits(g, mk("90217f", ["ButtonWidget", 0, len(btns)], "Press"), p))
    ck("a widget number the page does not have", r)
    r = refused(lambda: G.apply_edits(g, mk("90217f", ["ButtonWidget", len(pages), 0], "Press"), p))
    ck("a page the project does not have", r)
    r = refused(lambda: G.apply_edits(g, mk("90217f", ["SliderWidget", 0, 0], "Press"), p))
    ck("a widget action the widget does not take", r)
    r = refused(lambda: G.apply_edits(g, mk("90217f", ["ButtonWidget", 0, 0], "Press") * 2, p))
    ck("the same control twice in one save", r)
    r = refused(lambda: G.prepare(base, {"size": 1, "sha256": "x"}))
    ck("a profile that changed since the page read it is refused (stale check)", r and "changed on disk" in r, r)

    print("C2) Scene Activate, Undo, Redo, Clock Pause, Group Mute / Parameter / Mixer Solo, in the form found in real files")
    gnames = sorted({d.get("name") for t, d in p.objs.values() if t == "Group" and d.get("name")})
    mkA = lambda t, ident, subj=None: [{"trig": t, "actions": [{"make": "action", "id": ident, **({"subj": subj} if subj is not None else {})}]}]
    def made(edits):
        plist, _ = G.apply_edits(g, edits, p)
        return {b["Trigger"]: b["Actions"] for b in plist["Bindings"]}
    got = made(mkA("90227f", "Undo") + mkA("90237f", "Redo") + mkA("90247f", "Clock Pause") + mkA("90257f", "Scene Activate", "1"))
    ck("Undo / Redo / Clock Pause: no Subject, empty Parameters, Sequential",
       all(got[t] == [{"Identifier": i, "Parameters": {}, "Timing": "Sequential"}] for t, i in (("90227f", "Undo"), ("90237f", "Redo"), ("90247f", "Clock Pause"))), got)
    ck("Scene Activate: the page number from 0 as text", got["90257f"] == [{"Identifier": "Scene Activate", "Parameters": {}, "Subject": "1", "Timing": "Sequential"}], got["90257f"])
    if gnames:
        n0 = gnames[0]
        got = made(mkA("90267f", "Group Mute", "Group " + n0) + mkA("90277f", "Group Parameter", "Group " + n0) + mkA("90287f", "Group Mixer Solo", "Group " + n0))
        ck("Group Mute: Subject 'Group <name>', empty Parameters", got["90267f"] == [{"Identifier": "Group Mute", "Parameters": {}, "Subject": "Group " + n0, "Timing": "Sequential"}], got["90267f"])
        ck("Group Parameter: Parameter Balance", got["90277f"][0]["Parameters"] == {"Parameter": "Balance"} and got["90277f"][0]["Subject"] == "Group " + n0)
        ck("Group Mixer Solo: All Channels false", got["90287f"][0]["Parameters"] == {"All Channels": False})
        ck("a group the project does not have is refused", refused(lambda: G.apply_edits(g, mkA("90267f", "Group Mute", "Group No Such Group"), p)))
    ck("a scene the project does not have is refused", refused(lambda: G.apply_edits(g, mkA("90257f", "Scene Activate", str(len(pages))), p)))
    ck("an action that is not on the list is refused (Clips are not invented)", refused(lambda: G.apply_edits(g, mkA("90257f", "Track Play/Stop", "1"), p)))
    ck("Undo with a subject is refused", refused(lambda: G.apply_edits(g, mkA("90257f", "Undo", "1"), p)))

    print("D) the old Global profiles page is gone")
    ck("no globals.html", not (LIB / "globals.html").exists())
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"{n} checks, {fails} failed")
sys.exit(1 if fails else 0)
