r"""Template Editor server (04_editor_core). Standard library only.

Usage:
    py -3.15 -I editor_server.py [project.lpproj] [--port 8770] [--no-browser]

Serves the editor on http://127.0.0.1:<port>/ . With NO project argument it shows a
start page with a Load… button (native Windows file picker) and a short recent-files
list. Drag a .lpproj onto start_editor.bat to open that file directly.

Load… / Save as new project… use small endpoints that open a native Windows dialog.
The dialog runs in a short-lived Python subprocess (tkinter.filedialog) so no HTTP
handler thread ever touches Tk. Save project uses POST /api/push
— the one write path (build → SHA-256 stale → backup → write → validate). Nothing
else in this server writes a project file.

Only this PC can reach the server (127.0.0.1); every POST needs the X-TE: 1 header.
"""
import html as _html
import json
from datetime import datetime
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE / "lib"))
import lp_core  # noqa: E402
import lp_board  # noqa: E402
import data_build  # noqa: E402
import ctrl_view  # noqa: E402  (21_controller_remap: data for the Controllers view)
import make_page  # noqa: E402,F401  (regenerates page/editor_core.template.html on start)
import lp_push05  # noqa: E402  (05_actions: Push incl. actions + new/deleted widgets)
import lp_names  # noqa: E402  (v0.19 TE-94: names, never object numbers)
import save_flow  # noqa: E402  (2026-12-14: archive, next version, history CSV)
import ctrl_csv  # noqa: E402  (Controllers page: Export as CSV)
import actions_csv  # noqa: E402  (top bar: Export actions (CSV))
import global_profiles  # noqa: E402  (R9: app-level controller profiles, overwritten after a backup)
import plugin_lib  # noqa: E402  (15_plugin_browser: plugin library for the Plugins tab)
import save_points  # noqa: E402
import disk_backup  # noqa: E402  (the pending changes, kept as files on this PC)

# The page is read ONCE, here. A running server keeps serving the files it started with (like its own Python code, which cannot
# change while it runs): an update of the app folder only counts after a restart, and a page can never be newer than the save code.
PAGE_TEMPLATE = (HERE / "page" / "editor_core.template.html").read_text(encoding="utf-8")

LOCK = threading.Lock()
STATE = {"path": None, "token": None, "loadId": 0}
RECENT_FILE = HERE / "recent_projects.json"
# what a Push / Save as takes from the page (23_save_points: + savepoints {keep, remove}, version for archive\)
PAYLOAD_KEYS = ("edits", "actions", "added", "deleted", "deletedScenes", "deletedGroups", "ghosts", "mixer", "hw",
                "create", "refs", "savepoints", "withClips", "orphanClips", "deletedClips", "orphanTriggers",   # 24_ui_fixes: Delete page flags
                "numbers", "pageOrder", "retype")   # build 5: page order; "numbers" = controller MIDI numbers (Controllers view): written to app\controllers, not into the .lpproj
# 2026-12-14 save flow: sent next to the payload, never part of the .lpproj write: "numbers", "shapes" (controller shapes),
# "globals" (global profile edits), "changeLog" (the page's change list for the history CSV). The old "version" key (archive
# version for RELEASE files) is gone; a page that still sends it is ignored.
RECENT_MAX = 8


# ------------------------------------------------------------------ recent files (survive restarts)
def load_recent():
    try:
        data = json.loads(RECENT_FILE.read_text(encoding="utf-8-sig"))
    except Exception:
        return []
    out = []
    for s in data:
        p = str(Path(s).resolve())
        if p not in out and (Path(p).is_file() or Path(p).is_dir()):   # 23: a package folder counts too
            out.append(p)
    return out[:RECENT_MAX]


def add_recent(path):
    p = str(Path(path).resolve())
    out = [x for x in load_recent() if x != p]
    out.insert(0, p)
    out = out[:RECENT_MAX]
    try:
        RECENT_FILE.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception as ex:
        print("Could not save recent files:", ex, flush=True)
    return out


# ------------------------------------------------------------------ native Windows file dialogs
# Tk must own the thread that creates it. A tiny one-shot subprocess keeps every Tk
# call on one (main) thread and completely out of the HTTP handler threads.
_DIALOG_CODE = r'''
import sys
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import tkinter
from tkinter import filedialog
kind, initdir, defname = sys.argv[1], sys.argv[2], sys.argv[3]
root = tkinter.Tk()
root.withdraw()
root.attributes("-topmost", True)
try:
    if kind == "globals":
        chosen = filedialog.askopenfilename(
            title="Load a global controller profile (.lpcontrolprofile.zip)",
            initialdir=initdir or None,
            filetypes=[("Global profile (*.lpcontrolprofile.zip)", "*.zip"), ("All files", "*.*")])
    elif kind == "globalsdir":
        chosen = filedialog.askdirectory(
            title="Load a global controller profile (a .lpcontrolprofile folder)",
            initialdir=initdir or None, mustexist=True)
    elif kind == "controller":
        chosen = filedialog.askopenfilename(
            title="Add a controller (.tecontroller)",
            initialdir=initdir or None,
            filetypes=[("Controller (*.tecontroller)", "*.tecontroller"), ("All files", "*.*")])
    elif kind == "open":
        chosen = filedialog.askopenfilename(
            title="Load a Loopy project (.lpproj, or the Files-app zip of an iPad-saved project)",
            initialdir=initdir or None,
            filetypes=[("Loopy project (*.lpproj, *.zip)", "*.lpproj *.zip"), ("All files", "*.*")])
    else:
        chosen = filedialog.asksaveasfilename(
            title="Save as new Loopy project",
            initialdir=initdir or None,
            initialfile=defname,
            defaultextension=".lpproj",
            filetypes=[("Loopy project (*.lpproj)", "*.lpproj"), ("All files", "*.*")])
finally:
    root.destroy()
sys.stdout.write(chosen or "")
'''


_PICK = {"lock": threading.Lock(), "gen": 0, "procs": set()}   # open Windows file windows, so the page's Cancel can close them
_PICK_REQ = threading.local()                                    # gen = _PICK["gen"] when this request arrived


def cancel_picks():
    """Close every open Windows file window; a request that has not opened its window yet does not open one."""
    with _PICK["lock"]:
        _PICK["gen"] += 1
        for p in _PICK["procs"]:
            p.kill()


def native_pick(kind, initialdir=None, defaultname=""):
    """Return the path chosen in a native Windows dialog, or '' when cancelled."""
    cmd = [sys.executable, "-c", _DIALOG_CODE, kind, str(initialdir or ""), str(defaultname or "")]
    with _PICK["lock"]:
        gen = getattr(_PICK_REQ, "gen", _PICK["gen"])
        if gen != _PICK["gen"]:
            return ""
        r = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        _PICK["procs"].add(r)
    try:
        out, err = r.communicate(timeout=300)
    except subprocess.TimeoutExpired:
        r.kill()
        r.communicate()
        raise
    finally:
        with _PICK["lock"]:
            _PICK["procs"].discard(r)
    if gen != _PICK["gen"]:
        return ""
    if r.returncode != 0:
        raise RuntimeError("Windows file dialog failed: " + (err or "").strip()[-400:])
    return out.strip()


