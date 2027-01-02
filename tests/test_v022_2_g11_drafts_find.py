r"""v0.22.002: "Discard not applied" (top row, Changes tab), no "(for Claude)" on screen, and the typed name / parameter fields of
Find & replace start on "contains" (v022_2_g11_harness.js, node, real page, stub DOM).
Run: py -3 -I -X utf8 test_v022_2_g11_drafts_find.py [project.lpproj]   (default: samples\TE_Demo.lpproj)"""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
EDITOR = APP / "editor"
LIB = EDITOR / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(EDITOR))
import editor_server as es  # noqa: E402

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
page_text = (EDITOR / "page" / "editor_core.template.html").read_text(encoding="utf-8")
ck("top row button reads Discard not applied", ">Discard not applied</button>" in page_text and ">Cancel draft<" not in page_text)
ck("comment and list buttons without (for Claude)", ">Copy comments</button>" in page_text and "Copy comments (for Claude)" not in page_text and "Copy list (for Claude)" not in page_text)
ck("one widget's draft button reads Discard draft", ">Discard draft</button>" in page_text)

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_FIND_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project (samples not in repo)")
else:
    real_recent = es.RECENT_FILE
    with tempfile.TemporaryDirectory(prefix="te_v022_2_g11_") as tmp:
        tmp = Path(tmp)
        try:
            es.RECENT_FILE = tmp / "recent.json"
            proj = tmp / "Test.lpproj"
            shutil.copy2(SOURCE, proj)
            es.STATE["path"] = proj
            page = tmp / "page.html"
            page.write_bytes(es.render_page())
            r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g11_harness.js"), str(page), str(HERE)], capture_output=True, text=True,
                               encoding="utf-8", timeout=300)
            n = 0
            for line in r.stdout.splitlines():
                if line.startswith(("PASS ", "FAIL ")):
                    ck(line[5:], line.startswith("PASS "))
                    n += 1
                elif line.startswith("     "):
                    print(line)
            ck("the page harness ran to its end", r.returncode == 0 and n >= 10, (n, r.stderr[-1500:]))
        finally:
            es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
