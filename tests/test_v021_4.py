r"""v0.21: send menus and buttons, letters after hardware inputs and plugin strips, "Selection type", the Tools menu, clicks in the mixer, renaming
plugin strips, monitoring. Page side: v021_4_harness.js (node, real page, stub DOM); here the payloads are saved with the real writer on a temp copy
and the file is read back. Runs on tests\samples\TE_Demo.lpproj and, when given (TE_BASE_PROJECT), on a bigger project.
Run: py -3 -I -X utf8 test_v021_4.py [project.lpproj]"""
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
    r = subprocess.run([shutil.which("node"), str(HERE / "v021_4_harness.js"), str(pagef), str(HERE), str(out)] + ([mode] if mode else []),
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
    if r.returncode:
        ck("the page harness ran to its end", False, r.stderr[-1500:])
    return r, n


def render(project, target):
    es.STATE["path"] = project
    target.write_bytes(es.render_page())
    return target


def save(source, target, out, name, label):
    E = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    shutil.copy2(source, target)
    try:
        res = lp_push05.push(target, dict(lp_core.read_project(target).token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck("[%s %s] saved in one save, nothing left out" % (label, name), res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
    a, b = lp_core.read_project(source), lp_core.read_project(target)
    changed = {i for i in a.objs if i not in b.objs or a.raw[i] != b.raw[i]}
    new = {i for i in b.objs if i not in a.objs}
    return E, a, b, changed, new


def stored(d):
    return d.get("title") or d.get("name") or d.get("moduleName")


def check_copies(source, tmp, out, label):
    if not (out / "copies.json").exists():
        return
    E, a, b, changed, new = save(source, tmp / (label + "_copies.lpproj"), out, "copies", label)
    rows = [b.objs[i][1] for i in new if b.objs[i][0] == "HardwareAudioSource"]
    ck("[%s copies] the copies of a hardware input are saved under the original's name, no letter in the file" % label,
       len(rows) == E["made"] and all(d.get("title") == E["name"] for d in rows), [d.get("title") for d in rows])


def check_names(source, tmp, out, label):
    w = tmp / (label + "_names.lpproj")
    E, a, b, changed, new = save(source, w, out, "names", label)
    for x in E["want"]:
        i = int(x["id"])
        ck("[%s names] %s: stored under the new name" % (label, x["t"]), b.objs[i][1].get("title") == x["name"], b.objs[i][1].get("title"))
        ck("[%s names] %s: nothing else of the strip changed" % (label, x["t"]),
           {k: v for k, v in a.objs[i][1].items() if k != "title"} == {k: v for k, v in b.objs[i][1].items() if k != "title"})
    ck("[%s names] no object is new" % label, not new, {i: b.objs[i][0] for i in new})
    (out / "readback.in").write_text(json.dumps(E["want"]), encoding="utf-8")
    r, n = node_run(render(w, tmp / (label + "_reopen.html")), out, "readback")
    ck("[%s names] the saved file opens" % label, r.returncode == 0 and n == 2, (r.stderr or r.stdout)[-600:])


def check_monitor(source, tmp, out, label):
    KEY = "monitorWithSpeakerOutput"
    step = [source]
    info = []
    for n in (1, 2, 3):
        node_run(render(step[-1], tmp / ("%s_mon%d.html" % (label, n))), out, "mon%d" % n)
        w = tmp / ("%s_mon%d.lpproj" % (label, n))
        info.append(save(step[-1], w, out, "mon%d" % n, label))
        step.append(w)
    off, on = [int(x) for x in info[0][0]["ids"]]
    tag = "[%s monitoring] " % label
    E, a, b, changed, new = info[0]
    ck(tag + "switched off: monitor is stored off, the other key stays as it was",
       all(b.objs[i][1].get("monitor") in (False, None) and b.objs[i][1].get(KEY) == a.objs[i][1].get(KEY) for i in (off, on)),
       [(b.objs[i][1].get("monitor"), a.objs[i][1].get(KEY), b.objs[i][1].get(KEY)) for i in (off, on)])
    inputs = {i for i, (t, _) in a.objs.items() if t == "HardwareAudioSource"}
    ck(tag + "inputs whose monitor was not touched stay byte-identical", not (changed & inputs) - {off, on}, changed & inputs)
    E, a, b, changed, new = info[1]
    ck(tag + "switched on: both keys are stored", b.objs[off][1].get("monitor") is True and b.objs[off][1].get(KEY) is True, b.objs[off][1])
    rows = [b.objs[i][1] for i in new if b.objs[i][0] == "HardwareAudioSource"]
    ck(tag + "a new input and a copied input with Monitor on have both keys",
       len(rows) == 2 and all(d.get("monitor") is True and d.get(KEY) is True for d in rows), rows)
    inputs = {i for i, (t, _) in a.objs.items() if t == "HardwareAudioSource"}
    ck(tag + "... and no other input of the file changed", not (changed & inputs) - {off}, changed & inputs)
    E, a, b, changed, new = info[2]
    ck(tag + "switched off again: the key stays", b.objs[off][1].get("monitor") in (False, None) and b.objs[off][1].get(KEY) is True, b.objs[off][1])


def run(source, label, tmp):
    print("page side (%s)" % label)
    proj = tmp / (label + "_page.lpproj")
    shutil.copy2(source, proj)
    pagef = render(proj, tmp / (label + ".html"))
    out = tmp / (label + "_out")
    out.mkdir()
    r, n = node_run(pagef, out)
    ck("[%s] page harness finished and ran its checks" % label, r.returncode == 0 and n >= 40, (r.stderr or r.stdout)[-1500:])
    print("writer side (%s)" % label)
    check_copies(source, tmp, out, label)
    check_names(source, tmp, out, label)
    check_monitor(source, tmp, out, label)


tmp = Path(tempfile.mkdtemp(prefix="te_v021_4_"))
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
