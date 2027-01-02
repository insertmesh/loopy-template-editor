r"""v0.22: cleaned-up texts. The page is assembled and checked: the removed texts are gone and the renamed labels exist.
Run: py -3 -I -X utf8 test_v022_1.py"""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def visible(page):
    """The page without comments and without the brand's hidden version line."""
    page = re.sub(r"/\*.*?\*/", "", page, flags=re.S)
    page = re.sub(r"<!--.*?-->", "", page, flags=re.S)
    page = re.sub(r"(?m)(^|\s)//[^\n\"'`]*$", "", page)
    page = re.sub(r"(?m); // .*$", ";", page)
    return re.sub(r'(<div class="brand">[^<]*)<small>[^<]*</small>', r"\1", page)


GONE = [r"× in your file", r"of them used in your file", r"most common in your file", r"in this mockup", r"Template Editor mockup", r"\[U\]", r"\[U:",
        r"NOT KNOWN YET", r"Not known yet", r"refs index", r"At Save", r"At Push", r"this Push", r"next version\.", r"Inventory notes",
        r"recolou?r several widgets", r"editor extra", r"real build reuses", r"parked\): to replace", r"IDEA_BOARD", r"Resources\.plist",
        r"Lp8x5_v0", r"Copy APC", r"Hardware \(APC", r"MIDI bindings", r"Remove this binding", r"Controller bindings", r"Tick all", r"Apply all drafts",
        r"Apply drafts", r"currently (hidden|shown)", r"Turn off \(disable\)", r"only this strip", r"Make independent here", r"Copy this page",
        r"＋ Colou?r", r"New colour…", r"🚌 Bus", r"Send removed", r"Delete all actions", r"One Ctrl\+Z undoes", r"One undo step\.",
        r"Click a strip name = select it here", r"Same action = same gesture", r"Resize as a group", r"Hover shows the partner",
        r"first build", r"The library belongs to the editor", r"Find & replace\.\.\.", r"Delete colour…", r"Scene\.title", r"\+ p\.sid"]
THERE = ["Apply to draft", "Remove all actions on these ", "Controller mappings", "Copy controller mappings", "Duplicate this page",
         "Make independent copy", "▲ Move up", "▼ Move down", 'data-op="flip">Move to ', "◀ Move left", "Move right ▶", "Delete color…", "＋ New color…",
         "＋ New bus", "Select all", "Select none", "Find & replace…", "Send deleted", "Used in this file", "Ctrl+Z = undo", "teTypeLow(o.t)",
         "Widget color (", "Parameter name or number, e.g. mix", "Select widgets to see and edit their actions."]

r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(EDITOR / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
page = visible((EDITOR / "page" / "editor_core.template.html").read_text(encoding="utf-8"))
for pat in GONE:
    m = re.search(pat, page)
    ck("gone: %s" % pat, not m, page[max(0, m.start() - 80):m.end() + 80] if m else "")
for text in THERE:
    ck("there: %s" % text, text in page)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
