r"""Widget tab and colors: no note about a custom color, right-click menus copy only the ID (not name / full info), several clips are headed
"Clip name", and the Widget tab has "Copy color" / "Paste color" (v022_2_g10_harness.js, node, real page, stub DOM).
Run: py -3 -I -X utf8 test_v022_2_g10_widget_colors.py [project.lpproj]"""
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

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(EDITOR / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
text = (EDITOR / "page" / "editor_core.template.html").read_text(encoding="utf-8")
for gone in ("custom ⚠", "Custom color set", "Custom color ⚠", "Copy full info", "Copy name + ID", "Track name", "Track / clip\"}"):
    left = text.count(gone)
    if gone == 'Track / clip"}':    # the text the patches anchor on is replaced last
        ck("no kind is shown as 'Track / clip'", left == 0, left)
    else:
        ck("the page has no %r" % gone, left == 0, left)
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project")
else:
    real_recent = es.RECENT_FILE
    with tempfile.TemporaryDirectory(prefix="te_g10_") as tmp:
        tmp = Path(tmp)
        try:
            es.RECENT_FILE = tmp / "recent.json"
            proj = tmp / "Test.lpproj"
            shutil.copy2(SOURCE, proj)
            es.STATE["path"] = proj
            page = tmp / "page.html"
            page.write_bytes(es.render_page())
            r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g10_harness.js"), str(page), str(HERE)], capture_output=True,
                               text=True, encoding="utf-8", timeout=300)
            n = 0
            for line in r.stdout.splitlines():
                if line.startswith(("PASS ", "FAIL ")):
                    ck(line[5:], line.startswith("PASS "))
                    n += 1
                elif line.startswith("     "):
                    print(line)
            ck("the page harness ran to its end", r.returncode == 0 and n >= 8, (n, r.stderr[-1500:]))
        finally:
            es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
