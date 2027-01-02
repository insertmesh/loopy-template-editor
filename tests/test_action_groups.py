r"""2026-12-14 action groups test. Run: py -3 -I -X utf8 test_action_groups.py [project.lpproj] [bigger-project.lpproj] [--lines]
Default source: tests\samples\TE_Demo.lpproj. The optional second path is a larger real project (same checks on it). --lines prints one
preview line per action type. Temp copies only; the sources are never changed.

1  Smart text on a collapsed action: every action of the project (all widgets, all gestures, the project-wide ones), every action of
   the catalogue x every target kind it takes, and made-up cases (deleted targets, several targets, no target, odd values) give a
   line with no "undefined", "[object", NaN, null or raw JSON; a missing target is said so; colours carry the page's swatch.
2  Group buttons: Copy all / Paste all / Duplicate all / Remove all through the page's own functions on the real data - one undo step
   each, deep copies, same order, clipboard shared with the right-click copy, Paste all disabled with a reason, empty group.
3  The result can be SAVED: the drafts the buttons make go through lp_push05 into a temp copy; the file is read back and holds exactly
   the actions (all settings, also a -Infinity value JSON cannot carry); Remove all removes the binding.
Needs node for the page-side checks (action_groups_harness.js, stubbed DOM; the page's own code cut out of the generated page)."""
import copy
import hashlib
import json
import math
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
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import data_build  # noqa: E402

# the page is GENERATED (editor\page\editor_core.template.html is made by lib\make_page.py and is not kept in a fresh copy of the repo): make it first
_gen = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
if _gen.returncode != 0 or not (HERE.parent / "editor" / "page" / "editor_core.template.html").exists():
    print("make_page.py failed: " + (_gen.stderr or _gen.stdout)[-300:])
    sys.exit(1)

args = [a for a in sys.argv[1:] if not a.startswith("--")]
SHOW = "--lines" in sys.argv
SOURCE = Path(args[0]) if args else HERE / "samples" / "TE_Demo.lpproj"
BIG = Path(args[1]) if len(args) > 1 else None
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-118s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def rd(p):
    return Path(p).read_text(encoding="utf-8")


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def prof(path):
    with zipfile.ZipFile(path) as z:
        return plistlib.loads(z.read(lp_core.PROFILE))["Bindings"]


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


BASE = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}


def same_action(a, b):
    """equal as the file holds them (-infinity == -infinity)"""
    return lp_plist_equal(a, b)


def lp_plist_equal(a, b):
    import lp_plist
    return lp_plist.strict_equal(a, b)


def trig(bs, oid, g):
    return [b for b in bs if b.get("Trigger") == "%s:%s" % (oid, g)]


