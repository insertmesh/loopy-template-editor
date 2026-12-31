r"""Shared code of test_v020_delete_1.py and _2.py (v0.20 TE-123): nothing is deleted while it is in use without asking, and no
save leaves a new ghost. Page side: v020_delete_harness.js (node, real page, stub DOM): every way to delete, in use and not in use,
with Cancel, Remove, Replace and one Ctrl+Z. Save side: every payload is written into a temp copy of samples/TE_Demo.lpproj (to which
widget actions and controller mappings that use the deleted things were added), reopened, and compared: no dead target that was not
there before. Part 1 has the first half of the ways to delete and the writer's safety net, part 2 the rest."""
import copy
import json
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
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_plist  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def profiles(path):
    """{entry name: bindings} of the on-screen profile and every project control profile."""
    out = {}
    z = zipfile.ZipFile(path)
    for n in z.namelist():
        if n.endswith(".controllerprofile") and "Save Points" not in n:
            out[n] = plistlib.loads(z.read(n)).get("Bindings", [])
    return out


def ghosts(path):
    """Every dead target of every action: (profile, trigger, identifier, what)."""
    p = lp_core.read_project(path)
    profs = profiles(path)
    names = {n.split("/")[1][:-len(".lpcontrolprofile")] for n in profs if n.startswith("Control Profiles/")}
    out = set()
    for n, bs in profs.items():
        for b in bs:
            head = str(b["Trigger"]).partition(":")[0]
            if head.isdigit() and int(head) not in p.objs:
                continue                                    # the binding of a widget that is gone: a leftover trigger, not a ghost
            for a in b["Actions"]:
                texts = [str(a.get("Subject", ""))] + [v for v in (a.get("Parameters") or {}).values() if isinstance(v, str)]
                for t in texts:
                    if t.startswith(("Play Group ", "Plugin:", "Endpoint:")):
                        continue
                    for i in re.findall(r"(?<!\w)#(\d+)", t):      # not "Press#2": a cell
                        if int(i) not in p.objs:
                            out.add((n, b["Trigger"], a["Identifier"], i))
                if a["Identifier"] == "Switch Control Profile" and a.get("Subject") and a["Subject"] not in names:
                    out.add((n, b["Trigger"], a["Identifier"], a["Subject"]))
    return out


