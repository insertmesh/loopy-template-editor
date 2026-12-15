r"""2026-12-14 draft flow test. Run: py -3 -I -X utf8 test_draft_flow.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. Everything works on temp copies; the source and the real controller / plugin files
are never changed.

One sequence on every page: edit -> Apply to draft -> Changes list -> Save project / Save new version / Save as new project.

1  the REAL generated page runs in node (stubbed DOM, tests\draft_flow_harness.js) and is driven through its own functions:
   not applied vs applied (move, rename, colour, page rename, action draft, mixer setting), undo / redo across applies, removing an
   entry together with what depends on it (new widget, new page, new mixer object that an action targets), reload restore
   (applied entries, time stamps, not-applied edits), an old stored session offered once, auto-apply at the save, the save windows
   (overwrite question, archive copy, new file name before saving, nothing to write), a stopped save, the result dialog, shapes /
   numbers / global profiles / save points as entries marked "applies to all projects", local Apply buttons, hardware drafts,
   new items without an id, the plugin library (immediate, refused while a pending change needs the entry, undo)
2  payload complete: the payload built from the applied state is pushed into a copy of the project and compared with the file the old
   flow's payload gives for the same edits (the same objects, nothing lost)
3  plugin library: remove / restore of one entry on a temp library (captured entry with its state file, fixed entry), the open
   project is not changed, the server endpoints answer
4  node --check of every changed script; the page regenerates"""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import plugin_lib  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


