r"""v0.20.008 Find & replace. Run: py -3 -I -X utf8 test_v020_8_find.py [project]. Page side: v020_8_find_harness.js (node, real page, stub DOM).
(a) The hits of every Type and every filter, against a count made here directly from the project file.
(b) The replaces of the new window, saved through the real writer to copies, opened again and compared with the original file: only what
    was shown may differ.
The project is the argument, env TE_FIND_PROJECT or TE_BASE_PROJECT, or tests/samples/TE_Demo.lpproj; only temp copies of it are written.
The reference numbers of the Master project are checked only when the project is that one. What (b) works on is chosen from the open project.
test_v020_8_find_demo.py runs (b) alone on TE_Demo.lpproj (TE_FIND_REPLACE_ONLY), so that both are covered when another project is given."""
import json
import os
import plistlib
import re
import shutil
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
import decode_actions  # noqa: E402
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import plugin_lib  # noqa: E402

cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_FIND_PROJECT"), os.environ.get("TE_BASE_PROJECT"), HERE / "samples" / "TE_Demo.lpproj"]
SOURCE = next((Path(c) for c in cands if c and Path(c).exists()), None)
if SOURCE is None:
    print("skipped: samples not in repo (TE_Demo.lpproj)")
    sys.exit(0)
REPLACE_ONLY = bool(os.environ.get("TE_FIND_REPLACE_ONLY"))   # (set by test_v020_8_find_demo.py)
if not REPLACE_ONLY and SOURCE.resolve() == (HERE / "samples" / "TE_Demo.lpproj").resolve():
    print("skipped: no other project is given (argument, TE_FIND_PROJECT or TE_BASE_PROJECT): the Master reference numbers did not run")
PROFILE = lp_core.PROFILE
bad = total = 0


def ck(label, cond, extra=""):
    global bad, total
    total += 1
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:600]))


def ref(v):
    return v.get("_value") if isinstance(v, dict) else v


