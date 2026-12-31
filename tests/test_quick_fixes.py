r"""2026-12-14 quick fixes test. Run: py -3 -I -X utf8 test_quick_fixes.py [project.lpproj] [bigger-project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. The optional second path is a larger real project: the plugin numbers for it are
printed (and checked) when it is given, and skipped with a line saying so when it is not. Temp files only; sources untouched.

1  Action list: each action collapses / expands on its own, Collapse all / Expand all; timing symbols only for the timing values
   the page and the writer really know; collapsing is view state (never a draft, never a change); the marks follow move /
   duplicate / delete and survive a re-render
2  Plugin library: "not in the library" is decided by the plugin's identity (type + AU identifier), not by the instance or
   its exact state; instances of one plugin count once; the library data is not touched
3  Controllers page: New / Copy / Rename / Delete next to "Viewing profile", through the parent's own profile functions
   (drafts, one undo step each), Delete asks first, disabled without a selected profile
(4, the save follow-ups S29 / S61 / S63, is in test_save_overhaul.py.)
Needs node for the page-side checks (quick_fixes_harness.js, stubbed DOM)."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
# the page is GENERATED (editor\page\editor_core.template.html is made by lib\make_page.py): make it first, so a fresh copy of the repo works
_gen = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
if _gen.returncode != 0:
    print("make_page.py failed: " + (_gen.stderr or _gen.stdout)[-300:])
    sys.exit(1)
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import plugin_lib  # noqa: E402
import ctrl_view  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
BIG = Path(sys.argv[2]) if len(sys.argv) > 2 else None
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def rd(p):
    return Path(p).read_text(encoding="utf-8")


tmp = Path(tempfile.mkdtemp(prefix="te_quick_"))
src_sha = sha(SOURCE)
try:
    page = rd(HERE.parent / "editor" / "page" / "editor_core.template.html")
    mk = rd(LIB / "make_page.py")

    print("1) action list: collapse / expand")
    ck("generator appends the collapse script and css", "action_collapse_page.js" in mk and "action_collapse.css" in mk)
    ck("page has the per-action arrow, the summary line, the timing symbol and the Collapse all / Expand all bar",
       'data-ac title="Collapse this action"' in page and "teActSum(a)" in page and "teTimSym(a)" in page and "teColBar(it.uid,B.g,B.a.length)" in page and "function teColWire(" in page)
    ck("move up / down / duplicate / delete keep the marks in step (teColOp in the existing handler)", "teColOp(uid,B.g,op,i)" in page)
    ck("the existing controls are untouched: Timing list, move, duplicate, delete, add",
       '<label>Timing</label><select data-f="t">' in page and 'data-op="up"' in page and 'data-op="del"' in page and 'id="adda"' in page)
    # the timing values the page offers = the values the symbols cover (none invented)
    page_timings = re.search(r'"timings":\s*\[([^\]]*)\]', rd(LIB / "make_actions_js.py")).group(1)
    page_timings = re.findall(r'"([^"]+)"', page_timings)
    sym = re.search(r"const TE_TIM = \{([^}]*)\}", rd(LIB / "action_collapse_page.js")).group(1)
    sym_keys = re.findall(r'"([^"]+)":', sym)
    ck("timing symbols cover exactly the values the Timing list offers: %s" % page_timings, sorted(sym_keys) == sorted(page_timings))
    ck("the writer defaults to 'Sequential' (a value with a symbol)", 'd["Timing"] = a.get("t") or "Sequential"' in rd(LIB / "lp_push05.py") and "Sequential" in sym_keys)
    ck("the Timing list and the writer share the same value (no mapping step that could change it)", 'data-f="t"' in page and 'C.edit(a=>{ a[k] = f.value; });' in page)

    print("2) plugin library: match on the plugin's identity")
    lib_files = sorted((HERE.parent / "plugins").glob("*.json"))
    before_sha = [sha(f) for f in lib_files]
    d = plugin_lib.page_data(SOURCE)
    used = d["used"]
    old_count = sum(1 for u in used.values() if not u["key"])
    ident = {(u["type"], u["identifier"]) for u in used.values() if not u["key"] and not u["known"]}
    inst = sum(1 for u in used.values() if not u["key"] and not u["known"])
    print("    %s: %d plugin objects; old rule listed %d as 'not in the library'; new rule lists %d plugin(s) (%d instance(s))"
          % (SOURCE.name, len(used), old_count, len(ident), inst))
    ck("a plugin the library knows (same identity, other settings) is never 'not in the library'",
       all(u["known"] for u in used.values() if u["key"]) and sum(1 for u in used.values() if not u["key"] and u["known"]) == old_count - inst)
    ck("the new count is never above the old one and never above the number of instances", len(ident) <= inst <= old_count)
    ck("the library data was not changed", [sha(f) for f in lib_files] == before_sha and len(lib_files) >= 1)
    # known = same type + identifier, whatever the instance id or the exact state
    lib = plugin_lib.load()
    e0 = next(e for e in lib["entries"] if e["type"] == "fx")
    info = {"type": "fx", "identifier": e0["identifier"], "sha": "0" * 64, "title": "x", "preset": None, "form": e0["form"], "ok": True, "why": ""}
    ck("match(): other state of a library plugin = (no key, known)", plugin_lib.match(lib, info) == (None, True))
    info2 = dict(info, identifier="AudioUnit.Nope:aufx:Nope")
    ck("match(): a plugin the library has no entry for = (no key, not known)", plugin_lib.match(lib, info2) == (None, False))
    if BIG and BIG.exists():
        db = plugin_lib.page_data(BIG)["used"]
        o = sum(1 for u in db.values() if not u["key"])
        ids = {(u["type"], u["identifier"]) for u in db.values() if not u["key"] and not u["known"]}
        print("    %s: BEFORE %d 'not in the library' -> AFTER %d plugin(s) (%d instance(s))" % (BIG.name, o, len(ids), sum(1 for u in db.values() if not u["key"] and not u["known"])))
        ck("big project: the count dropped because instances of known plugins no longer count", len(ids) < o)
    else:
        print("skipped: no larger project given: the before/after numbers for it did not run")

    print("3) Controllers page: profile controls")
    h2 = rd(LIB / "ctrl_v2.html")
    ck("buttons New / Copy / Rename / Delete sit in the bar with the 'Active profile' selector",
       re.search(r'Active profile <select id="profSel"[^>]*>.*?id="profOps".*?id="pNew".*?id="pCopy".*?id="pRen".*?id="pDel"', h2, re.S) is not None)
    ck("the old list view button and page are gone (step 2)", 'id="listBtn"' not in h2 and "openList" not in rd(LIB / "ctrl_v2.js") and "openList" not in rd(LIB / "ctrl_view.js"))
    cv = rd(LIB / "ctrl_view.js")
    ck("one implementation: the Controllers page calls doProfileOp / doProfileNew through CTRL_API.profileOps",
       cv.count("doProfileOp(") >= 2 and cv.count("doProfileNew(") >= 2 and "createProfile(name, p.source, null)" in cv and cv.count("createProfile(name, p.source, null)") == 1, str((cv.count("doProfileOp("), cv.count("doProfileNew("))))

    print("page-side checks (node, stubbed DOM)")
    print("plugin library: the same plugin as instrument AND as MIDI plugin (same identifier, same state)")
    import os, plugin_lib
    from types import SimpleNamespace
    old_env, old_read, old_proj = os.environ.get("TE_PLUGIN_DIR"), plugin_lib.read_file, lp_core.read_project
    try:
        os.environ["TE_PLUGIN_DIR"] = str(tmp / "plib"); (tmp / "plib").mkdir()
        row = lambda: {"moduleIdentifier": "AudioUnit.Test:aumu:both", "moduleName": "Both Ways", "resourcePath": "x.moduleState"}
        plugin_lib.read_file = lambda path: ({1: ("PluginAudioSource", row()), 2: ("PluginMIDISource", row())}, {"x.moduleState": b"state"})
        lp_core.read_project = lambda path: SimpleNamespace(build=lp_core.SUPPORTED_BUILD, token={"sha256": "0"}, saves="all")
        r1 = plugin_lib.capture(tmp / "any.lpproj"); r2 = plugin_lib.capture(tmp / "any.lpproj")
        ck("Refresh library adds both, each with its own key", sorted(a["type"] for a in r1["added"]) == ["inst", "midi"] and len({a["key"] for a in r1["added"]}) == 2, str(r1))
        ck("...and a second refresh adds nothing", r2["added"] == [] and r2["same"] == 2, str(r2))
    finally:
        plugin_lib.read_file, lp_core.read_project = old_read, old_proj
        os.environ.pop("TE_PLUGIN_DIR", None) if old_env is None else os.environ.__setitem__("TE_PLUGIN_DIR", old_env)

    node = shutil.which("node")
    if node:
        cj, fj = tmp / "ctrl.json", tmp / "frame.json"
        p = lp_core.read_project(SOURCE)
        cj.write_text(json.dumps(ctrl_view.build(p)), encoding="utf-8")
        fj.write_text(json.dumps(ctrl_view.fresh_data(["Akai MPD232"])), encoding="utf-8")
        run = subprocess.run([node, str(HERE / "quick_fixes_harness.js"), str(LIB), str(cj), str(fj)], capture_output=True, text=True, encoding="utf-8")
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("node: " + line[5:], line.startswith("PASS "), line)
        ck("node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])
        for name in ("action_collapse_page.js", "action_options_page.js", "plugins_tab.js", "ctrl_v2.js", "ctrl_view.js"):
            ck("node --check " + name, subprocess.run([node, "--check", str(LIB / name)], capture_output=True).returncode == 0)
        pg = re.findall(r"<script>([\s\S]*?)</script>", page)
        sp = tmp / "page.js"
        sp.write_text("\n".join(pg), encoding="utf-8")
        ck("node --check the generated page script", subprocess.run([node, "--check", str(sp)], capture_output=True).returncode == 0)
    else:
        ck("node is installed (needed for the stubbed-DOM checks)", False)
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
