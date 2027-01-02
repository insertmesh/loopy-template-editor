r"""Part E (2026-12-16): five points. Run: py -3 -I -X utf8 test_b11_part_e.py
1  Switch Control Profile to a project profile gets Parameters.Context = 1 when it is made or edited (page side + page links); an unedited action stays byte for byte.
2  Mute names: Type 1 = Unmute, 2 = Mute (folded line, option list, catalog, CSV); Type 3 only for Toggle / Long Press, kept and marked otherwise.
3  A new hardware input is a plain note, not a warning.
4  Timing words: With last / After last / Next trigger (pickers, tooltip, CSV, changes list); stored values unchanged.
5  Clips in a global profile: Subject "<page>:<n>"; read, map (Track Play/Stop), retarget (only Subject), remove; Track Merge read-only and byte for byte.
Temp copies only; neutral demo project (tests/samples/TE_Demo.lpproj)."""
import copy
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import actions_csv  # noqa: E402
import ctrl_csv  # noqa: E402
import decode_actions  # noqa: E402
import global_profiles as G  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import profile_ops  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
_gen = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
PAGE = HERE.parent / "editor" / "page" / "editor_core.template.html"
if _gen.returncode != 0 or not PAGE.exists():
    print("make_page.py failed: " + (_gen.stderr or _gen.stdout)[-300:])
    sys.exit(1)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-120s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def refused(fn):
    try:
        fn()
    except lp_core.PushError as e:
        return str(e) or True
    return False


page = PAGE.read_text(encoding="utf-8")

# ---------------------------------------------------------------- page side (node)
print("page side (node)")
node = shutil.which("node")
run = subprocess.run([node, str(HERE / "b11_part_e_harness.js"), str(LIB), str(LIB / "actions_catalog.json")], capture_output=True, text=True, encoding="utf-8")
for ln in run.stdout.splitlines():
    if ln.startswith(("PASS", "FAIL")):
        ck("[page] " + ln[5:], ln.startswith("PASS"))