# ------------------------------------------------------------------ Zoom: the outer page the browser opens
# The browser's top-level request gets this frame; the frame asks for the same address and gets the page itself.
# Scaling the frame zooms everything like the browser's zoom: inside it, pointer positions and sizes need no conversion.
ZOOM_HTML = r'''<!doctype html>
<html><head><meta charset="utf-8"><title>Template Editor</title>
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000}
iframe{position:absolute;left:0;top:0;width:100%;height:100%;border:0;display:block;transform-origin:0 0}</style></head>
<body><iframe id="te"></iframe>
<script>
const TE_ZOOMS=[50,67,75,80,90,100,110,125,150], F=document.getElementById("te");
function teZoomGet(){ try{ const v=+localStorage.getItem("te_zoom"); return TE_ZOOMS.includes(v)?v:100; }catch(e){ return 100; } }
function teZoomShow(v){ const z=v/100; F.style.width=(100/z)+"%"; F.style.height=(100/z)+"%"; F.style.transform=z===1?"":"scale("+z+")"; }
function teZoomSet(v){ try{ localStorage.setItem("te_zoom",v); }catch(e){} teZoomShow(v); }
window.TE_ZOOMS=TE_ZOOMS;
F.onload=()=>{ const d=F.contentDocument; document.title=d.title; F.contentWindow.focus();
  const t=d.querySelector("title"); if(t) new MutationObserver(()=>{ document.title=d.title; }).observe(t,{childList:true}); };
teZoomShow(teZoomGet());
F.src="/"+location.search+location.hash;
</script>
</body></html>
'''


# ------------------------------------------------------------------ the start page (no project open)
START_HTML = r'''<!doctype html>
<html><head><meta charset="utf-8"><title>Template Editor — start</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#0c0c11;color:#e8e8ee;font:14px/1.5 "Segoe UI",system-ui,sans-serif}
.wrap{max-width:760px;margin:8vh auto;padding:0 20px}
h1{font-size:26px;margin:0 0 4px}
.sub{color:#9a9aa8;margin:0 0 24px}
.card{background:#15151d;border:1px solid #2a2a33;border-radius:10px;padding:18px 20px;margin:14px 0}
h2{font-size:15px;margin:0 0 12px;color:#cfcfe0}
button.tb,button.primary{font:14px "Segoe UI",system-ui,sans-serif;border:1px solid #3a3a44;background:#1c1c26;color:#e8e8ee;
  border-radius:6px;padding:9px 16px;cursor:pointer}
button.tb:hover,button.primary:hover{border-color:#6a6a7a}
button.primary{background:#2a5bd7;border-color:#2a5bd7;font-weight:600}
button.primary:hover{background:#3468e8}
.hint{color:#9a9aa8;margin-left:12px}
ul{list-style:none;margin:0;padding:0}
li{margin:4px 0}
button.rec{display:block;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:#9cf;
  font:13px/1.5 Consolas,monospace;padding:7px 9px;border-radius:5px;cursor:pointer;word-break:break-all}
button.rec:hover{background:#1c1c26;border-color:#3a3a44}
.none{color:#777787;font-style:italic;padding:6px 0}
#msg{display:none;margin-top:14px;padding:10px 12px;background:#2a1c1c;border:1px solid #6a3a3a;border-radius:6px;color:#ffb4b4}
code{font-family:Consolas,monospace;color:#9cf}
</style></head>
<body>
<div class="wrap">
  <h1>Template Editor</h1>
  <p class="sub">Local editor for Loopy Pro projects. Nothing is uploaded — everything stays on this PC.</p>
  <div class="card">
    <button id="load" class="primary">Load…</button>
    <span class="hint">Opens a Windows file picker. You can also drag a .lpproj onto <code>start_editor.bat</code>.</span>
  </div>
  <div class="card">
    <h2>Recent projects</h2>
    <ul id="recent"><!--RECENT--></ul>
  </div>
  <div id="msg"></div>
</div>
<script>
function show(t){ const m=document.getElementById("msg"); m.textContent=t; m.style.display=t?"block":"none"; }
function showPicking(){
  show("Opening the Windows file picker…");
  const b=document.createElement("button"); b.className="tb"; b.textContent="Cancel"; b.style.marginLeft="12px";
  b.onclick=()=>{ b.disabled=true; post("/api/pick_cancel"); };
  document.getElementById("msg").appendChild(b);
}
async function post(url, body){
  const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-TE":"1"},body:JSON.stringify(body||{})});
  return res.json();
}
document.getElementById("load").onclick=async()=>{
  showPicking();
  try{
    const r=await post("/api/load",{});
    if(r.ok) location.reload();
    else if(r.cancelled) show("");
    else show(r.error||"Could not load that project.");
  }catch(e){ show("Editor server not reachable: "+e); }
};
document.querySelectorAll("button.rec").forEach(b=>b.onclick=async()=>{
  show("Opening "+b.dataset.path+" …");
  try{
    const r=await post("/api/load_path",{path:b.dataset.path});
    if(r.ok) location.reload();
    else show(r.error||"Could not open that file.");
  }catch(e){ show("Editor server not reachable: "+e); }
});
</script>
</body></html>
'''


def render_start_page(message=""):
    recent = load_recent()
    if recent:
        items = "".join('<li><button class="rec" data-path="' + _html.escape(p, quote=True) + '">'
                        + _html.escape(p) + '</button></li>' for p in recent)
    else:
        items = '<li class="none">No projects opened yet. Use Load… to find one.</li>'
    html = START_HTML.replace("<!--RECENT-->", items)
    if message:
        html = html.replace('<div id="msg"></div>', '<div id="msg" style="display:block">' + _html.escape(message) + '</div>')
    return html.encode("utf-8")


def _view_only_page():
    """A view-only project (another Loopy build, built differently) that not even the page can show: the start page with the reasons.
    None for every other project."""
    try:
        p = lp_core.read_project(STATE["path"])
        if p.saves == "none":
            return render_start_page(f"{p.path.name} (Loopy Pro build {p.build}) cannot be shown: " + "; ".join(p.check["failures"][:8]))
    except Exception:  # noqa: BLE001
        pass
    return None


# ------------------------------------------------------------------ the editor page
def _save_points(p):
    with zipfile.ZipFile(p.zip) as z:
        return save_points.summary({i.filename: i.file_size for i in z.infolist()}, z.read)


def orphan_clip_count(p):
    """Clips (Track rows) that no page (Scene row, shown or hidden) lists - what the writer's orphanClips removes."""
    listed = {x for t, d in p.objs.values() if t == "Scene" for x in lp_core.refs(d.get("tracks"))}
    return sum(1 for i, (t, _) in p.objs.items() if t == "Track" and i not in listed)


def _outdated(req):
    """None when the page that sent `req` still shows the open project's file as it is on disk, else the reason.
    req["base"] = the file the page was built from (path + content check). Loading "/" again, a second tab or a reload change nothing;
    only other content on disk (a save from another tab, the iPad, a sync) or another open project make a page outdated.
    A request without "base" is judged by the number of the page load, as before."""
    cur, base = STATE["path"], req.get("base")
    if not isinstance(base, dict):
        return None if req.get("loadId") == STATE["loadId"] else (
            "This page is older than the last time the editor read the file (another tab or window?). Reload the page first.")
    if cur is None or os.path.normcase(str(base.get("path"))) != os.path.normcase(str(cur)):
        return "Another project is open now. Reload the page first."
    now = lp_core.file_token(cur)
    if (now["sha256"], now["size"]) != (base.get("sha256"), base.get("size")):
        return "The project file changed since this page read it. Reload the page first."
    return None


def _page_token(req):
    """The file token the writer's stale check compares with: the one of the file as the page read it."""
    base = req.get("base")
    if not isinstance(base, dict):
        return STATE["token"]
    return {"sha256": base.get("sha256"), "size": base.get("size"), "info_date": base.get("info_date")}