class File:
    """A project read without the page: objects, pages, widgets / clips and their actions."""

    def __init__(self, path):
        p = lp_core.read_project(path)
        self.objs, self.raw = p.objs, p.raw
        with zipfile.ZipFile(path) as z:
            self.entries = {n: z.read(n) for n in z.namelist() if n != "Project.sqlite"}
        self.bind = {}
        for b in plistlib.loads(self.entries[PROFILE])["Bindings"]:
            self.bind.setdefault(b.get("Trigger", ""), []).extend(b.get("Actions") or [])
        self.proj = next(d for t, d in self.objs.values() if t == "Project")
        self.scenes = [ref(x) for x in self.proj.get("scenes") or []]
        self.page = {}
        for j, s in enumerate(self.scenes):
            for key in ("widgets", "tracks"):
                for x in self.objs[s][1].get(key) or []:
                    self.page.setdefault(ref(x), j)
        self.rows = []                                     # (object, gesture, action)
        for trig, acts in self.bind.items():
            u, _, g = trig.partition(":")
            if u.isdigit() and int(u) in self.page:
                self.rows += [(int(u), g, a) for a in acts]

    def typ(self, i):
        return self.objs.get(i, ("", {}))[0]

    def data(self, i):
        return self.objs[i][1]

    def name(self, i):
        d = self.data(i)
        return d.get("title") or d.get("name") or ""

    def kind(self, i):
        t, d = self.objs[i]
        if t == "Track":
            return "track:%s:%s" % ("midi" if d.get("type") == 1 else "audio", "loop" if d.get("loop", True) is not False else "oneshot")
        if t == "SliderWidget":
            return "slider:" + ("dial" if d.get("type") == 0 else "fader")
        return lp_core.WIDGET_TYPES[t]

    def label(self, i):
        return "" if self.typ(i) in ("RotaryEncoderWidget", "ClipSlicerWidget") else (self.data(i).get("title") or "")

    def group_of(self, clip):
        return next((g for g, (t, d) in self.objs.items() if t == "Group" and clip in [ref(x) for x in (d.get("tracks") or {}).get("_value", [])]), None)

    def colours(self, i):
        if self.typ(i) == "Track":
            g = self.group_of(i)
            return [g] if g else []
        return [int(m) for u, g, a in self.rows if u == i for m in re.findall(r"(?:^|,)\s*Group #(\d+)", a.get("Subject") or "")]

    def owners(self, fx):
        out = []
        for i, (t, d) in self.objs.items():
            for key, pp in (("preFaderEffects", "pre"), ("postFaderEffects", "post")):
                if fx in [ref(x) for x in d.get(key) or []]:
                    out.append((i, pp))
        return out

    def bus_of(self, strip, n):
        sends = self.data(strip).get("sends") or []
        return self.name(ref(self.data(ref(sends[n - 1]))["bus"])) if 0 < n <= len(sends) else "(no send %d)" % n

    STRIPS = ("HardwareAudioSource", "PluginAudioSource", "KeyboardMIDISource", "CoreMIDISource", "PluginMIDISource", "GroupMIDISource", "Group",
              "AudioBus", "MasterOutputChannel")
    KINDS = {"Group": "colorgroup", "AudioBus": "bus", "MasterOutputChannel": "bus", "HardwareAudioSource": "input", "PluginAudioSource": "instrument",
             "PluginMIDISource": "midiplugin", "Effect": "effect", "KeyboardMIDISource": "keyboard", "CoreMIDISource": "mididest", "GroupMIDISource": "mididest",
             "Track": "clip", "Scene": "page"}

    def targets(self, a, fxname):
        """[{kind, id, name, par}] of the targets an action names (the ones that are written out; constants give none)."""
        subj = str(a.get("Subject") or "").strip()
        if subj.startswith(("Endpoint:", "Plugin:")):
            return [{"kind": "mididest", "id": None, "name": "", "par": ""}]
        toks = [t.strip() for t in subj.split(",") if t.strip()]
        out = []
        for tok in toks:
            if tok.startswith("Play Group #"):
                out.append({"kind": "playgroup", "id": None, "name": "", "par": ""})
                continue
            m = re.match(r"^(?:Group )?#(\d+)(?::(.*))?$", tok)
            if not m or int(m.group(1)) not in self.objs:
                continue
            i, suf = int(m.group(1)), m.group(2) or ""
            t = self.typ(i)
            stored = (a.get("Parameters") or {}).get("Parameter")
            par = ("" if suf == "AUDIO" else suf) or (str(stored) if stored is not None and len(toks) == 1 else "")
            sm = re.match(r"^Send (\d+)$", par)
            strip = i if t in self.STRIPS else self.group_of(i) if t == "Track" else None
            if sm and strip and a.get("Identifier") != "Send MIDI":
                out.append({"kind": "send", "id": strip, "name": self.bus_of(strip, int(sm.group(1))), "par": par})
                continue
            kind = "mididest" if a.get("Identifier") == "Send MIDI" and t in self.STRIPS else self.KINDS.get(t, "widget" if t.endswith("Widget") else "none")
            name = fxname.get(i, "") if t == "Effect" else self.name(i)
            out.append({"kind": kind, "id": i, "name": name, "par": par})
        return out


def effect_names(path):
    """Effect object -> the name the library knows its plugin by (read from the effect's stored state, not from the page)."""
    objs, res = plugin_lib.read_file(path)
    lib = plugin_lib.load()
    out = {}
    for oid, x in plugin_lib.identify(objs, res).items():
        key, _ = plugin_lib.match(lib, x)
        e = plugin_lib.entry(lib, key) if key else None
        out[int(oid)] = (e or x).get("name") or x.get("title") or x.get("identifier")
    return out


def same(a, b):
    return str(a).lower() == str(b).lower()


def has(text, part):
    return part.lower() in str(text).lower()


