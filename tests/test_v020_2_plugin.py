r"""v0.20 build 2: TE-104 (a plugin swap in the draft shows in every view) and TE-114 (change or move a plugin action), with real saves of a copy.
Run: py -3 -I -X utf8 test_v020_2_plugin.py [project]. Page side: v020_2_plugin_harness.js (node, real page, stub DOM).
The project is Editor_Base (the argument, env TE_BASE_PROJECT, or TEMPLATES/Base next to the app). Adding a plugin while moving its actions is only
offered when the writer resolves a new effect inside action targets (marker TE_NEW_FX_IN_ACTIONS in lib/lp_push05.py)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_BASE_PROJECT"), HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj"]
BASE = next((Path(c) for c in cands if c and Path(c).exists()), None)
if BASE is None:
    print("skipped: Editor_Base not found (set TE_BASE_PROJECT)")
    sys.exit(0)

tmp = Path(tempfile.mkdtemp(prefix="te_v0202p_"))
real_recent = es.RECENT_FILE
bad = total = 0


def ck(label, cond, extra=""):
    global bad, total
    total += 1
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:400]))


def render(project):
    es.STATE["path"] = project
    page = tmp / (project.stem + ".html")
    page.write_bytes(es.render_page())
    return page


def node(page, *args):
    return subprocess.run([shutil.which("node"), str(HERE / "v020_2_plugin_harness.js"), str(page), str(HERE), *args], capture_output=True, text=True, encoding="utf-8", timeout=280)


try:
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "base.lpproj"
    shutil.copy2(BASE, proj)
    run = node(render(proj), "run", str(tmp))
    if "SKIP" in run.stdout.splitlines():
        print("skipped: the project has no strips of Editor_Base (set TE_BASE_PROJECT)")
        sys.exit(0)
    lines = [x for x in run.stdout.splitlines() if x.startswith(("PASS ", "FAIL "))]
    print("\n".join(lines))
    total += len(lines)
    bad += sum(x.startswith("FAIL ") for x in lines)
    ck("the page harness ran to its end", run.returncode in (0, 1) and len(lines) > 25, (run.stderr or run.stdout)[-800:])

    writer = "TE_NEW_FX_IN_ACTIONS" in (LIB / "lp_push05.py").read_text(encoding="utf-8")
    for name in ["swap", "move"] + (["add", "addshared"] if writer else []):
        work = tmp / f"{name}.lpproj"
        shutil.copy2(BASE, work)
        f = tmp / f"{name}.json"
        if not f.exists():
            ck(f"save '{name}': the page made a payload", False)
            continue
        p = lp_core.read_project(work)
        r = lp_push05.push(work, dict(p.token), json.loads(f.read_text(encoding="utf-8")), log=lambda *_: None)
        ck(f"save '{name}': written, nothing skipped", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
        q = lp_core.read_project(work)
        ck(f"save '{name}': no dangling references", not lp_push05._no_dangling(q.objs))
        got = json.loads(node(render(work), "verify").stdout or "{}")
        acts, strips = got.get("acts", []), got.get("strips", {})
        ck(f"save '{name}': reopens, every plugin action has its plugin (no ghosts)", not got.get("errs") and acts and all(a["plugin"] for a in acts), got)
        if name == "swap":
            ck("save 'swap': the file has the new plugin on both strips", "Room Reverb" in strips["Slim21"][0] and "ParametricEq" not in strips["Rev"][0], strips)
        if name == "move":
            ck("save 'move': one action moved to the other plugin on its strip", any(a["plugin"] == "LowPass" and a["strip"] == ["Rev"] for a in acts), acts)
        if name == "add":
            ck("save 'add': the added plugin is in the file at the old one's place", strips["Slim21"][0][:2] == ["LowPass", "ParametricEq"], strips["Slim21"])
            ck("save 'add': its actions point at it", any(a["plugin"] == "LowPass" and a["strip"] == ["Slim21"] for a in acts), acts)
        if name == "addshared":
            ck("save 'addshared': one new instance on both strips, and its action points at it", any(a["plugin"] == "LowPass" and len(a["strip"]) == 2 for a in acts), acts)
    if not writer:
        print("note: the writer cannot resolve a new effect in action targets yet; 'add it there' is greyed and not saved here")
    print("\n%d checks, %d failed" % (total, bad))
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(1 if bad else 0)
