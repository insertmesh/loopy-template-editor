r"""24_ui_fixes test: Delete page from the editor. Run: py -3 -I -X utf8 test_page_delete.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj (25_fixes; first written for TEMPLATES\Base\Editor_Base.lpproj, which
still works as an argument). Adds 2 pages to a copy with the payload the editor itself sent (new page A: button +
slider + 2 clips, new page B: one button), then deletes pages through the same Push payload the editor's "Delete page"
sends (deletedScenes + withClips). Also runs lib\page_delete.js under node (if installed) to check the payload it
builds. Works on temp copies only."""
import hashlib
import json
import plistlib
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

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"   # 25_fixes: neutral demo file in the repo
fails, total = [], 0
# a clean git copy has no TEMPLATES folder: skip
_missing = [f.name for f in (SOURCE,) if not f.exists()]
if _missing:
    print("skipped: samples not in repo (" + ", ".join(_missing) + ")")
    sys.exit(0)

# what the editor sent on 2026-12-08 to make pages 2 + 3 on Editor_Base (captured from buildPushPayload())
SETUP = json.loads(r'''{"edits":{},"actions":{},"added":[
 {"uid":"new1","page":1,"kind":"button","from":null,"label":"","color":"#888888","frame":[0,0,1,1],"pageUid":"pg1"},
 {"uid":"new2","page":1,"kind":"slider","from":null,"label":"","color":"#888888","frame":[2,0,0.5,2],"style":"fader","pageUid":"pg1"},
 {"uid":"new5","page":2,"kind":"button","from":null,"label":"","color":"#888888","frame":[1,1,1,1],"pageUid":"pg2"}],
 "deleted":[],
 "create":[
 {"type":"Scene","uid":"pg1","json":{"tracks":[],"widgets":[],"playGroups":[],"title":"Page 2","rows":3,"columns":5,"orientation":1}},
 {"type":"Scene","uid":"pg2","json":{"tracks":[],"widgets":[],"playGroups":[],"title":"Page 3","rows":3,"columns":5,"orientation":1}},
 {"type":"Track","uid":"new3","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":0,"title":"Colour #2","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[1,0,1,1]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new3q","json":{"track":{"_type":"Track","_value":"new3"},"segments":[]}},
 {"type":"Track","uid":"new4","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":0,"title":"Colour #2","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[1,1,1,1]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new4q","json":{"track":{"_type":"Track","_value":"new4"},"segments":[]}}],
 "refs":[
 {"id":"pg1","key":"tracks","op":"append","ref":["Track","new3"]},{"id":2,"key":"tracks","op":"append","ref":["Track","new3"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new3q"]},
 {"id":"pg1","key":"tracks","op":"append","ref":["Track","new4"]},{"id":2,"key":"tracks","op":"append","ref":["Track","new4"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new4q"]},
 {"id":14,"key":"scenes","op":"append","ref":["Scene","pg1"]},{"id":14,"key":"currentScene","op":"set","ref":["Scene","pg1"]},
 {"id":14,"key":"scenes","op":"append","ref":["Scene","pg2"]}],
 "deletedGroups":[],"mixer":null,"hw":[]}''')


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-80s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def refused_if_nothing_written(r):
    """2026-12-14 save overhaul: a bad item is now SKIPPED and listed (ok, file untouched) instead of refusing the whole
    save. These checks assert "that item is not written, the file is unchanged", so a result that wrote nothing but
    skipped something counts as the old refusal (the reasons are the old messages)."""
    if r.get("ok") and r.get("nothing") and r.get("skipped"):
        raise lp_core.PushError("; ".join(s["why"] for s in r["skipped"]))
    return r


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return refused_if_nothing_written(lp_push05.push(w, dict(p.token), payload, log=lambda *_: None))
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def dangling(p):
    return [(oid, t, k, x) for oid, (t, d) in p.objs.items() for k, v in d.items()
            for x in lp_push05._refs_of(v) if x not in p.objs]


