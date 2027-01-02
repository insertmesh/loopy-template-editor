r"""v0.22 build 2, group g04: mixer menu and buttons (SW-02 Show / Hide message, SW-06 "Replace with…", SW-07 strip buttons, SW-08 mute / solo in the
menu of several strips). Run: py -3 -I -X utf8 test_v022_2_g04_mixer.py [project.lpproj]
Page side only (v022_2_g04_harness.js: node, real page, stub DOM) on tests\samples\TE_Demo.lpproj and, when given, on a bigger project. Temp copies only."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
tmp = Path(tempfile.mkdtemp(prefix="te_v022_2_g04_"))
bad, total = [], 0
for label, source in [("demo", SOURCE)] + ([("big", Path(BIG))] if BIG else []):
    proj = tmp / (label + ".lpproj")
    shutil.copy2(source, proj)
    es.STATE["path"] = proj
    pagef = tmp / (label + ".html")
    pagef.write_bytes(es.render_page())
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g04_harness.js"), str(pagef), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=560)
    print("[%s]" % label)
    for line in r.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            total += 1
            if line.startswith("FAIL "):
                bad.append(label + ": " + line[5:])
        if line.startswith("SKIP "):
            line = "skipped: " + line[5:]
        print("  " + line)
    if r.returncode:
        bad.append(label + ": harness stopped")
        print(r.stderr[-1500:])
shutil.rmtree(tmp, ignore_errors=True)
print("%d of %d checks passed" % (total - len([b for b in bad if "harness" not in b]), total))
sys.exit(1 if bad or not total else 0)
