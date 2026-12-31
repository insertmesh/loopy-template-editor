r"""v0.20 TE-125: Save really deletes buses, inputs, instruments, MIDI strips and sends.
Run: py -3 -I -X utf8 test_te125.py
Real saves of temp copies of samples/TE_Demo.lpproj (and, for AUv3 instruments / MIDI plugins, of TE_BASE_PROJECT when set), then
reopened: the deleted rows are gone, nothing anywhere points at them, everything else is as before, "Send N" still reaches the same
bus, the editor opens the result with no new Problems. te125_harness.js does the same from the real page (node)."""
import copy
import hashlib
import json
import os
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
BASE = os.environ.get("TE_BASE_PROJECT")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-112s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:700]))
    if not cond:
        fails.append(label)


refs = lp_core.refs
ref = lp_core.ref


def of(p, typ):
    return [i for i, (t, _) in p.objs.items() if t == typ]


def project(p):
    return next(d for t, d in p.objs.values() if t == "Project")


def listed(p, typ):
    pj = project(p)
    ids = [x for k in ("audioBuses", "audioSources", "midiSources") for x in refs(pj.get(k))]
    return [i for i in ids if p.objs[i][0] == typ]


def title(p, i):
    return p.objs[i][1].get("title") or p.objs[i][1].get("name") or ""


def profiles(path):
    out = {}
    with zipfile.ZipFile(path) as z:
        for n in z.namelist():
            if n.endswith(".controllerprofile") and "Save Points" not in n:
                out[n] = plistlib.loads(z.read(n)).get("Bindings", [])
    return out


def targets(a):
    """[(strip id, send number or None)] of one action."""
    par = (a.get("Parameters") or {}).get("Parameter")
    m0 = re.match(r"^Send (\d+)$", par) if isinstance(par, str) else None
    out = []
    for tok in str(a.get("Subject") or "").split(","):
        m = re.match(r"^(?:Group )?#(\d+)(?::(.*))?$", tok.strip())
        if not m:
            continue
        s = re.match(r"^Send (\d+)$", m.group(2) or "") or m0
        out.append((int(m.group(1)), int(s.group(1)) if s else None))
    return out


def send_uses(path, p, gone):
    """Every surviving (profile, trigger, identifier, strip, bus) an action reaches through "Send N"."""
    out = []
    for n, bs in profiles(path).items():
        for b in bs:
            for a in b["Actions"]:
                for strip, num in targets(a):
                    if num is None or strip in gone or strip not in p.objs:
                        continue
                    sends = refs(p.objs[strip][1].get("sends"))
                    if 1 <= num <= len(sends) and sends[num - 1] not in gone:
                        out.append((n, str(b["Trigger"]), a["Identifier"], strip, ref(p.objs[sends[num - 1]][1].get("bus"))))
    return sorted(out)


def pointing_at(path, dead):
    """Everything in the written file that still names one of `dead`."""
    p = lp_core.read_project(path)
    out = []

    def walk(v, where):
        if isinstance(v, dict):
            if "_type" in v and v["_type"] != "Set" and isinstance(v.get("_value"), int) and v["_value"] in dead:
                out.append(where)
            for k, x in v.items():
                walk(x, where)
        elif isinstance(v, list):
            for x in v:
                walk(x, where)

    for i, (t, d) in p.objs.items():
        walk(d, "object %d %s" % (i, t))
        for k in d:
            if any(int(x) in dead for x in re.findall(r"__(\d+)_", k)):
                out.append("stored value " + k)
    for n, bs in profiles(path).items():
        for b in bs:
            for a in b["Actions"]:
                texts = [str(a.get("Subject", ""))] + [x for x in (a.get("Parameters") or {}).values() if isinstance(x, str)]
                for t in texts:
                    if not t.startswith(("Play Group ", "Plugin:", "Endpoint:")) and any(int(x) in dead for x in re.findall(r"(?<!\w)#(\d+)", t)):     # not "Press#2": a cell
                        out.append("%s %s %s" % (n[-40:], b["Trigger"], t))
            if str(b["Trigger"]).partition(":")[0].isdigit() and int(str(b["Trigger"]).partition(":")[0]) in dead:
                out.append("trigger %s" % b["Trigger"])
    return out