def count_cases(F, fxname):
    """[(label, spec for the page, count from the file)]"""
    cases = []

    def add(label, typ, n, steps=(), what=None):
        cases.append((label, {"type": typ, "what": what, "steps": [list(s) for s in steps]}, n))

    items = sorted(F.page)
    master = len(items) == 467
    if not master and SOURCE.resolve() != (HERE / "samples" / "TE_Demo.lpproj").resolve():
        print("skipped: the project is not the Master project the reference numbers were agreed on (467 widgets and clips, it has %d): they did not run" % len(items))
    add("widget: all", "widget", len(items))
    for k in sorted({F.kind(i) for i in items}):
        add("widget: kind " + k, "widget", sum(F.kind(i) == k for i in items), what=k)
    add("widget: name contains m", "widget", sum(has(F.label(i), "m") for i in items), [("name", "wname", "has", "m")])
    add("widget: name does not contain m", "widget", sum(not has(F.label(i), "m") for i in items), [("name", "wname", "not", "m")])
    names = [F.label(i) for i in items if F.label(i)]
    if names:
        top = max(set(names), key=names.count)
        add("widget: name is exactly", "widget", sum(F.label(i).lower() == top.lower() for i in items), [("exact", "wname", top)])
    for j in sorted({F.page[i] for i in items})[:3]:
        add("widget: page %d" % (j + 1), "widget", sum(F.page[i] == j for i in items), [("where", "wpage", str(j))])
    cols = [c for i in items if F.typ(i) == "Track" for c in F.colours(i)]
    col = max(set(cols), key=cols.count) if cols else None
    if col:
        add("widget: Color", "widget", sum(col in F.colours(i) for i in items), [("where", "wcol", str(col))])

    rows = F.rows
    pairs = {(u, g) for u, g, a in rows}
    base = lambda g: g.split("#")[0]
    add("gesture: all", "gesture", len(pairs))
    for b in sorted({base(g) for u, g in pairs}):
        add("gesture: " + b, "gesture", sum(base(g) == b for u, g in pairs), [("exact", "gsel", decode_actions.gesture_word(b))])
    add("gesture: contains press", "gesture", sum(has(decode_actions.gesture_word(base(g)), "press") for u, g in pairs), [("name", "gsel", "has", "press")])
    add("gesture: on clips of one kind", "gesture", sum(F.kind(u) == "track:audio:loop" for u, g in pairs), [("where", "wkind", "track:audio:loop")])
    add("gesture: page 1", "gesture", sum(F.page[u] == 0 for u, g in pairs), [("where", "wpage", "0")])

    cat = json.loads((LIB / "actions_catalog.json").read_text(encoding="utf-8"))["actions"]
    by_id = {}
    for r in cat:
        by_id.setdefault(r.get("identifier_in_file"), []).append(r["name"].replace("Colour", "Color"))
    add("action: all", "action", len(rows))
    idents = [a.get("Identifier") for u, g, a in rows]
    single = [i for i in sorted(set(idents)) if len(by_id.get(i, [])) == 1]
    for i in single[:6]:
        add("action: " + i, "action", idents.count(i), [("exact", "act2", by_id[i][0])])
    ramp = [(u, g, a) for u, g, a in rows if "Ramp Duration" in (a.get("Parameters") or {})]
    if ramp:
        add("action: Any with option Ramp", "action", len(ramp), [("option", "Ramp")])
    ig = [x for x in rows if (x[2].get("Parameters") or {}).get("Parameter") == "Input Gain"]
    if ig:
        add("action: parameter Input Gain", "action", len(ig), [("exact", "apar", "Input Gain")])
        igr = [x for x in ig if "Ramp Duration" in x[2]["Parameters"]]
        if igr:
            add("action: Input Gain > Ramp > Any", "action", len(igr), [("exact", "apar", "Input Gain"), ("option", "Ramp")])
    add("action: on the gesture Long Press", "action", sum(base(g) == "Long Press" for u, g, a in rows), [("where", "ges", "Long Press")])

    T = [(u, g, a, F.targets(a, fxname)) for u, g, a in rows]
    add("target: all", "target", len(rows))
    for k in ("effect", "send", "bus", "input", "colorgroup", "instrument", "midiplugin", "clip", "widget", "page", "mididest", "playgroup"):
        n = sum(any(t["kind"] == k for t in x[3]) for x in T)
        if n:
            add("target: kind " + k, "target", n, what=k)

    def named(kind, key="name"):
        l = [t[key] for x in T for t in x[3] if t["kind"] == kind and t[key]]
        low = [str(x).lower() for x in l]
        return max(l, key=lambda x: low.count(str(x).lower())) if l else None

    def hit(kind, nm=None, **more):
        def ok(t):
            return t["kind"] == kind and (nm is None or same(t["name"], nm)) and all(f(t) for f in more.values())
        return [x for x in T if any(ok(t) for t in x[3])]

    for kind in ("effect", "send", "bus", "colorgroup", "input", "clip"):
        nm = named(kind)
        if not nm:
            continue
        add("target: %s named %s" % (kind, nm), "target", len(hit(kind, nm)), [("exact", "tname", nm)], kind)
        part = nm[:3]
        add("target: %s name contains %s" % (kind, part), "target",
            sum(any(t["kind"] == kind and has(t["name"], part) for t in x[3]) for x in T), [("name", "tname", "has", part)], kind)
    fx = named("effect")
    if fx:
        strips = [s for x in hit("effect", fx) for t in x[3] if t["kind"] == "effect" and same(t["name"], fx) for s, _ in F.owners(t["id"])]
        st = max(set(strips), key=strips.count) if strips else None
        if st and F.name(st):
            add("target: effect on one strip", "target",
                sum(any(t["kind"] == "effect" and same(t["name"], fx) and any(F.name(s).lower() == F.name(st).lower() for s, _ in F.owners(t["id"])) for t in x[3]) for x in T),
                [("exact", "tname", fx), ("where", "tstrip", F.name(st))], "effect")
    for u0, kind, label, key, val, keep in (
            ("wname", "bus", "widget name contains m", "name", "m", lambda u: has(F.label(u), "m")),
            ("wpage", "bus", "widget on page 1", "where", "0", lambda u: F.page[u] == 0)):
        steps = [("name", u0, "has", val)] if key == "name" else [("where", u0, val)]
        add("target: %s, %s" % (kind, label), "target", sum(keep(x[0]) for x in hit(kind)), steps, kind)
    if any(base(x[1]) == "Long Press" for x in hit("bus")):
        add("target: bus on Long Press", "target", sum(base(x[1]) == "Long Press" for x in hit("bus")), [("where", "ges", "Long Press")], "bus")
    if "Audio Bus Mute" in idents and by_id.get("Audio Bus Mute"):
        nm = by_id["Audio Bus Mute"][0]
        add("target: bus with action " + nm, "target", sum(x[2].get("Identifier") == "Audio Bus Mute" for x in hit("bus")), [("where", "act", nm)], "bus")
    inp = named("input")
    par = next((t["par"] for x in T for t in x[3] if t["kind"] == "input" and t["name"] == inp and t["par"]), None) if inp else None
    if par:
        add("target: input %s with parameter %s" % (inp, par), "target", len(hit("input", inp, par=lambda t: t["par"] == par)), [("exact", "tname", inp), ("exact", "par", par)], "input")
    ck_page = next((t["id"] for x in T for t in x[3] if t["kind"] == "clip"), None)
    if ck_page is not None:
        k = F.kind(ck_page)
        add("target: clip kind", "target", sum(any(t["kind"] == "clip" and F.kind(t["id"]) == k for t in x[3]) for x in T), [("where", "tclip", k)], "clip")

    fxids = [i for i in fxname if i in F.objs and F.owners(i)]           # an effect on no strip is not a copy
    plugs = len(fxids) + sum(F.typ(i) in ("PluginAudioSource", "PluginMIDISource") for i in F.objs)
    add("plugin: every copy", "plugin", plugs)
    pn = [fxname[i] for i in fxids]
    if pn:
        low = [str(x).lower() for x in pn]                       # capitals never matter: "ParametricEq" and "ParametricEQ" are one name
        nm = "Pumphouse" if "Pumphouse" in pn else max(pn, key=lambda x: low.count(str(x).lower()))
        add("plugin: " + nm, "plugin", low.count(nm.lower()), [("exact", "pname", nm)])
        ids = [i for i in fxids if same(fxname[i], nm)]
        st = next((s for i in ids for s, _ in F.owners(i)), None)
        if st and F.name(st):
            add("plugin: sits on", "plugin", sum(any(F.name(s).lower() == F.name(st).lower() for s, _ in F.owners(i)) for i in ids),
                [("exact", "pname", nm), ("where", "sits", F.name(st))])
        for pp in ("pre", "post"):
            n = sum(any(w == pp for _, w in F.owners(i)) for i in ids)
            if n:
                add("plugin: %s %s-fader" % (nm, pp), "plugin", n, [("exact", "pname", nm), ("where", "prepost", pp)])

    if master:   # the numbers agreed for the Master project
        want = {"widget: name contains m": 72, "gesture: Long Press": 71, "action: Any with option Ramp": 206, "action: Input Gain > Ramp > Any": 6}
        got = {c[0]: c[2] for c in cases}
        for k, v in want.items():
            ck("reference number from the file: %s = %d" % (k, v), got.get(k) == v, got.get(k))
        pump = [(u, g, a) for u, g, a, tl in T if any(t["kind"] == "effect" and t["name"] == "Pumphouse" for t in tl)]
        strips = {s for u, g, a, tl in T for t in tl if t["kind"] == "effect" and t["name"] == "Pumphouse" for s, _ in F.owners(t["id"])}
        ck("reference number from the file: Pumphouse = 14 actions, on 7 strips", len(pump) == 14 and len(strips) == 7, (len(pump), len(strips)))
        rv = hit("effect", "Reverb (built-in)") or hit("effect", "Reverb")
        ck("reference number from the file: Effect Reverb = 22 actions", len(rv) == 22, len(rv))
    return cases


