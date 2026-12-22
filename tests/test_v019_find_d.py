r"""v0.19 build D: Find & replace TE-99 (What under Type), TE-100 (Any), TE-101 (all widget kinds + clips, clip swap loop <-> one-shot),
TE-102 (Plugin lists instruments, MIDI plugins and effects). Run: py -3 -I -X utf8 test_v019_find_d.py [project with one-shot clips and instruments]
Page side: v019_find_d_harness.js (node, real page, stub DOM). Writer side: the clip swap saved through the real writer on temp copies, read back,
and the saved file opened again in the page. The second project (default TEMPLATES\Base\Editor_Base.lpproj, or the argument, or env TE_BASE_PROJECT)
holds one-shot clips, instruments and a MIDI plugin; without it that part is skipped. Temp copies only."""
import json
import os
import re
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
BASE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj")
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


tmp = Path(tempfile.mkdtemp(prefix="te_v019fd_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(pagef, mode, out):
    run = subprocess.run([node, str(HERE / "v019_find_d_harness.js"), str(pagef), str(HERE), mode, str(out)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(mode + ": " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck(mode + ": page harness finished and ran a real number of checks", run.returncode == 0 and n >= {"readback": 4, "demo": 30, "base": 14}[mode], (run.stderr or run.stdout)[-800:])


def push(project, pay_page):
    p = lp_core.read_project(project)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in pay_page.items() if k in ("edits", "actions", "retype")})
    return p, lp_push05.push(project, dict(p.token), pay, log=lambda *_: None)


try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    out = tmp / "out"
    out.mkdir()
    proj = tmp / "demo.lpproj"
    shutil.copy2(SOURCE, proj)
    print("page side (node), demo project")
    harness(page_of(proj, "page_demo"), "demo", out)

    print("writer side: the clip swap from the page saved through the real writer, then opened again")
    pay = json.loads((out / "payload_d.json").read_text(encoding="utf-8"))
    X = json.loads((out / "expect_d.json").read_text(encoding="utf-8"))
    ids = [int(s["uid"]) for s in X["swapped"]]
    ck("the page payload holds the three clip swaps", sorted(map(int, pay["retype"])) == sorted(ids) and all(v == {"to": "track", "loop": False} for v in pay["retype"].values()), pay.get("retype"))
    ck("a clip swap alone adds no layout edit", not pay.get("edits"), pay.get("edits"))
    w = tmp / "w.lpproj"
    shutil.copy2(SOURCE, w)
    p0, res = push(w, pay)
    ck("the push is accepted", bool(res.get("ok", True)) and not res.get("nothing"), res)
    q = lp_core.read_project(w)
    ck("the three clips are now one-shots (loop false)", all(q.objs[i][0] == "Track" and q.objs[i][1].get("loop") is False for i in ids), [q.objs[i][1].get("loop") for i in ids])
    same = all(q.raw[i].replace(b'"loop":false', b'"loop":true') == p0.raw[i] for i in ids)
    ck("nothing else in those rows changed (place, size, name, colour group, layers, type)", same)
    ck("no other object changed", all(q.raw[k] == p0.raw[k] for k in p0.raw if k not in ids) and set(q.raw) == set(p0.raw))
    ck("audio stays audio (type 0)", all(q.objs[i][1].get("type") == 0 for i in ids))
    print("page side (node), the saved file opened again")
    harness(page_of(w, "page_back"), "readback", out)
    # swap back to loop in the same file, the other direction
    p1 = lp_core.read_project(w)
    res2 = lp_push05.push(w, dict(p1.token), {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "retype": {str(i): {"to": "track", "loop": True} for i in ids}}, log=lambda *_: None)
    q2 = lp_core.read_project(w)
    ck("swapping them back restores the original bytes exactly", all(q2.raw[i] == p0.raw[i] for i in ids), res2)
    # a refused swap: not a clip / bad value
    w3 = tmp / "w3.lpproj"
    shutil.copy2(SOURCE, w3)
    p3 = lp_core.read_project(w3)
    btn = next(k for k, (t, d) in p3.objs.items() if t == "ButtonWidget")
    rr = lp_push05.push(w3, dict(p3.token), {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "retype": {str(btn): {"to": "track", "loop": False}}}, log=lambda *_: None)
    ck("a button cannot be swapped to a one-shot: refused with a reason, nothing written", rr.get("nothing") and rr.get("skipped"), rr)
    import lp_core as _c
    try:
        _c.retype_clip(b'{"loop":true}', "Track", "yes")
        ck("a clip swap with no loop / one-shot value is refused", False)
    except _c.PushError:
        ck("a clip swap with no loop / one-shot value is refused", True)

    if BASE.exists():
        print("project with one-shot clips, instruments and a MIDI plugin")
        b = tmp / "base.lpproj"
        shutil.copy2(BASE, b)
        harness(page_of(b, "page_base"), "base", out)
        info = json.loads((out / "payload_base.json").read_text(encoding="utf-8"))
        pb, resb = push(b, info["pay"])
        qb = lp_core.read_project(b)
        ck("the one-shot clips are loops after the push", all(qb.objs[int(u)][1].get("loop") is True for u in info["oneshot"]), resb)
        ck("their audio / MIDI type is unchanged", all(qb.objs[int(u)][1].get("type") == pb.objs[int(u)][1].get("type") for u in info["oneshot"]))
    else:
        print("skipped: the project with one-shot clips and instruments is not here (" + BASE.name + ")")
    ck("server forwards retype", "retype" in es.PAYLOAD_KEYS)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