node = shutil.which("node")
tmp = Path(tempfile.mkdtemp(prefix="te_draft_flow_"))
src_sha = sha(SOURCE)
real_lib = plugin_lib.lib_dir()
real_lib_sha = {f.name: sha(f) for f in real_lib.glob("*.json")}
try:
    # ------------------------------------------------------------------ 4a the page regenerates
    print("4a) the page regenerates")
    r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])

    # ------------------------------------------------------------------ 1 the page in node
    print("1) the real page, driven through its own functions (node, stubbed DOM)")
    if not node:
        ck("node is installed (needed for the page checks)", False)
    else:
        import editor_server
        proj = tmp / "Demo.lpproj"
        shutil.copy2(SOURCE, proj)
        editor_server.STATE["path"] = proj
        html = editor_server.render_page()
        pagef = tmp / "page.html"
        pagef.write_bytes(html)
        run = subprocess.run([node, str(HERE / "draft_flow_harness.js"), str(pagef), str(LIB), str(tmp)], capture_output=True, text=True, encoding="utf-8")
        n_pass = 0
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("page: " + line[5:], line.startswith("PASS "), line if line.startswith("FAIL ") else "")
                n_pass += line.startswith("PASS ")
        ck("node harness finished (exit code 0, no crash)", run.returncode == 0 and "harness crashed" not in run.stdout, (run.stderr or run.stdout)[-400:])
        ck("the harness ran a real number of checks (not an empty run)", n_pass >= 60, str(n_pass))

        # -------------------------------------------------------------- 2 payload complete, end to end
        print("2) payload complete: new-flow payload and old-flow payload give the same file")
        pn, po = tmp / "payload_new.json", tmp / "payload_old.json"
        ck("the harness wrote both payloads", pn.exists() and po.exists())
        if pn.exists() and po.exists():
            outs = {}
            for name, f in (("new", pn), ("old", po)):
                P = json.loads(f.read_text(encoding="utf-8"))
                for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
                    P.pop(k, None)   # these never touch the .lpproj (they have their own checks in test_ctrl_v2 / test_save_points)
                w = tmp / ("push_" + name + ".lpproj")
                shutil.copy2(SOURCE, w)
                p0 = lp_core.read_project(w)
                try:
                    res = lp_push05.push(w, dict(p0.token), P, log=lambda *_: None)
                except lp_core.PushError as ex:
                    res = {"ok": False, "error": str(ex)}
                ck("push of the %s payload works" % name, res.get("ok") is True, str(res.get("error", ""))[:200])
                p1 = lp_core.read_project(w)
                outs[name] = json.dumps({str(i): [t, d] for i, (t, d) in sorted(p1.objs.items(), key=lambda x: str(x[0]))}, sort_keys=True, default=str)
                outs[name + "_n"] = len(p1.objs)
            ck("the two files hold exactly the same objects (nothing lost, nothing added)", outs.get("new") == outs.get("old") and outs.get("new") is not None)
            ck("... and the edits really are in the file (the rename, the page rename 'Pg' and the new page 'Page 8')", '"Renamed B"' in outs["new"] and '"Pg"' in outs["new"] and '"Page 8"' in outs["new"])

    # ------------------------------------------------------------------ 3 plugin library
    print("3) plugin library: remove from library / undo")
    ld = tmp / "plugins"
    shutil.copytree(real_lib, ld)
    import os
    os.environ["TE_PLUGIN_DIR"] = str(ld)
    try:
        lib0 = plugin_lib.load()
        keys0 = {e["key"] for e in lib0["entries"]}
        fixed = next(e for e in lib0["entries"] if not e.get("captured"))
        # a captured entry with its own state file, made from a fixed entry's row
        capf = ld / "PLUGIN_LIBRARY_CAPTURED.json"
        cap = json.loads(capf.read_text(encoding="utf-8"))
        ent = {"key": "test_cap_entry", "name": "Test cap", "type": "fx", "identifier": "AudioUnit.Tstt:aufx:Test", "code": "Tstt", "maker": "", "form": "external", "preset": None,
               "row": fixed["row"], "row_type": "Effect", "resource": "test_cap_entry.moduleState", "state_sha256": "AA", "source": {"file": "t", "object_id": 1, "path": "t.lpproj"}}
        cap["entries"].append(ent)
        capf.write_text(json.dumps(cap, ensure_ascii=False, indent=2), encoding="utf-8")
        sf = ld / "plugin_states" / "test_cap_entry.moduleState"
        sf.write_bytes(b"\x00state bytes\xff" * 50)
        state_sha = sha(sf)
        cap_before = capf.read_bytes()
        proj_sha = sha(SOURCE)
        r = plugin_lib.remove_entry("test_cap_entry")
        ck("a captured entry is removed from the library", "test_cap_entry" not in {e["key"] for e in plugin_lib.load()["entries"]} and r["kind"] == "captured" and r["name"] == "Test cap")
        ck("... its own state file is kept in _removed\\<token>\\ (byte for byte), not left in plugin_states", not sf.exists() and sha(ld / "_removed" / r["token"] / "state.moduleState") == state_sha)
        ck("... the fixed library file was not touched", {f.name: sha(f) for f in ld.glob("PLUGIN_LIBRARY.json")} == {k: v for k, v in real_lib_sha.items() if k == "PLUGIN_LIBRARY.json"})
        back = plugin_lib.restore_entry(r["token"])
        ck("Undo puts the entry and its state file back, identical", "test_cap_entry" in {e["key"] for e in plugin_lib.load()["entries"]} and sha(sf) == state_sha and back["name"] == "Test cap"
           and not (ld / "_removed" / r["token"]).exists())
        ck("... the captured library file is the same as before the removal (same entry, same order)", json.loads(capf.read_text(encoding="utf-8")) == json.loads(cap_before.decode("utf-8")))
        r2 = plugin_lib.remove_entry(fixed["key"])
        ck("a fixed entry is hidden without editing the fixed file", r2["kind"] == "fixed" and fixed["key"] not in {e["key"] for e in plugin_lib.load()["entries"]} and sha(ld / "PLUGIN_LIBRARY.json") == real_lib_sha["PLUGIN_LIBRARY.json"])
        plugin_lib.restore_entry(r2["token"])
        ck("... and Undo shows it again", {e["key"] for e in plugin_lib.load()["entries"]} == keys0 | {"test_cap_entry"})
        for bad in ("../x", "", "nope"):
            try:
                plugin_lib.restore_entry(bad)
                ck("a bad token is refused: " + repr(bad), False)
            except ValueError:
                ck("a bad token is refused: " + repr(bad), True)
        try:
            plugin_lib.remove_entry("no_such_key")
            ck("removing an unknown key is refused", False)
        except ValueError as ex:
            ck("removing an unknown key is refused with a plain message", "not in the library" in str(ex))
        ck("the open project file was not changed by any of this", sha(SOURCE) == proj_sha)
        # the server endpoints
        import editor_server
        editor_server.STATE["path"] = tmp / "Demo.lpproj" if (tmp / "Demo.lpproj").exists() else SOURCE
        a = editor_server.plugins_api("remove", {"key": "test_cap_entry"})
        ck("server: /api/plugins/remove answers ok with a token and the fresh library", a.get("ok") is True and a.get("token") and a.get("plugins") and all(e["key"] != "test_cap_entry" for e in a["plugins"]["entries"]), str(a)[:200])
        b = editor_server.plugins_api("restore", {"token": a["token"]})
        ck("server: /api/plugins/restore answers ok and the entry is back", b.get("ok") is True and any(e["key"] == "test_cap_entry" for e in b["plugins"]["entries"]))
        ck("server: a wrong key / token gives {ok:false, error}", editor_server.plugins_api("remove", {"key": "zzz"}).get("ok") is False and editor_server.plugins_api("restore", {"token": "zzz"}).get("ok") is False)
        ck("the new routes are allowed by do_POST", '"/api/plugins/remove", "/api/plugins/restore"' in (HERE.parent / "editor" / "editor_server.py").read_text(encoding="utf-8"))
    finally:
        os.environ.pop("TE_PLUGIN_DIR", None)
    ck("the real plugin library was not touched (hashes before / after)", {f.name: sha(f) for f in real_lib.glob("*.json")} == real_lib_sha and not (real_lib / "_removed").exists())

    # ------------------------------------------------------------------ 4 syntax
    print("4) node --check of every changed script")
    if node:
        for name in ("draft_flow_page.js", "save_overhaul_page.js", "save_points_ui.js", "plugins_tab.js", "ctrl_v2.js", "ctrl_view.js", "ctrl_numbers_page.js", "page_delete.js", "mio_page_code.js", "copy_widgets.js"):
            ck("node --check " + name, subprocess.run([node, "--check", str(LIB / name)], capture_output=True).returncode == 0)
        import re
        page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
        big = max(re.findall(r"<script>(.*?)</script>", page, flags=re.S), key=len)
        jf = tmp / "page_main.js"
        jf.write_text(big, encoding="utf-8")
        ck("node --check of the generated page script", subprocess.run([node, "--check", str(jf)], capture_output=True).returncode == 0)
        ck("the controllers page and the global profiles page are valid scripts", all(subprocess.run([node, "--check", str(f)], capture_output=True).returncode == 0
           for f in [tmp / "g.js"] if f.write_text(re.findall(r"<script>(.*?)</script>", (LIB / "globals.html").read_text(encoding="utf-8"), flags=re.S)[-1], encoding="utf-8") or True))
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
