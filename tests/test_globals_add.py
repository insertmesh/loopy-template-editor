"""25_fixes item 10: the /globals page can ADD a mapping to a global controller profile.

Runs on the neutral demo file (tests/samples/TE_Demo.lpproj), so it also runs in a clean clone:
a scratch global profile is made from the demo's APC CoreMIDISource row (never a user's real profile), then the
page's Add path (global_profiles.write_copy with {"make": "trigger"}) is exercised and its refusals checked.
Also checks that the page (lib/globals.html) offers exactly the trigger forms the writer accepts.
Run:  py -3 -I -X utf8 test_globals_add.py [project.lpproj]
"""
import plistlib
import re
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
import global_profiles as G  # noqa: E402
import hw_set  # noqa: E402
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
    out, lines = G.write_copy(g, edits, tmp, p, target="Scratch_added")
    got = plistlib.loads(next(out.iterdir()).read_bytes())
    trig = {b["Trigger"]: b["Actions"] for b in got["Bindings"]}
    ck("written as a new folder, the source untouched", out.name == "Scratch_added.lpcontrolprofile"
       and (base / f"{dev}.controllerprofile").read_bytes() == before)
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
    r = refused(lambda: G.write_copy(g, mk("90217f", ["ButtonWidget", 0, 0], "Press"), tmp, p, target="Scratch_added"))
    ck("an existing target folder is never overwritten", r)

    print("D) the page offers exactly the forms the writer accepts")
    html = (LIB / "globals.html").read_text(encoding="utf-8")
    ck("the page has the Add control", 'id="addBtn"' in html and 'make:"trigger"' in html)
    forms = re.findall(r'\["(\w+)","[^"]+","([^"]+)"\]', html[html.index("const ADDF="):html.index("const RE_NEW=")])
    ck("10 control forms", len(forms) == 10, forms)
    bad = [(k, f) for k, f in forms for ch in (0, 15) for num in (0, 32, 127)
           if not hw_set.RE_NEW_TRIGGER.match(f.replace("{c}", "%x" % ch).replace("{n}", "%02x" % num))]
    ck("every form, any note / CC / channel, gives a trigger the writer accepts", not bad, bad[:3])
    page_re = re.search(r"const RE_NEW=/(.+)/;", html).group(1)
    ck("the page's check is the writer's RE_NEW_TRIGGER", page_re == hw_set.RE_NEW_TRIGGER.pattern, page_re)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"{n} checks, {fails} failed")
sys.exit(1 if fails else 0)
