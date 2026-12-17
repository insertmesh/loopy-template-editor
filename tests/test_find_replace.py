r"""Find & replace test: target kinds, Show filters, effect colour squares (and the mixer strip order payload).
Run: py -3 -I -X utf8 test_find_replace.py      Needs node. Reads the generated page only; writes no project file."""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ED = HERE.parent / "editor"
gen = subprocess.run([sys.executable, "-I", str(ED / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
if gen.returncode != 0:
    print("make_page.py failed: " + (gen.stderr or gen.stdout)[-300:])
    sys.exit(1)
r = subprocess.run(["node", str(HERE / "find_replace_harness.js"), str(ED / "page" / "editor_core.template.html")], capture_output=True, text=True, encoding="utf-8")
print(r.stdout + r.stderr)
sys.exit(r.returncode)