def run_project(path, label, tmp):
    node = shutil.which("node")
    page = HERE.parent / "editor" / "page" / "editor_core.template.html"
    p, layout, actions, mixer, hw = data_build.build_all(path)
    df = tmp / (label + "_data.js")
    df.write_text(layout.replace("<script>", "").replace("</script>", "") + "\n" + actions.replace("<script>", "").replace("</script>", ""), encoding="utf-8")
    run = subprocess.run([node, str(HERE / "action_groups_harness.js"), str(LIB), str(page), str(df)], capture_output=True, text=True, encoding="utf-8")
    ck("[%s] node harness exit code 0" % label, run.returncode == 0, (run.stderr or "")[-2500:])
    if run.returncode != 0:
        return
    o = json.loads(run.stdout.strip().splitlines()[-1])
    L = o["lines"]
    uniq = {}
    for k, v in L.items():
        kind, _, rest = k.partition(": ")
        key = re.sub(r" #\d+$", "", k)
        uniq.setdefault(key, v)

    print("1) smart text (%s)" % label)
    n_file = sum(1 for k in L if k.startswith("file:"))
    n_cat = sum(1 for k in L if k.startswith("catalogue:"))
    n_made = sum(1 for k in L if k.startswith("made-up:"))
    print("    %d lines: %d actions of the project, %d catalogue action x target kind, %d made-up; %d different action types in the project" %
          (len(L), n_file, n_cat, n_made, len({k.split(" | ")[0] for k in L if k.startswith("file:")})))
    ck("[%s] the page code ran for every action without an error" % label, o["errors"] == [], str(o["errors"][:3]))
    ck("[%s] no line shows undefined / [object / NaN / null / raw JSON" % label, o["bad"] == [], str(o["bad"][:3]))
    ck("[%s] every line starts with a word, never with a number or a bare id" % label, all(re.match(r"^[A-Za-z]", v) for v in L.values()), str([v for v in L.values() if not re.match(r"^[A-Za-z]", v)][:3]))
    ck("[%s] every catalogue action (76) x each of its target kinds is covered" % label, n_cat >= 76)
    ck("[%s] a deleted clip / colour / bus / effect / page / widget is said so (missing ...)" % label,
       all("missing" in L["made-up: " + k] for k in ("Track Play/Stop 1 deleted clip", "Group Mute deleted colour", "Audio Bus Mute deleted bus",
                                                    "Enable/Disable Effect deleted effect", "Switch Page to a deleted page", "Trigger Widget on a deleted widget")))
    ck("[%s] several deleted targets are folded into one count" % label, "3 clips missing" in L["made-up: Track Play/Stop 3 deleted clips"])
    ck("[%s] a MIDI target that is gone is said so, not shown as Endpoint:..." % label, "not found" in L["made-up: Send MIDI Message to a MIDI target that is gone"] and "Endpoint:" not in L["made-up: Send MIDI Message to a MIDI target that is gone"])
    ck("[%s] several targets: the first two and +N" % label, re.search(r" .+, .+ \+3$", L["made-up: Track Play/Stop 5 clips"]) is not None, L["made-up: Track Play/Stop 5 clips"])
    ck("[%s] verb, target, parameter, value: 'Assign <color> Volume to -6'" % label, re.match(r"^Assign .+ Volume to -6$", L["made-up: Group Parameter colour, Volume = -6"]) is not None and "Color " not in L["made-up: Group Parameter colour, Volume = -6"], L["made-up: Group Parameter colour, Volume = -6"])
    ck("[%s] -Infinity reads as -inf, so does the null JSON makes of it" % label, L["made-up: Group Parameter -Infinity"].endswith("to \u2212\u221e") and L["made-up: Group Parameter null value (a value JSON could not carry)"].endswith("to \u2212\u221e"))
    ck("[%s] effect parameters read '<effect>: <parameter>', where the effect sits is not in the line" % label, ": mix" in L["made-up: Adjust Effect Parameter 2 effects"] and " on " not in L["made-up: Adjust Effect Parameter 2 effects"], L["made-up: Adjust Effect Parameter 2 effects"])
    ck("[%s] enable exclusively names only its profile, a preset list is cut with +N" % label, L["made-up: Switch Control Profile 3 profiles"].endswith("Profile A-One") and L["made-up: Select preset list"].endswith("Warm, Mine +1"))
    X = o["opt"]; W = X["w"]
    ck("[%s] mute direction in words (iPad-measured: 1 = unmute, 2 = mute): toggle / unmute / mute / follows the button" % label, all(v.startswith(w + " ") for v, w in zip(X["mute"], ["Toggle mute", "Unmute", "Mute", "Mute on/off"])) and len(X["mute"]) == 4, str(X["mute"]))
    ck("[%s] a send is named after its bus, per target; a missing slot is said so" % label, "Send Out A" in X["send"] and "no send 9" in X["sendGone"] and "Hall / Other" in X["sendTwo"], str([X["send"], X["sendGone"], X["sendTwo"]]))
    ck("[%s] save and restore are told apart" % label, X["save"].startswith("Save ") and X["restore"].startswith("Restore ") and X["save"].endswith(" Volume") and X["restore"].endswith(" Volume"), str([X["save"], X["restore"]]))
    ck("[%s] open card: send list by name, direction list with 4 choices" % label, "Out A" in X["sendField"] and "Hall" in X["sendField"] and X["muteField"].split("</select>")[0].count("<option") == 4 and 'value="2" selected' in X["muteField"].split("</select>")[0])
    ck("[%s] option fields write the stored keys; empty deletes; a -inf value stays until a number is typed" % label,
       W["set"]["p"] == {"Type": 2} and W["del"]["p"] == {} and W["str"]["p"] == {"Parameter": "Send 4"} and W["inf"]["ok"] is False and W["inf"]["p"] == {"Constant": None} and W["num"]["p"] == {"Constant": 0.5}
       and W["bad"]["ok"] is False and W["bad"]["p"] == {"Constant": 1} and W["ramp"]["p"] == {"Ramp Duration": 2, "Ramp Unit": 1} and W["list"]["p"] == {"List": ["F:One", "U:Two"]} and W["range"]["x"] == {"Value Range": [0, 0.8]}, str(W))
    ck("[%s] option fields of every action in the file and the catalogue render" % label, X["err"] == [], str(X["err"][:3]))
    ck("[%s] MIDI messages are decoded; the channel is in the tooltip, not in the line" % label, "CC 10 = 64" in L["made-up: Send MIDI Message to a MIDI target that is gone"] and "ch 16" not in L["made-up: Send MIDI Message to a MIDI target that is gone"] and "Program change 69" in L["made-up: Send MIDI Message program change"])
    ck("[%s] an action unknown to the manual keeps its file name" % label, L["made-up: unknown action name"].startswith("Some Future Action"))
    ck("[%s] a long list stays one short line (the tooltip has more)" % label, len(L["made-up: very long clip list"]) < 90, str(len(L["made-up: very long clip list"])))

    print("2) group buttons (%s)" % label)
    ck("[%s] groups with 2+ actions exist in the project (%d), source %s/%s (%d actions%s), destination %s/%s" %
       (label, o["ops"]["groups"], o["ops"]["src"]["uid"], o["ops"]["src"]["g"], o["ops"]["src"]["n"], ", has -Infinity" if o["ops"]["src"]["hasInf"] else "", o["ops"]["dst"]["uid"], o["ops"]["dst"]["g"]), o["ops"]["groups"] > 0)
    P = o["ops"]
    d = P["dup"]
    ck("[%s] Duplicate all: %d -> %d, copies below the group in the same order" % (label, d["before"], d["after"]), d["after"] == 2 * d["before"] and d["order"] and d["firstKept"])
    ck("[%s] Duplicate all: one undo step, and undo brings the group back" % label, d["undoSteps"] == 1 and d["afterUndo"] == d["before"])
    ck("[%s] Duplicate all: the copies are independent of the originals (deep copy)" % label, d["independent"])
    c = P["copy"]
    ck("[%s] Copy all: the page's clipboard holds one gesture's %d actions, independent of the originals" % (label, c["n"]), c["bindings"] == 1 and c["n"] == P["src"]["n"] and c["independent"])
    ck("[%s] Copy all: each action remembers the saved action it came from (src), so the writer reuses its file data" % label, c["withSrc"] == c["n"])
    ck("[%s] Paste all: enabled with a tooltip once something is copied" % label, P["pasteInfo"]["ok"] and "to the end of this group" in P["pasteInfo"]["tip"])
    pa = P["paste"]
    ck("[%s] Paste all into another widget / gesture: appended at the end, same order (%d -> %d)" % (label, pa["before"], pa["after"]), pa["after"] == pa["before"] + c["n"] and pa["appended"])
    ck("[%s] Paste all: one undo step, the source group is untouched, copies are independent" % label, pa["undoSteps"] == 1 and pa["afterUndo"] == pa["before"] and pa["sourceUntouched"] and pa["independent"])
    ck("[%s] Paste all twice appends twice (clipboard is not used up)" % label, pa["twice"] == pa["before"] + 2 * c["n"])
    w = P["wholeCopy"]
    ck("[%s] a whole-widget copy (several gestures) pastes into the matching gesture, else Paste all says why it is off" % label, w["bindings"] >= 2 and w["sameGesture"] and not w["tipFor"] and "gestures" in w["tip"])
    ck("[%s] nothing copied: Paste all is off and the tooltip says what to do" % label, not P["nothing"]["ok"] and "Copy all" in P["nothing"]["tip"])
    r = P["rm"]
    ck("[%s] Remove all: %d -> 0, the gesture stays, one undo step, undo restores all" % (label, r["before"]), r["after"] == 0 and r["gestureStays"] and r["undoSteps"] == 1 and r["afterUndo"] == r["before"])
    bs = P["barStates"]
    ck("[%s] empty group: only Paste all is on" % label, bs["n0"] == ["acall:1:off", "acall:0:off", "agrp:copy:off", "agrp:paste:on", "agrp:dup:off", "agrp:rm:off"], str(bs["n0"]))
    ck("[%s] group with actions: all on; Collapse/Expand need 2+" % label, bs["n3"] == ["acall:1:on", "acall:0:on", "agrp:copy:on", "agrp:paste:on", "agrp:dup:on", "agrp:rm:on"] and bs["n1"][:2] == ["acall:1:off", "acall:0:off"])
    ck("[%s] without a copy Paste all is off (the others stay on)" % label, P["barStatesNoClip"]["n3"][3] == "agrp:paste:off" and P["barStatesNoClip"]["n3"][4:] == ["agrp:dup:on", "agrp:rm:on"])
    ck("[%s] every button has a tooltip" % label, all('title="' in b for b in re.findall(r"<button[^>]*>", P["barNone"])) and len(re.findall(r"<button", P["barNone"])) == 6)

    one = P["one"]
    ck("[%s] one action: Paste is off while nothing is copied" % label, "disabled" in one["off"] and "disabled" not in one["on"], one["off"])
    oc = one["copy"]
    ck("[%s] one action: Copy puts exactly that action on the action clipboard (with its file origin), no undo step" % label, oc["bindings"] == 1 and oc["n"] == 1 and oc["same"] and oc["independent"] and oc["src"] and oc["noUndo"], str(oc))
    op = one["paste"]
    ck("[%s] one action: Paste inserts directly below the action, one undo step, the source is untouched" % label, op["below"] and op["steps"] == 1 and op["sourceUntouched"] and op["afterUndo"])
    ck("[%s] one action: the expanded mark follows its action" % label, op["marks"] == [2], str(op["marks"]))
    ck("[%s] one action: Paste all adds it at the end, also into an emptied group" % label, one["pasteAll"] and one["intoEmpty"])
    ck("[%s] one action: Paste with a whole group copied puts the group below the action" % label, one["block"])

    print("3) the result can be saved (%s)" % label)
    src_uid, src_g = P["src"]["uid"], P["src"]["g"]
    dst_uid, dst_g = P["dst"]["uid"], P["dst"]["g"]

    def temp():
        w = tmp / (label + "_%d.lpproj" % len(list(tmp.glob(label + "_*.lpproj"))))
        shutil.copy(path, w)
        return w
    # a) Duplicate all
    w = temp()
    before = prof(w)
    r = push(w, dict(copy.deepcopy(BASE), actions={P["payload"]["uid"]: P["payload"]["list"]}))
    ck("[%s] Duplicate all: save is accepted (ok, not skipped)" % label, r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
    after = prof(w)
    b0, b1 = trig(before, src_uid, src_g), trig(after, src_uid, src_g)
    ck("[%s] Duplicate all: the file holds each action twice, in order, with all its settings" % label,
       len(b0) == 1 and len(b1) == 1 and len(b1[0]["Actions"]) == 2 * len(b0[0]["Actions"]) and all(lp_plist_equal(b1[0]["Actions"][i], b0[0]["Actions"][i % len(b0[0]["Actions"])]) for i in range(len(b1[0]["Actions"]))))
    if P["src"]["hasInf"]:
        infs = lambda b: sum(1 for a in b["Actions"] for v in a.get("Parameters", {}).values() if isinstance(v, float) and math.isinf(v))
        ck("[%s] Duplicate all: a -Infinity value (JSON writes it as null) is kept in the original and in the copy" % label, infs(b0[0]) >= 1 and infs(b1[0]) == 2 * infs(b0[0]), "%d -> %d" % (infs(b0[0]), infs(b1[0])))
    others = [b for b in after if not b.get("Trigger", "").startswith(src_uid + ":")]
    ck("[%s] Duplicate all: no other binding changed" % label, len(others) == len([b for b in before if not b.get("Trigger", "").startswith(src_uid + ":")]))
    ck("[%s] Duplicate all: the file reads back as a project and a second save of the same state has nothing to write" % label,
       lp_core.read_project(w) is not None and push(w, dict(copy.deepcopy(BASE), actions={P["payload"]["uid"]: P["payload"]["list"]})).get("nothing") is True)
    # b) Copy all -> Paste all into another widget's group
    w = temp()
    before = prof(w)
    r = push(w, dict(copy.deepcopy(BASE), actions={P["payload2"]["uid"]: P["payload2"]["list"]}))
    ck("[%s] Paste all into another widget: save is accepted" % label, r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
    after = prof(w)
    s0, d0, d1 = trig(before, src_uid, src_g)[0]["Actions"], trig(before, dst_uid, dst_g)[0]["Actions"], trig(after, dst_uid, dst_g)[0]["Actions"]
    ck("[%s] Paste all: the destination holds its own %d actions, then the %d copied ones, equal to the source's file data" % (label, len(d0), len(s0)),
       len(d1) == len(d0) + len(s0) and all(lp_plist_equal(d1[i], d0[i]) for i in range(len(d0))) and all(lp_plist_equal(d1[len(d0) + i], s0[i]) for i in range(len(s0))))
    ck("[%s] Paste all: the source widget's binding is unchanged" % label, lp_plist_equal(trig(after, src_uid, src_g), trig(before, src_uid, src_g)))
    # b2) Copy one action -> Paste below the first one
    w = temp()
    before = prof(w)
    r = push(w, dict(copy.deepcopy(BASE), actions={op["uid"]: op["list"]}))
    ck("[%s] one action pasted: save is accepted" % label, r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
    after = prof(w)
    s0, d0, d1 = trig(before, src_uid, src_g)[0]["Actions"], trig(before, dst_uid, dst_g)[0]["Actions"], trig(after, dst_uid, dst_g)[0]["Actions"]
    ck("[%s] one action pasted: read back it stands second, equal to the source's file data, the others unchanged" % label,
       len(d1) == len(d0) + 1 and lp_plist_equal(d1[0], d0[0]) and lp_plist_equal(d1[1], s0[-1]) and all(lp_plist_equal(d1[i + 1], d0[i]) for i in range(1, len(d0))))
    # c) Remove all
    w = temp()
    before = prof(w)
    r = push(w, dict(copy.deepcopy(BASE), actions={P["payload3"]["uid"]: P["payload3"]["list"]}))
    ck("[%s] Remove all: save is accepted" % label, r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
    after = prof(w)
    ck("[%s] Remove all: the group's binding is gone from the file, the widget's other gestures stay" % label,
       trig(after, src_uid, src_g) == [] and len([b for b in after if b.get("Trigger", "").startswith(src_uid + ":")]) == len([b for b in before if b.get("Trigger", "").startswith(src_uid + ":")]) - 1)


tmp = Path(tempfile.mkdtemp(prefix="te_groups_"))
src_sha = sha(SOURCE)
try:
    page = rd(HERE.parent / "editor" / "page" / "editor_core.template.html")
    mk = rd(LIB / "make_page.py")
    js = rd(LIB / "action_collapse_page.js")
    print("0) wiring")
    ck("every action has Copy and Paste next to Duplicate", "data-acopy=" in page and "teActPasteBtn(B.g, i)" in page)
    ck("the page has the group bar (6 buttons) and the smart summary", "teColBar(it.uid,B.g,B.a.length)" in page and "teAsumHtml(a)" in page and "function teGrpDo(" in page)
    ck("single-widget view has Copy all actions and Remove all actions (the old delall button stays gone)", 'id="wcopyall"' in page and 'id="wdelall"' in page and 'id="delall"' not in page)
    ck("the multi-select 'Delete all actions on these N' button is untouched", 'id="mdelall"' in page)
    ck("Remove gesture / Add action are untouched", 'id="delg"' in page and 'id="adda"' in page)
    code = re.sub(r"/\*[\s\S]*?\*/", "", js)
    code = re.sub(r"(?m)^\s*//.*$", "", code)
    ck("the group buttons use the page's own functions: setDraft (Duplicate / Remove), copyActions + smartPaste (Copy / Paste)", all(x in code for x in ("setDraft(uid", "copyActions(it, g)", "smartPaste([uid]")))
    ck("no direct draft writes (E.drafts / E.actions) in the new code", "E.drafts" not in code and "E.actions" not in code)
    ck("lp_push05 takes an infinite value back from the saved action (JSON turns -Infinity into null)",
       lp_push05.restore(None, -math.inf, "Parameters/Constant", "x", {}) == -math.inf and lp_push05.restore(None, math.inf, "p", "x", {}) == math.inf)
    try:
        lp_push05.restore(None, 1.0, "Parameters/Constant", "x", {})
        ck("an empty value for a normal number is still refused", False)
    except lp_core.PushError:
        ck("an empty value for a normal number is still refused", True)
    node = shutil.which("node")
    if not node:
        ck("node is installed (needed for the page-side checks)", False)
    else:
        for name in ("action_collapse_page.js",):
            ck("node --check " + name, subprocess.run([node, "--check", str(LIB / name)], capture_output=True).returncode == 0)
        ck("node --check action_groups_harness.js", subprocess.run([node, "--check", str(HERE / "action_groups_harness.js")], capture_output=True).returncode == 0)
        pg = re.findall(r"<script>([\s\S]*?)</script>", page)
        sp = tmp / "page.js"
        sp.write_text("\n".join(pg), encoding="utf-8")
        ck("node --check the generated page script", subprocess.run([node, "--check", str(sp)], capture_output=True).returncode == 0)
        run_project(SOURCE, "demo", tmp)
        if BIG and BIG.exists():
            run_project(BIG, "big", tmp)
        else:
            print("skipped: no larger project given: the same checks on it did not run")
        if SHOW:
            p, layout, actions, mixer, hw = data_build.build_all(SOURCE)
            df = tmp / "show.js"
            df.write_text(layout.replace("<script>", "").replace("</script>", "") + "\n" + actions.replace("<script>", "").replace("</script>", ""), encoding="utf-8")
            o = json.loads(subprocess.run([node, str(HERE / "action_groups_harness.js"), str(LIB), str(HERE.parent / "editor" / "page" / "editor_core.template.html"), str(df)],
                                          capture_output=True, text=True, encoding="utf-8").stdout.strip().splitlines()[-1])
            seen = set()
            print("\nPREVIEW LINES (first example of each action type / target kind in the project)")
            for k, v in o["lines"].items():
                if k.startswith("file:"):
                    key = re.sub(r" #\d+$", "", k)
                    if key not in seen:
                        seen.add(key)
                        print("  %-60s %s" % (key[6:], v))
            print("\nPREVIEW LINES (catalogue, every action x target kind)")
            for k, v in o["lines"].items():
                if k.startswith("catalogue:"):
                    print("  %-70s %s" % (k[11:], v))
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
