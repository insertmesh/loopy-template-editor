"""v0.22.007: settings and sends of strips made in the same draft (new color, new bus, instrument from "Add to the mixer").
Page side: v022_7_mixer_harness.js (node, real page); each payload is saved with the real writer on a temp copy and read back.
Run: py -3 -I -X utf8 test_v022_7_mixer.py   (TE_Demo.lpproj when there, and TE_BASE_PROJECT)"""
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
BIG = os.environ.get("TE_BASE_PROJECT", "")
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


def harness(page, out):
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_7_mixer_harness.js"), str(page), str(HERE), str(out)],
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


def one(source, tmp, f, label):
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
    b = lp_core.read_project(w).objs
    was = set(map(str, structure_check.run(source).get("problems", [])))
    new = [x for x in map(str, structure_check.run(w).get("problems", [])) if x not in was]
    ck(tag + "the structure check passes", not new, new[:4])
    name = lambda d: d.get("name") or d.get("title") or d.get("moduleName")
    for s in want["strips"]:
        found = [d for t, d in b.values() if t in ("Group", "AudioBus", "PluginAudioSource") and name(d) == s["title"]]
        ck(tag + "%s is in the file once" % s["title"], len(found) == 1, len(found))
        if len(found) != 1:
            continue
        d = found[0]
        for key, dflt in (("gain", 1), ("balance", 0), ("muted", False), ("solo", False), ("volume", 1), ("monitor", False)):
            if s[key] is not None:
                got = d.get(key, dflt)
                ck(tag + "%s: %s reads back" % (s["title"], key), abs(got - s[key]) < 1e-6, (got, s[key]))
        sends = []
        for i in refs(d, "sends"):
            x = b[i][1]
            sends.append({"bus": name(b[x["bus"]["_value"]][1]), "amount": x.get("amount", 0), "pos": x.get("position")})
        ck(tag + "%s: sends read back" % s["title"], sends == s["sends"], (sends, s["sends"]))
        have = refs(d, "preFaderEffects") + refs(d, "postFaderEffects")
        ck(tag + "%s: effects read back" % s["title"], len(have) == s["fx"], (have, s["fx"]))


with tempfile.TemporaryDirectory(prefix="te_v022_7_") as t:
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
                one(source, tmp, f, label)
    finally:
        es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
