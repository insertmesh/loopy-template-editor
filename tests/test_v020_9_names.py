r"""v0.20.009: color words of colors without a name (Python = page), the MIDI destination without a color, the clip kind words
and the icons' data.
Run: py -3 -I -X utf8 test_v020_9_names.py. Needs node. Writes only into a temp folder."""
import json
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
import lp_core  # noqa: E402
import lp_names  # noqa: E402

bad = []


def ck(label, cond, extra=""):
    print(("  ok    " if cond else "  FAIL  ") + label + ("" if cond else f"  {str(extra)[:400]}"))
    if not cond:
        bad.append(label)


src = (LIB / "obj_names.js").read_text(encoding="utf-8")
block = src[src.index("function teColorWord"):src.index("/* true: this color has no name")]
ords = src[src.index("function TE_ORD"):src.index("function teMxKind")]

steps = [0, 1, 20, 29, 30, 47, 64, 90, 110, 128, 150, 172, 190, 210, 225, 240, 254, 255]
values = ["#%02X%02X%02X" % (r, g, b) for r in steps for g in steps for b in steps]
rnd = random.Random(9)
values += ["#%06X" % rnd.randrange(1 << 24) for _ in range(4000)]
rows = [[str(i + 1), "" if i % 3 else ("Green" if i % 2 else "light BLUE"), v] for i, v in enumerate(values[:600])]

tmp = Path(tempfile.mkdtemp(prefix="te_names_"))
try:
    (tmp / "in.json").write_text(json.dumps({"values": values, "rows": rows}), encoding="utf-8")
    (tmp / "run.js").write_text(ords + block + """
const fs = require("fs"), A = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
console.log(JSON.stringify({words: A.values.map(teColorWord), labels: teColorLabels(A.rows)}));
""", encoding="utf-8")
    r = subprocess.run([shutil.which("node"), str(tmp / "run.js"), str(tmp / "in.json")], capture_output=True, text=True, encoding="utf-8")
    got = json.loads(r.stdout) if r.returncode == 0 else {"words": [], "labels": {}}
    want = [lp_names.color_word(v) for v in values]
    diff = [(v, a, b) for v, a, b in zip(values, want, got["words"]) if a != b]
    ck(f"the same word in Python and in the page for {len(values)} color values", r.returncode == 0 and len(got["words"]) == len(values) and not diff, r.stderr or diff[:5])
    labels = lp_names.color_labels(rows)
    ck("the same texts with places for colors that would read the same", labels == got["labels"], [(k, v, got["labels"].get(k)) for k, v in labels.items() if got["labels"].get(k) != v][:5])
    shown = [t.lower() for t in labels.values()] + ["green", "light blue"]
    ck("no two colors read the same, also not as a named one", len(shown) == len(set(shown)))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

p = lp_core.read_project(HERE / "samples" / "TE_Demo.lpproj")
colors = [lp_names.hexcol(d.get("color")) for t, d in p.objs.values() if t == "Group"][:12]
words = [lp_names.color_word(c) for c in colors]
ck("the first 12 colors of the demo project get 12 different words", len(set(words)) == 12, list(zip(colors, words)))

n = lp_names.Namer({1: ("GroupMIDIDestination", {}), 2: ("Group", {"color": {"_value": [0, 1, 0, 1]}}),
                    3: ("GroupMIDIDestination", {"group": {"_type": "Group", "_value": 99}})})
ck("a MIDI destination without a color is named so, not as deleted", n.name(1) == "MIDI color" and "deleted" not in n.scrub("#1 removed"), n.name(1))
ck("a color without a name is named by its word", n.name(2) == "color Green", n.name(2))
ck("a destination whose color is gone keeps its own text", n.name(3) == "MIDI to colour", n.name(3))

print("\n" + ("%d FAILED" % len(bad) if bad else "all passed"))
sys.exit(1 if bad else 0)
