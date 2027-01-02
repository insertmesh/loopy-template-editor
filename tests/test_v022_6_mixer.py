r"""v0.22.006: effects on strips made in the same draft, effects / sends changed and then removed, parameter problems after "Replace with...".
Page side: v022_6_mixer_harness.js (node, real page); each payload is saved with the real writer on a temp copy and read back.
Run: py -3 -I -X utf8 test_v022_6_mixer.py [project.lpproj]   (TE_Demo.lpproj when there, and the given project / TE_BASE_PROJECT)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
sys.path.insert(0, str(EDITOR / "lib"))
sys.path.insert(0, str(EDITOR))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import structure_check  # noqa: E402

DEMO = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
SOURCES = ([(DEMO, "demo")] if DEMO.exists() else []) + ([(Path(BIG), "big")] if BIG and Path(BIG).exists() else [])
if not SOURCES or not shutil.which("node"):
    print("skipped: no node, or no project")
    sys.exit(0)
total, fails = 0, []


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:700]))
    if not cond:
        fails.append(label)


def harness(page, out, *more):
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_6_mixer_harness.js"), str(page), str(HERE), str(out), *map(str, more)],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "))
        else:
            print(line)
    ck("the page harness ran to its end", r.returncode == 0, r.stderr[-1500:])


def render(project, page):
    es.STATE["path"] = project
    page.write_bytes(es.render_page())


def refs(d, key):
    return [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]


def one(source, tmp, out, f, label):
    E = json.loads(f.read_text(encoding="utf-8"))
    P, want, tag = E["payload"], E["want"], "[%s %s] " % (label, f.stem)
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / ("%s_%s.lpproj" % (label, f.stem))
    shutil.copy2(source, w)
    try:
        res = lp_push05.push(w, dict(lp_core.read_project(w).token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck(tag + "saved, nothing left out", res.get("ok") is True and not res.get("nothing") and not res.get("skipped"), res.get("skipped") or res)
    if res.get("ok") is not True:
        return
    a, b = lp_core.read_project(source).objs, lp_core.read_project(w).objs
    was = set(map(str, structure_check.run(source).get("problems", [])))
    new = [x for x in map(str, structure_check.run(w).get("problems", [])) if x not in was]
    ck(tag + "the structure check passes", not new, new[:4])
    for s in want["strips"]:
        found = [d for t, d in b.values() if d.get("name", d.get("title")) == s["title"]]
        have = refs(found[0], "preFaderEffects") + refs(found[0], "postFaderEffects") if len(found) == 1 else None
        ck(tag + "%s holds its %d effect(s) after reading back" % (s["title"], s["n"]),
           have is not None and len(have) == s["n"] and all(i in b and b[i][0] == "Effect" for i in have), (len(found), have))
    for i in want["gone"]:
        ck(tag + "object %s is gone" % i, int(i) not in b and int(i) in a)
    if want.get("listed"):
        page = tmp / (label + "_reload.html")
        render(w, page)
        harness(page, out, "reload", f)


with tempfile.TemporaryDirectory(prefix="te_v022_6_") as t:
    tmp, real_recent = Path(t), es.RECENT_FILE
    try:
        es.RECENT_FILE = tmp / "recent.json"
        for source, label in SOURCES:
            print("page side (%s)" % label)
            proj, out, page = tmp / (label + "_page.lpproj"), tmp / label, tmp / (label + ".html")
            out.mkdir()
            shutil.copy2(source, proj)
            render(proj, page)
            harness(page, out)
            for f in sorted(out.glob("*.json")):
                one(source, tmp, out, f, label)
    finally:
        es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
