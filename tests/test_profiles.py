r"""21_controller_remap R4 test: create, copy, rename and delete controller profiles through the one Push.

Run:  py -3 -X utf8 test_profiles.py [project.lpproj]
Works on temporary copies; the source file is never written. Everything is checked from the WRITTEN file.
"""
import hashlib
import json
import plistlib
import shutil
import sys
import tempfile
import warnings
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import profile_ops  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"   # 25_fixes: neutral demo file in the repo
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-78s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def files_of(p, profile):
    return {dev: data for (prof, dev), data in p.hw.items() if prof == profile}


def profiles(p):
    return sorted({prof for prof, _ in p.hw})


def switches(p):
    """Every 'Switch Control Profile' action as (trigger, Subject, List)."""
    out = []
    for data in [p.profile_bytes] + list(p.hw.values()):
        for b in plistlib.loads(data)["Bindings"]:
            for a in b["Actions"]:
                if a["Identifier"] == "Switch Control Profile":
                    out.append((b["Trigger"], a.get("Subject"), (a.get("Parameters") or {}).get("List")))
    return out


def active(p):
    return next(profile_ops.active_names(r) for i, r in p.raw.items() if p.objs[i][0] == "Project")


def entries(path):
    with zipfile.ZipFile(path) as z:
        return [(i.filename, i.CRC) for i in z.infolist()]


def refused_if_nothing_written(r):
    """2026-12-14 save overhaul: a bad item is now SKIPPED and listed (ok, file untouched) instead of refusing the whole
    save. These checks assert "that item is not written, the file is unchanged", so a result that wrote nothing but
    skipped something counts as the old refusal (the reasons are the old messages)."""
    if r.get("ok") and r.get("nothing") and r.get("skipped"):
        raise lp_core.PushError("; ".join(s["why"] for s in r["skipped"]))
    return r


def push(path, hw):
    p = lp_core.read_project(path)
    return refused_if_nothing_written(lp_push05.push(path, dict(p.token), {"hw": hw}, log=lambda *_: None))


tmp = Path(tempfile.mkdtemp(prefix="te_prof_"))
work = tmp / "profiles.lpproj"
source_sha = sha(SOURCE)
shutil.copy2(SOURCE, work)

