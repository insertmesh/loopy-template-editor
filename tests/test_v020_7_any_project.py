r"""TE-146: the editor works with ANY project, not only with the one it was made with. No object number is built in.
Run: py -3 -I -X utf8 test_v020_7_any_project.py. Page side: v020_7_any_project_harness.js (node, real page, stub DOM).
1. A copy of a project in which EVERY object has another number must show the same things, and the same work (add, move, copy, delete,
   replace, reorder ...) must write the same file, apart from the numbers.
2. Every save is checked: no reference to a missing object or to an object of the wrong type, no action aimed at a new dead number.
3. Two tiny projects made with create_project must open and take new things: "tiny" has no bus, no input, no effect, nothing named;
   "bare" has the shortest rows Loopy writes (colors and an input with few fields) and no mixer order.
4. "Press#2" is a cell and never object 2. 5. One rule for object numbers in texts, the same in Python and on the page; small checks.
Projects: TE_Demo.lpproj and the tiny one, always; the file in TE_BASE_PROJECT when that is set. Temp copies only.
OPEN = known bugs: reported as OPEN, not as FAIL. Fixed one: take its line out of OPEN, from then on it must pass."""
import collections
import contextlib
import io
import json
import os
import pickle
import plistlib
import random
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
import lp_push05  # noqa: E402
import lp_targets  # noqa: E402
import structure_check  # noqa: E402

DEMO = HERE / "samples" / "TE_Demo.lpproj"
if not DEMO.exists():
    print("skipped: samples not in repo (TE_Demo.lpproj)")
    sys.exit(0)
OPEN = {}
bad = total = 0
still = collections.Counter()


def ck(label, cond, extra="", known=None):
    global bad, total
    total += 1
    if not cond and known in OPEN:
        still[known] += 1
        print(f"OPEN {label}   ({known})")
        return
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:700]))


# ---------------------------------------------------------------- renumbering
REF = re.compile(rb'("_type":"\w+","_value":)(\d+)(?=[,}])')        # {"_type":"Track","_value":8} and {...,"_weak":true}
STORE_KEY = re.compile(r"(__)(\d+)(?=_)")                             # Object rows: "Trigger_Widget__4279_0"
HEX_TRIGGER = re.compile(r"(?:[a-z]:)?[0-9a-f]{4,6}#")                # "b030#0006": a controller message, no object


def renumber_text(s, f):
    """#12 · #12:param · Group #12 · #1,#2. Not: Plugin:#..., Endpoint:..., Press#4 (a cell), controller messages."""
    if s.startswith(("Plugin:", "Endpoint:")) or HEX_TRIGGER.match(s):
        return s
    return re.sub(r"(^|,|Group )#(\d+)(?![\w-])", lambda m: f"{m[1]}#{f(int(m[2]))}", s)