tmp = Path(tempfile.mkdtemp(prefix="te_v020_8_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")


def render(project):
    es.STATE["path"] = project
    page = tmp / (project.stem + ".html")
    page.write_bytes(es.render_page())
    return page


def harness(page, mode):
    return subprocess.run([node, str(HERE / "v020_8_find_harness.js"), str(page), str(HERE), mode, str(tmp)], capture_output=True, text=True, encoding="utf-8", timeout=280)


def report(mode, run):
    global bad, total
    lines = [x for x in run.stdout.splitlines() if x.startswith(("PASS ", "FAIL ", "INFO "))]
    print("\n".join(lines))
    total += sum(not x.startswith("INFO ") for x in lines)
    bad += sum(x.startswith("FAIL ") for x in lines)
    if run.returncode not in (0, 1) or (run.returncode == 1 and not any(x.startswith("FAIL ") for x in lines)):
        ck(mode + ": the page harness finished", False, (run.stderr or run.stdout)[-800:])


def save(project, payload, dest):
    p = lp_core.read_project(project)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in payload.items() if k in es.PAYLOAD_KEYS and v is not None})
    return lp_push05.push(project, dict(p.token), pay, log=lambda *_: None, dest=dest)


def dump_of(project):
    run = harness(render(project), "dump")
    line = next((x for x in run.stdout.splitlines() if x.startswith("DUMP ")), None)
    return json.loads(line[5:]) if line else {"errs": [(run.stderr or run.stdout)[-600:]], "d": None, "ghosts": -1}


