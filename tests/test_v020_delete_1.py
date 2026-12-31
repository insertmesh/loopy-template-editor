r"""v0.20 TE-123 deleting, part 1 of 2 (see v020_delete_common.py).
Run: py -3 -I -X utf8 test_v020_delete_1.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import v020_delete_common  # noqa: E402

v020_delete_common.run(1)