def prepare(dst):
    """A copy of the sample in which widget actions and controller mappings use everything the test deletes."""
    p = lp_core.read_project(SOURCE)
    O = p.objs
    title = lambda i: O[i][1].get("title") or O[i][1].get("name") or ""
    refs = lambda v: [x["_value"] for x in (v.get("_value", []) if isinstance(v, dict) else v or []) if isinstance(x, dict)]
    scenes = refs(next(d for t, d in O.values() if t == "Project")["scenes"])
    buttons = [w for w in refs(O[scenes[0]][1]["widgets"]) if O[w][0] == "ButtonWidget"]
    hosts, w1, w2, w3 = buttons[:2], buttons[2], buttons[3], buttons[4]
    page = next(s for s in scenes[1:] if any(O[w][0] == "ButtonWidget" for w in refs(O[s][1].get("widgets"))))
    pagew = next(w for w in refs(O[page][1]["widgets"]) if O[w][0] == "ButtonWidget")
    groups = [i for i, (t, d) in O.items() if t == "Group" and len(refs(d.get("tracks"))) >= 2]
    gdel, gmove, gto, gfree = groups[0], groups[1], groups[2], None
    other = [i for i, (t, d) in O.items() if t == "Group" and i not in (gdel, gmove, gto)]
    clips = [t for g in groups[3:] for t in refs(O[g][1].get("tracks"))]
    c1, c2, c3 = clips[0], clips[1], clips[2]
    owners = {}
    for i, (t, d) in O.items():
        for k in ("preFaderEffects", "postFaderEffects"):
            for f in refs(d.get(k)):
                owners.setdefault(f, []).append(i)
    single = [f for f, o in owners.items() if len(o) == 1 and o[0] not in (gdel, gmove)]
    fx1, fx2, fx3 = single[0], single[1], single[2]
    buses = [i for i, (t, d) in O.items() if t == "AudioBus"]
    inputs = [i for i, (t, d) in O.items() if t == "HardwareAudioSource"]
    bus, bus2 = next(i for i in buses if title(i) == "DrumFX"), next(i for i in buses if title(i) == "VocFX")
    inp, inp2, inp3, sendstrip = inputs[1], inputs[2], inputs[3], inputs[4]
    send = refs(O[sendstrip][1]["sends"]) or O[sendstrip][1]["sends"]
    T = {"hosts": hosts, "w1": w1, "w2": w2, "w3": w3, "page": page, "pagew": pagew, "gdel": gdel, "gmove": gmove, "gto": gto,
         "c1": c1, "c2": c2, "c3": c3, "fx1": fx1, "fx1strip": owners[fx1][0], "fx2": fx2, "fx2strip": owners[fx2][0], "fx3": fx3,
         "fx3strip": owners[fx3][0], "otherstrip": other[0], "bus": bus, "bus2": bus2, "inp": inp, "inp2": inp2, "inp3": inp3,
         "sendstrip": sendstrip, "profile": "04-Drums"}

    prof = plistlib.loads(p.profile_bytes)
    shape = {}
    for b in prof["Bindings"]:
        for a in b["Actions"]:
            shape.setdefault(a["Identifier"], a)

    def act(ident, subj, **params):
        a = copy.deepcopy(shape.get(ident) or {"Identifier": ident, "Parameters": {}, "Timing": "Sequential"})
        a["Subject"] = subj
        a["Parameters"] = dict(a.get("Parameters") or {}, **params)
        return a

    uses = [act("Trigger Widget", "#%d" % w1), act("Trigger Widget", "#%d" % w2), act("Trigger Widget", "#%d" % pagew),
            act("Track Play/Stop", "#%d" % c1), act("Track Play/Stop", "#%d,#%d" % (c2, c3)), act("Scene Activate", "#%d" % page),
            act("Group Mute", "Group #%d" % gdel), act("Group Mute", "Group #%d" % gmove),
            act("Track Play/Stop", "#%d" % refs(O[gdel][1]["tracks"])[0]),
            act("Enable/Disable Effect", "#%d" % fx1), act("Enable/Disable Effect", "#%d" % fx2), act("Enable/Disable Effect", "#%d" % fx3),
            act("Audio Bus Mute", "#%d" % bus), act("Audio Bus Mute", "#%d" % bus2), act("Audio Source Mute", "#%d" % inp),
            act("Audio Source Mute", "#%d" % inp2), act("Audio Source Mute", "#%d" % inp3),
            act("Audio Source Parameter", "#%d" % sendstrip, Parameter="Send 1"),
            act("Switch Control Profile", T["profile"])]
    used_triggers = {b["Trigger"] for b in prof["Bindings"]}
    for n, a in enumerate(uses):
        trig = next(t for t in ("%d:%s" % (h, g) for h in hosts for g in ("Press", "Release", "Long Press", "Two-Finger Tap", "Swipe Up", "Swipe Down", "Swipe Left", "Swipe Right", "Double Tap", "Toggle", "Value")) if t not in used_triggers)
        used_triggers.add(trig)
        prof["Bindings"].append({"Actions": [a], "Trigger": trig})

    zin = zipfile.ZipFile(SOURCE)
    hw_name = next(n for n in zin.namelist() if n.startswith("Control Profiles/03-Perform") and n.endswith(".controllerprofile"))
    hw = plistlib.loads(zin.read(hw_name))
    for n, a in enumerate(uses):
        hw["Bindings"].append({"Actions": [copy.deepcopy(a)], "Trigger": "94%02x7f" % (64 + n)})
    # two actions on one control, both deleted together
    hw["Bindings"].append({"Actions": [copy.deepcopy(uses[0]), copy.deepcopy(uses[1])], "Trigger": "95407f"})

    def data(x):
        d = lp_plist.dumps(x)
        return d.encode("utf-8") if isinstance(d, str) else d

    with zipfile.ZipFile(dst, "w") as zout:
        for i in zin.infolist():
            body = data(prof) if i.filename.endswith(lp_core.PROFILE) else data(hw) if i.filename == hw_name else zin.read(i.filename)
            zout.writestr(i, body)
    T["hwfile"] = hw_name
    return T