def replace_cfg(F, fxname, master):
    """What the replaces work on, taken from the project; the numbers are counted here from the file."""
    named, spelled, copies = {}, {}, {}
    for n, (u, g, a) in enumerate(F.rows):
        for t in F.targets(a, fxname):
            if t["kind"] == "effect" and t["name"]:
                low = str(t["name"]).lower()
                named.setdefault(low, set()).add(n)
                spelled.setdefault(low, t["name"])
    for i, nm in fxname.items():
        if i in F.objs and F.owners(i):
            copies.setdefault(str(nm).lower(), []).append(nm)
    top = sorted(named, key=lambda k: (-len(named[k]), k))

    def effect(want, place):
        low = want.lower() if master else top[min(place, len(top) - 1)] if top else ""
        return {"name": spelled.get(low, want), "n": len(named.get(low, ()))}
    plain = {k: sum(F.rows[n][2].get("Identifier") != "Adjust Effect Parameter" for n in named[k]) for k in named}   # actions that need no parameter

    def takes_library():       # a new plugin whose parameters are unknown must still have an action to go to: the effect with the most that need none
        if master or not top:
            return effect("Pumphouse", 1)
        low = max(top, key=lambda k: plain[k])
        return {"name": spelled[low], "n": len(named[low])}
    most = max(sorted(copies), key=lambda k: len(copies[k])) if copies else ""
    ig = [a for u, g, a in F.rows if (a.get("Parameters") or {}).get("Parameter") == "Input Gain" and "Ramp Duration" in a["Parameters"]]
    return {"master": master, "fxadd": effect("Reverb", 0), "fxlib": takes_library(),
            "plugin": {"name": "Pumphouse" if master else copies[most][0] if most else ""},
            "rename": sum(has(F.label(i), "m") for i in F.page), "option": len(ig)}


