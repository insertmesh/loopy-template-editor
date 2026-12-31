r"""v0.20 build 12: duplicate, copy and paste whole mixer strips with their effects, sends and destinations (TE-163), everything in one save; and a
widget or clip without a name stays without one when it becomes a clip (TE-162). Run: py -3 -I -X utf8 test_v020_12_strips.py [project.lpproj]
Page side: v020_12_strips_harness.js (node, real page, stub DOM) does what the menus do and writes one payload per scenario; here each one is saved
with the real writer on a temp copy and the database is compared with the original, then the saved file is opened again. Runs on
tests\samples\TE_Demo.lpproj and, when given (argument or TE_BASE_PROJECT), on a bigger project. Temp copies only."""
import base64
import json
import os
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
import lp_names  # noqa: E402
import lp_push05  # noqa: E402
import structure_check  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
STRIPS = ("HardwareAudioSource", "PluginAudioSource", "PluginMIDISource", "AudioBus")
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:600]))
    if not cond:
        fails.append(label)


def node_run(pagef, out, mode=""):
    r = subprocess.run([shutil.which("node"), str(HERE / "v020_12_strips_harness.js"), str(pagef), str(HERE), str(out)] + (["readback"] if mode else []),
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    n = 0
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "), line)
            n += 1
        elif line.startswith("SKIP "):
            print("  skipped: " + line[5:])
        elif line.startswith("     "):
            print(line)
    return r, n


def refs(d, key):
    return [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]


def name_of(d):
    return d.get("title") or d.get("moduleName")


def scrub(data):
    return lp_push05.RE_INSTANCE.sub(b"#", data)


class Saved:
    def __init__(self, path):
        self.p = lp_core.read_project(path)
        self.objs = self.p.objs
        self.zip = zipfile.ZipFile(path)

    def state(self, d):
        """What a row holds, without what every copy gets anew (instance ids, the name of its state file)."""
        out = {k: v for k, v in d.items() if k not in ("resourcePath", "moduleUID", "audioUnitIdentifier", "preFaderEffects", "postFaderEffects",
                                                        "sends", "destinations", "title", "mutedBySolo")}
        dr = out.get("dictionaryRepresentation")
        if isinstance(dr, dict):
            out["dictionaryRepresentation"] = scrub(base64.b64decode(dr["_value"]))
        if d.get("resourcePath"):
            out["state file"] = scrub(self.zip.read(next(n for n in self.zip.namelist() if n.endswith("Resources/" + d["resourcePath"]))))
        out.setdefault("hidden", False)
        return out

    def effects(self, sid, key):
        return [self.state(self.objs[i][1]) for i in refs(self.objs[sid][1], key)]

    def sends(self, sid):
        return [self.objs[i][1] for i in refs(self.objs[sid][1], "sends")]


def structure(path):
    return sorted(str(x) for x in structure_check.run(path).get("problems", []))


def check_copy(a, b, new, old, label, share, edited=()):
    """new strip `new` of the saved file b against strip `old` of the original a."""
    t, d = b.objs[new]
    od = a.objs[old][1]
    mine, theirs = b.state(d), a.state(od)
    for k in edited:
        mine.pop(k, None), theirs.pop(k, None)
    if t == "HardwareAudioSource" and mine.get("monitor") is True and mine.get("monitorWithSpeakerOutput") is True:
        theirs["monitorWithSpeakerOutput"] = True   # a copy with Monitor on also gets this key (without it Loopy shows monitoring off)
    diff = {k for k in set(mine) | set(theirs) if mine.get(k) != theirs.get(k)}
    ck(label + "every other field equals the original's (destinations, inputs, gain, switches, plugin state)", t == a.objs[old][0] and not diff, diff)
    for key in ("preFaderEffects", "postFaderEffects"):
        ids, was = refs(d, key), refs(od, key)
        if share:
            ck(label + key + ": the same effect objects as the original", ids == was, (ids, was))
        else:
            ck(label + key + ": own effects with the original's settings, in order", len(ids) == len(was) and not set(ids) & set(a.objs)
               and (edited or b.effects(new, key) == a.effects(old, key)), (ids, was))
    mine, theirs = b.sends(new), a.sends(old)
    ck(label + "new send objects with equal buses, levels and every other field", not set(refs(d, "sends")) & set(a.objs)
       and (mine == theirs if not edited else [s["bus"] for s in mine] == [s["bus"] for s in theirs]), (mine, theirs))
    if t == "PluginMIDISource":
        iids = {x[1].get("audioUnitIdentifier"): b.objs[n][1].get("audioUnitIdentifier") for n, x in b.objs.items() if n not in a.objs and x[0] == "PluginAudioSource"
                for x in [a.objs.get(n, (None, {}))]}
        clean = lambda s, i: {k: v for k, v in s.objs[i][1].items() if k != "targetIdentifier"}
        ids, was = refs(d, "destinations"), refs(od, "destinations")
        ck(label + "its own destination objects, driving the same things", len(ids) == len(was) and not set(ids) & set(a.objs)
           and [clean(b, i) for i in ids] == [clean(a, i) for i in was], (ids, was, iids))
    for k in ("moduleUID", "audioUnitIdentifier"):
        if k in od:
            ck(label + k + " is its own", d.get(k) and d.get(k) != od.get(k), d.get(k))


def one(source, tmp, pagef, out, name, label):
    E = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / ("%s_%s.lpproj" % (label, name))
    shutil.copy2(source, w)
    p0 = lp_core.read_project(w)
    try:
        res = lp_push05.push(w, dict(p0.token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    tag = "[%s %s] " % (label, name)
    ck(tag + "saved in one save, nothing left out", res.get("ok") is True and not res.get("nothing") and not res.get("skipped"), res.get("skipped") or res)
    if res.get("ok") is not True:
        return
    a, b = Saved(source), Saved(w)
    new = {i: v for i, v in b.objs.items() if i not in a.objs}
    strips = [i for i, v in new.items() if v[0] in STRIPS]
    was = structure(source)
    ck(tag + "the structure check passes", not [x for x in structure(w) if x not in was], [x for x in structure(w) if x not in was][:4])
    dangling = set(lp_push05._no_dangling(b.objs)) - set(lp_push05._no_dangling(a.objs))
    ck(tag + "every reference points at an existing object", not dangling, sorted(dangling)[:4])
    fx = E.get("fx") or {}
    touched = {int(x) for x in fx.get("to", [])}
    if E.get("edited"):
        src = int(E["edited"]["from"])
        touched |= {src} | set(refs(a.objs[src][1], "sends")) | set(refs(a.objs[src][1], "preFaderEffects")) | set(refs(a.objs[src][1], "postFaderEffects"))
    same = [i for i, v in a.objs.items() if v[0] in STRIPS + ("Effect", "AudioBusSend") and i not in touched and not (fx and v[0] in ("Effect", "AudioBusSend"))]
    ck(tag + "the originals are unchanged", all(i in b.objs and b.p.raw[i] == a.p.raw[i] for i in same), [i for i in same if i not in b.objs or b.p.raw[i] != a.p.raw[i]][:5])
    proj = next(v[1] for v in b.objs.values() if v[0] == "Project")
    order = refs(proj, "mixerChannelsOrder")
    if order:
        ck(tag + "every new strip is in the mixer order and in its project list", all(order.count(i) == 1 and sum(refs(proj, k).count(i) for k in ("audioSources", "midiSources", "audioBuses")) == 1 for i in strips), strips)
        bad = []      # section by section (the mixer draws each kind together)
        for t in STRIPS:
            want = [n for ty, n in E["order"] if lp_names.strip_section(ty) == lp_names.strip_section(t)]
            got = [name_of(b.objs[i][1]) for i in order if b.objs[i][0] == t]
            mine = {name_of(b.objs[i][1]) for i in strips}
            if [n for n in got if n in mine or n in want] != _in(want, got):
                bad.append((t, got, want))
        ck(tag + "the mixer order is the one the editor showed", not bad, bad)
    seen = [r for i in strips for k in ("sends", "destinations") for r in refs(b.objs[i][1], k)]
    ck(tag + "no send or destination object is used twice", len(seen) == len(set(seen)), seen)

    byname = {}
    for i in strips:
        byname.setdefault(name_of(b.objs[i][1]), []).append(i)
    edited = E.get("edited")
    same_name = [x["name"] for x in E.get("strips", [])]      # copies of plugin strips keep the name, so one name can stand for several
    taken = {}
    for s in E.get("strips", []):
        ids = sorted(byname.get(s["name"], []))
        n = taken[s["name"]] = taken.get(s["name"], 0) + 1
        ck(tag + "%s is saved as often as the page showed it (%d)" % (s["name"], same_name.count(s["name"])), len(ids) == same_name.count(s["name"]), ids)
        if len(ids) != same_name.count(s["name"]) or not s.get("from"):
            continue
        ids = ids[n - 1:]
        old = int(s["from"])
        keys = ("gain", "balance", "muted") if edited else ()
        check_copy(a, b, ids[0], old, tag + s["name"] + ": ", E.get("share"), keys)
        if edited:
            d = b.objs[ids[0]][1]
            ck(tag + s["name"] + ": carries the edits that were not saved yet", d.get("gain") == edited["gain"] and d.get("balance") == edited["balance"] and d.get("muted") is True
               and (edited["amount"] is None or b.sends(ids[0])[0].get("amount") == edited["amount"]), (d.get("gain"), d.get("balance"), b.sends(ids[0])[:1]))
    if E.get("strips") and not edited and not E.get("share"):
        every = [r for i in strips for k in ("preFaderEffects", "postFaderEffects") for r in refs(b.objs[i][1], k)]
        ck(tag + "no effect object is shared between the new strips", len(every) == len(set(every)), every)
    for t in fx.get("to", []):
        t, src = int(t), int(fx["from"])
        tl = tag + "%s: " % name_of(a.objs[t][1])
        for key in ("preFaderEffects", "postFaderEffects"):
            ck(tl + key + " replaced by own copies of the source's", b.effects(t, key) == a.effects(src, key) and not set(refs(b.objs[t][1], key)) & set(a.objs), refs(b.objs[t][1], key))
        want = sorted((x["bus"]["_value"], x["position"], round(x.get("amount", 0), 5)) for x in a.sends(src) if x["bus"]["_value"] != t)
        ck(tl + "sends as on the source (bus, position, level), none to itself", sorted((x["bus"]["_value"], x["position"], round(x.get("amount", 0), 5)) for x in b.sends(t)) == want, b.sends(t))
        was, now, goal = refs(a.objs[t][1], "sends"), refs(b.objs[t][1], "sends"), {x[0] for x in want}
        stay = [i for i in was if a.objs[i][1]["bus"]["_value"] in goal]
        ck(tl + "a send to a bus that was already there keeps its place, new ones follow", now[:len(stay)] == stay and not set(now[len(stay):]) & set(a.objs), (was, now))
        lists = ("preFaderEffects", "postFaderEffects", "sends")
        ck(tl + "all else stays", {k: v for k, v in b.objs[t][1].items() if k not in lists} == {k: v for k, v in a.objs[t][1].items() if k not in lists})
    for h in E.get("hand", []):
        ok = any(len(refs(b.objs[i][1], "preFaderEffects")) + len(refs(b.objs[i][1], "postFaderEffects")) == h["fx"] and len(refs(b.objs[i][1], "sends")) == h["sends"]
                 and b.objs[i][0] == h["t"] for i in byname.get(h["name"], []))
        ck(tag + "new %s %s: saved with its %d effects and %d sends" % (h["t"], h["name"], h["fx"], h["sends"]), ok, [(i, b.objs[i][1]) for i in byname.get(h["name"], [])])

    es.STATE["path"] = w
    pw = tmp / ("%s_%s.html" % (label, name))
    pw.write_bytes(es.render_page())
    seen = [{"name": name_of(b.objs[i][1]), "fx": len(refs(b.objs[i][1], "preFaderEffects")) + len(refs(b.objs[i][1], "postFaderEffects")),
             "sends": len(refs(b.objs[i][1], "sends"))} for i in strips if b.objs[i][1].get("title")]
    if seen:
        (out / "readback.json").write_text(json.dumps(seen), encoding="utf-8")
        r, n = node_run(pw, out, "readback")
        ck(tag + "the saved file opens", r.returncode == 0 and n == 1, (r.stderr or r.stdout)[-600:])


def _in(want, got):
    """got's names in the order `want` has them (a name can be there twice: an instrument and its MIDI strip)."""
    left, out = list(got), []
    for n in want:
        if n in left:
            left.remove(n)
            out.append(n)
    return out


def run(source, label, tmp):
    print("page side (%s)" % label)
    proj = tmp / (label + "_page.lpproj")
    shutil.copy2(source, proj)
    es.STATE["path"] = proj
    pagef = tmp / (label + ".html")
    pagef.write_bytes(es.render_page())
    out = tmp / (label + "_out")
    out.mkdir()
    r, n = node_run(pagef, out)
    ck("[%s] page harness finished and ran its checks" % label, r.returncode == 0 and n >= 20, (r.stderr or r.stdout)[-1500:])
    print("writer side (%s)" % label)
    done = sorted(f.stem for f in out.glob("*.json") if f.stem != "readback")
    ck("[%s] the harness wrote its payloads" % label, len(done) >= 3, done)
    for name in done:
        one(source, tmp, pagef, out, name, label)


def nameless(source, label, tmp):
    """TE-162: a widget or clip without a name stays without one when it becomes a clip (both places of the writer)."""
    a = Saved(source)
    widgets = [i for i, (t, d) in a.objs.items() if t == "ButtonWidget" and not d.get("title")
               and any(i in refs(x, "widgets") for y, x in a.objs.values() if y == "Scene")]
    clips = [i for i, (t, d) in a.objs.items() if t == "Track" and not d.get("title")]
    named = [i for i, (t, d) in a.objs.items() if t == "Track" and d.get("title")]
    cases = []
    if clips:
        cases.append(("a nameless clip swapped between audio and MIDI", clips[0], {"midi": a.objs[clips[0]][1].get("type") != 1, "loop": True}, ""))
    else:
        print("  skipped: no clip without a name")
    if named:
        cases.append(("a named clip keeps its name", named[0], {"midi": a.objs[named[0]][1].get("type") != 1, "loop": True}, a.objs[named[0]][1]["title"]))
    # a widget without a name: one of the file, else the first button on a page with its name taken away by a save of its own
    base = source
    if not widgets:
        widgets = [next(i for i, (t, _) in a.objs.items() if t == "ButtonWidget" and any(i in refs(x, "widgets") for y, x in a.objs.values() if y == "Scene"))]
        base = tmp / (label + "_nameless.lpproj")
        shutil.copy2(source, base)
        res = lp_push05.push(base, dict(lp_core.read_project(base).token), {"edits": {str(widgets[0]): {"label": ""}}}, log=lambda *_: None)
        ck("[%s] setup: a button without a name" % label, res.get("ok") is True and not Saved(base).objs[widgets[0]][1].get("title"), res)
    cases.append(("a nameless widget turned into a clip", widgets[0], {"to": "track", "midi": True, "loop": True}, ""))
    for what, oid, spec, want in cases:
        w = tmp / (label + "_name.lpproj")
        shutil.copy2(base, w)
        try:
            res = lp_push05.push(w, dict(lp_core.read_project(w).token), {"retype": {str(oid): spec}}, log=lambda *_: None)
        except lp_core.PushError as ex:
            res = {"ok": False, "error": str(ex)}
        got = Saved(w).objs.get(oid, (None, {})) if res.get("ok") else (None, {})
        ck("[%s] TE-162 %s" % (label, what), got[0] == "Track" and got[1].get("title", "") == want, (res.get("error") or res.get("skipped"), got[1].get("title")))


tmp = Path(tempfile.mkdtemp(prefix="te_v020_12_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(shutil.which("node")))
    ck("node --check strip_copy_page.js", subprocess.run([shutil.which("node"), "--check", str(LIB / "strip_copy_page.js")], capture_output=True).returncode == 0)
    es.RECENT_FILE = tmp / "recent.json"
    run(SOURCE, "demo", tmp)
    nameless(SOURCE, "demo", tmp)
    if BIG and Path(BIG).exists():
        run(Path(BIG), "big", tmp)
        nameless(Path(BIG), "big", tmp)
    else:
        print("skipped: no larger project given: the same checks on it did not run")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
