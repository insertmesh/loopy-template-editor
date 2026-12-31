r"""v0.20.008: a plugin from the LIBRARY saved as the replacement of an existing one (instrument, MIDI plugin, effect).
Run: py -3 -I -X utf8 test_v020_8_libswap.py [project]. Real saves to copies.
The project is the argument, env TE_BASE_PROJECT, or tests/samples/TE_Demo.lpproj. Strips and effects are chosen from the project. What it lacks
(AUv3 instruments, MIDI plugins, a plugin state file, a shown effect) is added to the temp copy from the plugin library by the editor's own save code.
test_v020_8_libswap_demo.py runs it on TE_Demo.lpproj, so that both are covered when another project is given."""
import base64
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "editor" / "lib"), str(HERE.parent / "editor")]
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import plugin_lib  # noqa: E402

DEMO = HERE / "samples" / "TE_Demo.lpproj"
cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_BASE_PROJECT"), DEMO]
SOURCE = next((Path(c) for c in cands if c and Path(c).is_file()), None)
if SOURCE is None:
    print("skipped: samples not in repo (TE_Demo.lpproj)")
    sys.exit(0)
if SOURCE.resolve() == DEMO.resolve() and not os.environ.get("TE_LIBSWAP_DEMO"):
    print("skipped: no other project is given (argument or TE_BASE_PROJECT): the checks ran on TE_Demo.lpproj only")

total = bad = 0


def ck(label, cond, extra=""):
    global total, bad
    total += 1
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:600]))


class File:
    def __init__(self, path):
        p = lp_core.read_project(path)
        self.raw, self.objs = p.raw, p.objs
        with zipfile.ZipFile(path) as z:
            self.zip = {n: z.read(n) for n in z.namelist()}
        self.res = {n[10:]: v for n, v in self.zip.items() if n.startswith("Resources/")}
        self.listed = set(plistlib.loads(self.zip["Resources.plist"]))