def without(v, dead):
    """`v` as it has to look once `dead` is gone (None = the whole field goes)."""
    if isinstance(v, dict):
        if "_type" in v and v["_type"] != "Set" and isinstance(v.get("_value"), int) and not isinstance(v.get("_value"), bool):
            return None if v["_value"] in dead else v
        return {k: y for k, x in v.items() for y in [without(x, dead)] if y is not None or x is None}
    if isinstance(v, list):
        return [y for x in v for y in [without(x, dead)] if y is not None or x is None]
    return v


def others_unchanged(a, b, dead, edited=()):
    """Surviving objects that differ from "before, minus the deleted ids"."""
    bad = []
    for i, (t, d) in a.objs.items():
        if i in dead or i in edited:
            continue
        if i not in b.objs:
            bad.append("object %d %s disappeared" % (i, t))
            continue
        want, got = without(d, dead), b.objs[i][1]
        if t == "Project":
            want.pop("mixerVisibleCollapsedItems", None)
            got = {k: v for k, v in got.items() if k != "mixerVisibleCollapsedItems"}
        if i == ref(project(a).get("keyValueStore")):
            want = {k: v for k, v in want.items() if not re.search(r"__\d+_Send_\d+_", k) and not any(int(x) in dead for x in re.findall(r"__(\d+)_", k))}
            got = {k: v for k, v in got.items() if not re.search(r"__\d+_Send_\d+_", k)}
        if want != got:
            bad.append("object %d %s changed: %s" % (i, t, sorted(k for k in set(want) | set(got) if want.get(k) != got.get(k))[:4]))
    bad += ["object %d is new" % i for i in b.objs if i not in a.objs]
    return bad


def sha(f):
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def act(shape, ident, subj, **params):
    a = copy.deepcopy(shape.get(ident) or {"Identifier": ident, "Parameters": {}, "Timing": "Sequential"})
    a["Subject"] = subj
    a["Parameters"] = dict(a.get("Parameters") or {}, **params)
    return a


def prepare(src, dst, make_uses):
    """A copy of `src` with extra on-screen actions (and the same on one controller profile, when there is one)."""
    prof = plistlib.loads(lp_core.read_project(src).profile_bytes)
    shape = {}
    for b in prof["Bindings"]:
        for a in b["Actions"]:
            shape.setdefault(a["Identifier"], a)
    p = lp_core.read_project(src)
    host = next(i for i, (t, _) in p.objs.items() if t == "ButtonWidget")
    uses = make_uses(lambda *a, **k: act(shape, *a, **k))
    used = {b["Trigger"] for b in prof["Bindings"]}
    free = (t for t in ("%d:%s" % (w, g) for w in of(p, "ButtonWidget") for g in ("Press", "Release", "Long Press", "Two-Finger Tap", "Swipe Up",
                                                                                 "Swipe Down", "Swipe Left", "Swipe Right", "Double Tap")) if t not in used)
    for a in uses:
        prof["Bindings"].append({"Actions": [a], "Trigger": next(free)})
    zin = zipfile.ZipFile(src)
    hw_name = next((n for n in zin.namelist() if n.startswith("Control Profiles/") and n.endswith(".controllerprofile")), None)
    hw = plistlib.loads(zin.read(hw_name)) if hw_name else None
    if hw:
        for n, a in enumerate(uses):
            hw["Bindings"].append({"Actions": [copy.deepcopy(a)], "Trigger": "95%02x7f" % (20 + n)})

    def data(x):
        d = lp_plist.dumps(x)
        return d.encode("utf-8") if isinstance(d, str) else d

    with zipfile.ZipFile(dst, "w") as zout:
        for i in zin.infolist():
            body = data(prof) if i.filename.endswith(lp_core.PROFILE) else data(hw) if i.filename == hw_name else zin.read(i.filename)
            zout.writestr(i, body)
    return dst


