r"""Find & replace: Action options and values, Controller bindings "New target", one Send MIDI target list.
Run: py -3 -I -X utf8 test_v020_3_find.py. Page side: v020_3_find_harness.js (node, real page, stub DOM) on the demo project.
Writer side: the fader bindings get another Color, saved through the real writer on a temp copy, read back, opened again. Temp copies only."""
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
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_v020_3_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


def harness(pagef, mode, least):
    run = subprocess.run([node, str(HERE / "v020_3_find_harness.js"), str(pagef), str(HERE), mode, str(tmp)], capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(mode + ": " + line[5:], line.startswith("PASS "), line)
            n += 1
    ck(mode + ": page harness finished", run.returncode == 0 and n >= least, (run.stderr or run.stdout)[-800:])


try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    demo = tmp / "demo.lpproj"
    shutil.copy2(SOURCE, demo)
    harness(page_of(demo, "page"), "page", 25)
    w = tmp / "w.lpproj"
    shutil.copy2(SOURCE, w)
    harness(page_of(w, "page_w"), "w", 2)
    pay0 = json.loads((tmp / "payload.json").read_text(encoding="utf-8"))
    changed = {tuple(x) for x in json.loads((tmp / "expect.json").read_text(encoding="utf-8"))}
    p = lp_core.read_project(w)
    h0 = lp_core.build_hw(p)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in pay0.items() if k in es.PAYLOAD_KEYS and v is not None})
    res = lp_push05.push(w, dict(p.token), pay, log=lambda *_: None)
    ck("the save is accepted", bool(res.get("ok", True)) and not res.get("nothing") and not res.get("skipped"), res)

    def flat(h):
        return {(b["prof"], b["dev"], b["i"], a["j"]): (b["trig"], a["id"], a["subj"], json.dumps(a.get("params"), sort_keys=True)) for b in h for a in b["acts"]}

    f0, f1 = flat(h0), flat(lp_core.build_hw(lp_core.read_project(w)))
    ck("same bindings and actions after the save", set(f0) == set(f1))
    ck("the picked bindings drive the new Color, everything else in them unchanged", all(f1[k] == (f0[k][0], f0[k][1], "Group #2", f0[k][3]) for k in changed), changed)
    ck("every other binding is unchanged", all(f0[k] == f1[k] for k in f0 if k not in changed))
    harness(page_of(w, "page_rb"), "rb", 2)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