def save(project, mixer, dest, edits=None):
    p = lp_core.read_project(project)
    pay = {"edits": edits or {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "mixer": mixer}
    return lp_push05.push(project, dict(p.token), pay, log=lambda *_: None, dest=dest)


norm = lambda b: lp_push05.RE_INSTANCE.sub(b"#", b)
data = lambda x: base64.b64decode(x["_value"])
STRIP = {"moduleIdentifier", "moduleName", "audioComponentDescription", "state", "resourcePath"}
FX = {"dictionaryRepresentation", "resourcePath"}


def check(label, A, B, swaps, lib, other=()):
    """swaps = {object id: library key}. Only those rows and the state files that must move differ."""
    changed = {i for i in set(A.objs) | set(B.objs) if A.raw.get(i) != B.raw.get(i)}
    ck(label + ": only the swapped rows differ", changed == set(swaps) | set(other), sorted(changed))
    new_files, old_files = set(), set()
    for oid, key in swaps.items():
        e = plugin_lib.entry(lib, key)
        t, a = A.objs[oid]
        d = B.objs[oid][1]
        allowed = FX if t == "Effect" else STRIP
        diff = {k for k in set(a) | set(d) if a.get(k) != d.get(k)}
        ck(f"{label} #{oid}: only plugin identity and state differ ({t})", diff <= allowed and B.objs[oid][0] == t, diff)
        if t != "Effect":
            ck(f"{label} #{oid}: identity is the library's", all(d[k] == e["row"][k] for k in lp_push05.STRIP_PLUGIN_KEYS))
        if e.get("resource"):
            rp = d.get("resourcePath")
            new_files.add(rp)
            ck(f"{label} #{oid}: its own state file holds the library state", rp not in A.res and rp in B.listed and norm(B.res[rp]) == norm(plugin_lib.state_bytes(e))
               and "state" not in d and "dictionaryRepresentation" not in d, rp)
            ids = set(lp_push05.RE_INSTANCE.findall(plugin_lib.state_bytes(e)))
            ck(f"{label} #{oid}: a new instance id where the state has one", not ids or set(lp_push05.RE_INSTANCE.findall(B.res[rp])) != ids)
        else:
            k = "dictionaryRepresentation" if t == "Effect" else "state"
            ok = (k in e["row"]) == (k in d) and "resourcePath" not in d and (k not in d or norm(data(d[k])) == norm(data(e["row"][k])))
            ck(f"{label} #{oid}: inline state is the library's", ok)
            ids = set(lp_push05.RE_INSTANCE.findall(data(e["row"][k]))) if k in e["row"] else set()
            ck(f"{label} #{oid}: a new instance id where the state has one", not ids or set(lp_push05.RE_INSTANCE.findall(data(d[k]))) != ids)
        if a.get("resourcePath"):
            old_files.add(a["resourcePath"])
    used = {d.get("resourcePath") for _, d in B.objs.values()}
    with_sp = b"".join(v for n, v in B.zip.items() if n.startswith("Save Points"))
    gone = {f for f in old_files - used if f.encode() not in with_sp}
    ck(label + ": new state files are exactly the intended ones", set(B.res) - set(A.res) == new_files, set(B.res) - set(A.res))
    ck(label + ": old state files nothing uses are removed, the others stay", set(A.res) - set(B.res) <= old_files - used
       and gone >= set(A.res) - set(B.res) and not (set(A.res) - set(B.res)) & used, (set(A.res) - set(B.res), old_files))
    ck(label + ": Resources.plist follows", B.listed == (A.listed - (set(A.res) - set(B.res))) | new_files, B.listed ^ A.listed)
    other_entries = {n for n in set(A.zip) | set(B.zip) if A.zip.get(n) != B.zip.get(n) and not n.startswith("Resources")}
    ck(label + ": no other file of the project differs", other_entries <= {"Project.sqlite"}, other_entries)
    ck(label + ": no dangling references", not (set(lp_push05._no_dangling(B.objs)) - set(lp_push05._no_dangling(A.objs))))


def listed(A, t):
    return [i for i, (ty, d) in sorted(A.objs.items()) if ty == t]


def by_name(A, t):
    out = {}
    for i in listed(A, t):
        out.setdefault(A.objs[i][1].get("moduleName"), []).append(i)
    return out


def library(lib, t, form=None):
    """Library entries of one strip type, the first one of each plugin name."""
    out = {}
    for e in lib["entries"]:
        if e["row_type"] == t and (form is None or e["form"] == form):
            out.setdefault(e["row"].get("moduleName"), e)
    return out


def complete(base, lib):
    """Adds to the temp copy what the swaps need and the project lacks, through the editor's own writer."""
    A = File(base)
    inst, midi = by_name(A, "PluginAudioSource"), by_name(A, "PluginMIDISource")
    add, patch = {}, {}
    inline = [n for n, ids in inst.items() if any("state" in A.objs[i][1] for i in ids)]
    for name, e in library(lib, "PluginAudioSource", "inline").items():
        if len(inline) < 2 and name not in inst:
            add["i%d" % len(add)] = {"t": "PluginAudioSource", "lib": e["key"]}
            inline.append(name)
    if not any(A.objs[i][1].get("resourcePath") for ids in inst.values() for i in ids):
        for name, e in library(lib, "PluginAudioSource", "external").items():
            add["ext"] = {"t": "PluginAudioSource", "lib": e["key"]}
            break
    target = next(iter(add), None) or next((str(i) for i in listed(A, "PluginAudioSource")), None)
    names = set(midi)
    for name, e in library(lib, "PluginMIDISource").items():
        if len(names) < 2 and name not in names and target:
            add["m%d" % len(add)] = {"t": "PluginMIDISource", "lib": e["key"], "dest": {"kind": "plugin", "target": target}}
            names.add(name)
    if not any(d.get("resourcePath") for t, d in A.objs.values() if t == "Effect"):
        ext = next((e for e in lib["entries"] if e["row_type"] == "Effect" and e["form"] == "external"), None)
        strip, d = next(((i, d) for i, (t, d) in sorted(A.objs.items()) if isinstance(d.get("postFaderEffects"), list)), (None, None))
        if ext and strip is not None:
            add["fx"] = {"t": "Effect", "lib": ext["key"]}
            patch[str(strip)] = {"post": [r["_value"] for r in d["postFaderEffects"]] + ["fx"]}
    effects = [(i, d) for i, (t, d) in sorted(A.objs.items()) if t == "Effect"]
    if effects and not any(d.get("hidden") is False for i, d in effects):
        copies = Counter(lp_push05._effect_name(d) for i, d in effects)
        other = next((i for i, d in effects if lp_push05._effect_name(d) != copies.most_common(1)[0][0] and "dictionaryRepresentation" in d), None)
        if other is not None:
            patch[str(other)] = {"hidden": False}
    if not add and not patch:
        return
    out = base.with_name("completed.lpproj")
    r = save(base, {"add": add, "p": patch}, out)
    ck("what the project lacks was added by the editor's save code", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
    shutil.move(str(out), str(base))


tmp = Path(tempfile.mkdtemp(prefix="te_libswap_"))
real_recent = es.RECENT_FILE
try:
    es.RECENT_FILE = tmp / "recent.json"
    base = tmp / "base.lpproj"
    shutil.copy2(SOURCE, base)
    lib = plugin_lib.load()
    complete(base, lib)
    A = File(base)
    inst, midi = by_name(A, "PluginAudioSource"), by_name(A, "PluginMIDISource")
    res = lambda i: A.objs[i][1].get("resourcePath")
    midis = [i for ids in midi.values() for i in ids]
    lib_inst, lib_midi = library(lib, "PluginAudioSource"), library(lib, "PluginMIDISource")
    # drum: an instrument with a state file (best one a MIDI plugin shares); king: a strip with inline state whose plugin only it uses; primer: a third plugin
    ext = [i for ids in inst.values() for i in ids if res(i)]
    drum = sorted(ext, key=lambda i: not any(res(m) == res(i) for m in midis))[:1]
    drum_name = A.objs[drum[0]][1].get("moduleName") if drum else None
    inline = {n: ids for n, ids in sorted(inst.items(), key=lambda x: x[1][0]) if n != drum_name and "state" in A.objs[ids[0]][1]}
    king_name = next((n for n, ids in inline.items() if len(ids) == 1 and n in lib_inst), None)
    primer_name = next((n for n in inline if n != king_name), None)
    king, primer = inline.get(king_name, []), inline.get(primer_name, [])
    drum_midi = sorted([m for m in midis if len(midi[A.objs[m][1].get("moduleName")]) == 1],          # best: the MIDI side of the drum instrument
                       key=lambda m: (not (drum and res(m) == res(drum[0])), A.objs[m][1].get("moduleName") != drum_name))[:1]
    midi_name = A.objs[drum_midi[0]][1].get("moduleName") if drum_midi else None
    scaler_name = next((n for n in midi if n != midi_name and n in lib_midi and n not in inst), None)   # (a MIDI-only name: Find & replace goes by name)
    scaler = midi.get(scaler_name, [])
    fx_ext = [i for i, (t, d) in A.objs.items() if t == "Effect" and d.get("resourcePath")]
    fx_in = [i for i, (t, d) in A.objs.items() if t == "Effect" and "dictionaryRepresentation" in d]
    missing = [w for w, ok in (("an instrument with a state file", drum), ("an instrument with inline state used once", king), ("a second one", primer),
                               ("a MIDI plugin used once", drum_midi and midi_name in lib_midi), ("a second MIDI plugin", scaler),
                               ("an effect with a state file", fx_ext), ("two effects with inline state", len(fx_in) > 1)) if not ok]
    if missing:
        print("skipped: the project lacks %s, and it could not be added from the plugin library" % ", ".join(missing))
        sys.exit(1 if bad else 0)
    keys = lambda t, form: [e["key"] for e in lib["entries"] if e["row_type"] == t and e["form"] == form]
    other_ext = library(lib, "PluginAudioSource", "external")
    inst_ext = (other_ext.get(drum_name) or next(e for n, e in other_ext.items() if n != king_name))["key"]
    inst_in = lib_inst[king_name]["key"]
    midi_drum, midi_scaler = lib_midi[midi_name]["key"], lib_midi[scaler_name]["key"]
    fx_lib_ext, fx_lib_in = keys("Effect", "external")[0], keys("Effect", "inline")[0]
    shared = res(drum_midi[0]) == res(drum[0])
    if not shared:
        print("skipped: a state file shared by an instrument and a MIDI plugin: the project has none and the editor's save code always writes one per strip")

    def run(label, swaps, other=(), edits=None, extra_p=None):
        out = tmp / (label.replace(" ", "_") + ".lpproj")
        p = {str(i): {"lib": k} for i, k in swaps.items()}
        for i, q in (extra_p or {}).items():
            p.setdefault(str(i), {}).update(q)
        r = save(base, {"p": p}, out, edits)
        ck(label + ": saved, nothing left out", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
        B = File(out)
        check(label, A, B, swaps, lib, other)
        return B

    run("instrument inline to external", {king[0]: inst_ext})
    B = run("instrument external to inline", {drum[0]: inst_in})
    if shared:
        ck("a state file a MIDI plugin still uses stays", res(drum[0]) in B.res)
    run("MIDI plugin", {scaler[0]: midi_drum})
    B = run("shared state file, both users swapped", {drum[0]: inst_in, drum_midi[0]: midi_scaler})
    if shared:
        ck("... then it is removed", res(drum[0]) not in B.res)
    run("effect external to inline", {fx_ext[0]: fx_lib_in})
    run("effect inline to external", {fx_in[0]: fx_lib_ext})
    run("effect inline to inline", {fx_in[1]: fx_lib_in})
    gain = 0.5

    print("a library entry without its stored state")
    real = plugin_lib.state_bytes
    plugin_lib.state_bytes = lambda e: None if e["key"] == inst_ext else real(e)
    try:
        out = tmp / "refused.lpproj"
        r = save(base, {"p": {str(king[0]): {"lib": inst_ext}, str(primer[0]): {"gain": gain}}}, out)
        why = " ".join(x["why"] for x in r.get("skipped") or [])
        ck("refused with the reason adding gives, the rest is saved", r.get("ok") and len(r.get("skipped") or []) == 1 and ".moduleState file cannot be found" in why, r)
        B = File(out)
        ck("refused: the strip is untouched, the other change is in the file", B.raw[king[0]] == A.raw[king[0]] and B.objs[primer[0]][1]["gain"] == gain
           and set(B.res) == set(A.res))
    finally:
        plugin_lib.state_bytes = real
    out = tmp / "wrong.lpproj"
    r = save(base, {"p": {str(king[0]): {"lib": midi_scaler}, str(primer[0]): {"gain": gain}}}, out)
    ck("an entry of another kind is refused, the rest is saved", len(r.get("skipped") or []) == 1 and File(out).raw[king[0]] == A.raw[king[0]], r.get("skipped"))

    print("through the page (Find & replace, Type Plugin, Library)")
    node = shutil.which("node")

    def harness(project, mode):
        es.STATE["path"] = project
        page = tmp / (project.stem + ".html")
        page.write_bytes(es.render_page())
        return subprocess.run([node, str(HERE / "v020_8_find_harness.js"), str(page), str(HERE), mode, str(tmp)], capture_output=True, text=True, encoding="utf-8", timeout=280)

    # Find & replace offers only library plugins the project lacks: first a copy without King of VHS and without the DrumComputer MIDI plugin
    first = tmp / "base2.lpproj"
    r = save(base, {"p": {str(king[0]): {"lib": inst_ext}, str(drum_midi[0]): {"lib": midi_scaler}}}, first)
    ck("the starting copy for the page was saved", r.get("ok") and not r.get("skipped"), r)
    base, A = first, File(first)
    shown_fx = [i for i, (t, d) in A.objs.items() if t == "Effect" and d.get("hidden") is False]
    fx_ids = lambda name: [i for i, (t, d) in A.objs.items() if t == "Effect" and lp_push05._effect_name(d) == name]
    copies = Counter(lp_push05._effect_name(d) for t, d in A.objs.values() if t == "Effect")
    fx_name = max(sorted(map(str, copies)), key=lambda n: copies[n])                         # the effect with the most copies
    shown_names = [lp_push05._effect_name(A.objs[i][1]) for i in shown_fx]
    button_name = next((n for n in shown_names if n != fx_name), shown_names[0])
    for label, pname, key, ids in (("page_instrument", primer_name, inst_in, primer), ("page_midi", scaler_name, midi_drum, scaler + drum_midi),
                                   ("page_effect", fx_name, "audiounit_bvlp_aufx_twre", None),
                                   ("page_button", button_name, "audiounit_bvlp_aufx_twre", None)):
        run_ = harness(base, f"libswap|{pname}|{key}|{label}")
        for x in run_.stdout.splitlines():
            if x.startswith("FAIL "):
                ck(x[5:], False)
        f = tmp / (label + ".json")
        ck(label + ": the page made a payload", f.exists(), (run_.stderr or run_.stdout)[-600:])
        if not f.exists():
            continue
        s = json.loads(f.read_text(encoding="utf-8"))
        payload = s["payload"]
        p = lp_core.read_project(base)
        pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
        pay.update({k: v for k, v in payload.items() if k in es.PAYLOAD_KEYS and v is not None})
        out = tmp / (label + ".lpproj")
        r = lp_push05.push(base, dict(p.token), pay, log=lambda *_: None, dest=out)
        ck(label + ": saved, nothing left out", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
        B = File(out)
        if ids:
            swapped = {i for i in ids if A.raw[i] != B.raw[i]}
            ck(label + ": the strip has the library plugin", swapped == set(ids), (swapped, ids))
            mixer = {i for i in A.objs if A.raw[i] != B.raw[i] and A.objs[i][0].startswith("Plugin")}
            ck(label + ": no other strip differs", mixer == set(ids), mixer)
        else:   # effects: swapped in place, so id, button in the layout, slot places and sharing stay
            old = fx_ids(fx_name if label == "page_effect" else button_name)
            swapped = {i for i in A.objs if A.objs[i][0] == "Effect" and A.raw[i] != B.raw.get(i)}
            ck(label + ": the same effects, now the library plugin", old and swapped == set(old) and set(A.objs) == set(B.objs)
               and all(lp_push05._effect_name(B.objs[i][1]) == "Tonwerk Reverb" for i in old), (swapped, old, set(B.objs) ^ set(A.objs)))
            fields = {k for i in old for k in set(A.objs[i][1]) | set(B.objs[i][1]) if A.objs[i][1].get(k) != B.objs[i][1].get(k)}
            ck(label + ": only the plugin state differs", fields <= FX, fields)
            chains = lambda F: {(i, k): [r_["_value"] for r_ in d[k]] for i, (t, d) in F.objs.items() for k in ("preFaderEffects", "postFaderEffects") if isinstance(d.get(k), list)}
            ck(label + ": slot places and sharing unchanged", chains(A) == chains(B))
            if label == "page_button":
                shown = [i for i in old if A.objs[i][1].get("hidden") is False]
                ck(label + ": the button in the layout stays", shown and all(B.objs[i][1]["hidden"] is False for i in shown), shown)
        # reopened: the page shows what it showed before saving
        d = harness(out, "dump")
        line = next((x for x in d.stdout.splitlines() if x.startswith("DUMP ")), None)
        got = json.loads(line[5:]) if line else {"errs": [(d.stderr or d.stdout)[-600:]], "d": {}}
        diff = [(k, x, s["after"][k].get(x), (got["d"] or {}).get(k, {}).get(x)) for k in s["after"] for x in set(s["after"][k]) | set((got["d"] or {}).get(k, {}))
                if s["after"][k].get(x) != (got["d"] or {}).get(k, {}).get(x)]
        names = json.loads((tmp / (label + ".names.json")).read_text(encoding="utf-8"))
        if ids is None:
            ck(label + ": effect names the same before and after the save", got.get("names") == names and any("Tonwerk Reverb" in n for _, n in names),
               [x for x in names if x not in (got.get("names") or [])][:4])
        ck(label + ": opened again it is what the page showed", not got["errs"] and not diff, [got["errs"], len(diff), str(diff[:2])[:500]])
    print("\n%d checks, %d failed" % (total, bad))
finally:
    es.RECENT_FILE = real_recent
    if not os.environ.get("TE_KEEP_TMP"):
        shutil.rmtree(tmp, ignore_errors=True)
sys.exit(1 if bad else 0)
