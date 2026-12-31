r"""v0.19 build F: Find & replace, the types "Controller bindings" (TE-85) and "MIDI" (TE-103).
Run: py -3 -I -X utf8 test_v019_find_f.py [project with instruments]. Page side: v019_find_f_harness.js (node, real page, stub DOM).
Writer side: a channel change on three controller bindings is staged in the page, saved through the real writer on a temp copy, read back
(new triggers, actions kept, nothing else changed), a clash is refused, and the saved file is opened again in the page.
The second project (default TEMPLATES\Base\Editor_Base.lpproj, or the argument, or env TE_BASE_PROJECT) has no bindings and no Send MIDI: it checks the empty states.
Temp copies only."""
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
LEFT_OUT = False
if BASE:                                                    # the empty states need a project without controller bindings
    import zipfile
    if any(n.endswith(".controllerprofile") and n.startswith("Control Profiles/") for n in zipfile.ZipFile(BASE).namelist()):
        print("skipped: the empty states need a project without bindings, %s has some" % BASE.name)
        BASE, LEFT_OUT = None, True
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


tmp = Path(tempfile.mkdtemp(prefix="te_v019ff_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")
MIN = {"demo": 45, "base": 4, "w1": 2, "rb1": 4}


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(pagef, mode, out):
    run = subprocess.run([node, str(HERE / "v019_find_f_harness.js"), str(pagef), str(HERE), mode, str(out)], capture_output=True, text=True, encoding="utf-8", timeout=280)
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

    print("writer side: three controller bindings moved to another channel")
    w = tmp / "w1.lpproj"
    shutil.copy2(SOURCE, w)
    harness(page_of(w, "page_w1"), "w1", out)
    pay = json.loads((out / "payload_w1.json").read_text(encoding="utf-8"))
    X = json.loads((out / "expect_w1.json").read_text(encoding="utf-8"))
    p0, res = push(w, pay)
    ck("w1: the push is accepted", bool(res.get("ok", True)) and not res.get("nothing"), res)
    q = lp_core.read_project(w)
    h0, h1 = lp_core.build_hw(p0), lp_core.build_hw(q)
    key = lambda b: (b["prof"], b["dev"], b["i"])
    m0, m1 = {key(b): b for b in h0}, {key(b): b for b in h1}
    ck("w1: same number of bindings and the same actions per binding", len(h0) == len(h1) and all([a["id"] for a in m0[k]["acts"]] == [a["id"] for a in m1[k]["acts"]] and [a["subj"] for a in m0[k]["acts"]] == [a["subj"] for a in m1[k]["acts"]] for k in m0))
    ck("w1: the three bindings have the new trigger", all(m1[(e["prof"], e["dev"], e["i"])]["trig"] == e["ntrig"] for e in X["ex"]), X["ex"])
    others = [k for k in m0 if k not in {(e["prof"], e["dev"], e["i"]) for e in X["ex"]}]
    ck("w1: every other binding is unchanged", all(m0[k]["trig"] == m1[k]["trig"] for k in others))
    print("page side (node), the saved file opened again")
    harness(page_of(w, "page_rb1"), "rb1", out)

    print("writer side: two bindings on one message are refused")
    c = tmp / "clash.lpproj"
    shutil.copy2(SOURCE, c)
    h = lp_core.build_hw(lp_core.read_project(c))
    a, b = [x for x in h if x["prof"] == h[0]["prof"] and x["dev"] == h[0]["dev"]][:2]
    bad = {"hw": [{"retrig": True, "prof": a["prof"], "dev": a["dev"], "i": a["i"], "trig": b["trig"]}]}
    before = c.read_bytes()
    try:
        _, res = push(c, bad)
        refused = bool(res.get("nothing")) and any("already used" in str(x.get("why", "")) for x in res.get("skipped", []))
    except Exception:  # PushError
        refused = True
    ck("clash: a binding moved onto another binding's message is refused and the file is not touched", refused and c.read_bytes() == before)
    bad2 = {"hw": [{"retrig": True, "prof": a["prof"], "dev": a["dev"], "i": a["i"], "trig": "zz"}]}
    try:
        _, res = push(c, bad2)
        refused = bool(res.get("nothing"))
    except Exception:
        refused = True
    ck("clash: a trigger that is not a MIDI message is refused", refused and c.read_bytes() == before)

    if BASE:
        print("page side (node), the project with instruments (no bindings, no Send MIDI)")
        b = tmp / "base.lpproj"
        shutil.copy2(BASE, b)
        harness(page_of(b, "page_base"), "base", out)
    elif not LEFT_OUT:
        ck("the instrument project is here (Editor_Base)", False, "not found: the empty-state part cannot run")
    ck("server forwards hw", "hw" in es.PAYLOAD_KEYS)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
