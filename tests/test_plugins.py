r"""15_plugin_browser test: the Plugins tab writer (MOCKUP.md § v08.1 items 1-8 + § v08.2 items 9-12) through the
one Push (lib\lp_push05.py). Run: py -3 -I -X utf8 test_plugins.py [project.lpproj]
Source default TEMPLATES\Base\Editor_Base.lpproj. Works on temp copies only; the source must stay byte-identical."""
import hashlib
import json
import plistlib
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_names  # noqa: E402
import lp_push05  # noqa: E402
import lpproj_zip  # noqa: E402
import plugin_lib  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj"
# 25_fixes: this suite needs private sample files (not in the repo, not in tests\samples): skip cleanly without them
_missing = [f.name for f in (SOURCE,) if not f.exists()]
if _missing:
    print("skipped: samples not in repo (" + ", ".join(_missing) + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-84s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


tmp = Path(tempfile.mkdtemp(prefix="te_p15_"))
src_sha = sha(SOURCE)
n_case = 0


def push(payload):
    global n_case
    n_case += 1
    w = tmp / f"case{n_case}.lpproj"
    shutil.copy2(SOURCE, w)
    p = lp_core.read_project(w)
    try:
        r = lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        r = {"ok": False, "error": str(ex)}
    r["file"] = w
    if r.get("ok"):
        r["p"] = lp_core.read_project(w)
    return r


def ids(d, key):
    return [x["_value"] for x in (d.get(key) or []) if isinstance(x, dict)]


def proj(p):
    return next(d for t, d in p.objs.values() if t == "Project")


def res_list(f):
    with zipfile.ZipFile(f) as z:
        return plistlib.loads(z.read("Resources.plist")), z.namelist(), z


def zread(f, n):
    with zipfile.ZipFile(f) as z:
        return z.read(n)


base = lp_core.read_project(SOURCE)
print(f"source {SOURCE.name}: meta.sequence {base.meta.get('sequence')}")

print("1. new effect from the library, inserted at position 0 (writer items 1 + 4)")
r = push({"mixer": {"add": {"n1": {"t": "Effect", "lib": "audiounit_mu4s_aufx_lvlr"}}, "p": {"56": {"pre": ["n1", 63]}}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, nid = r["p"], r["new_mixer_ids"]["n1"]
    ck("Guitar pre = [new, 63]", ids(p.objs[56][1], "preFaderEffects") == [nid, 63])
    ck("new row = library row, hidden true, enabled kept", p.objs[nid][0] == "Effect" and p.objs[nid][1].get("hidden") is True)
    ck("Project.effects ends with the new effect", ids(proj(p), "effects")[-1] == nid)
    ck("no dangling refs", not lp_push05._no_dangling(p.objs))
    ck("no explicit null in the new row", b":null" not in p.raw[nid])

print("2. external-state preset (BYOD): its own fresh state file + Resources.plist line (items 2, 3)")
r = push({"mixer": {"add": {"a": {"t": "Effect", "lib": "fed4dd5dcd548a72_modulestate"},
                            "b": {"t": "Effect", "lib": "fed4dd5dcd548a72_modulestate"}},
                    "p": {"55": {"post": ["a", "b"]}}}})
ck("push ok (2 copies)", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p = r["p"]
    a, b = r["new_mixer_ids"]["a"], r["new_mixer_ids"]["b"]
    ra, rb = p.objs[a][1].get("resourcePath"), p.objs[b][1].get("resourcePath")
    lst, names, _ = res_list(r["file"])
    ck("two different 16-hex names", ra != rb and all(re.fullmatch(r"[0-9a-f]{16}\.moduleState", x or "") for x in (ra, rb)))
    ck("both listed in Resources.plist and present in the zip", all(x in lst and "Resources/" + x in names for x in (ra, rb)))
    want = plugin_lib.state_bytes(plugin_lib.entry(plugin_lib.load(), "fed4dd5dcd548a72_modulestate"))
    M = lambda x: lp_push05.RE_INSTANCE.sub(b"#", x)
    sa, sb = zread(r["file"], "Resources/" + ra), zread(r["file"], "Resources/" + rb)
    ck("state = the library's state except a fresh instance id (same length)", len(sa) == len(want) == len(sb) and M(sa) == M(want) == M(sb) and sa != sb)
    ck("Resources.plist grew by exactly 2", len(lst) == len(plistlib.loads(zread(SOURCE, "Resources.plist"))) + 2)
    ck("zip CRCs valid", zipfile.ZipFile(r["file"]).testzip() is None)

print("3. ONE new shared instance on two colours (item 9: shared)")
r = push({"mixer": {"add": {"n": {"t": "Effect", "lib": "reverb"}}, "p": {"2": {"post": ["n"]}, "92": {"post": ["n"]}}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, nid = r["p"], r["new_mixer_ids"]["n"]
    ck("same object id on #2 and #92 post", ids(p.objs[2][1], "postFaderEffects") == [nid] == ids(p.objs[92][1], "postFaderEffects"))
    ck("#92 got the postFaderEffects key it lacked", "postFaderEffects" in p.objs[92][1])
    ck("one row only", sum(1 for t, _ in p.objs.values() if t == "Effect") == sum(1 for t, _ in base.objs.values() if t == "Effect") + 1)

print("4. share an existing instance + make independent (items 5, 6)")
r = push({"mixer": {"p": {"16": {"post": [72, 73, 74]}}}})
ck("share #74 onto Master: ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    ck("#74 now on Rev and Master", 74 in ids(r["p"].objs[58][1], "postFaderEffects") and ids(r["p"].objs[16][1], "postFaderEffects") == [72, 73, 74])
r = push({"mixer": {"add": {"c": {"t": "Effect", "blobFrom": 64}}, "p": {"58": {"post": ["c", 65, 66, 67, 68, 69, 70, 71, 74, 75]},
                                                                           "55": {"post": [64]}}}})
ck("move BYOD #64 to Audience, independent copy on Rev: ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, c = r["p"], r["new_mixer_ids"]["c"]
    rp = p.objs[c][1].get("resourcePath")
    ck("copy of an EXTERNAL-state effect has its own state file", rp and rp != p.objs[64][1].get("resourcePath"))
    x1, x2 = zread(r["file"], "Resources/" + rp), zread(SOURCE, "Resources/" + base.objs[64][1]["resourcePath"])
    ck("its bytes equal the source's state file except a fresh instance id",
       len(x1) == len(x2) and x1 != x2 and lp_push05.RE_INSTANCE.sub(b"#", x1) == lp_push05.RE_INSTANCE.sub(b"#", x2))

print("5. remove / reorder / pre<->post (item 7) and the dead-row rule")
r = push({"mixer": {"p": {"1": {"pre": []}}}})
# since the 2026-12-14 save rework the save does not stop for this: that one item is skipped and named, nothing is written, the file stays valid
ck("removing an effect from its last strip without del is skipped and reported (nothing written)", r.get("ok") and any("no strip" in x.get("why", "") for x in r.get("skipped", [])) and sha(r["file"]) == src_sha,
   json.dumps(r.get("skipped") or r.get("error", ""))[:100])
r = push({"mixer": {"p": {"1": {"pre": []}}, "del": {"76": True}}})
ck("... with del: ok, row deleted", r.get("ok") and 76 not in r["p"].objs, r.get("error", ""))
r = push({"mixer": {"p": {"58": {"pre": [59, 61, 62, 65], "post": [64, 66, 67, 68, 69, 70, 71, 74, 75]}}}})
ck("post -> pre move on Rev: ok", r.get("ok"), r.get("error", ""))
r = push({"mixer": {"p": {"58": {"pre": [62, 61, 59]}}}})
ck("reorder: ok", r.get("ok") and ids(r["p"].objs[58][1], "preFaderEffects") == [62, 61, 59], r.get("error", ""))

print("6. batch: copies on 3 strips + remove 2 in one push (item 11: one Push = one write)")
r = push({"mixer": {"add": {"x1": {"t": "Effect", "lib": "lowpass"}, "x2": {"t": "Effect", "lib": "lowpass"}, "x3": {"t": "Effect", "lib": "lowpass"}},
                    "p": {"1": {"pre": [76, "x1"]}, "56": {"pre": [63, "x2"]}, "57": {"pre": [78, "x3"]}, "58": {"post": [64, 65, 66, 67, 68, 69, 70, 71]}},
                    "del": {"74": True, "75": True}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p = r["p"]
    ck("3 independent rows", len({r["new_mixer_ids"][k] for k in ("x1", "x2", "x3")}) == 3)
    ck("#74 #75 gone, no refs left", 74 not in p.objs and 75 not in p.objs and not lp_push05._no_dangling(p.objs))

print("7. AUv3 instrument copy (item 8): own instance id, own state, colour target, placed in the mixer")
r = push({"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 118, "targets": [92]}}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, sid = r["p"], r["new_mixer_ids"]["s"]
    d = p.objs[sid][1]
    ck("instance id fresh + moduleUID == audioUnitIdentifier", d["audioUnitIdentifier"] == d["moduleUID"] != base.objs[118][1]["audioUnitIdentifier"])
    ck("id shape <seconds since 2001>-<UUID>", re.fullmatch(r"\d{9}-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}", d["audioUnitIdentifier"]) is not None)
    ck("outputConfigurations non-empty, copied", d["outputConfigurations"] == base.objs[118][1]["outputConfigurations"] and d["outputConfigurations"])
    ck("targets = {#92}, sends []", ids({"t": d["targets"]["_value"]}, "t") == [92] and d["sends"] == [])
    ck("own state file, bytes equal the source's", d.get("resourcePath") != base.objs[118][1]["resourcePath"]
       and zread(r["file"], "Resources/" + d["resourcePath"]) == zread(SOURCE, "Resources/" + base.objs[118][1]["resourcePath"]))
    ck("new instrument plays (muted false)", d.get("muted") is False)
    pr = proj(p)
    order = ids(pr, "mixerChannelsOrder")
    ck("in Project.audioSources once", ids(pr, "audioSources").count(sid) == 1)
    ck("in mixerChannelsOrder once, right after the last instrument", order.count(sid) == 1 and order[order.index(sid) - 1] == 125)
    ck("every key of the source row kept", set(base.objs[118][1]) - {"outputBusDestinations"} <= set(d))
r = push({"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 121, "targets": [2]}}}})
ck("inline-state instrument copy (J6, state Data): ok, no new resource", r.get("ok") and "resourcePath" not in r["p"].objs[r["new_mixer_ids"]["s"]][1], r.get("error", ""))

print("8. MIDI plugin (item 12): Scaler 3 driving a NEW instrument / a colour")
r = push({"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 123, "targets": [131]},
                            "m": {"t": "PluginMIDISource", "lib": "scaler3", "dest": {"kind": "plugin", "target": "s"}}}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, sid, mid = r["p"], r["new_mixer_ids"]["s"], r["new_mixer_ids"]["m"]
    dd = ids(p.objs[mid][1], "destinations")
    ck("one PluginMIDIDestination -> the new instrument's id", len(dd) == 1 and p.objs[dd[0]][0] == "PluginMIDIDestination"
       and p.objs[dd[0]][1] == {"targetIdentifier": p.objs[sid][1]["audioUnitIdentifier"]})
    order = ids(proj(p), "mixerChannelsOrder")
    ck("MIDI plugin placed after Scaler 3 #127 in the order", order[order.index(mid) - 1] == 127)
    ck("in Project.midiSources", mid in ids(proj(p), "midiSources"))
r = push({"mixer": {"add": {"m": {"t": "PluginMIDISource", "copyOf": 127, "dest": {"kind": "group", "target": 92}}}}})
ck("copy of #127 -> colour #92: ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, mid = r["p"], r["new_mixer_ids"]["m"]
    dd = ids(p.objs[mid][1], "destinations")
    ck("GroupMIDIDestination {group: #92}", p.objs[dd[0]] == ("GroupMIDIDestination", {"group": {"_type": "Group", "_value": 92}}))
    ck("the original #127 keeps its own destination #128", ids(p.objs[127][1], "destinations") == [128])

print("9. refusals (nothing written)")
cases = [
    ("unknown library key", {"mixer": {"add": {"n": {"t": "Effect", "lib": "nope"}}, "p": {"1": {"pre": [76, "n"]}}}}, "not in the plugin library"),
    ("new effect on no strip", {"mixer": {"add": {"n": {"t": "Effect", "lib": "reverb"}}}}, "dead row"),
    ("library type mismatch", {"mixer": {"add": {"n": {"t": "PluginMIDISource", "lib": "reverb", "dest": {"kind": "group", "target": 2}}}}}, "is a Effect"),
    ("instrument copy of a non-instrument", {"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 1}}}}, "not a PluginAudioSource"),
    ("instrument target not a colour", {"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 118, "targets": [58]}}}}, "not a colour"),
    ("MIDI plugin without destination", {"mixer": {"add": {"m": {"t": "PluginMIDISource", "lib": "scaler3"}}}}, "needs a destination"),
    ("one effect twice in a list", {"mixer": {"add": {"n": {"t": "Effect", "lib": "reverb"}}, "p": {"2": {"post": ["n", "n"]}}}}, "twice"),
    ("a new object type not supported", {"mixer": {"add": {"n": {"t": "AudioBus"}}}}, "not written yet"),
]
# since the 2026-12-14 save rework a bad item is SKIPPED and named (the rest of the save is written); only a HardStop still stops the save.
HARD_STOP = {"MIDI plugin without destination"}          # lp_push05 raises HardStop for it: the whole save still stops, nothing written
for label, pl, msg in cases:
    r = push(pl)
    if label in HARD_STOP:
        ck(label + " -> refused (hard stop)", not r.get("ok") and msg in r.get("error", ""), r.get("error", "")[:70])
        ck(label + " -> file untouched", sha(r["file"]) == src_sha)
    else:
        ck(label + " -> skipped and named, nothing written", r.get("ok") and any(msg in x.get("why", "") for x in r.get("skipped", [])), json.dumps(r.get("skipped") or r.get("error", ""))[:70])
        ck(label + " -> file untouched", sha(r["file"]) == src_sha)

print("9b. a new strip and a new strip order in one save: both are written (v0.20.007; before, the order was skipped)")
full = lp_names.strip_order(proj(base), lambda i: base.objs[i][0] if i in base.objs else None)
cols = [i for i in full if base.objs[i][0] == "Group"]
want = [i for i in full if i not in cols]
want[full.index(cols[0]):full.index(cols[0])] = cols[::-1]
r = push({"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 118}}, "order": want}})
got = ids(proj(r["p"]), "mixerChannelsOrder") if r.get("ok") else []
ck("both written, nothing skipped", r.get("ok") and not r.get("skipped") and [i for i in got if i in base.objs] == want and len(got) == len(want) + 1, r.get("error") or json.dumps(r.get("skipped")))
new_at = next((n for n, i in enumerate(got) if i not in base.objs), 0)
ck("the new instrument stands after the last one", base.objs[got[new_at - 1]][0] == "PluginAudioSource" and base.objs[got[new_at + 1]][0] == "HardwareAudioSource")
r = push({"mixer": {"order": want[1:]}})
ck("an order that lacks a strip -> skipped and named, nothing written", r.get("ok") and any("must name all" in x.get("why", "") for x in r.get("skipped", [])) and sha(r["file"]) == src_sha, json.dumps(r.get("skipped"))[:90])

print("10. crash invariants on a made-up library row")
lib = plugin_lib.load()
e = plugin_lib.entry(lib, "scaler3")
try:
    lp_push05._row_bytes(dict(e["row"], amount=None))
    ck("explicit null in a library row refused", False)
except lp_core.PushError:
    ck("explicit null in a library row refused", True)
w = tmp / "empty_oc.lpproj"
shutil.copy2(SOURCE, w)
p = lp_core.read_project(w)
raw = p.raw[118]
p.raw[118] = lp_push05._set_field(raw, "outputConfigurations", "{}")
p.objs[118] = ("PluginAudioSource", dict(p.objs[118][1], outputConfigurations={}))
for label, stored in (("stored as {}", raw), ("not stored", raw)):
    p.raw[118] = lp_push05._set_field(raw, "outputConfigurations", "{}")
    if label == "not stored":
        p.raw[118] = lp_push05._del_field(p.raw[118], "outputConfigurations")
        p.objs[118] = ("PluginAudioSource", {k: v for k, v in p.objs[118][1].items() if k != "outputConfigurations"})
    try:
        pl = lp_push05.make_plan(p, {"mixer": {"add": {"s": {"t": "PluginAudioSource", "copyOf": 118}}}})
        new = [json.loads(r) for t, r in pl.sql_new.values() if t == "PluginAudioSource"]
        ck("copy of an instrument with output settings %s: written without the key" % label, len(new) == 1 and "outputConfigurations" not in new[0], new)
    except lp_core.PushError as ex:
        ck("copy of an instrument with output settings %s: written without the key" % label, False, str(ex))

print("11. lpproj_zip.repack: a new Resources/ entry borrows a deflated Resources/ header")
out = tmp / "rp.lpproj"
names = zipfile.ZipFile(SOURCE).namelist()
layout = [(n, n) for n in names] + [("Resources/0123456789abcdef.moduleState", None)]
lpproj_zip.repack(SOURCE, out, {"Resources/0123456789abcdef.moduleState": b"bplist00test"}, layout=layout)
with zipfile.ZipFile(out) as z:
    ck("repacked zip valid, new entry readable", z.testzip() is None and z.read("Resources/0123456789abcdef.moduleState") == b"bplist00test")

print("12. iPad P15 A4/A8: every new AUv3 effect is its OWN instance (fresh id in its state, nothing else changed)")
r = push({"mixer": {"add": {"c": {"t": "Effect", "blobFrom": 74}, "d": {"t": "Effect", "blobFrom": 74},
                            "b1": {"t": "Effect", "lib": "fed4dd5dcd548a72_modulestate"}, "b2": {"t": "Effect", "lib": "fed4dd5dcd548a72_modulestate"},
                            "q1": {"t": "Effect", "lib": "audiounit_auda_aufx_pump"}, "q2": {"t": "Effect", "lib": "audiounit_auda_aufx_pump"}},
                    "p": {"54": {"post": ["c", "b1", "q1"]}, "55": {"post": ["d", "b2", "q2"]}}}})
ck("push ok", r.get("ok"), r.get("error", ""))
if r.get("ok"):
    p, I = r["p"], r["new_mixer_ids"]
    def iid(i):
        d = p.objs[i][1]
        rp = d.get("resourcePath")
        return lp_push05._instance_id_of(d, zread(r["file"], "Resources/" + rp) if rp else None)
    allids = [iid(i) for i, (t, _) in p.objs.items() if t == "Effect" and iid(i)]
    ck("no two effects share an instance id", len(allids) == len(set(allids)), str(len(allids)))
    ck("copies of #74 have ids different from #74 and each other", len({iid(74), iid(I["c"]), iid(I["d"])}) == 3)
    ck("BYOD copies (state FILE) have their own ids", len({iid(64), iid(I["b1"]), iid(I["b2"])}) == 3)
    ck("library Pumphouse copies have their own ids", len({iid(62), iid(I["q1"]), iid(I["q2"])}) == 3)
    import base64 as _b64
    a_, b_ = (_b64.b64decode(p.objs[i][1]["dictionaryRepresentation"]["_value"]) for i in (74, I["c"]))
    ck("copy state = source state except the id (same length, plist equal)", len(a_) == len(b_) and
       lp_push05.RE_INSTANCE.sub(b"#", a_) == lp_push05.RE_INSTANCE.sub(b"#", b_))
    fa, fb = zread(SOURCE, "Resources/fed4dd5dcd548a72.moduleState"), zread(r["file"], "Resources/" + p.objs[I["b1"]][1]["resourcePath"])
    ck("BYOD file = source file except the id", len(fa) == len(fb) and lp_push05.RE_INSTANCE.sub(b"#", fa) == lp_push05.RE_INSTANCE.sub(b"#", fb))
    ck("built-in LowPass has no id (nothing to change)", iid(59) is None)
r = push({"mixer": {"p": {"62": {"blobFrom": 74}}}})
ck("06.2 plugin swap (blobFrom patch): ok and its own id", r.get("ok") and lp_push05._instance_id_of(r["p"].objs[62][1]) not in
   (None, lp_push05._instance_id_of(base.objs[74][1])), r.get("error", ""))

print("13. source untouched")
ck("source file byte-identical", sha(SOURCE) == src_sha)
shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{total} checks, {len(fails)} failed")
for f in fails:
    print("  FAILED:", f)
sys.exit(1 if fails else 0)