tmp = Path(tempfile.mkdtemp(prefix="te_125_"))
saved_files = []


def case(label, base, payload, gone, extra_dead=(), edited=(), keep_page=True):
    """One real save; `gone` = the strips / sends asked for. -> (saved path, project before, project after, report)."""
    w = tmp / (re.sub(r"\W+", "_", label) + ".lpproj")
    shutil.copy(base, w)
    a = lp_core.read_project(base)
    rep = lp_push05.push(w, dict(lp_core.read_project(w).token), payload, log=lambda *x: None)
    b = lp_core.read_project(w)
    dead = set(a.objs) - set(b.objs)
    skipped = [s for s in rep.get("skipped", []) if s.get("kind") != "gone"]
    ck("%s: saved, nothing skipped" % label, not skipped, skipped)
    ck("%s: the deleted objects are gone" % label, set(gone) <= dead, sorted(set(gone) - dead))
    left = pointing_at(w, dead)
    ck("%s: no reference to a deleted object is left anywhere" % label, not left, left[:5])
    stray = [(i, a.objs[i][0]) for i in dead - set(gone) - set(extra_dead)
             if a.objs[i][0] not in ("AudioBusSend", "Effect", "AudioBusAudioSource", "GroupMIDIDestination", "CoreMIDIDestination",
                                     "AudioUnitMIDIDestination", "PluginMIDIDestination")]
    ck("%s: only owned things go with them" % label, not stray, stray)
    bad = others_unchanged(a, b, dead, edited)
    ck("%s: every other object is unchanged" % label, not bad, bad[:5])
    if not edited:
        u0, u1 = send_uses(base, a, dead), send_uses(w, b, dead)
        ck("%s: every \"Send N\" action still reaches the same bus" % label, u0 == u1,
           (len(u0), len(u1), sorted(set(u0) - set(u1))[:3], sorted(set(u1) - set(u0))[:3]))
    if keep_page:
        saved_files.append((label, base, w))
    return w, a, b, rep


def dels(*ids):
    return {"mixer": {"del": {str(i): True for i in ids}}}