def renumber(src, out, numbers):
    """Write a copy of `src` with new object numbers. numbers = {old: new}, or a function(list of old) that makes it.
    Returns the complete map; "seq" = the old counter (give it back in `numbers` to undo everything)."""
    with zipfile.ZipFile(src) as z:
        items = [(i, z.read(i)) for i in z.infolist()]
    tmpdb = Path(str(out) + ".sqlite")
    tmpdb.write_bytes(next(d for i, d in items if i.filename == "Project.sqlite"))
    con = sqlite3.connect(tmpdb)
    rows = con.execute("select id, type, contents from objects").fetchall()
    M = dict(numbers(sorted(r[0] for r in rows)) if callable(numbers) else numbers)

    def f(n):
        if n not in M:      # a number of something that is gone: another number of nothing
            M[n] = max(v for k, v in M.items() if k != "seq") + 7
        return M[n]
    new = []
    for i, t, c in rows:
        c = REF.sub(lambda m: m[1] + str(f(int(m[2]))).encode(), c if isinstance(c, bytes) else c.encode("utf-8"))
        if t == "Object":
            s = c.decode("utf-8")
            for k in json.loads(c):
                a = json.dumps(k, ensure_ascii=False) + ":"
                s = s.replace(a, STORE_KEY.sub(lambda m: m[1] + str(f(int(m[2]))), a), 1)
            c = s.encode("utf-8")
        new.append((f(i), t, c))
    kept_type, seq = con.execute("select typeof(value), value from meta where name='sequence'").fetchone()
    done = []
    for it, data in items:
        n = it.filename
        if n.endswith(".controllerprofile") and "Save Points/" not in n:
            s = data.decode("utf-8")
            if n.split("/")[-1].startswith("Internal.Internal"):
                s = re.sub(r"(<key>Trigger</key>\s*<string>)(\d+)(?=:|<)", lambda m: m[1] + str(f(int(m[2]))), s)
                s = re.sub(r"(<string>Select Scene:)(\d+)", lambda m: m[1] + str(f(int(m[2]))), s)
            s = re.sub(r"(?<=<string>)[^<]*#\d[^<]*(?=</string>)", lambda m: renumber_text(m[0], f), s)
            s = re.sub(r"(<key>Device</key>\s*<string>Group#)(\d+)", lambda m: m[1] + str(f(int(m[2]))), s)
            n = re.sub(r"(/Group#)(\d+)(?=\.)", lambda m: m[1] + str(f(int(m[2]))), n)
            data = s.encode("utf-8")
        done.append((n, data))
    new_seq = M.get("seq") or max(v for k, v in M.items() if k != "seq") + 3
    con.execute("delete from objects")
    con.executemany("insert into objects values (?,?,?)", new)
    con.execute("update meta set value=? where name='sequence'", (str(new_seq) if kept_type == "text" else new_seq,))
    con.commit()
    con.close()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for n, data in done:
            z.writestr(n, tmpdb.read_bytes() if n == "Project.sqlite" else data)
    tmpdb.unlink()
    M["seq"] = int(seq)
    return M


def undo_map(M, new_seq):
    """The way back, also for the things that were added after the renumbering (they are counted up from the counter)."""
    inv = {v: k for k, v in M.items() if k != "seq"}
    for n in range(1, 400):
        inv.setdefault(new_seq + n, M["seq"] + n)
    inv["seq"] = M["seq"]
    return inv


UUID = re.compile(rb"(?:\b\d{9}-)?[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}")


_seen, _loads = {}, plistlib.loads


def loads_once(data, **kw):
    """plistlib.loads, but the same bytes are parsed only once (a third of this test's time); every call gets its own copy."""
    if kw:
        return _loads(data, **kw)
    data = bytes(data)
    if data not in _seen:
        _seen[data] = pickle.dumps(_loads(data), -1)
    return pickle.loads(_seen[data])


plistlib.loads = loads_once


def content(path):
    """Everything in the file that must be equal: rows and controller profiles; made-up unique ids are blanked."""
    p = lp_core.read_project(path)
    rows = {i: (p.objs[i][0], json.dumps(json.loads(UUID.sub(b"U", raw if isinstance(raw, bytes) else raw.encode("utf-8"))), sort_keys=True)) for i, raw in p.raw.items()}
    with zipfile.ZipFile(path) as z:
        files = {n: UUID.sub(b"U", z.read(n)) for n in z.namelist() if n.endswith(".controllerprofile") and "Save Points/" not in n}
    return rows, files


def differences(a, b):
    out = [f"#{i}: {str(a[0].get(i))[:200]} <> {str(b[0].get(i))[:200]}" for i in sorted(set(a[0]) | set(b[0])) if a[0].get(i) != b[0].get(i)]
    return out + [f"file {n}" for n in sorted(set(a[1]) | set(b[1])) if a[1].get(n) != b[1].get(n)]


# ---------------------------------------------------------------- projects
tmp = Path(tempfile.mkdtemp(prefix="te_v020_7_any_"))
real_recent, es.RECENT_FILE = es.RECENT_FILE, tmp / "recent.json"