def render_page():
    with LOCK:
        p, layout, actions, mixer, hw = data_build.build_all(STATE["path"])
        STATE["token"] = dict(p.token)
        STATE["loadId"] += 1
        te = {"file": p.path.name, "stem": p.path.stem, "path": str(p.path), "build": p.build,
              "buildOk": p.saves == "all",
              "saves": p.saves, "check": p.check,   # v0.20.007 TE-143: "all" / "new" (another Loopy build: only new files) / "none" (view-only)
              "date": p.date_s,
              "archiveDir": str(save_flow.archive_folder(p.path)),
              "backupDir": str(save_flow.archive_folder(p.path)),   # old key, kept so an old page text cannot break
              "nextId": int(p.meta.get("sequence", 0)) + 1,
              # 07.2: the real ids of the two owner rows the page must edit with `refs`
              # (Project.scenes / groups / currentScene / mixerChannelsOrder and Sequence.sequenceTracks).
              # refs owners must be real file ids - the writer cannot look them up by type.
              "projId": next((i for i, (t, _) in p.objs.items() if t == "Project"), None),
              "seqId": next((i for i, (t, _) in p.objs.items() if t == "Sequence"), None),
              "loadId": STATE["loadId"], "recent": load_recent(),
              # what this page shows: a save is refused only when the file on disk is not this content any more
              "base": dict(p.token, path=str(p.path)),
              # 23_save_points: what kind of source this is, its save points, and how the backup is made
              "kind": p.kind, "savePoints": _save_points(p),
              # "archive": the OLD page asks for a version (prompt) when this is true and the file has no version widget; every
              # project is archived now, so the flag stays False until the page is changed (page texts then say "no copy": wrong, harmless).
              "archive": False, "archiveAlways": True, "version": lp_push05.version_of(p),
              # 2026-12-14 save flow: what Save new version would do (name, version, history file), nothing is written
              "saveVersion": save_flow.plan_next_version(p.path), "historyCsv": save_flow.history_name(p.path),
              # 24_ui_fixes: clips that no page lists (offered as "also remove" in Delete page = orphanClips)
              "orphanClips": orphan_clip_count(p)}
        try:    # the pending changes kept on this PC (the page restores them when the browser has none or older ones)
            te["diskBackup"], te["diskOlder"] = disk_backup.current(p.path), disk_backup.older_count(p.path)
        except OSError as ex:
            te["diskBackup"], te["diskOlder"] = None, 0
            print("Could not read the backup on disk:", ex, flush=True)
        te["saveAsName"] = str(Path(*_saveas_default(p)))   # all kinds (it used to exist for iPad-saved sources only)
        tpl = PAGE_TEMPLATE
        te_tag = "<script>window.TE = " + json.dumps(te, ensure_ascii=False).replace("</", "<\\/") + ";</script>"
        te_tag += plugins_tag(p.zip if p.saves == "none" else p.path)
        html = tpl.replace("<!--TE-->", te_tag).replace("<!--HW-->", hw + ctrl_view.script_tag(p)).replace("<!--DATA-->", layout).replace("<!--ACTIONS-->", actions).replace("<!--MIXER-->", mixer)
        return html.encode("utf-8")


def plugins_tag(path):
    """15_plugin_browser: window.LP_PLUGINS (library without rows + what the open file uses). A library
    problem must not stop the editor from opening: the tab then shows the error."""
    try:
        data = plugin_lib.page_data(path)
    except Exception as ex:  # noqa: BLE001
        data = {"entries": [], "used": {}, "makers": {}, "dir": "", "error": f"{type(ex).__name__}: {ex}"}
    return "<script>window.LP_PLUGINS = " + json.dumps(data, ensure_ascii=False).replace("</", "<\\u002f") + ";</script>"


def plugins_api(what, req):
    """15_plugin_browser: capture plugins from a real export (the open file or a picked one), or save a plugin's
    names and parameters. Only library files in app\\plugins are written; never a .lpproj."""
    with LOCK:
        cur = STATE["path"]
    if what == "capture":   # source "open" / "pick" (file picker) / "picked" (the last picked one again)
        if req.get("source") == "open":
            if cur is None:
                raise lp_core.PushError("No project is open.")
            src = cur
        elif req.get("source") == "picked":
            src = STATE.get("plugin_src")
            if src is None:
                raise lp_core.PushError("No exported project was opened.")
        else:
            chosen = native_pick("open", str(cur.parent) if cur else None)
            if not chosen:
                return {"ok": False, "cancelled": True}
            src = STATE["plugin_src"] = Path(chosen).resolve()
        if req.get("list"):   # "New Plugin": what the library does not know; nothing is written
            return {"ok": True, "source": src.name, "unknown": plugin_lib.unknown(src)}
        r = plugin_lib.capture(src, req.get("label"), only=req.get("take"))
        return {"ok": True, "source": src.name, **r, "plugins": plugin_lib.page_data(cur) if cur else None}
    if what == "save":
        try:
            plugin_lib.save_entry(req.get("key"), req.get("name"), req.get("maker"), req.get("start"), req.get("params"))
        except ValueError as ex:
            return {"ok": False, "error": str(ex)}
        return {"ok": True, "plugins": plugin_lib.page_data(cur) if cur else None}
    if what == "meta":
        try:
            plugin_lib.set_meta(req.get("kind"), req.get("key"), req.get("value"))
        except ValueError as ex:
            return {"ok": False, "error": str(ex)}
        return {"ok": True, "plugins": plugin_lib.page_data(cur) if cur else None}
    if what == "archive":    # into the Archive (on) or back into the library
        try:
            r = plugin_lib.set_archived(req.get("keys"), bool(req.get("on")))
        except ValueError as ex:
            return {"ok": False, "error": str(ex)}
        return {"ok": True, **r, "plugins": plugin_lib.page_data(cur) if cur else None}
    if what == "remove":     # the library belongs to the editor, not to the project: this is immediate, undoable with "restore", changes no .lpproj
        try:
            if req.get("discard"):
                plugin_lib.discard_entry(req.get("key"))
                r = {}
            elif req.get("keys"):
                L = plugin_lib.remove_entries(req.get("keys"))
                r = {"tokens": [x["token"] for x in L], "name": ", ".join(x["name"] for x in L)}
            else:
                r = plugin_lib.remove_entry(req.get("key"))
        except ValueError as ex:
            return {"ok": False, "error": str(ex)}
        return {"ok": True, **r, "plugins": plugin_lib.page_data(cur) if cur else None}
    if what == "restore":
        try:
            if req.get("tokens"):   # last removed first: every entry lands where it was
                r = {"name": ", ".join([plugin_lib.restore_entry(t)["name"] for t in reversed(req["tokens"])][::-1])}
            else:
                r = plugin_lib.restore_entry(req.get("token"))
        except ValueError as ex:
            return {"ok": False, "error": str(ex)}
        return {"ok": True, **r, "plugins": plugin_lib.page_data(cur) if cur else None}
    raise lp_core.PushError("unknown plugins call")


def backup_api(req):
    """The pending changes of a project as files (disk_backup.py): put / clear / list / get. Nothing but the backup folder is written."""
    op, path = req.get("op"), req.get("path")
    if not isinstance(path, str) or not path:
        return {"ok": False, "error": "no project path"}
    if op == "put":
        disk_backup.put(path, req.get("record"))
        return {"ok": True}
    if op == "clear":
        disk_backup.clear(path)
        return {"ok": True}
    if op == "list":
        return {"ok": True, "items": disk_backup.older(path)}
    if op == "get":
        rec = disk_backup.get(path, req.get("id"))
        return {"ok": True, "record": rec} if rec else {"ok": False, "error": "That backup is not there any more."}
    return {"ok": False, "error": "unknown operation"}


def _refuse_view_only():
    """v0.20.007 TE-143: with a view-only project open (another Loopy build that failed the structure check) nothing is saved at all.
    Caller may hold LOCK or not: only STATE["path"] is read."""
    cur = STATE["path"]
    if cur is None:
        return
    try:
        p = lp_core.read_project(cur)
    except Exception:  # noqa: BLE001 - a project that is gone or half-written: the save itself reports that
        return
    if p.saves == "none":
        lp_core.may_save(p, new_file=True)          # raises with the reason


