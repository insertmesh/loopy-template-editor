r"""v0.17 TE-80 test: top-bar order, Widgets button, Mixer button in the top bar.
Static order is read from the generated page; the page's own code runs in node (stubbed DOM, tests/v017_topbar_harness.js).
Run: py -3 -I -X utf8 test_v017_topbar.py
"""
import re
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
    tmp = Path(tempfile.mkdtemp(prefix="te_v017tb_"))
    try:
        proj = tmp / "Demo.lpproj"
        shutil.copy2(SOURCE, proj)
        editor_server.STATE["path"] = proj
        html = editor_server.render_page().decode("utf-8")
        top = html[html.index('<div id="top">'):html.index('<div id="main">')]
        ids = re.findall(r'<(?:button|select|div)[^>]*\bid="([^"]+)"', top)
        want = ["mode", "btnload", "recent", "where", "undo", "redo", "tewidgets", "temixtop", "frtop", "toolsbtn", "chgbtn", "teapply", "tecancel", "apply", "tesavever", "btnsaveas"]
        got = [i for i in ids if i in want]
        ck("T-order: static top-bar order = Setup/iPad (#mode), Load, Recent, name/profile, undo, redo, Widgets, Mixer, Tools, Changes, Apply, Cancel, Save x3",
           got == want, str(got))
        ck("T-ids: every id in the top bar is unique", len(ids) == len(set(ids)))
        ck("T-labels: existing labels unchanged", all(t in top for t in (">Load…<", ">Recent…<", "✥ Setup", "▭ iPad preview", "Tools ▾", "Apply to draft (0)", "Discard not applied", ">Save project<", ">Save new version<", ">Save as new project<")))
        ck("T-bottom: the bottom Mixer button is gone", 'id="mxbtn"' not in html and 'id="temixtop"' in html)
        # Controllers / Plugins are inserted by their pages between Widgets and Mixer: check the anchors
        lib = HERE.parent / "editor" / "lib"
        ck("T-anchor: Controllers inserts before the top-bar Mixer", "temixtop" in (lib / "ctrl_view.js").read_text(encoding="utf-8"))
        pagef = tmp / "page.html"
        pagef.write_text(html, encoding="utf-8")
        run = subprocess.run([node, str(HERE / "v017_topbar_harness.js"), "topbar", str(pagef)], capture_output=True, text=True, encoding="utf-8")
        n = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck(line[5:105], line.startswith("PASS "), line if line.startswith("FAIL ") else "")
                n += 1
        ck("node harness finished (exit code 0, no crash)", run.returncode == 0 and "harness crashed" not in run.stdout, (run.stderr or run.stdout)[-600:])
        ck("the harness ran a real number of checks", n >= 20, str(n))
        ck("node --check topbar_pages.js", subprocess.run([node, "--check", str(lib / "topbar_pages.js")], capture_output=True).returncode == 0)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