def tiny(path, bare=False):
    """The smallest project: a clock, one color, one page, the main output. As Loopy writes a new one, with no name anywhere."""
    ref = lambda t, i: {"_type": t, "_value": i}
    none = {"_type": "Set", "_value": []}
    rows = [
        (1, "Project", {"version": 1, "storedUserDefaults": {}, "activeControlProfileNames": none, "mixerCollapsedGroups": [], "mixerCollapsedSections": [],
                        "mixerScrollOffset": 0, "mixerVisibleCollapsedItems": [], "lastConnectedAudioInterface": "", "auxiliaryOutputBuses": [], "clock": ref("Clock", 2),
                        "sequence": ref("Sequence", 3), "masterOutputChannel": ref("MasterOutputChannel", 4), "groups": [ref("Group", 5)], "scenes": [ref("Scene", 6)],
                        "currentScene": ref("Scene", 6), "audioBuses": [], "audioSources": [], "midiSources": [], "effects": [],
                        "mixerChannelsOrder": [ref("Group", 5), ref("MasterOutputChannel", 4)]}),
        (2, "Clock", {"isDerivedFromInitialLoop": False, "masterLength": 4, "beatsPerBar": 4, "loopRegionEnabled": False, "tempo": 120}),
        (3, "Sequence", {"enabled": False, "hasEnabledLoop": False, "sequenceTracks": []}),
        (4, "MasterOutputChannel", {"preFaderEffects": [], "postFaderEffects": [], "tracksGain": 1, "gain": 1}),
        (5, "Group", {"speed": 1, "volume": 1, "outputConfigurations": {}, "tracks": none, "mutedBySolo": False, "postFaderEffects": [], "sends": [],
                      "color": {"_type": "Color", "_value": [0.8, 0.2, 0.2, 1]}, "gain": 1, "inputGain": 1, "rate": 1, "name": ""}),
        (6, "Scene", {"tracks": [], "widgets": [], "title": "", "rows": 8, "columns": 8, "playGroups": [], "orientation": 3})]
    if bare:
        short = {"speed": 1, "volume": 1, "tracks": none, "sends": [], "gain": 1, "inputGain": 1, "rate": 1}
        rows[4] = (5, "Group", dict(short, color={"_type": "Color", "_value": [0.8, 0.2, 0.2, 1]}))
        rows += [(7, "Group", dict(short, color={"_type": "Color", "_value": [0.2, 0.2, 0.8, 1]})),
                 (8, "HardwareAudioSource", {"sends": [], "hidden": True, "enabled": True, "gain": 1})]
        P = rows[0][2]
        P["groups"].append(ref("Group", 7))
        P["audioSources"].append(ref("HardwareAudioSource", 8))
        del P["mixerChannelsOrder"]
    lp_push05.create_project(path, {"objects": [{"id": i, "type": t, "json": j} for i, t, j in rows], "sequence": len(rows)})


def spread(seed):       # other numbers in the same order (lists follow the numbers, that is no bug)
    return lambda ids: dict(zip(ids, sorted(random.Random(seed).sample(range(20000, 90000), len(ids)))))


def cells_of(path):     # the cell numbers in "Widget Action": "Press#N"
    with zipfile.ZipFile(path) as z:
        return collections.Counter(int(x) for n in z.namelist() if n.endswith(".controllerprofile") and "Save Points/" not in n
                                   for x in re.findall(r"<string>\w[\w -]*?\b(?:Press|Toggle|Select)#(\d+)</string>|<string>Press#(\d+)</string>", z.read(n).decode("utf-8"))
                                   for x in x if x)


def page_run(path, cell, only=""):
    page, out = path.with_suffix(".html"), path.with_suffix(".json")
    r = subprocess.run([node, str(HERE / "v020_7_any_project_harness.js"), str(page), str(out), str(cell)] + ([only] if only else []), capture_output=True, text=True, encoding="utf-8")
    if not out.exists():
        raise SystemExit("harness: " + r.stderr[-1500:])
    return json.loads(out.read_text(encoding="utf-8"))


def render(path):
    es.STATE["path"] = path
    path.with_suffix(".html").write_bytes(es.render_page())


def dead_targets(p):
    """How often an action or trigger names an object that does not exist."""
    c = collections.Counter()
    texts = [s for pl in [p.profile] + [plistlib.loads(v) for v in p.hw.values()] for b in pl.get("Bindings", []) for a in b.get("Actions", [])
             for s in [a.get("Subject")] + list((a.get("Parameters") or {}).values()) if isinstance(s, str)]
    for s in texts:
        if s.startswith(("Plugin:", "Endpoint:")) or HEX_TRIGGER.match(s):
            continue
        c.update(n for n in re.findall(r"(?:^|,|Group )#(\d+)(?![\w-])", s) if int(n) not in p.objs)
    return c