def _source_path(path):
    """23_save_points: a file picked INSIDE an iPad package folder (X.lpproj/Info.plist …) opens the folder."""
    path = Path(path)
    for up in (path.parent, path.parent.parent):
        if up.suffix.lower() == ".lpproj" and up.is_dir() and (up / "Info.plist").is_file() and path.is_file():
            return up
    return path


def _saveas_default(p):
    """(folder, file name) the Save-as dialog starts with. An iPad-saved source (Files zip / package folder)
    gets <name>.lpproj next to it, or <name>_TE.lpproj when that name is taken (Samuel, 2026-12-08)."""
    folder = p.path.parent
    if p.kind == "zip":
        return folder, p.path.stem + "_copy" + p.path.suffix
    name = p.name + ".lpproj"
    if (folder / name).exists():
        name = p.name + "_TE.lpproj"
    return folder, name


# ------------------------------------------------------------------ controller numbers (part of the normal save)
def numbers_check(req):
    """payload["numbers"] = [{device, controls: [{id, type, number, channel}], offsets}] or None.
    -> (entries that are fine, [{"what", "why", "kind"} for every entry that is not]).
    2026-12-14 save overhaul: a bad number entry is skipped and listed, it no longer refuses the whole save. The good
    entries are validated again as a whole before the first controller file is touched (all-or-nothing, as before)."""
    nums = req.get("numbers")
    if not nums:
        return None, []
    clean, bad = ctrl_view.filter_numbers(nums)
    skipped = [{"what": "controller number: " + w, "why": why, "kind": "error"} for w, why in bad]
    if clean:
        try:
            ctrl_view.check_numbers(clean)
        except (ValueError, OSError) as ex:   # the entries were fine one by one but not together: nothing of it is written
            skipped.append({"what": "controller numbers (all of them)", "why": str(ex), "kind": "error"})
            clean = None
    return clean, skipped


def numbers_write(nums, rep):
    """Write the validated numbers (all-or-nothing) and add result lines to a push report."""
    rep.setdefault("steps", [])
    rep.setdefault("lines", [])
    try:
        r = ctrl_view.save_numbers_batch(nums)
    except (ValueError, OSError) as ex:
        rep["steps"].append("Controller numbers NOT written: " + str(ex))
        rep["numbersError"] = str(ex)
        rep.setdefault("skipped", []).append({"what": "controller numbers (all of them)", "why": "they could not be written: " + str(ex), "kind": "error"})
        return rep
    for fn in r.get("files", []):    # read back: every file written must still be a readable controller file
        try:
            ctrl_view.CF.parse((ctrl_view.CONTROLLER_DIR / fn).read_bytes(), fn)
        except (OSError, ValueError) as ex:
            rep.setdefault("skipped", []).append({"what": "controller file " + fn, "why": "it does not read back after writing (" + str(ex) + "); the old file is kept as *.bak.tecontroller", "kind": "error"})
    rep["steps"].append("Controller numbers written: %d control(s) on %d controller(s) -> %s (old files kept as *.bak.tecontroller)"
                        % (r["controls"], r["devices"], ", ".join(r["files"])))
    rep["lines"].append("Controller files are not part of the .lpproj; they apply to every project.")
    rep["numbers"] = r
    return rep


# ------------------------------------------------------------------ the rest of a normal save (2026-12-14)
def shapes_write(req, rep):
    """payload["shapes"] = {device, shapes, crop?, hidden?} or a list of those (one per controller). Written only after the
    project save worked; each controller keeps its own .bak behaviour (ctrl_view.save_shapes). A bad controller entry is skipped and listed."""
    items = req.get("shapes")
    if not items:
        return
    items = items if isinstance(items, list) else [items]
    rep.setdefault("steps", [])
    rep.setdefault("skipped", [])
    done = []
    for it in items:
        dev = it.get("device") if isinstance(it, dict) else None
        try:
            if not isinstance(it, dict):
                raise ValueError("not a shapes entry")
            r = ctrl_view.save_shapes(dev, it.get("shapes"), it.get("crop"), it.get("hidden"))
            done.append({"device": dev, "file": r.get("file"), "count": r.get("count"), "backup": r.get("backup")})
        except (ValueError, OSError) as ex:
            rep["skipped"].append({"what": "controller shapes: " + str(dev), "why": str(ex), "kind": "error"})
    if done:
        rep["steps"].append("Controller shapes written: " + ", ".join("%s (%s shape(s), old file kept as %s)" % (d["file"], d["count"], d["backup"]) for d in done))
        rep.setdefault("lines", []).append("Controller shapes are not part of the .lpproj; they apply to every project.")
    rep["shapes"] = done


def globals_prepare(req):
    """payload["globals"] = [{path, token, edits: [...]}]: pending global-profile edits (docs/global-profiles.md).
    Runs BEFORE the project is written: every profile must still be as the page read it (token), and its current file is copied into
    archive\\ beside it (checked). Any refusal stops the whole save (PushError: nothing written, changes stay pending).
    The plans go to req["_gplans"]; globals_commit() writes after the project save, globals_abort() removes the backups."""
    items = req.get("globals")
    plans = []
    req["_gplans"] = plans
    if not items:
        return
    items = items if isinstance(items, list) else [items]
    seen = set()
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    try:
        for it in items:
            if not isinstance(it, dict) or not isinstance(it.get("path"), str):
                raise lp_core.PushError("A global-profile entry is not valid. Nothing written.")
            if not it.get("edits"):
                continue
            key = os.path.normcase(os.path.abspath(it["path"]))
            if key in seen:
                raise lp_core.PushError("The global profile %s is listed twice in this save. Nothing written." % Path(it["path"]).name)
            seen.add(key)
            if not isinstance(it.get("token"), dict):
                raise lp_core.PushError("The editor did not read %s (no check value). Reload the editor. Nothing written." % Path(it["path"]).name)
            plans.append({"item": it, "plan": global_profiles.prepare(it["path"], it["token"], stamp)})
    except BaseException:
        globals_abort(req)
        raise


def globals_abort(req):
    for p in req.pop("_gplans", None) or []:
        global_profiles.abort(p["plan"])


def _same_token(plan):
    try:
        return global_profiles._same(plan["token"], global_profiles.token_of(plan["path"]))
    except OSError:
        return False


def globals_commit(req, rep, project_path):
    """After the project save worked: write each prepared profile under its own name (backup already made). One bad edit is skipped and
    listed; a profile that cannot be written stays as it was (its backup is removed again) and is listed with the reason."""
    plans = req.pop("_gplans", None) or []
    if not plans:
        return
    rep.setdefault("steps", [])
    rep.setdefault("skipped", [])
    try:
        project = lp_core.read_project(project_path)
    except lp_core.PushError:
        project = None
    done = []
    for pl in plans:
        plan, it = pl["plan"], pl["item"]
        label = "global profile: " + Path(plan["path"]).name
        try:
            g = global_profiles.load(plan["path"])
            good = []
            for e in it.get("edits") or []:
                try:
                    global_profiles.apply_edits(g, [e], project)
                    good.append(e)
                except (lp_core.PushError, KeyError, TypeError, ValueError, AttributeError) as ex:
                    rep["skipped"].append({"what": label + ": " + str(e.get("trig") if isinstance(e, dict) else e),
                                           "why": str(ex), "kind": "error"})
            if not good:
                raise lp_core.PushError("no usable edit")
            lines, note = global_profiles.commit(plan, good, project)
            done.append({"path": str(plan["path"]), "backup": str(plan["backup"]), "lines": lines})
            if note:
                rep.setdefault("notes", []).append(note)
        except (lp_core.PushError, OSError, zipfile.BadZipFile) as ex:
            if _same_token(plan):
                global_profiles.abort(plan)           # the profile is as it was: its backup is not needed
            rep["skipped"].append({"what": label, "why": str(ex) + " The profile was not changed.", "kind": "error"})
    if done:
        rep["steps"].append("Global profiles written under their own names: " + ", ".join(Path(d["path"]).name for d in done)
                            + ". Backups in archive\\: " + ", ".join(Path(d["backup"]).name for d in done))
        rep.setdefault("lines", []).append("Global profiles are not part of the .lpproj; they changed for every project.")
    rep["globals"] = done


