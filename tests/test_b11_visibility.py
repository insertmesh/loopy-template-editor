r"""Build 5, Part D: show / hide icons (key "hidden") for hardware inputs, AUv3 instruments, effects and MIDI plugins.
Real writer round trip (lib\lp_push05.py) on temp copies of tests\samples\TE_Demo.lpproj. The demo has no AUv3 instrument and no MIDI
plugin, so two rows are turned into those kinds in the temp copy (made-up plugin names). Run: python -I -X utf8 tests\test_b11_visibility.py"""
import json
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lpproj_zip  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-96s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_b11_vis_"))


def make_project():
    """TE_Demo with: #12133 -> an AUv3 instrument without a hidden key, #12132 -> an AUv3 instrument with hidden:false,
    #10043 -> a MIDI plugin with hidden:false (all made-up plugins)."""
    w = tmp / "base.lpproj"
    shutil.copy2(SOURCE, w)
    db = tmp / "base.sqlite"
    with zipfile.ZipFile(w) as z:
        db.write_bytes(z.read("Project.sqlite"))
    con = sqlite3.connect(db)

    def convert(oid, old, new, patch, drop=()):
        row = con.execute("select contents from objects where id=?", (oid,)).fetchone()[0]
        for k in drop:
            row = lp_push05._del_field(row, k)
        d = json.loads(row)
        d.update(patch)
        con.execute("update objects set type=?, contents=? where id=?",
                    (new, json.dumps(d, separators=(",", ":"), ensure_ascii=False).encode(), oid))
        a = ('{"_type":"%s","_value":%d}' % (old, oid)).encode()
        b = ('{"_type":"%s","_value":%d}' % (new, oid)).encode()
        for i, c in con.execute("select id, contents from objects").fetchall():
            if a in c:
                con.execute("update objects set contents=? where id=?", (c.replace(a, b), i))

    au = lambda n, u: {"moduleName": n, "moduleIdentifier": "demo." + n, "moduleUID": u, "audioUnitIdentifier": u,
                       "audioComponentDescription": "aumu demo " + n, "monitorThroughTargets": {"_type": "Set", "_value": []},
                       "state": {"_type": "Data", "_value": "AAAA"}}
    convert(12133, "HardwareAudioSource", "PluginAudioSource", au("Synth A", "UID-A"), drop=("hidden",))
    convert(12132, "HardwareAudioSource", "PluginAudioSource", dict(au("Synth B", "UID-B"), hidden=False))
    convert(10043, "CoreMIDISource", "PluginMIDISource", {"moduleName": "Arp", "moduleIdentifier": "demo.arp", "moduleUID": "UID-M",
            "audioUnitIdentifier": "UID-M", "audioComponentDescription": "aumi demo arp", "hidden": False,
            "state": {"_type": "Data", "_value": "AAAA"}})
    con.commit()
    con.close()
    out = tmp / "made.lpproj"
    lpproj_zip.repack(w, out, {"Project.sqlite": db.read_bytes()})
    return out


MADE = make_project()
n_case = 0


def push(payload):
    global n_case
    n_case += 1
    w = tmp / f"case{n_case}.lpproj"
    shutil.copy2(MADE, w)
    p = lp_core.read_project(w)
    try:
        r = lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        r = {"ok": False, "error": str(ex)}
    r["before"] = p
    if r.get("ok"):
        r["p"] = lp_core.read_project(w)
    return r