def save(path, pay, out):
    shutil.copy2(path, out)
    p = lp_core.read_project(out)
    full = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    full.update({k: v for k, v in pay.items() if k in es.PAYLOAD_KEYS and v is not None})
    with contextlib.redirect_stdout(io.StringIO()):
        rep = lp_push05.push(out, dict(p.token), full, log=lambda *_: None)
    return p, rep, lp_core.read_project(out)


KNOWN_SKIP = {}         # piece of work -> its key in OPEN


def check_save(name, path, what, w):
    """Run one piece of work on `path`; returns the saved file, or None."""
    lab = f"{name}: {what}: "
    if w.get("err") or w.get("errs"):
        ck(lab + "works on the page", False, w)
        return None
    out = tmp / f"{path.stem}__{re.sub(r'[^a-z]', '_', what.lower())}.lpproj"
    try:
        p, rep, q = save(path, w["pay"], out)
    except (Exception, SystemExit) as ex:  # noqa: BLE001
        ck(lab + "can be saved", False, f"{type(ex).__name__}: {ex}")
        return None
    ck(lab + "everything is written, nothing skipped", not rep.get("skipped") and not w["left"], [rep.get("skipped"), w["left"]], KNOWN_SKIP.get(what))
    chk = structure_check.run(out)
    ck(lab + "every row of the saved file is well formed and points at objects of the right type", not chk["failures"] and not lp_push05._no_dangling(q.objs),
       chk["failures"])
    more = dead_targets(q) - dead_targets(p)
    if not what.startswith("copy"):            # (a copied action with a dead target is a copy of a dead target)
        ck(lab + "no action is aimed at something new that does not exist", not more, dict(more))
    if w.get("newFx"):
        n = lambda x: sum(t == "Effect" for t, _ in x.objs.values())
        ck(lab + "the new effect is in the file, or the save names it as not written", n(q) > n(p) or rep.get("skipped") or w["left"])
    rows = [d.get("outputConfigurations") for i, (t, d) in q.objs.items() if i not in p.objs and t in ("Group", "AudioBus", "HardwareAudioSource")]
    ck(lab + "no new color, bus or input has empty audio connections", {} not in rows, rows)
    return out


