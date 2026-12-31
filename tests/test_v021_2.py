r"""v0.21: copy and paste sends, letters in the names of copied strips, "... on/off" only on Toggle and Hold, the dB control with its slider, the clip
icon. Page side: v021_2_harness.js (node, real page, stub DOM); here each payload is saved with the real writer on a temp copy and the database is
compared with the original object by object. Runs on tests\samples\TE_Demo.lpproj and, when given (TE_BASE_PROJECT), on a bigger project.
Run: py -3 -I -X utf8 test_v021_2.py [project.lpproj]"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def node_run(pagef, out, mode=""):
    r = subprocess.run([shutil.which("node"), str(HERE / "v021_2_harness.js"), str(pagef), str(HERE), str(out)] + ([mode] if mode else []),
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    n = 0
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "))
            n += 1
        elif line.startswith("SKIP "):
            print("  skipped: " + line[5:])
        elif line.startswith("     "):
            print(line)
    return r, n


def refs(d, key):
    return [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]


def save(source, tmp, out, name, label):
    E = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / ("%s_%s.lpproj" % (label, name))
    shutil.copy2(source, w)
    try:
        res = lp_push05.push(w, dict(lp_core.read_project(w).token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck("[%s %s] saved in one save, nothing left out" % (label, name), res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
    a, b = lp_core.read_project(source), lp_core.read_project(w)
    changed = {i for i in a.objs if i not in b.objs or a.raw[i] != b.raw[i]}
    new = {i for i in b.objs if i not in a.objs}
    return E, w, a, b, changed, new


def names_of(d):
    return {k: d.get(k) for k in ("title", "name", "moduleName")}


def check_names(source, tmp, out, label):
    E, _, a, b, changed, new = save(source, tmp, out, "names", label)
    tag = "[%s names] " % label
    orig = {int(i) for i in E["orig"]}
    proj = {i for i, (t, _) in a.objs.items() if t == "Project"}
    renamed = {i for i in changed if i in orig}
    ck(tag + "of the objects of the file only the project lists and a renamed instrument changed", changed - proj - renamed == set() and len(renamed) <= 1, changed)
    for m in E["made"]:
        o = int(m["from"])
        same = [i for i in new if b.objs[i][0] == m["t"] and b.objs[i][0] == a.objs[o][0]]
        if m["t"] != "AudioBus":   # inputs and plugin strips: Loopy stores one name for every copy
            copies = [i for i in same if names_of(b.objs[i][1]) == names_of(b.objs[o][1])]
            ck(tag + "%s %s: two copies with exactly the original's stored names %s" % (m["t"], m["name"], names_of(b.objs[o][1])), len(copies) == 2,
               [names_of(b.objs[i][1]) for i in same])
        else:
            ck(tag + "%s saved with that title" % m["name"], sum(b.objs[i][1].get("title") == m["name"] for i in same) == 1, [b.objs[i][1].get("title") for i in same])


def check_sends(source, tmp, out, label):
    if not (out / "sends.json").exists():
        return
    E, _, a, b, changed, new = save(source, tmp, out, "sends", label)
    tag = "[%s sends] " % label
    targets = [int(x) for x in E["targets"]]
    src = int(E["src"])
    own = {i for t in targets + [src] for i in refs(a.objs[t][1], "sends")}
    ck(tag + "only the target strips and sends changed", changed <= set(targets) | own | {src}, {i: a.objs[i][0] for i in changed - set(targets) - own})
    ck(tag + "only send objects are new", all(b.objs[i][0] == "AudioBusSend" for i in new), {i: b.objs[i][0] for i in new})
    for t in targets:
        d, was = b.objs[t][1], a.objs[t][1]
        now, before = refs(d, "sends"), refs(was, "sends")
        ck(tag + "%s: keeps its sends in place, new ones after them, one per bus" % (d.get("title") or d.get("name") or d.get("moduleName")),
           now[:len(before)] == before and len({b.objs[i][1]["bus"]["_value"] for i in now}) == len(now), (before, now))
        got = {str(b.objs[i][1]["bus"]["_value"]): (round(b.objs[i][1].get("amount", 0), 5), b.objs[i][1]["position"]) for i in now}
        ck(tag + "  ... with the copied level and position", all(got.get(bus) == (round(am, 5), pos) for bus, am, pos in E["sent"] if bus != str(t)), (got, E["sent"]))
        ck(tag + "  ... and nothing else of the strip changed (effects too)", {k: v for k, v in d.items() if k != "sends"} == {k: v for k, v in was.items() if k != "sends"})


def check_db(source, tmp, pagef, out, label):
    E, w, a, b, changed, new = save(source, tmp, out, "db", label)
    tag = "[%s dB] " % label
    for x in E["want"]:
        d = b.objs[int(x["id"])][1]
        ck(tag + "%s: stored gain %g" % (x["name"], x["value"]), abs(d.get("gain", 1) - x["value"]) < 1e-4, d.get("gain"))
    ck(tag + "of the file only the changed inputs (and the action list) differ", all(a.objs[i][0] in ("HardwareAudioSource", "Project") or "Widget" in a.objs[i][0] for i in changed),
       {i: a.objs[i][0] for i in changed})
    import plistlib
    import zipfile
    pl = plistlib.loads(zipfile.ZipFile(w).read("Control Profile.lpcontrolprofile/Internal.Internal.controllerprofile"))
    got = [x.get("Parameters", {}).get("Constant", "none") for bd in pl["Bindings"] for x in bd.get("Actions", [])
           if x.get("Identifier") == "Audio Source Parameter" and str(bd.get("Trigger", "")).startswith(str(E["uid"]) + ":")][-4:]
    ck(tag + "the action values +24, 0, silent and -7.5 are stored", len(got) == 4 and got[0] == 24 and got[1] == 0 and got[2] == float("-inf") and got[3] == -7.5, got)
    es.STATE["path"] = w
    pw = tmp / (label + "_reopen.html")
    pw.write_bytes(es.render_page())
    (out / "readback.in").write_text(json.dumps(E["want"]), encoding="utf-8")
    r, n = node_run(pw, out, "readback")
    ck(tag + "the saved file opens", r.returncode == 0 and n == 1, (r.stderr or r.stdout)[-600:])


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
    ck("[%s] page harness finished and ran its checks" % label, r.returncode == 0 and n >= 40, (r.stderr or r.stdout)[-1500:])
    print("writer side (%s)" % label)
    check_names(source, tmp, out, label)
    check_sends(source, tmp, out, label)
    check_db(source, tmp, pagef, out, label)


tmp = Path(tempfile.mkdtemp(prefix="te_v021_2_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    run(SOURCE, "demo", tmp)
    if BIG and Path(BIG).exists():
        run(Path(BIG), "big", tmp)
    else:
        print("skipped: no larger project given: the same checks on it did not run")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
