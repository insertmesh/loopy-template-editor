r"""test_v020_8_libswap.py on tests/samples/TE_Demo.lpproj, next to its run on the project given by env.
Run: py -3 -I -X utf8 test_v020_8_libswap_demo.py"""
import os
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEMO = HERE / "samples" / "TE_Demo.lpproj"
if not (os.environ.get("TE_BASE_PROJECT") and Path(os.environ["TE_BASE_PROJECT"]).is_file()):
    print("skipped: no other project is given (TE_BASE_PROJECT): test_v020_8_libswap.py already runs on TE_Demo.lpproj")
    sys.exit(0)
os.environ["TE_LIBSWAP_DEMO"] = "1"
sys.argv = [str(HERE / "test_v020_8_libswap.py"), str(DEMO)]
runpy.run_path(sys.argv[0], run_name="__main__")
