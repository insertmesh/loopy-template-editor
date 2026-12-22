r"""v0.19 build B: Find & replace types Action, Gesture, Widget, Names, Plugin (TE-85). Run: py -3 -I -X utf8 test_v019_find_b.py
Page side: v019_find_b_harness.js (node, real page, stub DOM). Writer side: the widget-kind swap saved through the real writer
on a temp copy of tests\samples\TE_Demo.lpproj and read back. Temp copies only."""
import json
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


tmp = Path(tempfile.mkdtemp(prefix="te_v019fb_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    node = shutil.which("node")
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "page_copy.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    pagef = tmp / "page.html"
    pagef.write_bytes(es.render_page())
    print("page side (node)")
    run = subprocess.run([node, str(HERE / "v019_find_b_harness.js"), str(pagef), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck("page: " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
        elif line.startswith("INFO "):
            print("  " + line)
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and n >= 30, (run.stderr or run.stdout)[-800:])

    print("writer side: widget-kind swap through the real writer")
    w = tmp / "w.lpproj"
    shutil.copy2(SOURCE, w)
    p = lp_core.read_project(w)
    O = p.objs
    sl = [k for k, (t, d) in O.items() if t == "SliderWidget"]
    ck("the sample has two sliders (a fader and a dial)", len(sl) >= 2)
    fader = next((k for k in sl if O[k][1].get("type") == 1), sl[0])
    dial = next((k for k in sl if O[k][1].get("type") == 0 and k != fader), sl[-1])
    fr0, ti0 = O[fader][1].get("frame"), O[dial][1].get("title")
    scene = next(k for k, (t, d) in O.items() if t == "Scene" and any(x == fader for x in lp_core.refs(d.get("widgets"))))
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [],
           "retype": {str(fader): {"to": "rotaryencoder"}, str(dial): {"to": "slider", "style": "fader"}}}
    res = lp_push05.push(w, dict(p.token), pay, log=lambda *_: None)
    ck("the push is accepted", bool(res.get("ok", True)), res)
    q = lp_core.read_project(w)
    P = q.objs
    ck("fader is now a RotaryEncoderWidget with only colour and frame", P[fader][0] == "RotaryEncoderWidget" and set(P[fader][1]) == {"color", "frame"} and P[fader][1]["frame"] == fr0, P[fader])
    ck("dial is now a fader (type 1), frame and title kept", P[dial][0] == "SliderWidget" and P[dial][1].get("type") == 1 and P[dial][1].get("title") == ti0, P[dial])
    sw = P[scene][1]["widgets"]
    ck("the page's widget list points at the new type", any(isinstance(x, dict) and x.get("_value") == fader and x.get("_type") == "RotaryEncoderWidget" for x in (sw if isinstance(sw, list) else [])), sw)
    ck("no dangling reference after the swap", not [1 for oid, (t, d) in P.items() for k, v in d.items() for x in lp_push05._refs_of(v) if x not in P])
    w2 = tmp / "w2.lpproj"
    shutil.copy2(SOURCE, w2)
    p2 = lp_core.read_project(w2)
    btn = next(k for k, (t, d) in p2.objs.items() if t == "ButtonWidget")
    pay2 = dict(pay, retype={str(btn): {"to": "rotaryencoder"}})
    rr = lp_push05.push(w2, dict(p2.token), pay2, log=lambda *_: None)
    sk = rr.get("skipped") or []
    ck("a Button swap is refused, written nowhere, with a reason in the skipped list", rr.get("nothing") and any("cannot be swapped" in x.get("why", "") for x in sk), rr)
    ck("server forwards retype", "retype" in es.PAYLOAD_KEYS)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
