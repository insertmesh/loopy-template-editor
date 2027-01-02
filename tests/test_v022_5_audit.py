r"""Find & replace against the action card: every target and parameter a card of the project offers is reachable there, with the same action
as the result (v022_5_audit_harness.js). Read only: nothing is saved.
Run: py -3 -I -X utf8 test_v022_5_audit.py [project]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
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
real_recent = es.RECENT_FILE
with tempfile.TemporaryDirectory(prefix="te_v022_5a_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / ("Audit" + SOURCE.suffix)
        shutil.copy2(SOURCE, w)
        es.STATE["path"] = w
        page = tmp / "page.html"
        page.write_bytes(es.render_page())
        cmd = [shutil.which("node"), str(HERE / "v022_5_audit_harness.js"), str(page), str(HERE)]
        if os.environ.get("TE_AUDIT_REPORT"):
            cmd.append(os.environ["TE_AUDIT_REPORT"])
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=1500)
    finally:
        es.RECENT_FILE = real_recent
print(r.stdout)
lines = r.stdout.splitlines()
total = sum(x.startswith(("PASS ", "FAIL ")) for x in lines)
fails = sum(x.startswith("FAIL ") for x in lines)
if r.returncode and not fails:
    print("FAIL the page harness ran to its end " + r.stderr[-1500:])
    total, fails = total + 1, 1
print("\n%d checks, %d failed" % (total, fails))
sys.exit(1 if fails else 0)