def scenes(p):
    proj = next(d for t, d in p.objs.values() if t == "Project")
    return lp_core.refs(proj["scenes"])


def null_counts(raw):
    n = [0, 0]

    def walk(v):
        if v is None:
            n[0] += 1
        elif isinstance(v, dict):
            for k, x in v.items():
                if k == "outputConfigurations" and x == {}:
                    n[1] += 1
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(json.loads(raw))
    return n


def invariants(label, p0, p1):
    ck(label + ": 0 dangling refs", not dangling(p1), str(dangling(p1)[:2]))
    tr = {i for i, (t, _) in p1.objs.items() if t == "Track"}
    wr = [next(iter(lp_push05._refs_of(d["track"]))) for t, d in p1.objs.values() if t == "TrackPlaybackSequenceTrack"]
    ck(label + ": one TrackPlaybackSequenceTrack per clip", sorted(wr) == sorted(tr), "%d clips" % len(tr))
    edited = [i for i in p1.objs if i in p0.raw and p1.raw[i] != p0.raw[i]]
    ck(label + ": no explicit null / empty outputConfigurations added",
       all(null_counts(p1.raw[i]) == null_counts(p0.raw[i]) for i in edited), "%d rows edited" % len(edited))


src_sha = sha(SOURCE)
tmp = Path(tempfile.mkdtemp(prefix="te_pgdel_"))
try:
    # ---- server passes the flag through
    import editor_server  # noqa: E402
    ck("server PAYLOAD_KEYS forwards deletedScenes + withClips + orphanClips",
       all(k in editor_server.PAYLOAD_KEYS for k in ("deletedScenes", "withClips", "orphanClips")))

    # ---- the page carries the command
    import importlib
    import make_page  # noqa: E402  (regenerates the page)
    importlib.reload(make_page)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("generated page has the Delete page command, Changes remove and save counter",
       "function teDeletePage(" in page and 'uid.indexOf("__ds") === 0' in page and "function teKeepPage(" in page and "removed when you save, with the page's Project.scenes entry" in page)
    ck("generated page has the wrapping top bar", "#top{flex-wrap:wrap" in page)

    # ---- 3-page file
    base = tmp / "base3.lpproj"
    shutil.copy2(SOURCE, base)
    r = push(base, SETUP)
    ck("setup: editor payload makes pages 2 + 3 (button, slider, 2 clips / 1 button)", r.get("ok"), r.get("error", ""))
    p0 = lp_core.read_project(base)
    sc = scenes(p0)
    n0 = len(scenes(lp_core.read_project(SOURCE)))
    ck("setup: 2 pages added", len(sc) == n0 + 2, str(sc))
    first, (s2, s3) = sc[:-2], sc[-2:]      # the source's own pages, new page A, new page B
    O = p0.objs
    clips2 = lp_core.refs(O[s2][1]["tracks"])
    ck("setup: page 2 holds 2 widgets and 2 clips, page 3 1 widget and no clip",
       len(lp_core.refs(O[s2][1]["widgets"])) == 2 and len(clips2) == 2 and
       len(lp_core.refs(O[s3][1]["widgets"])) == 1 and not lp_core.refs(O[s3][1]["tracks"]))
    invariants("setup", lp_core.read_project(SOURCE), p0)

    # ---- refusals leave the file untouched
    h0 = sha(base)
    for label, pl in [("page with clips without withClips (= Cancel path) is refused", {"deletedScenes": [s2]}),
                      ("a widget id as page id is refused", {"deletedScenes": [lp_core.refs(O[s3][1]["widgets"])[0]]}),
                      ("a page id that is no number is refused", {"deletedScenes": ["abc"]})]:
        r = push(base, pl)
        ck(label, not r.get("ok") and sha(base) == h0, (r.get("error") or "")[:70])

    every = tmp / "every.lpproj"    # v0.21: what can be deleted is; the page that cannot go is left out and named
    shutil.copy2(base, every)
    r = push(every, {"deletedScenes": sc, "withClips": True})
    ck("deleting every page: the last one stays and is named", r.get("ok") and len(r.get("skipped", [])) >= 1 and len(scenes(lp_core.read_project(every))) >= 1 and sha(base) == h0, str(r.get("skipped"))[:200])

    # ---- delete page 2 with its clips (the editor's payload: other keys empty)
    w = tmp / "del2.lpproj"
    shutil.copy2(base, w)
    pl = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "deletedGroups": [],
          "mixer": None, "hw": [], "deletedScenes": [s2], "withClips": True}
    r = push(w, pl)
    ck("delete page 2 + its 2 clips: pushed", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(w)
    ck("page A gone from Project.scenes and the file", scenes(p1) == first + [s3] and s2 not in p1.objs)
    ck("its 2 widgets and 2 clips gone",
       not any(x in p1.objs for x in lp_core.refs(O[s2][1]["widgets"]) + clips2))
    ck("colour #2 no longer lists the deleted clips",
       not set(clips2) & set(lp_core.refs(p1.objs[2][1].get("tracks"))))
    ck("the other pages and their widgets byte-identical",
       all(p1.raw[i] == p0.raw[i] for s in first + [s3] for i in [s] + lp_core.refs(O[s][1]["widgets"])))
    invariants("after delete with clips", p0, p1)

    # ---- optional tick box: a clip on no page (made like the editor makes a clip, minus the page ref)
    orph0 = editor_server.orphan_clip_count(p1)
    ck("server counts the clips on no page (none in the sample)", orph0 == editor_server.orphan_clip_count(p0))
    orph = {"create": [c for c in SETUP["create"] if c["uid"] in ("new3", "new3q")],
            "refs": [r for r in SETUP["refs"] if r["ref"][1] in ("new3", "new3q") and r["id"] != "pg1"]}
    r = push(w, orph)
    p1o = lp_core.read_project(w)
    ck("setup: one clip on no page added", r.get("ok") and editor_server.orphan_clip_count(p1o) == orph0 + 1, r.get("error", ""))
    p1 = p1o

    # ---- delete page B (no clips) + tick box: withClips not needed; then only the source's own pages are left
    r = push(w, {"deletedScenes": [s3], "orphanClips": True})
    p2 = lp_core.read_project(w)
    ck("delete page B (no clips) without withClips: pushed", r.get("ok") and scenes(p2) == first, r.get("error", ""))
    ck("tick box (orphanClips): the clips on no page are gone too, the other pages' clips stay",
       editor_server.orphan_clip_count(p2) == 0 and
       {i for i, (t, _) in p2.objs.items() if t == "Track"} == {x for s in first for x in lp_core.refs(p2.objs[s][1]["tracks"])})
    invariants("after delete without clips", p1, p2)
    h = sha(w)
    r = push(w, {"deletedScenes": first, "withClips": True})
    ck("deleting all remaining pages: one stays and is named", r.get("ok") and len(r.get("skipped", [])) >= 1 and len(scenes(lp_core.read_project(w))) >= 1, str(r)[:200])

    # ---- 25_fixes: "Copy this page" with a button grid / clip slicer whose row has no "titles" / "radioStyle"
    # (Loopy leaves default keys out: Editor_Base page 1 has both). The page sends each widget as an added
    # item with from = its id and pageUid = the new page (teAddPage "copy" + buildPushPayload).
    import sqlite3
    import zipfile
    cp = tmp / "copy.lpproj"
    shutil.copy2(SOURCE, cp)
    pc = lp_core.read_project(cp)
    grid = next((i for i, (t, _) in sorted(pc.objs.items()) if t == "ButtonGridWidget"), None)
    slicer = next((i for i, (t, _) in sorted(pc.objs.items()) if t == "ClipSlicerWidget"), None)
    if grid is None or slicer is None:
        print("skipped: no button grid / clip slicer in this file: the copy-page checks did not run")
    else:
        db = tmp / "copy.sqlite"
        with zipfile.ZipFile(cp) as z:
            db.write_bytes(z.read("Project.sqlite"))
        con = sqlite3.connect(db)
        for oid, key in ((grid, "titles"), (slicer, "radioStyle")):
            if key in pc.objs[oid][1]:
                con.execute("update objects set contents=? where id=?", (lp_push05._del_field(pc.raw[oid], key), oid))
        con.commit()
        con.close()
        cp2 = tmp / "copy2.lpproj"
        lp_push05.lpproj_zip.repack(cp, cp2, {"Project.sqlite": db.read_bytes()})
        pc = lp_core.read_project(cp2)
        ck("setup: a button grid without titles and a clip slicer without radioStyle (like Editor_Base)",
           "titles" not in pc.objs[grid][1] and "radioStyle" not in pc.objs[slicer][1])
        # the whole page that holds both, else just the two widgets
        src_page = next((s for s in scenes(pc) if {grid, slicer} <= set(lp_core.refs(pc.objs[s][1]["widgets"]))), None)
        items = [grid, slicer] if src_page is None else lp_core.refs(pc.objs[src_page][1]["widgets"])
        kinds = lp_core.WIDGET_TYPES      # file type -> the page's kind
        sd = pc.objs[src_page or scenes(pc)[0]][1]
        payload = {"create": [{"type": "Scene", "uid": "pg1", "json": {"tracks": [], "widgets": [], "playGroups": [],
                   "title": "Page copy", "rows": sd["rows"], "columns": sd["columns"], "orientation": 1}}],
                   "refs": [{"id": next(i for i, (t, _) in pc.objs.items() if t == "Project"), "key": "scenes",
                             "op": "append", "ref": ["Scene", "pg1"]}],
                   "added": [{"uid": "np%d" % n, "page": len(scenes(pc)), "pageUid": "pg1", "kind": kinds[pc.objs[w][0]],
                              "from": str(w), "label": pc.objs[w][1].get("title") or "",
                              "frame": lp_core.ref_rect(pc.objs[w][1])} for n, w in enumerate(items)]}
        r = push(cp2, payload)
        ck("Copy this page (%d widgets incl. the grid and the slicer): pushed" % len(items), r.get("ok"), r.get("error", "")[:160])
        if r.get("ok"):
            pn = lp_core.read_project(cp2)
            new = r["new_ids"]
            ng, ns = new.get("np%d" % items.index(grid)), new.get("np%d" % items.index(slicer))
            ck("the copies keep the source rows' keys (no titles / radioStyle invented)",
               set(pn.objs[ng][1]) == set(pc.objs[grid][1]) and set(pn.objs[ns][1]) == set(pc.objs[slicer][1]))
            invariants("after copy page", pc, pn)

    # ---- the page code's payload (node; skipped if node is missing)
    node = shutil.which("node")
    if not node:
        print("skipped: node not found: the page_delete.js payload checks did not run")
    else:
        js = (LIB / "page_delete.js").read_text(encoding="utf-8")
        harness = r"""
let E = {edits:{}, added:[], deletedScenes:[]}, cur = 0, undoS = [];
const window = {TE:{orphanClips:3}};
const D = {pages:[{name:"P1",sid:7},{name:"P2",sid:152},{name:"P3",sid:153},{name:"New",isNew:true,uid:"pg1"}]};
const BASE = [[{uid:"a",kind:"button"}],[{uid:"b",kind:"button"},{uid:"c",kind:"slider"},{uid:"t1",kind:"track"},{uid:"t2",kind:"track"}],[{uid:"d",kind:"button"}],[]];
const snap = ()=>JSON.stringify(E);
function commit(fn){ undoS.push(snap()); fn(); }
function undo(){ E = JSON.parse(undoS.pop()); }
function changes(){ return []; }
function buildPushPayload(){ return {edits:{b:{frame:[0,0,1,1]}, a:{frame:[1,1,1,1]}}, actions:{c:[]}, deleted:["b","d"]}; }
function render(){} function tePageMenu(){} function mxMenu(){} function toast(){} function show(i){ cur = i; }
function closeModal(){} const esc = s=>String(s);
const els = {}; const document = {getElementById: id => els[id] || (els[id] = {style:{}, set innerHTML(v){ this.h = v; }, get innerHTML(){ return this.h; }}),
  querySelectorAll: ()=>[]};
""" + js + r"""
const out = {};
// stage P2 the way the confirm button does
teDeletePage(1); out.dlg = document.getElementById("mbox").innerHTML; document.getElementById("dporph").checked = true;
document.getElementById("dpgo").onclick && document.getElementById("dpgo").onclick();
out.staged = E.deletedScenes; out.p = buildPushPayload(); out.rows = changes().map(c=>c.t);
teKeepPage("__ds152"); out.kept = E.deletedScenes.length;
document.getElementById("dporph").checked = false; teDeletePage(2); out.dlg3 = document.getElementById("mbox").innerHTML;
E.deletedScenes = [{sid:"153", name:"P3", clips:0, widgets:1}]; out.p3 = buildPushPayload();
E.deletedScenes = [{sid:"152",name:"P2",clips:2,widgets:2},{sid:"153",name:"P3",clips:0,widgets:1}];
teDeletePage(0); out.last = document.getElementById("mbox").innerHTML;
E.deletedScenes = []; E.added = [{uid:"n1", page:2}]; teDeletePage(2); out.fresh = document.getElementById("mbox").innerHTML;
console.log(JSON.stringify(out));
"""
        hf = tmp / "h.js"
        hf.write_text(harness, encoding="utf-8")
        res = subprocess.run([node, str(hf)], capture_output=True, text=True, encoding="utf-8")
        ok = res.returncode == 0
        ck("page_delete.js runs", ok, res.stderr[-200:])
        if ok:
            o = json.loads(res.stdout.strip().splitlines()[-1])
            ck("confirmation names the page and counts 2 widgets / 2 clips",
               '"P2"' in o["dlg"] and "<b>2</b> widget(s) and <b>2</b> clip(s)" in o["dlg"] and "Delete the page and its 2 clip(s)" in o["dlg"])
            ck("hint only says: delete the page in Loopy to keep the clips",
               "To keep the clips, delete the page in Loopy instead." in o["dlg"] and "another page" not in o["dlg"] and "move clips" not in o["dlg"])
            ck("tick box offered with the count of clips on no page", 'id="dporph"' in o["dlg"] and "<b>3</b> clip(s) that sit on no page" in o["dlg"])
            ck("page without clips: simple confirm, no keep-clips hint", "Delete the page</button>" in o["dlg3"] and "To keep the clips" not in o["dlg3"])
            ck("staged as one Changes row (tick box kept)", o["staged"] == [{"sid": "152", "name": "P2", "clips": 2, "widgets": 2, "orphans": 3}] and
               o["rows"] == ['Delete page "P2"'])
            ck("payload: deletedScenes [152] + withClips + orphanClips, edits/actions/deletes of that page dropped",
               o["p"]["deletedScenes"] == [152] and o["p"].get("withClips") is True and o["p"].get("orphanClips") is True
               and list(o["p"]["edits"]) == ["a"] and o["p"]["actions"] == {} and o["p"]["deleted"] == ["d"])
            ck("↶ in Changes (keep page) unstages it", o["kept"] == 0)
            ck("page without clips, box not ticked: no withClips / orphanClips flag",
               o["p3"]["deletedScenes"] == [153] and "withClips" not in o["p3"] and "orphanClips" not in o["p3"])
            ck("last remaining page: refusal, no Delete button", "last page" in o["last"] and "dpgo" not in o["last"])
            ck("page with unsaved new items: refusal", "not saved yet" in o["fresh"] and "dpgo" not in o["fresh"])
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d/%d passed" % (total - len(fails), total))
sys.exit(1 if fails else 0)
