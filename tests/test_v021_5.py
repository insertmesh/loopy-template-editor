r"""v0.21: "＋ gesture…" with several widgets selected. Page side: v021_5_harness.js (node, real page, stub DOM); here the payload is saved with the
real writer on a temp copy and the file is read back. Runs on tests\samples\TE_Demo.lpproj and, when given (TE_BASE_PROJECT), on a bigger project.
Run: py -3 -I -X utf8 test_v021_5.py [project.lpproj]"""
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
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def node_run(pagef, out, mode=""):
    r = subprocess.run([shutil.which("node"), str(HERE / "v021_5_harness.js"), str(pagef), str(HERE), str(out)] + ([mode] if mode else []),
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    n = 0
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "))
            n += 1
        elif line.startswith("SKIP "):
            print("  skipped: " + line[5:])
        elif line.startswith("     "):
            print(line)
    if r.returncode:
        ck("the page harness ran to its end", False, r.stderr[-1500:])
    return r, n


def render(project, target):
    es.STATE["path"] = project
    target.write_bytes(es.render_page())
    return target


def run(source, label, tmp):
    print("page side (%s)" % label)
    proj = tmp / (label + "_page.lpproj")
    shutil.copy2(source, proj)
    out = tmp / (label + "_out")
    out.mkdir()
    r, n = node_run(render(proj, tmp / (label + ".html")), out)
    ck("[%s] page harness finished and ran its checks" % label, r.returncode == 0 and n >= 20 and (out / "add.json").exists(), (r.stderr or r.stdout)[-1500:])
    if not (out / "add.json").exists():
        return
    print("writer side (%s)" % label)
    E = json.loads((out / "add.json").read_text(encoding="utf-8"))
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / (label + "_w.lpproj")
    shutil.copy2(source, w)
    try:
        res = lp_push05.push(w, dict(lp_core.read_project(w).token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck("[%s] saved in one save, nothing left out" % label, res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
    (out / "readback.in").write_text(json.dumps(E["want"]), encoding="utf-8")
    r, n = node_run(render(w, tmp / (label + "_reopen.html")), out, "readback")
    ck("[%s] the saved file opens and was checked" % label, r.returncode == 0 and n == 1, (r.stderr or r.stdout)[-600:])


tmp = Path(tempfile.mkdtemp(prefix="te_v021_5_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    es.RECENT_FILE = tmp / "recent.json"
    run(SOURCE, "demo", tmp)
    if BIG and Path(BIG).exists():
        run(Path(BIG), "big", tmp)
    else:
        print("skipped: no larger project given: the same checks on it did not run")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