def extras_write(req, rep, nums, project_path):
    """Everything that belongs to a save but not into the .lpproj, written only after the project save worked."""
    # 2026-12-15: the project file is already written here. Whatever goes wrong in one of these must never turn the answer into
    # "nothing was replaced": it is listed, and the other two still run.
    for what, fn in (("controller numbers", lambda: nums and numbers_write(nums, rep)),
                     ("controller shapes", lambda: shapes_write(req, rep)),
                     ("global profiles", lambda: globals_commit(req, rep, project_path))):
        try:
            fn()
        except Exception as ex:  # noqa: BLE001
            rep.setdefault("skipped", []).append({"what": what, "why": "could not be written (%s: %s)" % (type(ex).__name__, ex), "kind": "error"})


def history_log(action, req, rep, project_path, p_after=None):
    """One CSV row per change (save_flow.log_history never raises). Adds rep["history"] = {file, rows, notes}."""
    try:
        path = Path(project_path)
        ver = save_flow.version_of_name(path.stem)
        if ver is None:
            try:
                ver = lp_push05.version_of(p_after or lp_core.read_project(path))
            except Exception:  # noqa: BLE001
                ver = None
        arch = Path(rep["archive"]).name if rep.get("archive") else ""
        extra = []
        if rep.get("numbers"):
            extra.append(("Controller numbers", "%s control(s) on %s controller(s)" % (rep["numbers"].get("controls"), rep["numbers"].get("devices"))))
        for d in rep.get("shapes") or []:
            extra.append(("Controller shapes", "%s: %s shape(s)" % (d.get("device"), d.get("count"))))
        for d in rep.get("globals") or []:
            extra.append(("Global profile", "written " + Path(d["path"]).name + "; backup archive\\" + Path(d["backup"]).name))
        if rep.get("versionNotes"):
            extra += [("Version", n) for n in rep["versionNotes"]]
        rows = save_flow.build_rows(action, path.name, ver, arch, req.get("changeLog"), scrub_display({"lines": rep.get("lines") or []})["lines"],   # v0.19 TE-94: the history file shows names too
                                    scrub_display({"skipped": rep.get("skipped") or []})["skipped"], extra)
        notes = save_flow.log_history(path, rows)
        rep["history"] = {"file": save_flow.history_name(path), "rows": len(rows), "notes": notes}
        if notes:
            rep.setdefault("notes", []).extend(notes)
    except Exception as ex:  # noqa: BLE001 - never fails a save
        rep["history"] = {"file": "", "rows": 0, "notes": [f"History not written ({type(ex).__name__}: {ex})"]}
        rep.setdefault("notes", []).append(rep["history"]["notes"][0])


def adopt(path, rep):
    """The file at `path` is the open project now (after Save new version / a Save project that changed it)."""
    pp = lp_core.read_project(path)
    STATE["path"] = Path(path)
    STATE["token"] = dict(pp.token)
    STATE["loadId"] += 1
    rep["base"] = dict(pp.token, path=str(path))
    rep["file"] = Path(path).name
    rep["path"] = str(path)
    rep["loadId"] = STATE["loadId"]
    rep["nextId"] = int(pp.meta.get("sequence", 0)) + 1
    rep["kind"] = pp.kind
    rep["recent"] = add_recent(path)
    return pp


def do_save_version(req):
    """Save new version (caller holds LOCK and has checked loadId). Order: validate the new file completely, then move the old
    one into archive\; any failure leaves the old file in place and no half-made new file (save_flow, lp_push05.push(dest=...))."""
    cur = STATE["path"]
    nums, num_skipped = numbers_check(req)
    payload = {k: req.get(k) for k in PAYLOAD_KEYS}
    payload.pop("numbers", None)
    p0 = lp_core.read_project(cur)
    lp_core.may_save(p0, new_file=True)
    keeps_old = save_flow.keeps_old(p0)       # another Loopy build: the old file stays where it is, no archive
    plan = save_flow.plan_next_version(cur)
    dest = Path(plan["path"])
    made_archive = not keeps_old and not save_flow.archive_folder(cur).exists()
    if not keeps_old:
        save_flow.ensure_archive_folder(cur)  # a folder that cannot be made stops the save BEFORE anything is written
    globals_prepare(req)                       # global profiles: still as read + backed up, or the whole save stops here
    notes = []
    vedits, vnotes = {}, []
    if plan["hadVersion"]:
        vedits, vnotes = save_flow.version_text_edits(p0, plan["version"], payload)
    else:
        vnotes = ["The file name had no version, so '_v%s' was added; the template's version text was not changed." % plan["version"]]
    if vedits:
        payload["edits"] = dict(payload.get("edits") or {}, **vedits)
    try:
        rep = lp_push05.push(cur, _page_token(req), payload, dest=dest)
    except BaseException:
        globals_abort(req)
        if made_archive:
            try:
                save_flow.archive_folder(cur).rmdir()     # the save failed: do not leave an empty folder behind
            except OSError:
                pass
        raise
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    moved, note = (None, None) if keeps_old else save_flow.archive_move(cur, stamp)
    if moved:
        _, pn = save_flow.prune_archive(dest, protect=moved)
        notes += pn
    elif note:
        notes.append(note)
    rep["skipped"] = list(rep.get("skipped") or []) + num_skipped
    rep["archive"] = str(moved) if moved else ""
    rep["backup"] = rep["archive"]
    rep["oldFile"] = {"path": str(cur), "movedToArchive": bool(moved), "archive": rep["archive"]}
    rep["keepsOld"] = keeps_old
    rep["version"] = plan["version"]
    rep["versionNotes"] = vnotes
    rep["notes"] = list(rep.get("notes") or []) + notes + vnotes
    rep["steps"] = list(rep.get("steps") or []) + ["Archive: the old file was moved to " + str(moved) if moved else
                                              "Archive: none (the old file is not changed and stays where it is)" if keeps_old else "Archive: the old file stays in place (" + (note or "?") + ")"]
    rep.pop("nothing", None)
    pp = adopt(dest, rep)
    rep["message"] = "Saved as new version %s. %s" % (dest.name, ("The old file is in archive\\: " + Path(moved).name) if moved else
                                                              "The old file was not changed." if keeps_old else "The old file could not be moved and stays where it was.")
    extras_write(req, rep, nums, dest)
    history_log("version", req, rep, dest, pp)
    return rep


def _open_project(path):
    """Read + adopt a project into STATE. Caller holds nothing. A project of another Loopy build opens too; p.saves says what may be
    saved (lp_core.may_save asks again at every save)."""
    path = _source_path(path)
    p = lp_core.read_project(path)
    with LOCK:
        STATE["path"] = path
        STATE["token"] = dict(p.token)
        STATE["loadId"] += 1
        recent = add_recent(path)
        load_id = STATE["loadId"]
    return {"ok": True, "file": path.name, "path": str(path), "build": p.build, "kind": p.kind,
            "saves": p.saves, "check": p.check, "loadId": load_id, "recent": recent}


def _globals_check_path(raw):
    path = Path(raw) if isinstance(raw, str) else None
    if not path or not ((path.name.endswith(".lpcontrolprofile.zip") and path.is_file())
                        or (path.name.endswith(".lpcontrolprofile") and path.is_dir())):
        raise lp_core.PushError("Give the path of an existing global profile (*.lpcontrolprofile folder or an exported .zip).")
    return path


