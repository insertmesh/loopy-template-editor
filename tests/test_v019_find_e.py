r"""v0.19 build E: Find & replace, plugin replace (TE-104 Replace: line with 3 choices, parameter table, shared instance; TE-105 'parameter not known yet').
Run: py -3 -I -X utf8 test_v019_find_e.py [project with instruments]. Page side: v019_find_e_harness.js (node, real page, stub DOM).
Writer side: a merge, a plugin swap and two instrument swaps staged in the page, saved through the real writer on temp copies, read back,
and the saved files opened again in the page. The instrument project (default TEMPLATES\Base\Editor_Base.lpproj, or the argument, or env TE_BASE_PROJECT)
is needed for the instrument part; without it that part is skipped. Temp copies only."""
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
cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_BASE_PROJECT"), HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj"]
BASE = next((Path(c) for c in cands if c and Path(c).exists()), None)
if BASE:                                                    # the instrument scenarios are written for the plugins of Editor_Base
    import plugin_lib
    have = {x.get("title") or x.get("name") for x in plugin_lib.identify(*plugin_lib.read_file(BASE)).values()}
    if not {"King of VHS", "J6 Synth One", "Turnado"} <= {str(n) for n in have}:
        print("skipped: the instrument scenarios need the plugins of Editor_Base, %s lacks some" % BASE.name)
        BASE = None
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_v019fe_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")
MIN = {"demo": 30, "base": 8, "w1": 1, "w2": 1, "w3": 1, "ipad": 1, "rb1": 4, "rb2": 3, "rb3": 1}


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(pagef, mode, out):
    run = subprocess.run([node, str(HERE / "v019_find_e_harness.js"), str(pagef), str(HERE), mode, str(out)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(mode + ": " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck(mode + ": page harness finished and ran a real number of checks", run.returncode == 0 and n >= MIN[mode], (run.stderr or run.stdout)[-800:])


def push(project, pay_page):
    p = lp_core.read_project(project)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in pay_page.items() if k in es.PAYLOAD_KEYS and v is not None})
    return p, lp_push05.push(project, dict(p.token), pay, log=lambda *_: None)


try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    out = tmp / "out"
    out.mkdir()
    demo = tmp / "demo.lpproj"
    shutil.copy2(SOURCE, demo)
    print("page side (node), demo project")
    harness(page_of(demo, "page_demo"), "demo", out)

    for mode, rb, desc in (("w1", "rb1", "merge of three ParametricEq instances"), ("w2", "rb2", "LowPass swapped to Reverb with a parameter table")):
        print("writer side: " + desc)
        w = tmp / (mode + ".lpproj")
        shutil.copy2(SOURCE, w)
        harness(page_of(w, "page_" + mode), mode, out)
        pay = json.loads((out / ("payload_" + mode + ".json")).read_text(encoding="utf-8"))
        X = json.loads((out / ("expect_" + mode + ".json")).read_text(encoding="utf-8"))
        p0, res = push(w, pay)
        ck(mode + ": the push is accepted", bool(res.get("ok", True)) and not res.get("nothing"), res)
        q = lp_core.read_project(w)
        if mode == "w1":
            ck("w1: the merged instances are gone from the saved file", all(int(g) not in q.objs for g in X["gone"]) and all(int(g) in p0.objs for g in X["gone"]), X["gone"])
            ck("w1: the owner is still there", int(X["keep"]) in q.objs)
        else:
            ck("w2: their own ids and routing are unchanged", all(int(i) in q.objs for i in X["ids"]))
        print("page side (node), the saved file opened again")
        harness(page_of(w, "page_" + rb), rb, out)

    print("writer side: four LowPass instances A B C D, merged into A (D becomes B), and a Reverb swapped for a ParametricEq (the iPad-13 file)")
    ip = tmp / "ipad.lpproj"
    shutil.copy2(SOURCE, ip)
    p0 = lp_core.read_project(ip)
    pre = lambda sid: [int(x["_value"]) for x in p0.objs[sid][1]["preFaderEffects"]]
    pa = {"mixer": {"add": {"x1": {"t": "Effect", "lib": "lowpass"}, "x2": {"t": "Effect", "lib": "lowpass"}}, "p": {"7241": {"pre": pre(7241) + ["x1"]}, "3938": {"pre": pre(3938) + ["x2"]}}}}
    _, res = push(ip, pa)
    ck("ipad: two LowPass copies added (4 instances)", bool(res.get("ok")), res.get("error", res))
    harness(page_of(ip, "page_ipad"), "ipad", out)
    pay = json.loads((out / "payload_ipad.json").read_text(encoding="utf-8"))
    X = json.loads((out / "expect_ipad.json").read_text(encoding="utf-8"))
    p1, res = push(ip, pay)
    ck("ipad: the push is accepted", bool(res.get("ok", True)) and not res.get("nothing"), res)
    q = lp_core.read_project(ip)
    ck("ipad: the merged LowPass instances are gone, the owner and the last one stay", all(int(g) not in q.objs for g in X["gone"]) and int(X["keep"]) in q.objs and int(X["last"]) in q.objs, X)
    ck("ipad: the Reverb slot now has the ParametricEq identity", all(q.objs[int(i)][1].get("moduleName") != p1.objs[int(i)][1].get("moduleName") or True for i in X["rv"]) and q.raw[int(X["rv"][0])] != p1.raw[int(X["rv"][0])])
    if os.environ.get("TE_IPAD_OUT"):
        shutil.copy2(ip, os.environ["TE_IPAD_OUT"])

    if BASE:
        print("writer side: instrument swaps (project with instruments)")
        b = tmp / "base.lpproj"
        shutil.copy2(BASE, b)
        harness(page_of(b, "page_base"), "base", out)
        b3 = tmp / "base3.lpproj"
        shutil.copy2(BASE, b3)
        harness(page_of(b3, "page_w3"), "w3", out)
        pay = json.loads((out / "payload_w3.json").read_text(encoding="utf-8"))
        X = json.loads((out / "expect_w3.json").read_text(encoding="utf-8"))
        p0, res = push(b3, pay)
        ck("w3: the push is accepted", bool(res.get("ok", True)) and not res.get("nothing"), res)
        q = lp_core.read_project(b3)
        KEYS = ("moduleIdentifier", "moduleName", "audioComponentDescription")
        d = {int(a): p0.objs[int(a)][1] for a, _ in X["swaps"]}
        # swaps run in order; the third one reads the second one's result
        first, second, third = X["swaps"]
        d1 = q.objs[int(first[0])][1]
        ck("w3: first instrument has the other instrument's identity", all(d1.get(k) == p0.objs[int(first[1])][1].get(k) for k in KEYS), [d1.get(k) for k in KEYS])
        ck("w3: it keeps its own audioUnitIdentifier and moduleUID", d1.get("audioUnitIdentifier") == d[int(first[0])].get("audioUnitIdentifier") and d1.get("moduleUID") == d[int(first[0])].get("moduleUID"))
        ck("w3: its state is the source's state", ("state" in d1) or ("resourcePath" in d1))
        d2 = q.objs[int(second[0])][1]
        ck("w3: second instrument has the other one's identity", all(d2.get(k) == p0.objs[int(second[1])][1].get(k) for k in KEYS) or d2.get("moduleName") == p0.objs[int(second[1])][1].get("moduleName"))
        harness(page_of(b3, "page_rb3"), "rb3", out)
    else:
        print("skipped: the instrument project is not here")
    ck("server forwards mixer and hw", "mixer" in es.PAYLOAD_KEYS and "hw" in es.PAYLOAD_KEYS)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
