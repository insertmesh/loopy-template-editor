r"""v0.22: every action option with known stored values is offered by its Loopy name and stores that value (v022_3_options.json,
checked by v022_3_options_harness.js on the real page).
Run: py -3 -I -X utf8 test_v022_3_options.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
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

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project")
    sys.exit(0)
fails = total = 0
real_recent = es.RECENT_FILE
with tempfile.TemporaryDirectory(prefix="te_v022_3o_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        proj = tmp / "Test.lpproj"
        shutil.copy2(SOURCE, proj)
        es.STATE["path"] = proj
        page = tmp / "page.html"
        page.write_bytes(es.render_page())
        r = subprocess.run([shutil.which("node"), str(HERE / "v022_3_options_harness.js"), str(page), str(HERE)], capture_output=True, text=True,
                           encoding="utf-8", timeout=300)
    finally:
        es.RECENT_FILE = real_recent
for line in r.stdout.splitlines():
    print(line)
    if line.startswith(("PASS ", "FAIL ")):
        total += 1
        fails += line.startswith("FAIL ")
if r.returncode or not total:
    print("FAIL the page harness ran to its end", r.stderr[-1500:])
    fails += 1
print("\n%d checks, %d failed" % (total, fails))
sys.exit(1 if fails else 0)