def _globals_read(path, project, cur):
    g = global_profiles.load(path)
    pages = []
    if project:
        for i, pg in enumerate(global_profiles.page_map(project)):
            pages.append({"i": i, "title": pg["title"], "sid": pg["sid"],
                          "types": {t: [project.objs[w][1].get("title") or "" for w in ids] for t, ids in pg["by_type"].items()},
                          "ids": {t: list(ids) for t, ids in pg["by_type"].items()}})
    return {"ok": True, "name": g["name"], "device": g["device"], "path": str(path), "token": global_profiles.token_of(path),
            "rows": global_profiles.describe(g, project), "pages": pages, "project": cur.name if cur else None}


def globals_api(op, req):
    """R9/R11. Global profiles: `*.lpcontrolprofile` package folders or `.zip` downloads of them. They are only READ
    here (with a token: the page sends it back with its edits, so a save can tell the file changed); the write is part of a project save
    (globals_prepare / globals_commit). The open project (if any) supplies page / widget names.
    Build 2 step 1: op "all" reads every profile found in one call (the Controllers view lists them); read also returns the widget ids per page."""
    with LOCK:
        cur = STATE["path"]
    project = lp_core.read_project(cur) if cur else None
    if op == "list":
        folders = []
        if cur:
            folders = [cur.parent, cur.parent / "TEMPLATES", cur.parent.parent / "TEMPLATES", cur.parent.parent]
        found = []
        for f in folders:
            if f.is_dir():
                found += [x for x in sorted(list(f.glob("*.lpcontrolprofile.zip")) + [d for d in f.glob("*.lpcontrolprofile") if d.is_dir()])
                          if x not in found]
        return {"ok": True, "files": [str(x) for x in found], "project": cur.name if cur else None}
    if op == "all":
        items = []
        for f in globals_api("list", req)["files"]:      # list needs no project read of its own cost: it only looks at folders
            try:
                items.append(_globals_read(_globals_check_path(f), project, cur))
            except Exception as ex:  # noqa: BLE001 - one bad file is listed, the rest still load
                items.append({"ok": False, "path": f, "name": Path(f).name, "error": str(ex)})
        return {"ok": True, "items": items, "project": cur.name if cur else None}
    if op in ("pick", "pickdir"):            # the same native picker as Load… (a .lpcontrolprofile.zip file, or a .lpcontrolprofile folder)
        chosen = native_pick("globals" if op == "pick" else "globalsdir", str(cur.parent) if cur else None)
        if not chosen:
            return {"ok": False, "cancelled": True}
        return _globals_read(_globals_check_path(chosen), project, cur)
    path = _globals_check_path(req.get("path"))
    if op == "read":
        return _globals_read(path, project, cur)
    raise lp_core.PushError("unknown operation")


_PICKED = {"path": None}      # the controller file the user chose with Browse… (Add then copies exactly that file)


def _devs(req):
    d = req.get("devices")
    return [x for x in d if isinstance(x, str)] if isinstance(d, list) else []


def controllers_api(op, req):
    """The list of controllers (Controllers page): menu / remove / add (a file of the folder, or the one just picked) / pick."""
    try:
        if op == "menu":
            return dict(ctrl_view.controller_menu(_devs(req)), ok=True)
        if op == "remove":
            return dict(ctrl_view.list_remove(str(req.get("key") or ""), _devs(req)), ok=True)
        if op == "pick":
            chosen = native_pick("controller", str(ctrl_view.CONTROLLER_DIR))
            if not chosen:
                return {"ok": False, "cancelled": True}
            p = Path(chosen)
            if not p.name.lower().endswith(ctrl_view.CF.EXT) or p.stat().st_size > 64 * 1024 * 1024:
                return {"ok": False, "error": "That is not a .tecontroller file."}
            ent = ctrl_view.CF.parse(p.read_bytes(), p.name)
            _PICKED["path"] = p
            key = p.name[:-len(ctrl_view.CF.EXT)]
            return {"ok": True, "key": key, "name": ent["name"], "exists": (ctrl_view.CONTROLLER_DIR / p.name).exists()}
        if op == "add":
            if req.get("key"):
                return dict(ctrl_view.list_add(str(req["key"]), _devs(req)), ok=True)
            p = _PICKED["path"]
            if not p:
                return {"ok": False, "error": "Choose a file with Browse… first."}
            r = ctrl_view.add_controller_file(p.read_bytes(), p.name, bool(req.get("replace")))
            return dict(ctrl_view.controller_menu(_devs(req)), **r) if r.get("ok") else r
    except (ValueError, OSError, ctrl_view.CF.ControllerFileError) as ex:
        return {"ok": False, "error": str(ex)}
    return {"ok": False, "error": "unknown operation"}


# ---- v0.19 TE-94: no object number in any text the page shows. The save / preview / error texts are written with the numbers
# (the writer needs them); they are turned into names here, on the way out. The objects as they were BEFORE a save are kept so that
# a deleted thing still has its name in the result.
_DISPLAY_KEYS = ("error", "message", "lines", "ghost_lines", "warnings", "notes", "steps", "problems", "detail", "skipped")
PRE = {"path": None, "objs": {}}