def file_diff(name, s, A, B, fxname):
    """Only the shown change may differ between the original A and the saved B."""
    ticked = {int(u) for u in s["ticked"] if str(u).isdigit()}
    changed = {i for i in set(A.objs) & set(B.objs) if A.raw[i] != B.raw[i]}
    new, gone = set(B.objs) - set(A.objs), set(A.objs) - set(B.objs)
    trig = {t for t in set(A.bind) | set(B.bind) if A.bind.get(t) != B.bind.get(t)}
    who = {int(t.split(":")[0]) for t in trig if t.split(":")[0].isdigit()}
    others = [n for n in set(A.entries) | set(B.entries) if n != PROFILE and A.entries.get(n) != B.entries.get(n)]
    orphans = {t for t in A.bind if t.split(":")[0].isdigit() and int(t.split(":")[0]) not in A.objs}   # triggers of widgets that are gone: every save removes them (TE-116)
    if orphans:
        ck(name + ": the triggers of widgets that no longer exist are gone", not orphans & set(B.bind), sorted(orphans & set(B.bind))[:5])
        trig -= orphans
        who = {int(t.split(":")[0]) for t in trig if t.split(":")[0].isdigit()}
    if name in ("plugin", "fxadd", "fxlib") and len(A.page) != 467:   # (not on the Master project: its check stays strict) a plugin that keeps its state in a file brings that file and its Resources.plist line
        states = {"Resources/" + F.data(i)["resourcePath"] for F in (A, B) for i in changed | new if i in F.objs and F.data(i).get("resourcePath")}
        others = [n for n in others if not (n in states or states and n == "Resources.plist")]
    if name.startswith("kind"):         # a clip that stops being one (or a widget that becomes one): the save takes other actions' aim at it away
        cut = {i for i in ticked if (A.typ(i) == "Track") != (B.typ(i) == "Track")}
        others = [n for n in others if not (n.endswith(".controllerprofile") or n.startswith("Resources"))]
        bad_acts = []
        for t in trig:
            now = [(a.get("Identifier"), a.get("Subject")) for a in B.bind.get(t, [])]
            exp = []
            for a in A.bind.get(t, []):
                toks = [x for x in str(a.get("Subject") or "").split(",") if x]
                keep = [x for x in toks if not (re.match(r"^#(\d+)", x) and int(x[1:].split(":")[0]) in cut and t.split(":")[0] != x[1:].split(":")[0])]
                if keep or not toks:
                    exp.append((a.get("Identifier"), ",".join(keep) if toks else a.get("Subject")))
            if exp != now:
                bad_acts.append((t, exp[:2], now[:2]))
        ck(name + ": actions differ only by no longer aiming at what stopped being a clip / widget", not bad_acts, bad_acts[:3])
    elif name == "plugin":        # swapped in place: the actions keep aiming at the same effects, only parameters change
        aim = lambda F, t: [re.findall(r"#(\d+)", a.get("Subject") or "") for a in F.bind.get(t, [])]
        wrong = [t for t in set(A.bind) | set(B.bind) if any(x not in aim(A, t) for x in aim(B, t))]
        ck(name + ": the actions keep their targets", not wrong, wrong[:5])
    else:
        ck(name + ": actions changed only on ticked widgets", who <= ticked and all(t.split(":")[0].isdigit() for t in trig), sorted(who - ticked)[:10] or sorted(trig)[:10])
    ck(name + ": no other file inside the project changed", not others, others)
    keys = lambda i: {k for k in set(A.data(i)) | set(B.data(i)) if A.data(i).get(k) != B.data(i).get(k)}
    types = lambda ids, F: sorted({F.typ(i) for i in ids})
    if name.startswith("gesture"):
        ck(name + ": no object changed", not changed and not new and not gone, [types(changed, A), types(new, B), types(gone, A)])
        fr, to = s["from"], s["to"]
        wrong = []
        for u in ticked:
            was = {t.partition(":")[2]: A.bind[t] for t in A.bind if t.startswith("%d:" % u)}
            now = {t.partition(":")[2]: B.bind[t] for t in B.bind if t.startswith("%d:" % u)}
            exp = dict(was)
            for g in [g for g in was if g.split("#")[0] == fr]:
                cell = g.partition("#")[2]
                key = to + "#" + cell if cell and {"ButtonGridWidget": "Press", "SteppedDialWidget": "Select"}.get(A.typ(u)) == to else to
                if key in was and name == "gestureleave":
                    continue
                if u not in who:          # the row says why it stays (the new gesture is not one of this kind)
                    continue
                prior = [] if (key in was and name == "gesturereplace") else exp.get(key, [])
                exp[key] = prior + was[g]
                del exp[g]
            if exp != now:
                wrong.append((u, sorted(was), sorted(now)))
        ck(name + ": every ticked widget has its actions where the row said", not wrong and bool(who), wrong[:4])
    elif name in ("fxadd", "fxlib"):
        ck(name + ": only new effects and the effect lists of the strips changed",
           bool(new) and all(B.typ(i) == "Effect" for i in new) and not gone
           and all(keys(i) <= ({"effects"} if A.typ(i) == "Project" else {"preFaderEffects", "postFaderEffects"}) for i in changed),
           [types(new, B), types(gone, A), [(A.typ(i), sorted(keys(i))) for i in changed][:6]])
    elif name == "plugin":
        ck(name + ": the copies of the plugin keep their rows and slots, only their plugin state changes",
           bool(changed) and not new and not gone and changed == {i for i in A.objs if A.typ(i) == "Effect" and same(fxname.get(i), s["plugin"])}
           and all(keys(i) <= {"dictionaryRepresentation", "resourcePath"} for i in changed),
           [types(changed, A), types(new, B), types(gone, A)])
    elif name in ("send", "option"):
        ck(name + ": no object changed", not changed and not new and not gone and bool(trig), [types(changed, A), types(new, B), types(gone, A), len(trig)])
    elif name == "rename":
        ck(name + ": only the names of the ticked widgets changed", not new and not gone and not trig and changed <= ticked and all(keys(i) == {"title"} for i in changed),
           [sorted(changed - ticked)[:8], [sorted(keys(i)) for i in changed][:4]])
    else:   # kind changes
        lists = ("Scene", "Group", "Sequence", "TextWidget")
        stray = [(i, A.typ(i)) for i in changed if i not in ticked and A.typ(i) not in lists + ("TrackPlaybackSequenceTrack",)]
        ck(name + ": only the ticked ones and the lists that hold them changed", not stray, stray[:8])
        ck(name + ": rows come and go only as a clip needs them", all(B.typ(i) == "TrackPlaybackSequenceTrack" for i in new)
           and all(A.typ(i) in ("TrackPlaybackSequenceTrack", "TrackPlaybackSequenceTrackSegment", "Layer", "AudioSegment", "MIDISegment") for i in gone),
           [types(new, B), types(gone, A)])