try:
    src = lp_core.read_project(SOURCE)
    buses, inputs = listed(src, "AudioBus"), listed(src, "HardwareAudioSource")
    drum = next(i for i in buses if title(src, i) == "DrumFX")
    midi_colour, core = listed(src, "GroupMIDISource"), listed(src, "CoreMIDISource")
    strip = next(i for i in inputs if len(refs(src.objs[i][1].get("sends"))) >= 4)
    sends = refs(src.objs[strip][1]["sends"])
    groups = [i for i, (t, d) in src.objs.items() if t == "Group" and len(refs(d.get("tracks"))) >= 2]

    def uses(A):
        out = [A("Audio Source Parameter", "#%d" % strip, Parameter="Send %d" % n) for n in (1, 2, 3, 4)]
        out += [A("Audio Bus Mute", "#%d" % drum), A("Audio Source Mute", "#%d" % inputs[1]), A("Group Mute", "Group #%d" % groups[0]),
                A("Audio Source Parameter", "#%d,#%d" % (strip, inputs[1]), Parameter="Send 3")]
        out += [A("Group Parameter", "Group #%d" % groups[1], Parameter="Send %d" % n) for n in (1, 3, 5)]
        return out

    base = prepare(SOURCE, tmp / "base.lpproj", uses)

    case("a bus others send to", base, dels(drum), [drum])
    case("a hardware input", base, dels(inputs[1]), [inputs[1]])
    case("a MIDI colour strip", base, dels(midi_colour[0]), [midi_colour[0]])
    case("a MIDI device", base, dels(core[0]), [core[0]])
    w, a, b, _ = case("one send in the middle", base, dels(sends[1]), [sends[1]])
    on_strip = sorted((x["Parameters"]["Parameter"], x.get("Subject", "")) for bs in profiles(w).values() for bd in bs for x in bd["Actions"]
                      if x.get("Subject", "") == "#%d" % strip and x["Identifier"] == "Audio Source Parameter")
    ck("one send: the later sends moved up, the action of the deleted send went", refs(b.objs[strip][1]["sends"]) == sends[:1] + sends[2:]
       and sum(1 for p_, _s in on_strip if p_ == "Send 2") >= 1, on_strip)
    case("several strips at once", base, dels(drum, inputs[1], inputs[2], midi_colour[1], core[1], sends[1]),
         [drum, inputs[1], inputs[2], midi_colour[1], core[1], sends[1]])
    w, a, b, _ = case("strips and a colour", base, dict(dels(drum, inputs[1], sends[2]), deletedGroups=[{"id": str(groups[0]), "mode": "delete"}]),
                      [drum, inputs[1], sends[2], groups[0]], extra_dead=refs(src.objs[groups[0]][1].get("tracks"))
                      + [i for i, (t, _d) in src.objs.items() if t in ("Track", "TrackPlaybackSequenceTrack", "GroupMIDISource", "GroupAudioSource", "Sequence")],
                      edited=tuple(of(src, "Scene")) + tuple(of(src, "Project")) + tuple(of(src, "Group")) + tuple(of(src, "GroupMIDISource"))
                      + tuple(of(src, "GroupAudioSource")) + tuple(i for i, (t, d) in src.objs.items() if t.endswith("Widget")))

    # a shared effect: it stays while a surviving strip uses it, and goes with its last one
    holders = {}
    for i, (t, d) in src.objs.items():
        for e in refs(d.get("preFaderEffects")) + refs(d.get("postFaderEffects")):
            holders.setdefault(e, []).append(i)
    fx, owner = next((e, o[0]) for e, o in holders.items() if len(o) == 1 and o[0] in inputs + buses)
    other = next(i for i in buses if i != owner)
    share = dels(owner)
    share["mixer"]["p"] = {str(other): {"post": refs(src.objs[other][1].get("postFaderEffects")) + [fx]}}
    w, a, b, _ = case("a shared effect", base, share, [owner], edited=(other,))
    ck("a shared effect: it stays and the surviving strip holds it", fx in b.objs and fx in refs(b.objs[other][1].get("postFaderEffects")))
    w2 = tmp / "shared2.lpproj"
    shutil.copy(w, w2)
    lp_push05.push(w2, dict(lp_core.read_project(w2).token), dels(other), log=lambda *x: None)
    ck("a shared effect: deleted with the last strip that used it", fx not in lp_core.read_project(w2).objs and not pointing_at(w2, {fx, other}))

    # refused: the file stays byte for byte
    for label, ids, why in (("the last on-screen keyboard", listed(src, "KeyboardMIDISource")[:1], "last on-screen keyboard"),
                            ("the main output", of(src, "MasterOutputChannel")[:1], "main output")):
        w = tmp / "blocked.lpproj"
        shutil.copy(base, w)
        try:
            rep = lp_push05.push(w, dict(lp_core.read_project(w).token), dels(*ids), log=lambda *x: None)
            said = json.dumps(rep.get("skipped", []))
        except Exception as ex:  # noqa: BLE001
            said = str(ex)
        ck("refused: %s, with the reason; the file is unchanged" % label, why in said and sha(w) == sha(base), said[:300])

    w = tmp / "allinputs.lpproj"
    shutil.copy(base, w)
    rep = lp_push05.push(w, dict(lp_core.read_project(w).token), dels(*inputs), log=lambda *x: None)
    b = lp_core.read_project(w)
    ck("every input at once: one stays, listed with the reason", len(listed(b, "HardwareAudioSource")) == 1
       and "last input" in json.dumps(rep.get("skipped", [])) and not pointing_at(w, set(inputs) - set(b.objs)), rep.get("skipped"))

    if BASE and Path(BASE).exists():
        eb = lp_core.read_project(BASE)
        inst, midip = listed(eb, "PluginAudioSource"), listed(eb, "PluginMIDISource")
        uid = lambda i: eb.objs[i][1].get("audioUnitIdentifier")
        single = next(i for i in inst if uid(i) not in [uid(x) for x in midip])
        ebase = prepare(BASE, tmp / "ebase.lpproj", lambda A: [A("Audio Source Mute", "#%d" % single), A("Audio Source Mute", "#%d" % midip[0])])
        case("an AUv3 instrument", ebase, dels(single), [single])
        pair = [i for i in inst if uid(i) == uid(midip[0])]
        case("an AUv3 MIDI plugin", ebase, dels(midip[0], *pair), [midip[0]] + pair)
    else:
        print("skipped: TE_BASE_PROJECT is not set: the AUv3 cases did not run")

    # the editor opens every result with no new Problems
    r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True)
    ck("the page builds", r.returncode == 0, r.stderr[-400:])

    def page_of(f):
        out = tmp / (f.stem + ".html")
        if not out.exists():
            es.STATE["path"] = f
            out.write_bytes(es.render_page())
        return str(out)

    def node(job):
        (tmp / "job.json").write_text(json.dumps(job), encoding="utf-8")
        r = subprocess.run(["node", str(HERE / "te125_harness.js"), str(HERE), str(tmp / "job.json")], capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            ck("node harness ran", False, r.stderr[-900:])
            return {}
        return json.loads(Path(job["out"]).read_text(encoding="utf-8"))

    wanted = ("a bus others send to", "one send in the middle", "several strips at once", "strips and a colour", "an AUv3 MIDI plugin")
    pairs = [(n, x, y) for n, x, y in saved_files if n in wanted]
    res = node({"mode": "open", "pages": [page_of(f) for _, x, y in pairs for f in (x, y)], "out": str(tmp / "open.json")})
    for k, (label, _x, _y) in enumerate(pairs):
        before, after = res["pages"][2 * k], res["pages"][2 * k + 1]
        more = {key: (before["counts"].get(key), v) for key, v in after["counts"].items()   # "no action": these saves remove actions
                if key != "noaction" and isinstance(v, int) and v > before["counts"].get(key, 0)}
        ck("%s: the editor opens the result, no new Problems" % label, not after["errs"] and not more and after["ghosts"] <= before["ghosts"],
           (more, before["ghosts"], after["ghosts"], after["errs"][:2]))

    # the real page: delete a middle send, answer the question, Ctrl+Z, save: page and file agree
    res = node({"mode": "send", "page": page_of(base), "strip": strip, "out": str(tmp / "send.json")})
    for how in ("remove", "replace"):
        r = res.get(how) or {}
        ck("page %s: deleting a send asks, with no page errors" % how, r.get("asked") and not r.get("errs"), r.get("errs"))
        if not r.get("asked"):
            continue
        ck("page %s: one Ctrl+Z restores actions and numbers" % how, r["undone"])
        ck("page %s: nothing is listed as not written" % how, not r["notWritten"], r["notWritten"])
        w = tmp / ("page_%s.lpproj" % how)
        shutil.copy(base, w)
        rep = lp_push05.push(w, dict(lp_core.read_project(w).token), r["payload"], log=lambda *x: None)
        b = lp_core.read_project(w)
        ck("page %s: saved, nothing skipped, the send is gone" % how, not rep.get("skipped") and sends[1] not in b.objs and not pointing_at(w, {sends[1]}),
           (rep.get("skipped"), sends[1] in b.objs))
        onscreen = {}
        for bd in profiles(w)[next(n for n in profiles(w) if n.endswith(lp_core.PROFILE))]:
            head = str(bd["Trigger"]).partition(":")[0]
            for x in bd["Actions"]:
                if any(t == strip for t, _n in targets(x)):
                    onscreen.setdefault(head, []).append([x.get("Subject", ""), str((x.get("Parameters") or {}).get("Parameter") or "")])
        shown = {}
        for wid, subj, par in r["after"]:
            shown.setdefault(wid, []).append([subj, par])
        ck("page %s: what the page showed is what the file holds" % how, {k: sorted(v) for k, v in shown.items()} == {k: sorted(v) for k, v in onscreen.items()},
           (shown, onscreen))
finally:
    if "--keep" in sys.argv:
        print("kept", tmp)
    else:
        shutil.rmtree(tmp, ignore_errors=True)

print("%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