def scrub_display(obj):
    if not isinstance(obj, dict):
        return obj
    keys = [k for k in _DISPLAY_KEYS if k in obj]
    if not keys or not re.search(r"#\d", json.dumps([obj[k] for k in keys], ensure_ascii=False)):
        return obj
    objs = {}
    try:
        if STATE.get("path") is not None:
            if PRE["path"] == str(STATE["path"]):
                objs.update(PRE["objs"])
            objs.update(lp_core.read_project(STATE["path"]).objs)
    except Exception:  # noqa: BLE001  (a missing / half-written file: the names of the old state still help)
        pass
    nm = lp_names.Namer(objs)
    out = dict(obj)
    for k in keys:
        out[k] = nm.scrub_all(obj[k])
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "TemplateEditor/0.6"

    def log_message(self, fmt, *a):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % a))

    def _host_ok(self):
        h = (self.headers.get("Host") or "").split(":")[0]
        return h in ("127.0.0.1", "localhost")

    def _send(self, code, body, ctype):
        # A page that reloads while a fetch is in flight closes the socket. That is normal
        # (Load/Save-as navigate away on success); do not turn it into a server traceback.
        try:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:
            self.close_connection = True

    def _json(self, obj):
        self._send(200, json.dumps(scrub_display(obj), ensure_ascii=False).encode("utf-8"), "application/json")

    def do_GET(self):
        if not self._host_ok():
            return self._send(403, b"forbidden", "text/plain")
        if self.path.split("?")[0] in ("/", "/index.html"):
            if self.headers.get("Sec-Fetch-Dest") == "document":      # the browser's own request: the zoom frame
                return self._send(200, ZOOM_HTML.encode("utf-8"), "text/html; charset=utf-8")
            try:
                if STATE["path"] is None:
                    return self._send(200, render_start_page(), "text/html; charset=utf-8")
                return self._send(200, render_page(), "text/html; charset=utf-8")
            except Exception:  # show the problem in the browser instead of a blank page
                import traceback
                page = _view_only_page()
                if page is not None:
                    traceback.print_exc()
                    return self._send(200, page, "text/html; charset=utf-8")
                return self._send(500, ("Could not read the project:\n\n" + traceback.format_exc()).encode("utf-8"), "text/plain; charset=utf-8")
        if self.path == "/api/info":
            with LOCK:
                cur = STATE["path"]
            if cur is None:
                return self._json({"hasProject": False, "recent": load_recent()})
            p = lp_core.read_project(cur)
            return self._json({"hasProject": True, "file": p.path.name, "path": str(p.path), "kind": p.kind,
                               "build": p.build, "saves": p.saves, "check": p.check, "date": p.date_s, "recent": load_recent()})
        if self.path.split("?")[0] == "/api/save_version_preview":
            # 2026-12-14: the name Save new version would give, BEFORE saving (nothing is written)
            with LOCK:
                cur = STATE["path"]
            if cur is None:
                return self._json({"ok": False, "error": "No project is open. Use Load… first."})
            try:
                r = save_flow.plan_next_version(cur)
                p = lp_core.read_project(cur)
                lp_core.may_save(p, new_file=True)
                r["keepsOld"] = save_flow.keeps_old(p)
                hits, found = save_flow.version_text_scan(p)
                r.update({"ok": True, "kind": p.kind, "textVersions": sorted(found), "textCount": len(hits),
                          "textWillChange": bool(r["hadVersion"] and len(found) == 1),
                          "loadId": STATE["loadId"]})
                return self._json(r)
            except lp_core.PushError as ex:
                return self._json({"ok": False, "error": str(ex)})
        # ---- R6: Controllers v2 view (an iframe inside the editor page) --------------------
        if self.path.split("?")[0] == "/ctrl2":
            return self._send(200, ctrl_view.v2_page().encode("utf-8"), "text/html; charset=utf-8")
        if self.path.split("?")[0] == "/ctrl2/data":      # fresh views + pictures from disk (the page-load copy goes stale)
            from urllib.parse import urlparse, parse_qs
            names = parse_qs(urlparse(self.path).query).get("d", [])
            return self._json(ctrl_view.fresh_data(names))
        if self.path.startswith("/ctrl2/img/"):
            from urllib.parse import unquote
            iname = unquote(self.path[len("/ctrl2/img/"):].split("?")[0])
            img = ctrl_view.image_bytes(iname)
            if img is None:
                return self._send(404, b"not found", "text/plain")
            ctype = "image/png" if iname.lower().endswith(".png") else "image/jpeg"
            return self._send(200, img, ctype)
        self._send(404, b"not found", "text/plain")

    def do_POST(self):
        # Read the body first, also when the request is refused: closing with unread data makes Windows
        # reset the connection, and the caller gets "connection aborted" instead of the answer.
        body_in = self.rfile.read(max(0, int(self.headers.get("Content-Length") or 0)))
        if not self._host_ok() or self.headers.get("X-TE") != "1":
            return self._send(403, b"forbidden", "text/plain")
        _PICK_REQ.gen = _PICK["gen"]
        if self.path == "/api/pick_cancel":
            cancel_picks()
            return self._json({"ok": True})
        if self.path not in ("/api/push", "/api/preview", "/api/save_mockup", "/api/save_version",
                             "/api/load", "/api/load_path", "/api/backup", "/api/save_as", "/api/ctrl_shapes",
                             "/api/globals/list", "/api/globals/read", "/api/globals/all", "/api/globals/pick", "/api/globals/pickdir", "/api/ctrl_csv", "/api/actions_csv",
                             "/api/controllers/menu", "/api/controllers/remove", "/api/controllers/pick", "/api/controllers/add",
                             "/api/plugins/capture", "/api/plugins/meta", "/api/plugins/remove", "/api/plugins/restore",
                             "/api/plugins/archive", "/api/plugins/save"):
            return self._send(404, b"not found", "text/plain")
        try:
            if self.path in ("/api/push", "/api/save_version", "/api/save_as", "/api/save_mockup", "/api/ctrl_shapes"):
                _refuse_view_only()

            if self.path == "/api/backup":
                try:    # not through _json: the page needs the kept state exactly as it was (no names put in for numbers)
                    out = backup_api(json.loads(body_in))
                except (OSError, ValueError) as ex:
                    out = {"ok": False, "error": str(ex)}
                return self._send(200, json.dumps(out, ensure_ascii=False).encode("utf-8"), "application/json")

            # ---- board preview: the page posts an empty body and no loadId ----------------------
            if self.path == "/api/save_mockup":
                with LOCK:
                    if STATE["path"] is None:
                        raise lp_core.PushError("No project is open. Use Load… first.")
                    rel, open_url = lp_board.write_board_mockup(STATE["path"])
                return self._json({"ok": True, "path": rel, "openUrl": open_url})

            # ---- R6: Save shapes (controller photo outlines; per controller, not per project) ----
            if self.path == "/api/ctrl_shapes":
                req = json.loads(body_in)
                try:
                    return self._json(ctrl_view.save_shapes(req.get("device"), req.get("shapes"), req.get("crop"), req.get("hidden")))
                except ValueError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- R9: global profiles (app-level exports, outside the project): list / read / save a COPY ----
            if self.path.startswith("/api/globals/"):
                req = json.loads(body_in or b"{}")
                try:
                    return self._json(globals_api(self.path.rsplit("/", 1)[1], req))
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- Controllers page: the list of controllers (Add… / Remove) ----
            if self.path.startswith("/api/controllers/"):
                req = json.loads(body_in or b"{}")
                return self._json(controllers_api(self.path.rsplit("/", 1)[1], req))

            # ---- Controllers page: Export as CSV (what is in the files; written next to the project file) ----
            if self.path == "/api/ctrl_csv":
                req = json.loads(body_in or b"{}")
                try:
                    with LOCK:
                        cur = STATE["path"]
                    if cur is None:
                        raise lp_core.PushError("No project is open.")
                    gfiles = globals_api("list", {})["files"]
                    if req.get("op") == "list":
                        return self._json({"ok": True, "items": ctrl_csv.choices(cur, gfiles), "project": cur.name})
                    ids = [x for x in (req.get("ids") or []) if isinstance(x, str)]
                    if not ids:
                        raise lp_core.PushError("Tick at least one profile.")
                    rows = ctrl_csv.rows_for(cur, ids, gfiles)
                    out = ctrl_csv.write(cur, rows)
                    return self._json({"ok": True, "file": out.name, "folder": str(out.parent), "rows": len(rows), "profiles": len(ids)})
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- top bar: Export actions (CSV): the open project's actions, written next to the project file ----
            if self.path == "/api/actions_csv":
                try:
                    with LOCK:
                        cur = STATE["path"]
                    if cur is None:
                        raise lp_core.PushError("No project is open.")
                    rows = actions_csv.rows_for(cur)
                    out = actions_csv.write(cur, rows)
                    return self._json({"ok": True, "file": out.name, "folder": str(out.parent), "rows": len(rows)})
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- 15_plugin_browser: capture plugins from a real export / set maker or name ----------
            if self.path.startswith("/api/plugins/"):
                req = json.loads(body_in or b"{}")
                try:
                    return self._json(plugins_api(self.path.rsplit("/", 1)[1], req))
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- Load…: open a native picker, validate, switch ---------------------------------
            if self.path == "/api/load":
                with LOCK:
                    initdir = str(STATE["path"].parent) if STATE["path"] else None
                chosen = native_pick("open", initdir)
                if not chosen:
                    return self._json({"ok": False, "cancelled": True})
                try:
                    return self._json(_open_project(Path(chosen).resolve()))
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- a click on a recent file: same checks, no dialog -------------------------------
            if self.path == "/api/load_path":
                req = json.loads(body_in)
                raw = req.get("path")
                if not isinstance(raw, str) or not raw.strip():
                    return self._json({"ok": False, "error": "No path was given."})
                try:
                    return self._json(_open_project(Path(raw.strip()).resolve()))
                except lp_core.PushError as ex:
                    return self._json({"ok": False, "error": str(ex)})

            # ---- Save as new project…: native save dialog + the SAME one Push ------------------
            if self.path == "/api/save_as":
                req = json.loads(body_in)
                with LOCK:
                    cur = STATE["path"]
                    if cur is None:
                        raise lp_core.PushError("No project is open. Use Load… first.")
                    why = _outdated(req)
                    if why:
                        raise lp_core.PushError(why)
                    token0 = dict(_page_token(req))
                cp = lp_core.read_project(cur)
                initdir, defname = _saveas_default(cp)
                chosen = native_pick("save", str(initdir), defname)
                if not chosen:
                    return self._json({"ok": False, "cancelled": True})
                target = Path(chosen).resolve()
                if target.suffix.lower() != ".lpproj":
                    target = target.with_suffix(".lpproj")
                if target == cur:
                    raise lp_core.PushError("Save as needs a different file name. Use Save project to overwrite the current file.")
                if target.exists():
                    raise lp_core.PushError("That file already exists: " + str(target) + ". Choose a new name so nothing is overwritten by the file copy.")
                nums, num_skipped = numbers_check(req)   # bad number entries are skipped + listed, before any file is made
                payload = {k: req.get(k) for k in PAYLOAD_KEYS}
                payload.pop("numbers", None)
                # 23_save_points: an iPad-saved source must not have changed since it was loaded (same rule as
                # the Push's stale check); its readable zip (cur for a normal file) is what gets copied.
                cp = lp_core.read_project(cur)
                if (cp.token["sha256"], cp.token["size"]) != (token0["sha256"], token0["size"]):
                    raise lp_core.PushError("Stale check failed: " + cur.name + " changed since the editor loaded it. Reload first. Nothing written.")
                # Create the new file as a byte copy of the open one. The buyer of this copy is
                # lp_push05.push below — the only writer — so build/stale/backup/validate still apply.
                globals_prepare(req)     # global profiles: still as read + backed up, or the whole save stops here
                try:
                    shutil.copy2(cp.zip, target)
                except BaseException:
                    globals_abort(req)
                    raise
                try:
                    token = dict(lp_core.read_project(target).token)  # the byte copy has the open file's hash
                    rep = lp_push05.push(target, token, payload, new_file=True)
                    if rep.get("nothing"):
                        rep["steps"] = ["New file created as a " + ("byte copy" if cp.kind == "zip" else "normal .lpproj zip") +
                                        " of " + cur.name + " (there were no pending edits to write)"]
                except Exception:
                    globals_abort(req)
                    target.unlink(missing_ok=True)   # only the copy we just made, never a canonical file
                    raise
                with LOCK:
                    pp = lp_core.read_project(target)
                    STATE["path"] = target
                    STATE["token"] = dict(pp.token)
                    STATE["loadId"] += 1
                    rep["base"] = dict(pp.token, path=str(target))
                    rep["file"] = target.name
                    rep["path"] = str(target)
                    rep["loadId"] = STATE["loadId"]
                    rep["recent"] = add_recent(target)
                    rep["kind"] = pp.kind
                    rep["nextId"] = int(pp.meta.get("sequence", 0)) + 1
                rep.setdefault("skipped", []).extend(num_skipped)
                rep["archive"] = ""    # Save as new project never makes an archive copy
                extras_write(req, rep, nums, target)
                history_log("saveas", req, rep, target)
                return self._json(rep)

            # ---- save mockup / preview / push: unchanged one-write-path logic -------------------
            req = json.loads(body_in)
            with LOCK:
                if STATE["path"] is None:
                    raise lp_core.PushError("No project is open. Use Load… first.")
                why = _outdated(req)
                if why:
                    raise lp_core.PushError(why)
                nums, num_skipped = numbers_check(req)   # bad number entries are skipped + listed; the good ones follow the project save
                payload = {k: req.get(k) for k in PAYLOAD_KEYS}
                payload.pop("numbers", None)          # controller files are not part of the .lpproj
                if self.path == "/api/save_version":
                    return self._json(do_save_version(req))
                if self.path == "/api/preview":       # what would be written (nothing is written)
                    pv = lp_push05.preview(STATE["path"], payload)
                    pv["skipped"] = list(pv.get("skipped") or []) + num_skipped
                    return self._json(pv)
                globals_prepare(req)                  # global profiles: still as read + backed up, or the whole save stops here
                try:
                    PRE["path"], PRE["objs"] = str(STATE["path"]), lp_core.read_project(STATE["path"]).objs   # v0.19 TE-94: names of things the save deletes
                    rep = lp_push05.push(STATE["path"], _page_token(req), payload)   # a stopped save raises: no numbers or profiles are written then
                except BaseException:
                    globals_abort(req)
                    raise
                rep["skipped"] = list(rep.get("skipped") or []) + num_skipped
                if rep.get("nothing"):
                    # 2026-12-14: "nothing to write" is a plain message, not an error. The file was not touched, so the
                    # stale token and the page's load number stay as they are.
                    rep["message"] = "No changes to write: the pending changes already match the project file." + (
                        " Nothing was written, but " + str(len(rep["skipped"])) + " item(s) were skipped (see the list)." if rep["skipped"] else "")
                    rep["steps"] = ["Project file: no changes to write (it stays as it is)"]
                    rep["lines"] = []
                else:
                    # after a successful push the file is the new truth: take its token so the next push passes the stale check
                    p = lp_core.read_project(STATE["path"])
                    STATE["token"] = dict(p.token)
                    STATE["loadId"] += 1   # the open page shows pre-push data: it must reload
                    rep["base"] = dict(p.token, path=str(STATE["path"]))
                    rep["loadId"] = STATE["loadId"]                              # 07.0: the page adopts these,
                    rep["nextId"] = int(p.meta.get("sequence", 0)) + 1           # so it can continue without a reload
                    rep["kind"] = p.kind                                         # a Files zip named .lpproj is a normal zip after a save
                extras_write(req, rep, nums, STATE["path"])
                if not rep.get("nothing") or rep.get("numbers") or rep.get("shapes") or rep.get("globals"):
                    history_log("save", req, rep, STATE["path"])
            body = rep
        except lp_core.PushError as ex:
            msg = str(ex)
            # kept: the save was stopped as a whole, nothing was written, and the page still holds every pending edit
            body = {"ok": False, "error": msg, "kept": True,
                    "reload": any(x in msg for x in ("Stale", "older", "changed since this page", "Another project is open"))}
        except Exception as ex:
            import traceback
            traceback.print_exc()
            body = {"ok": False, "error": f"Unexpected error: {ex}. Nothing was replaced.", "kept": True}
        self._json(body)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = 8770
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
        args = [a for a in args if a != str(port)]
    if len(args) > 1:
        raise SystemExit(__doc__)
    # 06.7: never two editors on one port. A second server on 8770 (different file) makes a Push land on
    # the wrong file or go stale silently - that is what happened on 2026-11-18. Take the first free port.
    free = None
    for cand in range(port, port + 20):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(("127.0.0.1", cand)); free = cand
        except OSError:
            free = None
        finally:
            s.close()
        if free:
            break
    if free is None:
        raise SystemExit(f"No free port on 127.0.0.1 between {port} and {port + 19}.")
    if free != port:
        print(f"Port {port} is busy (another editor is probably open) - using {free} instead.", flush=True)
    port = free
    if args:
        path = _source_path(Path(args[0]).resolve())
        if not (path.is_file() or path.is_dir()):
            raise SystemExit(f"File not found: {path}")
        STATE["path"] = path
        p = lp_core.read_project(path)
        print(f"Project: {path}\nBuild {p.build}, saved {p.date_s}" + {"all": "", "new": "  (another Loopy version: saves go into a new file)", "none": "  (another Loopy version, built differently: view only)"}[p.saves], flush=True)
    else:
        print("No project loaded. Use Load… in the browser (or drag a .lpproj onto start_editor.bat).", flush=True)
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}/"
    print(f"Editor: {url}   (Ctrl+C to stop)", flush=True)
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("stopped")


if __name__ == "__main__":
    main()
