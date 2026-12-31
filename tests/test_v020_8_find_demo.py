r"""The replace part (b) of test_v020_8_find.py on tests/samples/TE_Demo.lpproj, next to its run on the project given by env.
Run: py -3 -I -X utf8 test_v020_8_find_demo.py"""
import os
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEMO = HERE / "samples" / "TE_Demo.lpproj"
if not any(os.environ.get(k) and Path(os.environ[k]).exists() for k in ("TE_FIND_PROJECT", "TE_BASE_PROJECT")):
    print("skipped: no other project is given (TE_FIND_PROJECT / TE_BASE_PROJECT): test_v020_8_find.py already runs on TE_Demo.lpproj")
    sys.exit(0)
os.environ["TE_FIND_REPLACE_ONLY"] = "1"
sys.argv = [str(HERE / "test_v020_8_find.py"), str(DEMO)]
runpy.run_path(sys.argv[0], run_name="__main__")
