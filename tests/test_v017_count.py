r"""2026-12-20 v0.17 change count test. Run: py -3 -I -X utf8 test_v017_count.py
A controller control whose MIDI value / channel changes is ONE change (counter and Changes list); the mappings that moved with it
are folded under it. Storage, Apply, Save payload and the history change log stay as they were.
Works on a temp copy of tests\samples\TE_Demo.lpproj (page rendering) and synthetic controller data. No file of the project is changed."""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


node = shutil.which("node")
tmp = Path(tempfile.mkdtemp(prefix="te_v017_count_"))
try:
    r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    if not SOURCE.exists() or not node:
        print("skipped: sample or node missing")
    else:
        for js in ("ctrl_v2.js", "ctrl_view.js", "ctrl_numbers_page.js", "draft_flow_page.js"):
            r = subprocess.run([node, "--check", str(LIB / js)], capture_output=True, text=True)
            ck("node --check " + js, r.returncode == 0, r.stderr[-200:])
        import editor_server
        proj = tmp / "Demo.lpproj"
        shutil.copy2(SOURCE, proj)
        editor_server.STATE["path"] = proj
        pagef = tmp / "page.html"
        pagef.write_bytes(editor_server.render_page())
        run = subprocess.run([node, str(HERE / "v017_count_harness.js"), str(pagef)], capture_output=True, text=True, encoding="utf-8")
        n_pass = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("page: " + line[5:], line.startswith("PASS "), line if line.startswith("FAIL ") else "")
                n_pass += line.startswith("PASS ")
        ck("node harness finished (exit code 0, no crash)", run.returncode == 0 and "harness crashed" not in run.stdout, (run.stderr or run.stdout)[-600:])
        ck("the harness ran a real number of checks", n_pass >= 18, str(n_pass))
finally:
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
