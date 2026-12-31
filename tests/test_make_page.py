r"""make_page.py while others read the page (many tests and a starting server run it at the same time):
it writes nothing when nothing changed, and every read in between sees the whole page.
Run:  py -3 -I -X utf8 test_make_page.py
"""
import subprocess
import sys
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
GEN = HERE.parent / "editor" / "lib" / "make_page.py"
PAGE = HERE.parent / "editor" / "page" / "editor_core.template.html"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def gen():
    return subprocess.run([sys.executable, "-I", "-B", str(GEN)], capture_output=True, text=True, encoding="utf-8")


r = gen()
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), r.stderr[-300:])
full, stamp = PAGE.read_bytes(), PAGE.stat().st_mtime_ns
stop, seen = threading.Event(), {"reads": 0, "other": 0}


def reader():
    while not stop.is_set():
        seen["reads"] += 1
        seen["other"] += PAGE.read_bytes() != full


t = threading.Thread(target=reader)
t.start()
try:
    codes = [gen().returncode for _ in range(3)]
finally:
    stop.set()
    t.join()
ck("three more runs succeed", codes == [0, 0, 0], str(codes))
ck("every read while they ran saw the whole page", seen["reads"] > 0 and seen["other"] == 0, str(seen))
ck("an unchanged page is not written again", PAGE.stat().st_mtime_ns == stamp)
# TE-157: the Info widget is called "Info" everywhere a person sees it
OLD = ("Tutorial (i)", "Tutorial / info")
page = full.decode("utf-8")
ck("the page never says the old names of the Info widget", not any(o in page for o in OLD), [o for o in OLD if o in page])
lib = [f.name for f in GEN.parent.iterdir() if f.suffix in (".py", ".js", ".html") and any(o in f.read_text(encoding="utf-8") for o in OLD)]
ck("no file of editor/lib holds them", not lib, lib)
ck("the kind is named Info (side panels and Find & replace)", 'tutorial:"Info"' in page and '["tutorial", "Info"]' in page and '{n:"Info",kind:"tutorial"' in page)
ck("the palette button and its tooltip say Info", 't:"Info", n:"Info \u2014 shows its text when tapped"' in page)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