def safety_net(T, save, was):
    # the writer's safety net: a deletion that comes without any answer about the actions
    w, rep = save("net_widgets", {"deleted": [T["w1"], T["w2"]]})
    ck("n.1 net: deleted widgets leave no ghost, the result says what was removed", not (ghosts(w) - was)
       and any("Removed the deleted target" in x for x in rep["notes"]), (sorted(ghosts(w) - was)[:4], rep["notes"]))
    w, rep = save("net_colour", {"deletedGroups": [{"id": str(T["gdel"]), "mode": "delete"}]})
    ck("n.2 net: a deleted colour and its clips leave no ghost", not (ghosts(w) - was) and not rep["skipped"],
       (sorted(ghosts(w) - was)[:4], rep["skipped"]))
    w, rep = save("net_page", {"deletedScenes": [T["page"]], "withClips": True})
    ck("n.3 net: a deleted page leaves no ghost", not (ghosts(w) - was) and not rep["skipped"], (sorted(ghosts(w) - was)[:4], rep["skipped"]))
    w, rep = save("net_multi", {"deleted": [T["w1"]], "ghosts": "keep"})
    ck("n.4 net: the old choice 'keep ghosts' writes none either", not (ghosts(w) - was), sorted(ghosts(w) - was)[:4])
    clipsubj = [a["Subject"] for bs in profiles(w).values() for b in bs for a in b["Actions"] if str(a.get("Subject")) == "#%d,#%d" % (T["c2"], T["c3"])]
    ck("n.5 ... and lists of other targets are untouched", len(clipsubj) >= 2, clipsubj)


def run(part):
    if not SOURCE.exists():
        print("skipped: samples not in repo (" + SOURCE.name + ")")
        sys.exit(0)
    tmp = Path(tempfile.mkdtemp(prefix="te_v020d%d_" % part))
    KEEP = "--keep" in sys.argv
    try:
        base = tmp / "base.lpproj"
        T = prepare(base)
        r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True)
        ck("0.1 the page builds", r.returncode == 0, r.stderr[-400:])
        es.STATE["path"] = base
        page = tmp / "page.html"
        page.write_bytes(es.render_page())
        out = tmp / "out"
        out.mkdir()
        (tmp / "targets.json").write_text(json.dumps(T), encoding="utf-8")
        r = subprocess.run(["node", str(HERE / "v020_delete_harness.js"), str(page), str(HERE), str(out), str(tmp / "targets.json"), str(part)],
                           capture_output=True, text=True, encoding="utf-8")
        print(r.stdout)
        n_page = len(re.findall(r"^(?:PASS|FAIL) ", r.stdout, re.M))
        n_bad = len(re.findall(r"^FAIL ", r.stdout, re.M))
        ck("0.2 page checks ran (%d) without a failure" % n_page, r.returncode == 0 and n_page and not n_bad, r.stderr[-800:])

        was = ghosts(base)

        def save(name, payload):
            w = tmp / (name + ".lpproj")
            shutil.copy(base, w)
            rep = lp_push05.push(w, dict(lp_core.read_project(w).token), payload, log=lambda *a: None)
            return w, rep

        saved = 0
        for f in sorted(out.glob("*.json")):
            payload = json.loads(f.read_text(encoding="utf-8"))
            try:
                w, rep = save(f.stem, payload)
            except Exception as ex:  # noqa: BLE001
                ck("save %s" % f.stem, False, repr(ex)[:400])
                continue
            saved += 1
            new = ghosts(w) - was
            skipped = [s for s in rep.get("skipped", []) if s.get("kind") != "gone"]
            ck("save %s: reopened, no new ghost in widgets or control profiles, nothing skipped" % f.stem, not new and not skipped,
               (sorted(new)[:4], skipped[:3]))
        ck("s.0 payloads were saved", saved >= 10, saved)

        if part == 1:
            safety_net(T, save, was)
    finally:
        if KEEP:
            print("kept", tmp)
        else:
            shutil.rmtree(tmp, ignore_errors=True)

    print("%d checks, %d failed" % (total, len(fails)))
    sys.exit(1 if fails else 0)
