r"""Find & replace, Type Target: every copy of a plugin can be picked, a plugin with one copy can be targeted without adding it, a deleted target's
send has to be picked, controller profile and Color part as on the action card; and "Replace with…" on a deleted strip empties the send of a
controller mapping with two targets in the saved file (v022_5_find_replace_harness.js).
Run: py -3 -I -X utf8 test_v022_5_find_replace.py [project]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import plistlib
import shutil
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
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_5_find_replace_harness.js"), str(page), str(HERE), mode, str(tmp / "io.json")],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    for line in r.stdout.splitlines():
        print(line)
        if line.startswith(("PASS ", "FAIL ")):
            total += 1
            fails += line.startswith("FAIL ")
    ck("the page harness (%s) ran to its end" % mode, not r.returncode or "FAIL " in r.stdout, r.stderr[-1500:])


def two_targets(w, X):
    """The picked controller mapping (one action) becomes: adjust that send of two audio sources."""
    pick, key = X["pick"], X["key"]
    part = "Control Profiles/%s.lpcontrolprofile/" % key["prof"]
    out = w.with_name("changed" + w.suffix)
    with zipfile.ZipFile(w) as z, zipfile.ZipFile(out, "w") as o:
        for i in z.infolist():
            data = z.read(i)
            if part in i.filename and i.filename.endswith(".controllerprofile"):
                p = plistlib.loads(data)
                bs = p.get("Bindings", [])
                if key["i"] < len(bs) and bs[key["i"]].get("Trigger") == key["trig"] and i.filename.endswith(key["dev"] + ".controllerprofile"):
                    old = bs[key["i"]]["Actions"][0]
                    params = dict({k: v for k, v in X["act"]["p"].items() if v is not None}, Parameter="Send %d" % pick["n"])
                    bs[key["i"]]["Actions"] = [{"Identifier": X["act"]["id"], "Parameters": params, "Subject": "#%s,#%s" % (pick["a"], pick["b"]),
                                                "Timing": old.get("Timing", "Sequential")}]
                    data = plistlib.dumps(p, fmt=plistlib.FMT_XML)
            o.writestr(i, data)
    os.replace(out, w)


with tempfile.TemporaryDirectory(prefix="te_v022_5f_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / ("Find" + SOURCE.suffix)
        shutil.copy2(SOURCE, w)
        run("pick", w, tmp)
        X = json.loads((tmp / "io.json").read_text(encoding="utf-8"))
        if X["pick"] and X["key"]:
            two_targets(w, X)
        before = lp_core.read_project(w)
        run("edit", w, tmp)
        E = json.loads((tmp / "io.json").read_text(encoding="utf-8"))
        if "payload" in E:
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
