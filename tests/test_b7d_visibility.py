r"""Build 7 part D test (visibility): the REAL generated page runs in node (stubbed DOM, tests/b7d_harness.js, section "vis").
Run: py -3 -I -X utf8 test_b7d_visibility.py
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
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
r = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
if not node or not SOURCE.exists():
    print("skipped: node or the sample project is missing")
else:
    import editor_server
    tmp = Path(tempfile.mkdtemp(prefix="te_b7d_"))
    try:
        proj = tmp / "Demo.lpproj"
        shutil.copy2(SOURCE, proj)
        editor_server.STATE["path"] = proj
        pagef = tmp / "page.html"
        pagef.write_bytes(editor_server.render_page())
        run = subprocess.run([node, str(HERE / "b7d_harness.js"), "vis", str(pagef)], capture_output=True, text=True, encoding="utf-8")
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck(line[5:105], line.startswith("PASS "), line if line.startswith("FAIL ") else "")
                n += 1
        ck("node harness finished (exit code 0, no crash)", run.returncode == 0 and "harness crashed" not in run.stdout, (run.stderr or run.stdout)[-600:])
        ck("the harness ran a real number of checks", n >= 20, str(n))
        for f in ("page_nav.js", "visibility_page.js", "plugins_tab.js", "ctrl_view.js"):
            ck("node --check " + f, subprocess.run([node, "--check", str(HERE.parent / "editor" / "lib" / f)], capture_output=True).returncode == 0)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