try:
    p0 = lp_core.read_project(work)
    names0 = profiles(p0)
    act = active(p0)[0]                                   # a profile the Project row names
    switched = next(s for _, s, _ in switches(p0) if s in names0 and s != act)   # one a page rule names
    plain = next(n for n in names0 if n not in (act, switched))
    clips = [i for i, (t, _) in sorted(p0.objs.items()) if t == "Track"]
    apc = next(dev for _, dev in sorted(p0.hw) if "APC" in dev)      # no extension, as in payload["hw"]

    print("A) copy only (no binding change)")
    r = push(work, [{"pop": "new", "prof": "My Copy", "from": plain}])
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(work)
    ck("the new profile exists next to all the old ones", profiles(p1) == sorted(names0 + ["My Copy"]))
    ck("the copy is byte-identical to its source, device for device", files_of(p1, "My Copy") == files_of(p0, plain))
    ck("all other profiles and the on-screen bindings are byte-identical",
       all(p1.hw[k] == p0.hw[k] for k in p0.hw) and p1.profile_bytes == p0.profile_bytes)
    ck("project objects unchanged", p1.raw == p0.raw)
    kept = [e for e in entries(work) if "My Copy" not in e[0]]
    ck("every other zip entry is unchanged, same order", kept == entries(SOURCE))

    print("B) new empty profile + a binding in the same push")
    r = push(work, [{"pop": "new", "prof": "Jam Set", "from": None, "devices": [apc]},
                    {"set": True, "prof": "Jam Set", "dev": apc, "trig": "90007f",
                     "actions": [{"make": "clip_play", "subj": "#%d" % clips[0]}]}])
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p2 = lp_core.read_project(work)
    body = plistlib.loads(p2.hw[("Jam Set", apc)])
    any_like = plistlib.loads(next(d for (_, dev), d in p0.hw.items() if dev == apc))
    ck("device header copied from the file", all(body[k] == any_like[k] for k in ("Device", "Device Name", "Type")))
    ck("exactly the one binding", [b["Trigger"] for b in body["Bindings"]] == ["90007f"])

    print("C) rename the page-switched profile, rename the active one, delete one")
    before = switches(p2)
    r = push(work, [{"pop": "rename", "prof": switched, "to": "Renamed (A)"},
                    {"pop": "rename", "prof": act, "to": "Renamed B"},
                    {"pop": "delete", "prof": "My Copy"}])
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p3 = lp_core.read_project(work)
    ck("old names gone, new ones there", set(profiles(p3)) ==
       (set(profiles(p2)) - {switched, act, "My Copy"}) | {"Renamed (A)", "Renamed B"})
    ck("renamed files keep their bytes", files_of(p3, "Renamed (A)") == files_of(p2, switched)
       and files_of(p3, "Renamed B") == files_of(p2, act))
    mapping = {switched: "Renamed (A)", act: "Renamed B"}
    ck("page-switch rules follow the rename",
       switches(p3) == [(t, mapping.get(s, s), None if l is None else [mapping.get(x, x) for x in l])
                        for t, s, l in before])
    ck("the project's active-profile list follows", active(p3) == [mapping.get(x, x) for x in active(p2)])

    print("D) deleting a profile removes the rules that only point at it")
    n_rules = sum(1 for _, s, l in switches(p3) if s == "Renamed (A)" and not l)
    count = len(switches(p3))
    r = push(work, [{"pop": "delete", "prof": "Renamed (A)"}, {"pop": "delete", "prof": "Renamed B"}])
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p4 = lp_core.read_project(work)
    ck("its page-switch rule(s) are gone, the others stay", n_rules > 0 and len(switches(p4)) == count - n_rules - sum(
        1 for _, s, l in switches(p3) if s == "Renamed B" and not l), "removed %d" % (count - len(switches(p4))))
    ck("nothing names a deleted profile", not any(s in ("Renamed (A)", "Renamed B") for _, s, _ in switches(p4))
       and not set(active(p4)) & {"Renamed (A)", "Renamed B"})

    print("E) refusals leave the file byte-unchanged")
    frozen = sha(work)
    some = profiles(p4)[0]
    cases = [
        ("name already used (other capitals)", [{"pop": "new", "prof": some.upper(), "from": some}]),
        ("name with a slash", [{"pop": "new", "prof": "a/b", "from": some}]),
        ("name outside ASCII", [{"pop": "new", "prof": "Jäm", "from": some}]),
        ("reserved name", [{"pop": "rename", "prof": some, "to": "Internal"}]),
        ("empty new profile without a binding", [{"pop": "new", "prof": "Hollow", "from": None, "devices": [apc]}]),
        ("device the file does not know", [{"pop": "new", "prof": "Mpd", "from": None,
                                            "devices": ["abc.MIDI.MPD232"]}]),
        ("copy of a profile that does not exist", [{"pop": "new", "prof": "X", "from": "nope"}]),
        ("delete a profile that does not exist", [{"pop": "delete", "prof": "nope"}]),
        ("unknown operation", [{"pop": "merge", "prof": some}]),
    ]
    for label, hw in cases:
        try:
            res = push(work, hw)
            refused = not res.get("ok")
        except lp_core.PushError:
            refused = True
        ck("refused: " + label, refused and sha(work) == frozen)
    # 2026-12-14 save overhaul: two operations that contradict each other no longer refuse the whole save. The first one is
    # written, the second one is skipped and listed (it is the one that conflicts), and the file stays valid.
    for label, hw in [
            ("delete and rename the same profile", [{"pop": "delete", "prof": some}, {"pop": "rename", "prof": some, "to": "Y"}]),
            ("reuse a name freed in the same push", [{"pop": "delete", "prof": some}, {"pop": "new", "prof": some, "from": None, "devices": [apc]}])]:
        keep = tmp / "before_pair.lpproj"
        shutil.copy2(work, keep)
        res = lp_push05.push(work, dict(lp_core.read_project(work).token), {"hw": hw}, log=lambda *_: None)
        ck("conflicting pair: the first is written, the second is skipped and listed: " + label,
           res.get("ok") and len(res.get("skipped") or []) == 1 and "delete" not in res["skipped"][0]["what"].split(":")[1]
           and sha(work) != sha(keep), json.dumps(res.get("skipped"))[:200])
        shutil.copy2(keep, work)

    print("F) a Loopy-style export that lists a file twice keeps both copies")
    twice = tmp / "twice.lpproj"
    shutil.copy2(SOURCE, twice)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with zipfile.ZipFile(twice, "a", zipfile.ZIP_DEFLATED) as z:
            z.writestr("Thumbnail.jpg", z.read("Thumbnail.jpg"))
    n_before = [n for n, _ in entries(twice)].count("Thumbnail.jpg")
    r = push(twice, [{"pop": "new", "prof": "Dup Test", "from": plain}])
    ck("push accepted on a file with a duplicate entry", r.get("ok"), r.get("error", ""))
    ck("both copies still there", [n for n, _ in entries(twice)].count("Thumbnail.jpg") == n_before == 2)

    print("G) 25_fixes: a project with NO controller profile gets its first one (device from its CoreMIDISource row)")
    first = tmp / "first.lpproj"
    shutil.copy2(SOURCE, first)
    pf = lp_core.read_project(first)
    orig_files = dict(pf.hw)                               # Loopy's own device files, to compare the header with
    r = push(first, [{"pop": "delete", "prof": n} for n in profiles(pf)])
    pf = lp_core.read_project(first)
    ck("setup: every profile deleted", r.get("ok") and not pf.hw, r.get("error", ""))
    midi = profile_ops.midi_devices(pf.objs)
    apc = next((d for d in midi if "APC Key 25 mk2 Control" in d), None)
    ck("the APC is offered from its CoreMIDISource row", apc is not None, str(sorted(midi)))
    import ctrl_view  # noqa: E402
    cv = ctrl_view.build(pf)
    ck("the Controllers view lists it as a MIDI device (no profile file names it)",
       any(m["dev"] == apc for m in cv["midiDevices"]) and not cv["files"])
    btn = next(w for w, (t, _) in sorted(pf.objs.items()) if t == "ButtonWidget")
    frozen = sha(first)
    try:
        refused = not push(first, [{"pop": "new", "prof": "First", "from": None, "devices": [apc]}]).get("ok")
    except lp_core.PushError:
        refused = True
    ck("refused: a new profile with no binding (an empty profile is not written)", refused and sha(first) == frozen)
    r = push(first, [{"pop": "new", "prof": "First", "from": None, "devices": [apc]},
                     {"set": True, "prof": "First", "dev": apc, "trig": "90407f",
                      "actions": [{"make": "trigger", "subj": "#%d" % btn, "wa": "Press"}]}])
    ck("first profile + one binding written", r.get("ok"), r.get("error", ""))
    pf = lp_core.read_project(first)
    key = ("First", apc)
    ck("the file is Control Profiles/First.lpcontrolprofile/<id>.MIDI.<name>.controllerprofile", list(pf.hw) == [key])
    if key in pf.hw:
        got = plistlib.loads(pf.hw[key])
        loopy = next((plistlib.loads(v) for (pr, dv), v in orig_files.items() if dv == apc), None)
        ck("its header equals the one Loopy wrote for the same device",
           loopy is not None and {k: got[k] for k in profile_ops.HEADER_KEYS} == {k: loopy[k] for k in profile_ops.HEADER_KEYS})
        ck("the binding reads back", [b["Trigger"] for b in got["Bindings"]] == ["90407f"]
           and got["Bindings"][0]["Actions"][0]["Subject"] == "#%d" % btn)
    nano = next((d for d in midi if "nanoKONTROL2" in d), None)
    if nano:
        ck("a name with / becomes %2F in the device file name, like Loopy's",
           nano.endswith("nanoKONTROL2 SLIDER%2FKNOB") and any(dv == nano for (_, dv) in orig_files))
    frozen = sha(first)
    try:
        r = push(first, [{"pop": "new", "prof": "Ghost", "from": None, "devices": ["deadbeef.MIDI.No Such Device"]},
                         {"set": True, "prof": "Ghost", "dev": "deadbeef.MIDI.No Such Device", "trig": "90407f",
                          "actions": [{"make": "trigger", "subj": "#%d" % btn, "wa": "Press"}]}])
        refused = not r.get("ok")
    except lp_core.PushError:
        refused = True
    ck("refused: a device the project does not know, file unchanged", refused and sha(first) == frozen)
finally:
    ck("source file unchanged", sha(SOURCE) == source_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
