r"""v0.22 build 6: action options (TE-76), fixed targets (TE-206), a pasted send keeps its bus (TE-198), a clip that gets another Color keeps
its sends on their bus (TE-199); saved and read back (v022_6_actions_harness.js).
Run: py -3 -I -X utf8 test_v022_6_actions.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import shutil
import sqlite3
import plistlib
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
sys.path.insert(0, str(EDITOR / "lib"))
sys.path.insert(0, str(EDITOR))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project")
    sys.exit(0)
fails, total = 0, 0
real_recent = es.RECENT_FILE


def ck(label, cond, extra=""):
    global fails, total
    total += 1
    fails += not cond
    print("%s %s %s" % ("PASS" if cond else "FAIL", label, "" if cond else str(extra)[:900]))


def run(mode, w, tmp):
    global fails, total
    es.STATE["path"] = w
    page = tmp / "page.html"
    page.write_bytes(es.render_page())
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_6_actions_harness.js"), str(page), str(HERE), mode, str(tmp / "io.json")],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    for line in r.stdout.splitlines():
        print(line)
        if line.startswith(("PASS ", "FAIL ")):
            total += 1
            fails += line.startswith("FAIL ")
    ck("the page harness (%s) ran to its end" % mode, not r.returncode or "FAIL " in r.stdout, r.stderr[-1500:])


def bindings(p):
    with zipfile.ZipFile(p) as z:
        name = [x for x in z.namelist() if x.endswith("Internal.Internal.controllerprofile") and "Save Points" not in x][0]
        return plistlib.loads(z.read(name))["Bindings"]


def objects(p, tmp):
    with zipfile.ZipFile(p) as z:
        (tmp / "o.sqlite").write_bytes(z.read("Project.sqlite"))
    con = sqlite3.connect(tmp / "o.sqlite")
    out = {str(r[0]) for r in con.execute("select id from objects")}
    con.close()
    return out


def owned(L):
    return {b.get("Trigger"): b.get("Actions") for b in L}


with tempfile.TemporaryDirectory(prefix="te_v022_6a_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / "Target.lpproj"
        shutil.copy2(SOURCE, w)
        before = lp_core.read_project(w)
        old = owned(bindings(w))
        there = objects(w, tmp)
        # (bindings left behind by objects that are no longer in the file are dropped by every save)
        old = {t: a for t, a in old.items() if not str(t).split(":")[0].isdigit() or str(t).split(":")[0] in there}
        run("edit", w, tmp)
        E = json.loads((tmp / "io.json").read_text(encoding="utf-8"))
        P = E["payload"]
        for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
            P.pop(k, None)
        try:
            res = lp_push05.push(w, dict(before.token), P, log=lambda *_: None)
        except lp_core.PushError as ex:
            res = {"ok": False, "error": str(ex)}
        ck("saved, nothing left out", res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
        new = owned(bindings(w))
        touched = set(E["touched"])
        bad = [t for t, a in old.items() if str(t).split(":")[0] not in touched and new.get(t) != a]
        ck("the other actions of the file are saved unchanged", not bad, [(t, old[t], new.get(t)) for t in bad[:2]])
        for oid, label, subj, want in E["file"]:
            hit = [a for t, L in new.items() if str(t) == oid + ":Press" for a in L]
            a = hit[0] if len(hit) == 1 else {}
            p = a.get("Parameters", {})
            ck("in the file: " + label, a.get("Subject", "") == subj and all(k in p and type(p[k]) is type(v) and p[k] == v for k, v in
               ((k, float(v) if k in ("Constant", "Crossfade") else v) for k, v in want.items() if v is not None))
               and not any(k in p for k, v in want.items() if v is None), a)
        run("readback", w, tmp)
    finally:
        es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, fails))
sys.exit(1 if fails else 0)