try:
    node = shutil.which("node")
    if not node:
        print("skipped: node.js not found")
        sys.exit(0)
    sources = [("demo", DEMO)]
    base = Path(os.environ.get("TE_BASE_PROJECT") or "")
    if base.is_file():
        sources.append(("base", base))
    else:
        print("skipped: TE_BASE_PROJECT is not set: the same work on that project did not run")
    jobs = []
    print("1. renumbered copies")
    tiny(tmp / "tiny.lpproj")
    lp_core.read_project(tmp / "tiny.lpproj")
    sources.append(("tiny", tmp / "tiny.lpproj"))
    with contextlib.redirect_stdout(io.StringIO()):
        tiny(tmp / "bare.lpproj", bare=True)
    sources.append(("bare", tmp / "bare.lpproj"))
    for name, src in sources:
        a, b, back = tmp / f"{name}_a.lpproj", tmp / f"{name}_b.lpproj", tmp / f"{name}_back.lpproj"
        shutil.copy2(src, a)
        M = renumber(a, b, spread(20))
        pa, pb = lp_core.read_project(a), lp_core.read_project(b)
        ck(f"{name}: every object has another number, nothing points at a missing object", not set(pa.objs) & set(pb.objs) and len(pa.objs) == len(pb.objs)
           and lp_push05._no_dangling(pb.objs) == [] and sum(dead_targets(pa).values()) == sum(dead_targets(pb).values()), lp_push05._no_dangling(pb.objs)[:3])
        inv = undo_map(M, int(pb.meta["sequence"]))
        renumber(b, back, inv)
        ck(f"{name}: numbered back it is the original", not differences(content(a), content(back)), differences(content(a), content(back))[:2])
        jobs.append([name, a, b, inv, cells_of(a), ""])
    # a clip that has the number of a cell which some action presses
    demo_cell = max(jobs[0][4], key=lambda n: jobs[0][4][n])
    p = lp_core.read_project(jobs[0][1])
    first_clip = next(int(r["_value"]) for t, d in p.objs.values() if t == "Project" for s in d["scenes"] for r in p.objs[s["_value"]][1]["tracks"])

    def collide(ids):
        m = spread(20)(ids)
        m[first_clip] = demo_cell
        return m
    clash = tmp / "clash.lpproj"
    M = renumber(jobs[0][1], clash, collide)
    clash_inv = undo_map(M, int(lp_core.read_project(clash).meta["sequence"]))
    for j in jobs:
        render(j[1])
        render(j[2])
    render(clash)
    CLASH_WORK = "delete clips|copy a clip and a button that presses a cell"
    with ThreadPoolExecutor(4) as pool:
        res = {x: pool.submit(page_run, x, demo_cell, only) for x, only in [(j[1], "") for j in jobs] + [(j[2], "") for j in jobs] + [(clash, CLASH_WORK)]}
        res = {x: r.result() for x, r in res.items()}

    print("2. the page shows the same")
    for name, a, b, inv, cells, _ in jobs:
        va, vb = res[a]["view"], res[b]["view"]
        ck(f"{name}: both start without an error", not va["errs"] and not vb["errs"], va["errs"] + vb["errs"])
        for k, title in (("strips", "mixer strips and names"), ("targets", "target list"), ("actions", "action texts"), ("pageActions", "page actions"),
                         ("problems", "Problems"), ("find", "Find & replace hits")):
            d = next((f"{x} <> {y}" for x, y in zip(va[k], vb[k]) if x != y), "other length") if va[k] != vb[k] else ""
            ck(f"{name}: same {title}", va[k] == vb[k], d)
        for n in sorted(set(va["uses"]) | set(vb["uses"]), key=int):
            x, y = va["uses"].get(n), vb["uses"].get(n)
            if x != y:
                ck(f"{name}: same delete window for {va['strips'][int(n)][1]}", False, f"{x} <> {y}")
        ck(f"{name}: delete windows compared", bool(va["uses"]) or name in ("tiny", "bare"))

    print("3. the same work writes the same file")
    did = collections.Counter()
    for name, a, b, inv, cells, _ in jobs:
        for what, w in res[a]["work"].items():
            w2 = res[b]["work"][what]
            if w.get("none") or w2.get("none"):
                ck(f"{name}: {what}: possible in both or in none", w.get("none") == w2.get("none"))
                continue
            did[what] += 1
            fa, fb = check_save(name, a, what, w), check_save(name + " renumbered", b, what, w2)
            if fa and fb:
                back = fb.with_name("back.lpproj")
                renumber(fb, back, inv)
                d = differences(content(fa), content(back))
                ck(f"{name}: {what}: the same result with other numbers", not d, d[:3])
                changed = bool(differences(content(a), content(fa)))
                ck(f"{name}: {what}: the file did change", changed, "", KNOWN_SKIP.get(what))
    demo = res[jobs[0][1]]["work"]
    ck("the demo project had something to do for all work", not set(demo) - set(did), sorted(set(demo) - set(did)))
    ck("... and an action for every kind of target but the instrument (it has none)",
       demo["add an action with every kind of target"]["did"] == ["clip", "color", "several clips", "bus", "effect", "plugin parameter", "input", "page", "widget", "MIDI output"],
       demo["add an action with every kind of target"].get("did"))

    print("4. an object that has the number of a pressed cell")
    for what in CLASH_WORK.split("|"):
        fa, fb = check_save("demo", jobs[0][1], what, res[jobs[0][1]]["work"][what]), check_save("cell number", clash, what, res[clash]["work"][what])
        if fa and fb:
            renumber(fb, tmp / "back.lpproj", clash_inv)
            d = differences(content(fa), content(tmp / "back.lpproj"))
            ck(f"{what}: the cell number is not taken for the clip", not d, d[:3])

    print("5. one rule for object numbers in texts; small checks")
    va, vb = res[jobs[0][1]]["view"], res[jobs[0][2]]["view"]
    RULE = {"#12": ["12"], "#12:Dry/Wet Mix": ["12"], "Group #12": ["12"], "Group #12:AUDIO": ["12"], "#1,#2,": ["1", "2"], "#new3": ["new3"],
            "#5:Attack, fast,#6": ["5", "6"], "#144:#X": ["144"], "Press#2": [], "Play Group #1": [], "Plugin:#816949413-A1E6,0,0": [], "Endpoint:#4": [],
            "90247f#0001": [], "All Tracks": [], "Send 2": [], "Press #2": [], "": []}
    ck("Python: only a whole target names an object", {s: lp_targets.uids(s) for s in RULE} == RULE, {s: lp_targets.uids(s) for s in RULE if lp_targets.uids(s) != RULE[s]})
    ck("the page has the same rule", va["rule"] == [[s, i] for s, i in RULE.items()], [x for x in va["rule"] if x[1] != RULE[x[0]]])
    a = {"Identifier": "Trigger Widget", "Subject": "#9", "Parameters": {"Widget Action": "Press#2"}}
    ck("deleting object 2 keeps an action that presses cell 2", lp_push05._prune_action(a, {2}) is a and lp_push05._prune_action(a, {9}) is None)
    b = {"Identifier": "Track Play/Stop", "Subject": "#2:mix, fast,#3", "Parameters": {}}
    ck("a list of targets loses only the deleted one", lp_push05._prune_action(b, {2})["Subject"] == "#3" and lp_push05._prune_action(b, {3})["Subject"] == "#2:mix, fast")
    ck("the page names the cell in a tooltip", lp_core._fmt_params({"Widget Action": "Press#1"}, ["A", "B"]) == "cell 2 “B”"
       and lp_core.lp_names.Namer({"2": ("Group", {"name": "Vox"})}).scrub("Widget Action=Press#2") == "Widget Action=Press#2")
    ck("a dead target is dead whatever its number is", vb["dead1"] == ["1"], vb["dead1"])
    ck("every MIDI destination has a name", va["midi"] and "MIDI Keyboard" in va["midi"] and not any(re.search(r"^\d+$|deleted", x) for x in va["midi"]), va["midi"])
    ck("built-in effects: only those a real row exists for are offered", {"LowPass", "ParametricEq", "Reverb"} <= set(va["builtin"]) and "HighPass" not in va["builtin"], va["builtin"])
    ck("an effect that cannot be written is named", any("HighPass" in x for x in va["unwritten"]), va["unwritten"])
    ck("an effect on a new bus is saved with the bus, new or shared: nothing is named as left out", va["onNewBus"] == [], va["onNewBus"])
    # deleting a color, both ways: its own MIDI and audio rows never stay behind, never twice for one color
    p = lp_core.read_project(DEMO)
    groups = [int(r["_value"]) for t, d in p.objs.values() if t == "Project" for r in d["groups"]]
    own = lambda objs: collections.Counter((t, lp_core.ref(d.get("group"))) for t, d in objs.values() if t in ("GroupMIDISource", "GroupAudioSource"))
    src = [g for g in groups if any(k[1] == g for k in own(p.objs))][0]
    without = next(g for g in groups if ("GroupMIDISource", g) not in own(p.objs))
    for mode, to in (("delete", None), ("move", without), ("move", next(g for g in groups if g != src and ("GroupMIDISource", g) in own(p.objs)))):
        spec = {"id": str(src), "mode": mode, **({"to": str(to)} if to else {})}
        _, rep, q = save(DEMO, {"deletedGroups": [spec]}, tmp / "color.lpproj")
        n = own(q.objs)
        ck(f"color delete ({mode}): no row without its color, none twice, nothing dangling", rep.get("ok") and not rep.get("skipped") and src not in q.objs
           and not any(k[1] in (None, src) for k in n) and max(n.values()) == 1 and not lp_push05._no_dangling(q.objs), [rep.get("skipped"), n])
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)

for k in OPEN:
    print(f"{'known bug, still open' if still[k] else 'NOT SEEN ANY MORE - take it out of OPEN'}: {k}: {OPEN[k]}")
print(f"\n{total} checks, {bad} failed, {sum(still.values())} known open")
sys.exit(1 if bad else 0)
