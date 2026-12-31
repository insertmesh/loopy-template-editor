r"""TE-142 / TE-144: every color, input, instrument, MIDI source and bus of any project is offered, nothing shows an object number,
and only a spelling that was never seen in a Loopy file carries a warning.
Run: py -3 -I -X utf8 test_v020_7_targets.py. Page side: v020_7_targets_harness.js (node, real page, stub DOM).
Projects: TE_Demo.lpproj, three variants made from it here (no saved mixer order, half an order, things without a name), and every
.lpproj next to TE_BASE_PROJECT when that is set. Temp copies only."""
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_names  # noqa: E402
import lp_push05  # noqa: E402
import make_known  # noqa: E402

DEMO = HERE / "samples" / "TE_Demo.lpproj"
if not DEMO.exists():
    print("skipped: samples not in repo (TE_Demo.lpproj)")
    sys.exit(0)
bad = total = 0


def ck(label, cond, extra=""):
    global bad, total
    total += 1
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:600]))


tmp = Path(tempfile.mkdtemp(prefix="te_v020_7_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")
LISTS = {"Group": "groups", "AudioBus": "audioBuses", "HardwareAudioSource": "audioSources", "PluginAudioSource": "audioSources",
         "KeyboardMIDISource": "midiSources", "CoreMIDISource": "midiSources", "PluginMIDISource": "midiSources", "GroupMIDISource": "midiSources"}


def refs(v):
    return [str(x["_value"]) for x in (v or [])]


def variant(name, change):
    """a copy of the demo project whose rows went through change({id: (type, dict)})"""
    out, db = tmp / (name + ".lpproj"), tmp / (name + ".sqlite")
    with zipfile.ZipFile(DEMO) as z, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as o:
        for n in z.namelist():
            data = z.read(n)
            if n == "Project.sqlite":
                db.write_bytes(data)
                con = sqlite3.connect(db)
                rows = {i: (t, json.loads(c)) for i, t, c in con.execute("select id, type, contents from objects")}
                old = {i: json.dumps(d) for i, (t, d) in rows.items()}
                change(rows)
                for i, (t, d) in rows.items():
                    if json.dumps(d) != old[i]:
                        con.execute("update objects set contents=? where id=?", (json.dumps(d, ensure_ascii=False, separators=(",", ":")), i))
                con.commit()
                con.close()
                data = db.read_bytes()
            o.writestr(n, data)
    return out


def project_row(rows):
    return next(d for t, d in rows.values() if t == "Project")


def nameless(rows):
    P = project_row(rows)
    cols = [int(i) for i in refs(P["groups"])]
    for i in cols[:4]:
        rows[i][1].pop("name", None)
    rows[cols[1]][1]["color"] = json.loads(json.dumps(rows[cols[0]][1]["color"]))     # two without a name and with the same color value
    rows[cols[2]][1]["color"]["_value"][:3] = [18 / 255, 52 / 255, 86 / 255]           # "#123456": digits only, still a color value
    for i in refs(P["audioBuses"])[:2]:
        rows[int(i)][1].pop("title", None)


def no_order(rows):
    nameless(rows)
    project_row(rows).pop("mixerChannelsOrder")


def empty_order(rows):
    nameless(rows)
    project_row(rows)["mixerChannelsOrder"] = []


def half_order(rows):
    nameless(rows)
    P = project_row(rows)
    clips = [i for i in refs(P["groups"]) if rows[int(i)][1].get("tracks", {}).get("_value")]
    out = set(clips[1:4]) | set(refs(P["audioBuses"])[1:3]) | {next(i for i in refs(P["audioSources"]) if rows[int(i)][0] == "HardwareAudioSource")}
    P["mixerChannelsOrder"] = [r for r in P["mixerChannelsOrder"] if str(r["_value"]) not in out]


def page_of(project):
    es.STATE["path"] = project
    f = tmp / (project.stem + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(page, mode, arg=None):
    r = subprocess.run([node, str(HERE / "v020_7_targets_harness.js"), str(page), str(HERE), mode] + ([json.dumps(arg)] if arg is not None else []),
                       capture_output=True, text=True, encoding="utf-8", timeout=600)
    line = next((x for x in r.stdout.splitlines() if x.startswith("OUT ")), None)
    return json.loads(line[4:]) if line else {"errs": [(r.stderr or r.stdout)[-700:]]}


def save(project, payload):
    p = lp_core.read_project(project)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in payload.items() if k in es.PAYLOAD_KEYS and v is not None})
    return lp_push05.push(project, dict(p.token), pay, log=lambda *_: None)