SCENARIOS = ("gesturereplace", "gestureadd", "gestureleave", "gesturecell", "fxadd", "fxlib", "plugin", "send", "option", "rename",
             "kindmix", "kind_slider:fader", "kind_slider:dial", "kind_rotaryencoder", "kind_button", "kind_buttongrid", "kind_steppeddial", "kind_xypad",
             "kind_text", "kind_clipslicer", "kind_track:audio:loop", "kind_track:audio:oneshot", "kind_track:midi:loop", "kind_track:midi:oneshot")

try:
    es.RECENT_FILE = tmp / "recent.json"
    base = tmp / "base.lpproj"
    shutil.copy2(SOURCE, base)
    F = File(base)
    fxname = effect_names(base)
    page = render(base)
    ck("node is installed", bool(node))

    if not REPLACE_ONLY:
        print("(a) hits of every Type and filter")
        cases = count_cases(F, fxname)
        (tmp / "spec.json").write_text(json.dumps([c[1] for c in cases]), encoding="utf-8")
        report("counts", harness(page, "counts"))
        got = json.loads((tmp / "counts.json").read_text(encoding="utf-8")) if (tmp / "counts.json").exists() else []
        for i, (label, spec, n) in enumerate(cases):
            ck("%s: %d" % (label, n), i < len(got) and got[i] == n, "the page has %s" % (got[i] if i < len(got) else "nothing"))

    print("(b) replaces, saved and opened again")
    (tmp / "cfg.json").write_text(json.dumps(replace_cfg(F, fxname, len(F.page) == 467)), encoding="utf-8")
    ghosts = dump_of(base)["ghosts"]                                   # (leaves the page of `base` as render() writes it)
    with ThreadPoolExecutor(3) as pool:
        runs = dict(zip(SCENARIOS, pool.map(lambda m: harness(page, m), SCENARIOS)))
    for name in SCENARIOS:
        report(name, runs[name])
    for name in SCENARIOS:          # one after the other: the server's page state is shared
        fname = name.replace(":", "_")
        f = tmp / (fname + ".json")
        if not f.exists():
            if name != "gesturecell":
                ck(name + ": the page made a payload", False)
            continue
        s = json.loads(f.read_text(encoding="utf-8"))
        work = tmp / (fname + ".lpproj")
        try:
            r = save(base, s["payload"], work)
        except lp_core.PushError as e:
            ck(name + ": the save code accepts it", False, e)
            continue
        ck(name + ": saved to a new file, nothing skipped", r.get("ok") and not r.get("skipped") and work.exists(), r.get("error") or r.get("skipped"))
        if not work.exists():
            continue
        B = File(work)
        ck(name + ": no dangling references", not lp_push05._no_dangling(B.objs))
        file_diff(name, s, F, B, fxname)
        got = dump_of(work)
        diff = [(k, x, s["after"][k].get(x), (got["d"] or {}).get(k, {}).get(x)) for k in s["after"] for x in set(s["after"][k]) | set((got["d"] or {}).get(k, {}))
                if s["after"][k].get(x) != (got["d"] or {}).get(k, {}).get(x)]
        short = [(k, x, {f: (str((p or {}).get(f))[:150], str((q or {}).get(f))[:150]) for f in set(p or {}) | set(q or {}) if (p or {}).get(f) != (q or {}).get(f)}) for k, x, p, q in diff[:2]]
        ck(name + ": opened again it is what the page showed, no new ghosts", not got["errs"] and not diff and got["ghosts"] == ghosts, [got["errs"], got["ghosts"], len(diff), short])
    print("\n%d checks, %d failed" % (total, bad))
finally:
    es.RECENT_FILE = real_recent
    if os.environ.get("TE_KEEP_TMP"):
        print("kept", tmp)
    else:
        shutil.rmtree(tmp, ignore_errors=True)
sys.exit(1 if bad else 0)
