"""B7b test: iPad preview plugin boxes show the same copy letter as the Plugins page. Run: py -3 -I -X utf8 test_b7b_preview_letters.py
Uses tests\\samples\\TE_Demo.lpproj only (copied to a temp dir; the source is never changed). No private paths or names."""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor"))
SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo")
    sys.exit(0)
node = shutil.which("node")
if not node:
    print("FAIL node is not installed")
    sys.exit(1)
import editor_server as es  # noqa: E402

tmp = Path(tempfile.mkdtemp())
try:
    r = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ok = r.returncode == 0 and r.stdout.startswith("ok")
    proj = tmp / "Demo.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    (tmp / "page.html").write_bytes(es.render_page())
    run = subprocess.run([node, str(HERE / "b7b_letters_harness.js"), str(tmp / "page.html")], capture_output=True, text=True, encoding="utf-8")
    print(run.stdout)
    print(run.stderr[-400:])
    ok = ok and run.returncode == 0 and "TOTAL fails=0" in run.stdout
finally:
    shutil.rmtree(tmp, ignore_errors=True)
print("PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
