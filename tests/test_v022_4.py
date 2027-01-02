r"""v0.22: one spelling, "Color" (Loopy Pro's own word). No visible "colour" is left in the assembled page, the served scripts, the action
catalog, the Python message strings and the guide; what code reads by that name is listed below with the reason. Pending changes saved with
the old spelling still load (v022_4_harness.js, node, real page, stub DOM).
Run: py -3 -I -X utf8 test_v022_4.py [project.lpproj]   (default: samples\TE_Demo.lpproj)"""
import ast
import os
import re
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
# a whole word only: names in the code (mxColours, newColours, colour_specs) are no text
WORD = re.compile(r"(?<![A-Za-z0-9_$])(?:re)?colour(?:s|ed|ing)?(?![A-Za-z0-9_$])", re.I)
ALLOW = [  # (exact code, reason)
    ('k:"colour"', "internal key of a destination chip"),
    ('kind=="colour"', "the same key, compared"),
    ('kk=="colour"', "the same key, compared"),
    ('startsWith("colour")', "the same key inside a chip id"),
    ('mxAddMidiDest(id, "colour"', "the same key, passed on"),
    ('"colour", gid)', "the same key, passed on"),
    ('what:"colour"', "internal key of a remap row"),
    ('colours: ()=>', "property name of an object"),
    ('return "colour";', "key of the Show filter (frKind)"),
    ('? "colour" : OTYPE', "key of the Show filter (frKind)"),
    ('"midisrc","colour"]', "key of the Show filter (frKind)"),
    ('["colour","only colors"]', "key of the Show filter (frKind), its label is new"),
    ('ty: "colour"', "internal type of an action target"),
    ('colour: "Color"', "that type as a key, its label is new"),
    ('.colour', "property name"),
    ('{colour: null}', "property name"),
    ('const colour =', "variable name"),
    ('colour(key)', "variable name"),
    ('/colour/g', "reads the old spelling (search, names stored earlier)"),
    ('/Colour/g', "reads the old spelling"),
    ('"Colour "+k', "a new color's number skips names given by an older version"),
]


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def uncommented(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"(?m)(^|\s)//[^\n\"'`]*$", "", text)
    text = re.sub(r"(?m)[ \t]{2,}//[ \t].*$", "", text)     # a comment after code, with an apostrophe in it
    text = re.sub(r"(?m)^[ \t]*//.*$", "", text)             # a whole comment line, with anything in it
    return re.sub(r"(?m)([;{})\],])[ \t]+//[ \t].*$", r"\1", text)


def left(text, allow=True):
    if allow:
        for code, _ in ALLOW:
            text = text.replace(code, "#")
    return [text[max(0, m.start() - 60):m.end() + 40].replace("\n", " ") for m in WORD.finditer(text)]


r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])

print("page and scripts")
for f in [EDITOR / "page" / "editor_core.template.html"] + sorted(LIB.glob("*.js")) + sorted(LIB.glob("*.html")) + sorted(LIB.glob("*.css")):
    hits = left(uncommented(f.read_text(encoding="utf-8")))
    if hits or f.suffix == ".html":
        ck("no visible 'colour' in %s" % f.name, not hits, (len(hits), hits[:4]))
hits = left((LIB / "actions_catalog.json").read_text(encoding="utf-8"), allow=False)
ck("no 'colour' in the action catalog", not hits, hits[:4])

print("Python message strings")
bad = []
for f in sorted(LIB.glob("*.py")) + [EDITOR / "editor_server.py"]:
    if f.name == "make_page.py":
        continue        # its strings are the page's code: checked above, as the assembled page
    tree = ast.parse(f.read_text(encoding="utf-8"))
    docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)}
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs:
            bad += ["%s:%d %r" % (f.name, n.lineno, x) for x in left(n.value, allow=False)]
ck("no 'colour' in a Python string (docstrings and comments aside)", not bad, bad[:5])

print("guide, README, changelog")
for f in sorted((APP / "docs" / "guide").glob("*.md")) + [APP / "README.md"]:
    hits = left(re.sub(r"[\w./-]+\.png", "", f.read_text(encoding="utf-8")), allow=False)   # picture file names stay
    if hits:
        ck("no 'colour' in %s" % f.name, False, hits[:4])
unreleased = (APP / "CHANGELOG.md").read_text(encoding="utf-8").split("\n## [v")[0]
ck("no 'colour' in CHANGELOG [Unreleased]", not left(unreleased, allow=False), left(unreleased, allow=False)[:4])

print("pending changes saved with the old spelling")
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project (samples not in repo)")
else:
    real_recent = es.RECENT_FILE
    with tempfile.TemporaryDirectory(prefix="te_v022_4_") as tmp:
        tmp = Path(tmp)
        try:
            es.RECENT_FILE = tmp / "recent.json"
            proj = tmp / "Test.lpproj"
            shutil.copy2(SOURCE, proj)
            es.STATE["path"] = proj
            page = tmp / "page.html"
            page.write_bytes(es.render_page())
            r = subprocess.run([shutil.which("node"), str(HERE / "v022_4_harness.js"), str(page), str(HERE)], capture_output=True, text=True,
                               encoding="utf-8", timeout=300)
            n = 0
            for line in r.stdout.splitlines():
                if line.startswith(("PASS ", "FAIL ")):
                    ck(line[5:], line.startswith("PASS "))
                    n += 1
                elif line.startswith("     "):
                    print(line)
            ck("the page harness ran to its end", r.returncode == 0 and n >= 5, (n, r.stderr[-1500:]))
        finally:
            es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
