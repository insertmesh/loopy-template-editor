r"""v0.20 build 11: several widgets selected get the one-widget choices (TE-159), Find & replace works on the selection (TE-160), copy one action
(TE-158), Copy color / Paste color (TE-161). Run: py -3 -I -X utf8 test_v020_11_multi_edit.py [project.lpproj]
Page side: v020_11_multi_harness.js (node, real page, stub DOM). Writer side: what it set is saved with the real writer on a temp copy and read back.
Runs on tests\samples\TE_Demo.lpproj and, when given (argument or TE_BASE_PROJECT), on a bigger project. Temp copies only."""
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
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def node_run(node, pagef, out, mode=""):
    r = subprocess.run([node, str(HERE / "v020_11_multi_harness.js"), str(pagef), str(HERE), str(out)] + ([mode] if mode else []),
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    n = 0
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "), line)
            n += 1
        elif line.startswith("SKIP "):
            print("  skipped: " + line[5:])
        elif line.startswith("     "):
            print(line)
    return r, n


def run(node, source, label, tmp):
    print("page side (%s)" % label)
    proj = tmp / (label + "_page.lpproj")
    shutil.copy2(source, proj)
    es.STATE["path"] = proj
    pagef = tmp / (label + ".html")
    pagef.write_bytes(es.render_page())
    out = tmp / (label + "_out")
    out.mkdir()
    r, n = node_run(node, pagef, out)
    ck("[%s] page harness finished and ran its checks" % label, r.returncode == 0 and n >= 30, (r.stderr or r.stdout)[-1500:])
    pf = out / "payload.json"
    ck("[%s] the harness wrote the payload" % label, pf.exists())
    if not pf.exists():
        return
    P = json.loads(pf.read_text(encoding="utf-8"))
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / (label + "_w.lpproj")
    shutil.copy2(source, w)
    p0 = lp_core.read_project(w)
    try:
        res = lp_push05.push(w, dict(p0.token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck("[%s] the save is accepted" % label, res.get("ok") is True and not res.get("nothing"), str(res)[:300])
    es.STATE["path"] = w
    pagew = tmp / (label + "_written.html")
    pagew.write_bytes(es.render_page())
    rb, m = node_run(node, pagew, out, "readback")
    ck("[%s] read-back harness finished" % label, rb.returncode == 0 and m >= 10, (rb.stderr or rb.stdout)[-800:])


tmp = Path(tempfile.mkdtemp(prefix="te_v020_11_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    node = shutil.which("node")
    ck("node is installed", bool(node))
    for js in ("card_shared_page.js", "copy_widgets.js", "action_options_page.js", "find_replace_page.js"):
        ck("node --check " + js, subprocess.run([node, "--check", str(LIB / js)], capture_output=True).returncode == 0)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("the top bar button and Ctrl+H open Find & replace without a list (so it takes the selection)", "frtop" in page and page.count("frOpen(null)") >= 3)
    es.RECENT_FILE = tmp / "recent.json"
    run(node, SOURCE, "demo", tmp)
    if BIG and Path(BIG).exists():
        run(node, Path(BIG), "big", tmp)
    else:
        print("skipped: no larger project given: the same checks on it did not run")
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
