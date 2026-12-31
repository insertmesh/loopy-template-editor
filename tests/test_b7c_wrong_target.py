r"""Build 7 (C) was the 'wrong target' flag. TE-118 removed it and the 'label error' flag: the layout data carries no such flag any more.
Run: py -3 -I -X utf8 test_b7c_wrong_target.py
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: sample project not in repo")
    sys.exit(0)
items = [it for pg in lp_core.build_layout(lp_core.read_project(SOURCE))["pages"] for it in pg["items"]]
bad = sorted({f for it in items for f in it.get("flags") or [] if f in ("target", "label", "dup")})
print("  %-100s %s" % ("no widget carries a removed flag (%d widgets)" % len(items), "FAIL " + str(bad) if bad or not items else "PASS"))
print("\n1 checks, %d failed" % bool(bad or not items))
sys.exit(1 if bad or not items else 0)
