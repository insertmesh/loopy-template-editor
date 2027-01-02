r"""v0.22 (TE-195): the target of an action and a plugin's parameter are picked from one searchable list each. For every target kind, what is
picked is saved and read back exactly; parameters above position 40; titles, copies, shared plugins and the parameter order; switching the
target keeps the parameter only where the new plugin has it (checked by v022_3_targets_harness.js on the real page).
Run: py -3 -I -X utf8 test_v022_3_targets.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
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
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_3_targets_harness.js"), str(page), str(HERE), mode, str(tmp / "io.json")],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    for line in r.stdout.splitlines():
        print(line)
        if line.startswith(("PASS ", "FAIL ")):
            total += 1
            fails += line.startswith("FAIL ")
    ck("the page harness (%s) ran to its end" % mode, not r.returncode or "FAIL " in r.stdout, r.stderr[-1500:])


with tempfile.TemporaryDirectory(prefix="te_v022_3t_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / "Targets.lpproj"
        shutil.copy2(SOURCE, w)
        before = lp_core.read_project(w)
        run("pick", w, tmp)
        E = json.loads((tmp / "io.json").read_text(encoding="utf-8"))
        P = E["payload"]
        for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
            P.pop(k, None)
        try:
            res = lp_push05.push(w, dict(before.token), P, log=lambda *_: None)
        except lp_core.PushError as ex:
            res = {"ok": False, "error": str(ex)}
        ck("saved, nothing left out", res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
        run("readback", w, tmp)
    finally:
        es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, fails))
sys.exit(1 if fails else 0)