try:
    p0 = lp_core.read_project(MADE)
    kinds = {i: p0.objs[i][0] for i in (3111, 12132, 12133, 10043)}
    ck("setup: the made-up project has one row of each kind", kinds == {3111: "Effect", 12132: "PluginAudioSource", 12133: "PluginAudioSource", 10043: "PluginMIDISource"}, str(kinds))
    ck("setup: #12133 has no hidden key, #12132 and #10043 have hidden:false, #3111 has hidden:true", "hidden" not in p0.objs[12133][1]
       and p0.objs[12132][1]["hidden"] is False and p0.objs[10043][1]["hidden"] is False and p0.objs[3111][1]["hidden"] is True)
    hw = next(i for i, (t, d) in sorted(p0.objs.items()) if t == "HardwareAudioSource")

    print("1. an existing row of every kind: the eye writes hidden and nothing else")
    for oid, want in ((3111, False), (hw, False), (12132, True), (10043, True), (12133, True)):
        r = push({"mixer": {"p": {str(oid): {"hidden": want}}}})
        ck(f"#{oid} {p0.objs[oid][0]}: hidden -> {want}: push ok", r.get("ok"), r.get("error", ""))
        if not r.get("ok"):
            continue
        q = r["p"]
        ck(f"  read back hidden is {want}", q.objs[oid][1].get("hidden") is want)
        a = {k: v for k, v in p0.objs[oid][1].items() if k != "hidden"}
        b = {k: v for k, v in q.objs[oid][1].items() if k != "hidden"}
        ck("  no other key of the row changed", a == b)
        ck("  no other row changed", all(q.objs[i] == p0.objs[i] for i in p0.objs if i != oid))

    print("2. a row WITHOUT the key (#12133 instrument)")
    r = push({"mixer": {"p": {"12133": {"hidden": False}}}})
    ck("turning it to shown writes an explicit hidden:false (not silently dropped)", r.get("ok") and r["p"].objs[12133][1].get("hidden") is False, r.get("error", ""))
    r = push({"mixer": {"p": {"12133": {"gain": 0.5}}}})
    ck("an unrelated edit does not add the key", r.get("ok") and "hidden" not in r["p"].objs[12133][1], r.get("error", ""))
    print("3. a NEW item of every kind starts hidden (also when the source row is shown); the eye can turn it on before the first save")
    for label, base, ref, src_hidden in (
            ("effect, copy of #3111", {"t": "Effect", "blobFrom": "3111"}, None, True),
            ("instrument, copy of #12132 (source shown)", {"t": "PluginAudioSource", "copyOf": "12132", "targets": [3938]}, None, False),
            ("instrument, copy of #12133 (source without the key)", {"t": "PluginAudioSource", "copyOf": "12133", "targets": [3938]}, None, None),
            ("MIDI plugin, copy of #10043 (source shown)", {"t": "PluginMIDISource", "copyOf": "10043", "dest": {"kind": "group", "target": 3938}}, None, False)):
        for hv, want in ((None, True), (True, True), (False, False)):
            spec = dict(base)
            if hv is not None:
                spec["hidden"] = hv
            pl = {"mixer": {"add": {"n1": spec}}}
            if base["t"] == "Effect":
                pl["mixer"]["p"] = {str(hw): {"pre": ["n1"] + [x["_value"] for x in p0.objs[hw][1].get("preFaderEffects", [])]}}
            r = push(pl)
            ids = (r.get("new_mixer_ids") or {})
            ok = r.get("ok") and "n1" in ids
            ck(f"{label}: payload hidden={hv!r} -> written {want}", ok and r["p"].objs[ids["n1"]][1].get("hidden") is want,
               r.get("error", "") or str(ids))

    print("4. a new hardware input placeholder (create + like): hidden true / false as asked")
    for hv in (True, False):
        j = {"title": "Input X", "gain": 1.0, "inputGain": 1.0, "muted": False, "inputMuted": False, "mutedBySolo": False, "hidden": hv,
             "targets": {"_type": "Set", "_value": []}, "sends": [], "preFaderEffects": [], "postFaderEffects": []}
        proj = next(i for i, (t, d) in p0.objs.items() if t == "Project")
        pl = {"create": [{"type": "HardwareAudioSource", "uid": "hw1", "like": "auto", "json": j, "soft": {}, "placeholder": True}],
              "refs": [{"id": proj, "key": "audioSources", "op": "append", "ref": ["HardwareAudioSource", "hw1"]},
                       {"id": proj, "key": "mixerChannelsOrder", "op": "place", "ref": ["HardwareAudioSource", "hw1"]}]}
        r = push(pl)
        nid = (r.get("obj_ids") or {}).get("hw1") if r.get("ok") else None
        if nid is None and r.get("ok"):
            nid = max(i for i in r["p"].objs if r["p"].objs[i][0] == "HardwareAudioSource" and i not in p0.objs)
        ck(f"hidden={hv} is written on the new input", r.get("ok") and r["p"].objs[nid][1].get("hidden") is hv, r.get("error", ""))

    print("5. a plugin swap keeps the old item's state")
    r = push({"mixer": {"p": {"4853": {"blobFrom": "4854"}}}})
    ck("swap (blobFrom) leaves hidden as it was", r.get("ok") and r["p"].objs[4853][1].get("hidden") is p0.objs[4853][1].get("hidden"), r.get("error", ""))

    print("6. Hide all = a hidden:true patch for every shown item: all written, in one save")
    shown = [i for i, (t, d) in p0.objs.items() if t in ("HardwareAudioSource", "PluginAudioSource", "Effect", "PluginMIDISource") and d.get("hidden") is not True]
    r = push({"mixer": {"p": {str(i): {"hidden": True} for i in shown}}})
    ck(f"{len(shown)} shown items (incl. the one without the key) are all hidden after the save",
       r.get("ok") and all(r["p"].objs[i][1].get("hidden") is True for i in shown), r.get("error", ""))
    ck("the other items did not change", r.get("ok") and all(r["p"].objs[i] == p0.objs[i] for i in p0.objs if i not in shown))
    r = push({"mixer": {"p": {"12132": {"hidden": "yes"}}}})
    ck("a non-boolean hidden is not written and is NAMED in the saver's skipped list (never silently lost)", r.get("ok") and r.get("nothing") and any("hidden" in x.get("what", "") for x in r.get("skipped", [])), str(r.get("skipped"))[:90])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"\n{total} checks, {len(fails)} failed")
sys.exit(1 if fails else 0)