ck("[page] node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])

# ---------------------------------------------------------------- 1 Context
print("1) Switch Control Profile -> Context 1")
ck("the new-action card and the target picker call teProfCtx", page.count("teProfCtx(") >= 4, str(page.count("teProfCtx(")))
tmp = Path(tempfile.mkdtemp(prefix="te_parte_"))
try:
    def seed_links(dst, ctx_less):
        """a copy whose page links have no Context (as an unedited action of another writer would look)"""
        with zipfile.ZipFile(SOURCE) as zi, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
            for it in zi.infolist():
                data = zi.read(it.filename)
                if it.filename == lp_core.PROFILE and ctx_less:
                    pl = plistlib.loads(data)
                    for b in pl["Bindings"]:
                        if str(b["Trigger"]).startswith("Select Scene:"):
                            for a in b["Actions"]:
                                a["Parameters"] = {}
                    data = plistlib.dumps(pl, fmt=plistlib.FMT_XML)
                zo.writestr(it, data)

    def bindings(path):
        with zipfile.ZipFile(path) as z:
            return plistlib.loads(z.read(lp_core.PROFILE))["Bindings"]

    def push(w, hw):
        p = lp_core.read_project(w)
        try:
            return lp_push05.push(w, dict(p.token), {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": hw}, log=lambda *_: None)
        except lp_core.PushError as ex:
            return {"ok": False, "error": str(ex)}

    w = tmp / "links.lpproj"
    seed_links(w, True)
    b0 = bindings(w)
    links = [b for b in b0 if str(b["Trigger"]).startswith("Select Scene:")]
    first, second = links[0], links[1]
    sc1, sc2 = first["Trigger"].split(":")[1], second["Trigger"].split(":")[1]
    same_to, profs = first["Actions"][0]["Subject"], sorted({k[0] for k in lp_core.read_project(w).hw})
    other = next(n for n in profs if n != second["Actions"][0]["Subject"])
    r = push(w, [{"link": True, "scene": sc1, "prof": same_to}, {"link": True, "scene": sc2, "prof": other}])
    ck("the push is accepted", r.get("ok") is not False, str(r.get("error", ""))[:200])
    b1 = bindings(w)
    ck("an unedited link (same profile) is byte for byte as it was, Context not added", next(b for b in b1 if b["Trigger"] == first["Trigger"]) == first)
    nb = next(b for b in b1 if b["Trigger"] == second["Trigger"])
    ck("a retargeted link gets Context 1, the other keys stay", nb["Actions"][0]["Parameters"] == {"Context": 1} and nb["Actions"][0]["Subject"] == other
       and {k: v for k, v in nb["Actions"][0].items() if k not in ("Parameters", "Subject")} == {k: v for k, v in second["Actions"][0].items() if k not in ("Parameters", "Subject")})
    ck("every other binding is untouched", [b for b in b1 if b["Trigger"] not in (second["Trigger"],)] == [b for b in b0 if b["Trigger"] not in (second["Trigger"],)])

    # ------------------------------------------------------------ 2 / 4 CSV words
    print("2) mute words in the CSV, 4) timing words in the CSV")
    ck("mute words: 0 Toggle mute, 1 Unmute, 2 Mute, 3 Mute on/off", [decode_actions.mute_word("Mute", {"Type": c}) for c in range(4)] == ["Toggle mute", "Unmute", "Mute", "Mute on/off"])
    ck("buses store it the other way round; the older 'Action' key reads the same", decode_actions.mute_word("Audio Bus Mute", {"Action": 1}) == "Mute" and decode_actions.mute_word("Group Mute", {"Type": 2}) == "Mute")
    ck("no word for another action or an unknown code", decode_actions.mute_word("Trigger Widget", {"Type": 1}) == "" and decode_actions.mute_word("Mute", {"Type": 9}) == "")
    ck("the actions CSV names the direction", "Unmute" in actions_csv._action_words("Mute", {"Type": 1}) and "Mute" in actions_csv._action_words("Mute", {"Type": 2}))
    ck("the controllers CSV names the direction", "Unmute" in ctrl_csv._action_words({"id": "Group Mute", "wa": "", "params": {"Type": 1}}))
    ck("timing words", [decode_actions.timing_word(t) for t in ("Simultaneous", "Sequential", "Next Trigger")] == ["With last", "After last", "Next trigger"])
    rows = actions_csv.rows_for(SOURCE)
    seen = {r_[-1] for r_ in rows}
    ck("the actions CSV Timing column holds only the new words", seen and seen <= {"With last", "After last", "Next trigger", ""}, str(seen))

    # ------------------------------------------------------------ 3 new hardware input
    print("3) a new hardware input: a note, not a warning")
    src = (LIB / "lp_push05.py").read_text(encoding="utf-8")
    ck("the writer adds a note, not a warning, and it says Replace", "placeholder, must be replaced" not in src and "replace it on the iPad: everything that targets it stays connected" in src)
    ck("the strip panel has an information line, no warning", "New input. If it is silent, replace it on the iPad" in page and "placeholder, must be replaced" not in page)
    ck("the Add menu says plain 'Hardware input'", "Hardware input (placeholder)" not in page)
    mixer = (LIB / "mixer_new_page.js").read_text(encoding="utf-8")
    ck("the changes list says what was created", 'New hardware input' in mixer and "created · position" in mixer)
    guide = (HERE.parent / "docs" / "guide" / "06-mixer.md").read_text(encoding="utf-8")
    ck("the guide has the Replace note", "choose **Replace**" in guide and "everything that targets it stays connected" in guide)

    # ------------------------------------------------------------ 4 guide
    g4 = (HERE.parent / "docs" / "guide" / "04-actions.md").read_text(encoding="utf-8")
    ck("the guide names the timing words and the separate Timing slider", "**With last**, **After last** or **Next trigger**" in g4 and "does not change" in g4 and "Immediate" in g4)
    ck("the guide says 1 = Unmute and 2 = Mute order, and Type 3 for Toggle / Long Press", "**Toggle mute**, **Unmute**, **Mute**" in g4 and "Long Press" in g4)
    ck("the picker for the timing shows the words, the stored value stays", 'value="${esc(t)}"' in page and "teTimWord(t)" in page)

    # ------------------------------------------------------------ 5 clips in a global profile
    print("5) clips in a global profile")
    p = lp_core.read_project(SOURCE)
    pages = G.page_map(p)
    dev, head = next((d, h) for d, h in profile_ops.midi_devices(p.objs).items() if "APC Key 25 mk2 Control" in d)
    ck("page_map lists the clips of every page in the page's own list order", [len(x["by_type"].get("Track", [])) for x in pages][:3] == [42, 2, 8])
    merge = {"Identifier": "Track Merge", "Parameters": {"Mode": 2, "Options": 5, "Source Track": "Next Tapped"}, "Subject": "1:0", "Timing": "Sequential"}
    play = {"Identifier": "Track Play/Stop", "Parameters": {}, "Subject": "0:0", "Timing": "Sequential"}
    base = tmp / "Scratch.lpcontrolprofile"
    base.mkdir()
    plist0 = dict(head, Bindings=[{"Trigger": "905b7f", "Actions": [play]}, {"Trigger": "90077f#0001", "Actions": [merge]}])
    (base / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(plist0, fmt=plistlib.FMT_XML, sort_keys=True))
    g = G.load(base)
    rows_ = {r_["trig"]: r_ for r_ in G.describe(g, p)}
    ap, am = rows_["905b7f"]["actions"][0], rows_["90077f#0001"]["actions"][0]
    ck("Track Play/Stop 0:0 is read as the first clip of page 1, editable", ap["target"]["pos"] == ["Track", 0, 0] and ap["target"]["id"] == pages[0]["by_type"]["Track"][0] and ap["editable"] is True)
    ck("... with the clip's name and the page title", ap["target"]["title"] == (p.objs[pages[0]["by_type"]["Track"][0]][1].get("title") or "") and ap["target"]["page_title"] == pages[0]["title"])
    ck("Track Merge 1:0 is read with its clip, read-only", am["target"]["pos"] == ["Track", 1, 0] and am["target"]["id"] == pages[1]["by_type"]["Track"][0] and am["editable"] is False)
    crows = ctrl_csv._global_rows(g, p, {})
    ck("the controllers CSV names the clips (also the read-only Track Merge)", sorted(r_[9] for r_ in crows)[0].startswith("Clip") and all(r_[9].startswith("Clip") for r_ in crows), str([r_[9] for r_ in crows]))
    before = (base / f"{dev}.controllerprofile").read_bytes()

    edits = [{"trig": "90217f#0001", "actions": [{"make": "clip", "pos": ["Track", 2, 1]}]},
             {"trig": "905b7f", "actions": [{"keep": 0, "pos": ["Track", 1, 1]}]},
             {"trig": "90077f#0001", "actions": [{"keep": 0}]}]
    plan = G.prepare(base, G.token_of(base))
    G.commit(plan, edits, p)
    got = {b["Trigger"]: b["Actions"] for b in plistlib.loads((base / f"{dev}.controllerprofile").read_bytes())["Bindings"]}
    ck("a new clip mapping is exactly Track Play/Stop, empty Parameters, Subject <page>:<n>, Timing Sequential",
       got["90217f#0001"] == [{"Identifier": "Track Play/Stop", "Parameters": {}, "Subject": "2:1", "Timing": "Sequential"}], str(got.get("90217f#0001")))
    ck("a retarget changes only the Subject", got["905b7f"] == [dict(play, Subject="1:1")], str(got.get("905b7f")))
    ck("Track Merge is kept byte for byte", got["90077f#0001"] == [merge])
    ck("the old file is in the archive folder", (plan["backup"] / f"{dev}.controllerprofile").read_bytes() == before)

    g2 = G.load(base)
    r2 = {r_["trig"]: r_ for r_ in G.describe(g2, p)}
    ck("round trip: the written clips read back with their place", r2["90217f#0001"]["actions"][0]["target"]["pos"] == ["Track", 2, 1] and r2["905b7f"]["actions"][0]["target"]["pos"] == ["Track", 1, 1])

    # remove, and what is refused
    plan = G.prepare(base, G.token_of(base))
    G.commit(plan, [{"trig": "90217f#0001", "remove": True}], p)
    got = {b["Trigger"] for b in plistlib.loads((base / f"{dev}.controllerprofile").read_bytes())["Bindings"]}
    ck("Remove works", "90217f#0001" not in got and "905b7f" in got and "90077f#0001" in got)

    def tryit(edits_):
        pl_ = G.prepare(base, G.token_of(base))
        try:
            return refused(lambda: G.commit(pl_, edits_, p))
        finally:
            G.abort(pl_)

    ck("a page that does not exist is refused", tryit([{"trig": "90217f#0001", "actions": [{"make": "clip", "pos": ["Track", 99, 0]}]}]))
    ck("a place that does not exist is refused", tryit([{"trig": "90217f#0001", "actions": [{"make": "clip", "pos": ["Track", 5, 0]}]}]))   # page 6 has no clips
    ck("a widget position is not accepted as a clip", tryit([{"trig": "90217f#0001", "actions": [{"make": "clip", "pos": ["ButtonWidget", 0, 0]}]}]))
    ck("a clip is not made as a Trigger Widget", tryit([{"trig": "90217f#0001", "actions": [{"make": "trigger", "pos": ["Track", 0, 0], "wa": "Press"}]}]))
    ck("Track Merge can not be retargeted", tryit([{"trig": "90077f#0001", "actions": [{"keep": 0, "pos": ["Track", 0, 0]}]}]))

    # the page side of it
    ctrl = (LIB / "ctrl_v2.js").read_text(encoding="utf-8")
    ck("the Controllers page knows the clip form and refuses other gestures", 'make:"clip"' in ctrl and "Track Play/Stop" in ctrl and "with Press only" in ctrl)
    ck("the old 'clips cannot be mapped' wording is gone from the guide", "clips cannot" not in (HERE.parent / "docs" / "guide" / "08-global-profiles.md").read_text(encoding="utf-8").lower())
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
for f in fails:
    print("  FAILED: " + f)
sys.exit(1 if fails else 0)
