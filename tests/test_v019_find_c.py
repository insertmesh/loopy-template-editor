r"""v0.19 build C: side panel with several widgets across pages (TE-85). Run: py -3 -I -X utf8 test_v019_find_c.py
Page side: v019_find_c_harness.js (node, real page, stub DOM): change the kind of a shared action, move one gesture's actions to another gesture,
one value for all on the Widget tab; mixed (N), drafts, one Undo step per action, names only.
Writer side: the same edits (kind change + gesture move + a multi-widget field) pushed through the real writer on a temp copy of
tests\samples\TE_Demo.lpproj, then the page of the written file is loaded again and must show them. Temp copies only."""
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


def node_run(node, pagef, out, mode=""):
    return subprocess.run([node, str(HERE / "v019_find_c_harness.js"), str(pagef), str(HERE), str(out)] + ([mode] if mode else []),
                          capture_output=True, text=True, encoding="utf-8", timeout=280)


tmp = Path(tempfile.mkdtemp(prefix="te_v019fc_"))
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
    out = tmp / "out"
    out.mkdir()
    print("page side (node)")
    run = node_run(node, pagef, out)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck("page: " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and n >= 45, (run.stderr or run.stdout)[-800:])

    print("writer side: kind change + gesture move + a multi-widget field through the real writer")
    pf = out / "payload_c.json"
    ck("the harness wrote the payload", pf.exists())
    if pf.exists():
        P = json.loads(pf.read_text(encoding="utf-8"))
        for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
            P.pop(k, None)
        w = tmp / "w.lpproj"
        shutil.copy2(SOURCE, w)
        p0 = lp_core.read_project(w)
        try:
            res = lp_push05.push(w, dict(p0.token), P, log=lambda *_: None)
        except lp_core.PushError as ex:
            res = {"ok": False, "error": str(ex)}
        ck("the push is accepted", res.get("ok") is True, str(res)[:300])
        es.STATE["path"] = w
        pagew = tmp / "page_written.html"
        pagew.write_bytes(es.render_page())
        rb = node_run(node, pagew, out, "readback")
        m = 0
        for line in rb.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("written file: " + line[5:], line.startswith("PASS "), line)
                m += line.startswith("PASS ")
        ck("read-back harness finished", rb.returncode == 0 and m >= 5, (rb.stderr or rb.stdout)[-800:])
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