def check_lists(name, project, o):
    objs = {str(i): v for i, v in lp_core.read_project(project).objs.items()}
    P = project_row(objs)
    if o["errs"]:
        return ck(name + ": the page starts without errors", False, o["errs"])
    want = {t: [i for i in refs(P.get(k)) if i in objs and objs[i][0] == t] for t, k in LISTS.items()}
    wrong = {t: (sorted(o["byType"][t]), sorted(w)) for t, w in want.items() if sorted(o["byType"][t]) != sorted(w)}
    ck(name + ": the mixer has every strip of the project, once", not wrong, wrong)
    src = want["HardwareAudioSource"] + want["PluginAudioSource"]
    ck(name + ": action targets: all colors, inputs, instruments and buses", sorted(o["colors"]) == sorted(want["Group"]) == sorted(o["palette"])
       and sorted(o["sources"]) == sorted(src) and sorted(o["buses"]) == sorted(want["AudioBus"]), [o["colors"], o["sources"], o["buses"]])
    ck(name + ": action targets: all MIDI sources", sorted(o["midiSources"]) == sorted(i for t in want if t.endswith("MIDISource") for i in want[t]), o["midiSources"])
    ck(name + ": Find & replace: the same colors, inputs, instruments and buses", sorted(o["find"]["Colours"]) == sorted("Group #" + i for i in want["Group"]) == sorted(x for x in o["findColors"] if x.startswith("Group #"))
       and sorted(o["find"]["Audio sources"]) == sorted("#" + i for i in src) and sorted(o["find"]["Buses"]) == sorted("#" + i for i in want["AudioBus"]), o["find"])
    stored = [i for i in refs(P.get("mixerChannelsOrder")) if i in objs]
    main = o["byType"]["MasterOutputChannel"]
    ck(name + ": the saved order first, the others after it, the main output last of all when it was last", [i for i in o["order"] if i in stored] == stored and len(main) == 1 and o["master"] == main[0]
       and (set(stored) >= set(o["order"]) or o["order"].index(main[0]) >= max(o["order"].index(i) for i in o["order"] if i not in stored and i != main[0])), o["order"])
    texts = [o["names"][i] for i in o["names"] if i in lp_names.no_name_labels(objs)]
    ck(name + ": things without a name can be told apart", len(set(texts)) == len(texts), texts)


try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"

    # ---- the knowledge file
    known = json.loads((LIB / "loopy_known.json").read_text(encoding="utf-8"))
    flat = json.dumps(known, ensure_ascii=False)
    ck("the knowledge file holds Loopy's words only (no number, no other keys)", not re.search(r"\d", flat) and set(known) == {"actions", "gestures", "seen"}
       and set(known["gestures"]) <= set(make_known.KIND.values()), flat[:200])
    mine = make_known.collect([DEMO])
    ck("its build script finds nothing new in the demo project", set(mine["actions"]) <= set(known["actions"]) and all(set(g) <= set(known["gestures"].get(k, [])) for k, g in mine["gestures"].items()),
       [set(mine["actions"]) - set(known["actions"]), mine["gestures"]])

    # ---- every project: lists, texts, warnings
    projects = {"demo": DEMO, "no order": variant("no_order", no_order), "empty order": variant("empty_order", empty_order), "half order": variant("half_order", half_order)}
    more = Path(os.environ["TE_BASE_PROJECT"]).parent if os.environ.get("TE_BASE_PROJECT") else None
    for f in sorted(more.glob("*.lpproj")) if more and more.exists() else []:
        projects[f.stem] = Path(shutil.copy2(f, tmp / ("copy_" + f.name)))
    pages = {}
    for name, f in list(projects.items()):
        try:
            pages[name] = page_of(f)
        except Exception as e:  # noqa: BLE001
            ck(name + ": opens", False, repr(e))
    with ThreadPoolExecutor(4) as pool:
        jobs = {(n, m): pool.submit(harness, pg, m) for n, pg in pages.items() for m in ("lists", "numbers", "warn")}
    for name in pages:
        check_lists(name, projects[name], jobs[name, "lists"].result())
        o = jobs[name, "numbers"].result()
        ck(f"{name}: no object number on {o.get('screens')} screens", not o["errs"] and not o["seen"] and o["screens"] > 100, o)
        o = jobs[name, "warn"].result()
        if o["errs"]:
            ck(name + ": warnings", False, o["errs"])
            continue
        kn = lambda k: k.split(":", 1)[1] in known["gestures"].get(k.split(":", 1)[0], [])
        ck(name + ": no warning on an action with a gesture that is known for the widget type", all(b[1] == 0 for k, b in o["by"].items() if kn(k)) and not any(w for k, w in o["options"].items() if kn(k)) and not o["cardKnown"],
           [k for k, b in o["by"].items() if kn(k) and b[1]])
        ck(name + ": every known gesture is offered", all(f"{k}:{g}" in o["by"] for k in o["kinds"] for g in known["gestures"].get(k, [])))
        ck(name + ": a gesture or an action that was never seen still has one", all(o["options"][k] for k in o["options"] if not kn(k)) and o["cardGesture"] and o["cardAction"], o)

    # ---- texts of things without a name
    for name in ("no order", "half order"):
        o = jobs[name, "lists"].result()
        texts = [c[0] for c in o["swatches"] if c[0] in ("Red", "Red (2nd)", "Dark blue", "Yellow")]
        ck(name + ": a color without a name shows a color word", sorted(texts) == ["Dark blue", "Red", "Red (2nd)", "Yellow"], [c[0] for c in o["swatches"]])
        ck(name + ": the same text in Find & replace", all("Colours|Color " + t in o["findLabels"] for t in texts), o["findLabels"])
        ck(name + ": a bus without a name", {"Bus without name", "Bus without name (2nd)"} <= set(o["names"].values()))
    o = harness(pages["no order"], "rename")
    if not o["errs"]:
        ck("the text follows a new color value", o["recolored"] == "Black" and sorted(o["same"]) == ["Black", "Black (2nd)"], o)
        ck("a color that gets a name shows it, in the target lists too", o["named"] == ["Pads", "Black"] and o["list"][:2] == o["named"], o)
        ck("a new clip never gets the replacement text as its title", o["clip"] == "Clip" and o["clipNamed"] == "Pads", o)
        ck("undo brings the first texts back", o["after"] == o["before"], o)
    else:
        ck("color texts", False, o["errs"])

    # ---- a new Color Mute on a color that is not in the saved order: the right target, nothing else changes
    for name in pages:
        f = projects[name]
        old = lp_core.read_project(f)
        P = project_row(old.objs)
        missing = [i for i in refs(P["groups"]) if i not in refs(P.get("mixerChannelsOrder"))]
        if not missing:
            continue
        o = harness(pages[name], "mute", {"id": missing[-1]})
        if o["errs"]:
            ck(name + ": Color Mute", False, o["errs"])
            continue
        ck(name + ": the panel offers the color with its swatch", any(s[0] == missing[-1] and re.fullmatch("#[0-9a-f]{6}", s[2]) for s in o["sw"]) and len(o["sw"]) == len(refs(P["groups"])), o["sw"])
        ck(name + ": the changes list has no object number", not any(lp_names.has_number(x) for x in o["changes"]) and len(o["changes"]) == 1, o["changes"])
        work = Path(shutil.copy2(f, tmp / (f.stem + "_mute.lpproj")))
        r = save(work, o["payload"])
        ck(name + ": saved, nothing skipped", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
        new = lp_core.read_project(work)
        acts = [a for b in new.profile["Bindings"] if b["Trigger"].startswith(o["uid"] + ":") for a in b["Actions"] if a["Identifier"] == "Group Mute"]
        ck(name + ": the action points at that color", acts and acts[-1]["Subject"] == "Group #" + missing[-1], acts)
        ck(name + ": no object of the project changed, the mixer order included", new.raw == old.raw)

    # ---- the order: written when the user moves a strip, and only then
    f = projects["half order"]
    old = lp_core.read_project(f)
    objs = {str(i): v for i, v in old.objs.items()}
    P = project_row(objs)
    stored = refs(P["mixerChannelsOrder"])
    cols, buses = (([i for i in jobs["half order", "lists"].result()["byType"][t]]) for t in ("Group", "AudioBus"))
    lost = [i for i in cols if i not in stored]
    for label, arg in (("a color that was not in the saved order", {"steps": [[lost[0], -1]] * 3}),
                       ("two saved ones and one that was not", {"steps": [[cols[2], 1], [buses[0], 1], [lost[1], -1]]}),
                       ("with a new color and a deleted bus in the same save", {"steps": [[lost[0], -1], [buses[1], -1]], "del": buses[4], "colour": True})):
        o = harness(pages["half order"], "move", arg)
        if o["errs"]:
            ck("moved: " + label, False, o["errs"])
            continue
        work = Path(shutil.copy2(f, tmp / ("move_%d.lpproj" % total)))
        r = save(work, o["payload"])
        new = {str(i): v for i, v in lp_core.read_project(work).objs.items()}
        got = refs(project_row(new)["mixerChannelsOrder"])
        fresh = [i for i in got if i not in objs]
        want = [fresh[0] if i == "col1" and fresh else i for i in o["order"]]
        ck("moved: " + label + ": saved, listed once, nothing left unsaved", r.get("ok") and not r.get("skipped") and o["row"] == 1 and o["unwritten"] == 0, [r.get("error"), r.get("skipped"), o["row"], o["unwritten"]])
        ck("moved: " + label + ": the file holds the order of the screen, every strip once, main output last", got == want and len(set(got)) == len(got) and new[got[-1]][0] == "MasterOutputChannel", [got, want])
        ck("moved: " + label + ": no dangling references", not lp_push05._no_dangling(lp_core.read_project(work).objs))
    # ---- no order, an empty one, half of one, a whole one: moved strips, new strips, neither
    dials = [n for n in projects if n == "dials"]
    for name in ["no order", "empty order", "half order", "demo"] + dials:
        f = projects[name]
        lists = jobs[name, "lists"].result()["byType"]
        before = project_row(lp_core.read_project(f).objs)
        stored = refs(before.get("mixerChannelsOrder"))
        g = lists["Group"]
        move = [[g[0], 1], [g[-1], -1]]
        cases = [("moved", {"steps": move}), ("moved, new color", {"steps": move, "colour": True}), ("moved, new bus", {"steps": move, "bus": True}),
                 ("moved, new input", {"steps": move, "input": True}), ("moved, color deleted", {"steps": move, "delColour": g[1]}),
                 ("new color", {"steps": [], "colour": True}), ("new bus", {"steps": [], "bus": True}), ("new input", {"steps": [], "input": True}),
                 ("new bus, color deleted", {"steps": [], "bus": True, "delColour": g[1]}), ("only a volume", {"steps": [], "gain": g[0]})]
        if not lists["AudioBus"]:       # a new bus takes the shape of one that is there
            cases = [c for c in cases if "bus" not in c[1]]
        if name == "dials":             # its only input lacks fields a new one needs: the new input is skipped and named
            cases = [c for c in cases if "input" not in c[1]]
        for label, arg in cases:
            label = f"{name}, {label}"
            o = harness(pages[name], "move", arg)
            if o["errs"]:
                ck(label, False, o["errs"])
                continue
            work = Path(shutil.copy2(f, tmp / ("order_%d.lpproj" % total)))
            r = save(work, o["payload"])
            new = {str(i): v for i, v in lp_core.read_project(work).objs.items()}
            P = project_row(new)
            got, fresh = refs(P.get("mixerChannelsOrder")), [i for i in new if i not in jobs[name, "lists"].result()["names"] and new[i][0] in ("Group", "AudioBus", "HardwareAudioSource") and i in refs(P["groups"]) + refs(P["audioBuses"]) + refs(P["audioSources"])]
            ck(label + ": saved, nothing skipped or left unsaved", r.get("ok") and not r.get("skipped") and o["unwritten"] == 0, [r.get("error"), r.get("skipped"), o["unwritten"]])
            screen = [i if i in new else fresh[0] if fresh else i for i in o["order"]]
            if arg["steps"]:
                ck(label + ": the file holds the whole order of the screen", got == screen and got != jobs[name, "lists"].result()["order"], [got, screen])
            elif not stored:
                ck(label + ": no order is made up", got == [] and ("mixerChannelsOrder" in P) == ("mixerChannelsOrder" in before), got)
            else:
                ck(label + ": the saved order stays, with the new strip in it", [i for i in got if i not in fresh] == [i for i in stored if i in new] and all(got.count(i) == 1 for i in fresh), got)
            if arg["steps"] or not (stored and name == "half order"):   # a strip added to half an order stands before the ones the file does not name
                ck(label + ": the screen shows the same order after the save", [str(i) for i in lp_names.strip_order(P, lambda i: (new.get(str(i)) or [None])[0])] == screen, screen)
            ck(label + ": no dangling references", not lp_push05._no_dangling(lp_core.read_project(work).objs))
    o = harness(pages["demo"], "move", {"steps": [[jobs["demo", "lists"].result()["byType"]["Group"][1], 1]]})
    ck("a full saved order still travels as one list", not o["errs"] and o["payload"]["mixer"]["order"] == o["order"] and not o["payload"]["refs"], o["errs"])
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print(f"{total - bad}/{total} passed")
sys.exit(1 if bad else 0)
