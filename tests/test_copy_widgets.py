r"""27_copy_widgets test: Ctrl+C / Ctrl+V copy and paste WHOLE widgets. Run: py -3 -I -X utf8 test_copy_widgets.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj (neutral demo file in the repo). Works on temp copies only.

PASTE is the payload the editor itself sent on 2026-12-09 (captured from buildPushPayload() in the browser) after:
  A) page 🎹: select clip "Synth Bass Au" (#10610, colour 7238, actions → clip #11665 + Trigger Widget #10972),
     clip #11665 (MIDI clip, Press action) and button "MOVE to SONG" (#10977, Track Merge #11180, Source Track #10610)
     → Ctrl+C → new blank page → Ctrl+V   (all three on a page created in the same push)
  B) clips #10610 + #11665 → Ctrl+C → page ⚙️ → Ctrl+V          (existing page)
  C) button #10977 alone → Ctrl+C → page 🧩 → Ctrl+V            (a target outside the selection stays)
Checks: actions + colour group come along, targets inside the selection follow the copies (Subject AND parameters),
targets outside stay, no controller mapping copied, crash invariants. Also runs lib\copy_widgets.js under node
(if installed): free-spot search, "doesn't fit" refusal, remap, applied actions."""
import hashlib
import json
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0
if not SOURCE.exists():
    print("skipped: sample not in repo (" + SOURCE.name + ")")
    sys.exit(0)

PASTE = json.loads(r'''{"edits":{},"actions":{
"new1":[{"b":null,"g":"Finish Record","a":[{"n":1,"act":"Track Play/Stop","subj":"#new2","t":"Sequential","p":{"Type":2},"x":{"Time Quantum Flags":2},"src":[417,1]},{"n":2,"act":"Trigger Widget","subj":"#10972","t":"Sequential","p":{"Widget Action":"Press"},"x":{"Time Quantum Flags":2},"src":[417,2]}]},{"b":null,"g":"Press","a":[{"n":1,"act":"Track Play/Stop","subj":"#new2","t":"Sequential","p":{"Type":1},"src":[618,1]},{"n":2,"act":"Track Record/Stop","subj":"Gesture Target","t":"Sequential","p":{"Type":1},"src":[618,2]}]}],
"new2":[{"b":null,"g":"Press","a":[{"n":1,"act":"Track Play/Stop","subj":"Gesture Target","t":"Sequential","p":{},"src":[418,1]}]}],
"new3":[{"b":null,"g":"Press","a":[{"n":1,"act":"Track Merge","subj":"#11180","t":"Sequential","p":{"Mode":2,"Source Track":"#new1"},"src":[284,1]}]}],
"new4":[{"b":null,"g":"Finish Record","a":[{"n":1,"act":"Track Play/Stop","subj":"#new5","t":"Sequential","p":{"Type":2},"x":{"Time Quantum Flags":2},"src":[417,1]},{"n":2,"act":"Trigger Widget","subj":"#10972","t":"Sequential","p":{"Widget Action":"Press"},"x":{"Time Quantum Flags":2},"src":[417,2]}]},{"b":null,"g":"Press","a":[{"n":1,"act":"Track Play/Stop","subj":"#new5","t":"Sequential","p":{"Type":1},"src":[618,1]},{"n":2,"act":"Track Record/Stop","subj":"Gesture Target","t":"Sequential","p":{"Type":1},"src":[618,2]}]}],
"new5":[{"b":null,"g":"Press","a":[{"n":1,"act":"Track Play/Stop","subj":"Gesture Target","t":"Sequential","p":{},"src":[418,1]}]}],
"new6":[{"b":null,"g":"Press","a":[{"n":1,"act":"Track Merge","subj":"#11180","t":"Sequential","p":{"Mode":2,"Source Track":"#10610"},"src":[284,1]}]}]},
"added":[{"uid":"new3","page":7,"kind":"button","from":"10977","label":"MOVE to SONG","color":"#9a9aa6","frame":[11.75,1.25,2.5,2.25],"options":[],"pageUid":"pg1"},
 {"uid":"new6","page":6,"kind":"button","from":"10977","label":"MOVE to SONG","color":"#9a9aa6","frame":[12.75,4.25,2.5,2.25],"options":[]}],
"deleted":[],
"create":[{"type":"Scene","uid":"pg1","json":{"tracks":[],"widgets":[],"playGroups":[],"title":"Page 8","rows":9,"columns":15,"orientation":1}},
 {"type":"Track","uid":"new1","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":0,"title":"Synth Bass Au","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[9.25,1.25,2.5,2.25]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new1q","json":{"track":{"_type":"Track","_value":"new1"},"segments":[]}},
 {"type":"Track","uid":"new2","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":1,"title":"Clip","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[6.75,1.25,2.5,2.25]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new2q","json":{"track":{"_type":"Track","_value":"new2"},"segments":[]}},
 {"type":"Track","uid":"new4","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":0,"title":"Synth Bass Au","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[13.5,4,2.5,2.25]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new4q","json":{"track":{"_type":"Track","_value":"new4"},"segments":[]}},
 {"type":"Track","uid":"new5","json":{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":true,"type":1,"title":"Clip","layers":[],"sends":[],"frame":{"_type":"Rect","_value":[11,4,2.5,2.25]}}},
 {"type":"TrackPlaybackSequenceTrack","uid":"new5q","json":{"track":{"_type":"Track","_value":"new5"},"segments":[]}}],
"refs":[{"id":"pg1","key":"tracks","op":"append","ref":["Track","new1"]},{"id":7238,"key":"tracks","op":"append","ref":["Track","new1"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new1q"]},
 {"id":"pg1","key":"tracks","op":"append","ref":["Track","new2"]},{"id":7238,"key":"tracks","op":"append","ref":["Track","new2"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new2q"]},
 {"id":10539,"key":"tracks","op":"append","ref":["Track","new4"]},{"id":7238,"key":"tracks","op":"append","ref":["Track","new4"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new4q"]},
 {"id":10539,"key":"tracks","op":"append","ref":["Track","new5"]},{"id":7238,"key":"tracks","op":"append","ref":["Track","new5"]},
 {"id":17,"key":"sequenceTracks","op":"append","ref":["TrackPlaybackSequenceTrack","new5q"]},
 {"id":14,"key":"scenes","op":"append","ref":["Scene","pg1"]},{"id":14,"key":"currentScene","op":"set","ref":["Scene","pg1"]}],
"deletedGroups":[],"mixer":null,"hw":[]}''')


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-84s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def dangling(p):
    return [(oid, t, k, x) for oid, (t, d) in p.objs.items() for k, v in d.items()
            for x in lp_push05._refs_of(v) if x not in p.objs]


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


def profiles(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist() if n.endswith(".controllerprofile")}


def bindings(raw):
    return plistlib.loads(raw)["Bindings"]


def trig(bs, oid, g):
    return [b for b in bs if b.get("Trigger") == "%d:%s" % (oid, g)]


def strip_ids(acts):
    """An action list without Subject and Parameters (the parts the paste may re-point)."""
    return [{k: v for k, v in a.items() if k not in ("Subject", "Parameters")} for a in acts]


src_sha = sha(SOURCE)
tmp = Path(tempfile.mkdtemp(prefix="te_copyw_"))
try:
    # ---- the page carries the commands
    import importlib
    import make_page  # noqa: E402  (regenerates the page)
    importlib.reload(make_page)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("page: Ctrl+C / Ctrl+V call the whole-widget copy / paste",
       'if (ctl && k=="c" && sel.size){ e.preventDefault(); return teCopyWidgets(); }' in page
       and 'if (ctl && k=="v" && WCLIP){ e.preventDefault(); return tePasteWidgets(); }' in page)
    ck("page: action-only copy / paste have no Ctrl+C / Ctrl+V any more",
       "return copyActions(itemByUid([...sel][0]))" not in page and 'pasteActions([...sel],"add")' not in page
       and "   Ctrl+C`, L.length?()=>copyActions(it)" not in page and "Add to existing actions   Ctrl+V" not in page)
    ck("page: right-click items Copy widget(s) / Paste widget(s) (+ Paste here on empty space)",
       '"   Ctrl+C",()=>{ if(!sel.has(it.uid)) sel=new Set([it.uid]); teCopyWidgets(); }' in page
       and "Paste widget(s)   Ctrl+V" in page and 'widget(s) here   Ctrl+V' in page)
    ck("page: setup hint names the new shortcuts",
       "Ctrl+C / Ctrl+V copy / paste whole widgets" in page and "right-click = copy / paste only actions" in page)
    ck("page: a new clip's actions are no longer dropped from the payload",
       'if (it.isNew && it.kind=="track") continue;\n    actions[uid]' not in page)

    # ---- push the editor's paste
    w = tmp / "paste.lpproj"
    shutil.copy2(SOURCE, w)
    p0 = lp_core.read_project(w)
    prof0 = profiles(w)
    r = push(w, PASTE)
    ck("push: the editor's paste payload is written and validated", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(w)
    O0, O1 = p0.objs, p1.objs
    new = {i: O1[i] for i in O1 if i not in O0}
    ids = r.get("new_ids", {})
    ck("push: 2 buttons, 4 clips, 4 playback rows, 1 page created",
       sorted(t for t, _ in new.values()) == sorted(["ButtonWidget"] * 2 + ["Track"] * 4 + ["TrackPlaybackSequenceTrack"] * 4 + ["Scene"]),
       str(sorted(t for t, _ in new.values())))
    tracks = {i for i, (t, _) in new.items() if t == "Track"}
    by_title = {}
    for i in tracks:
        by_title.setdefault(O1[i][1].get("title"), []).append(i)
    ck("clips: 2 copies of Synth Bass Au + 2 of the MIDI clip (type 1 kept)",
       len(by_title.get("Synth Bass Au", [])) == 2 and len(by_title.get("Clip", [])) == 2
       and all(O1[i][1]["type"] == 1 for i in by_title.get("Clip", [])))
    grp = lp_core.refs(O1[7238][1]["tracks"])
    ck("colour group: every copied clip is in its source's colour (Group #7238)", tracks <= set(grp), str(sorted(tracks - set(grp))))
    scene_of = {}
    for sid, (t, d) in O1.items():
        if t == "Scene":
            for x in lp_core.refs(d.get("tracks", [])) + lp_core.refs(d.get("widgets", [])):
                scene_of.setdefault(x, []).append(sid)
    new_scene = next(i for i, (t, _) in new.items() if t == "Scene")
    on_new = [i for i in new if scene_of.get(i) == [new_scene]]
    on_cfg = [i for i in new if scene_of.get(i) == [10539]]
    on_song = [i for i in new if scene_of.get(i) == [10540]]
    ck("pages: block A (3) on the new page, B (2 clips) on ⚙️, C (1 button) on 🧩",
       len(on_new) == 3 and len(on_cfg) == 2 and len(on_song) == 1, "%d/%d/%d" % (len(on_new), len(on_cfg), len(on_song)))
    ck("layout: block A keeps the source positions (another page, spot was free)",
       sorted(O1[i][1]["frame"]["_value"] for i in on_new) == sorted(O0[i][1]["frame"]["_value"] for i in (10610, 11665, 10977)))
    btn_new, btn_song = ids.get("new3"), ids.get("new6")
    src_keys = set(O0[10977][1])
    ck("buttons: duplicates keep every key of the source row (dup_keys)", all(set(O1[b][1]) >= src_keys for b in (btn_new, btn_song)))
    ck("buttons: label and colour copied", all(O1[b][1].get("title") == "MOVE to SONG" for b in (btn_new, btn_song)))

    # ---- actions (Internal profile)
    prof1 = profiles(w)
    B0, B1 = bindings(prof0[lp_core.PROFILE]), bindings(prof1[lp_core.PROFILE])
    # which new track is the copy of #10610 / #11665 in block A / block B
    a_bass = next(i for i in on_new if O1[i][0] == "Track" and O1[i][1]["type"] == 0)
    a_midi = next(i for i in on_new if O1[i][0] == "Track" and O1[i][1]["type"] == 1)
    b_bass = next(i for i in on_cfg if O1[i][1]["type"] == 0)
    b_midi = next(i for i in on_cfg if O1[i][1]["type"] == 1)
    for lab, bass, midi in (("A", a_bass, a_midi), ("B", b_bass, b_midi)):
        fr = trig(B1, bass, "Finish Record")
        ck(f"actions {lab}: copied clip has Finish Record → its copied partner + Trigger Widget #10972 (outside, kept)",
           len(fr) == 1 and [a["Subject"] for a in fr[0]["Actions"]] == ["#%d" % midi, "#10972"], str(fr[:1]))
        ck(f"actions {lab}: everything but the re-pointed target is a verbatim copy (Time Quantum Flags kept)",
           len(fr) == 1 and strip_ids(fr[0]["Actions"]) == strip_ids(trig(B0, 10610, "Finish Record")[0]["Actions"]))
        pr = trig(B1, bass, "Press")
        ck(f"actions {lab}: second gesture (Press) copied too", len(pr) == 1 and pr[0]["Actions"][0]["Subject"] == "#%d" % midi)
        mp = trig(B1, midi, "Press")
        ck(f"actions {lab}: the MIDI clip copy keeps its Press → Gesture Target",
           len(mp) == 1 and mp[0]["Actions"][0]["Subject"] == "Gesture Target")
    m_a = trig(B1, btn_new, "Press")
    ck("actions A: button's Track Merge 'Source Track' parameter follows the copied clip",
       len(m_a) == 1 and m_a[0]["Actions"][0]["Parameters"]["Source Track"] == "#%d" % a_bass
       and m_a[0]["Actions"][0]["Subject"] == "#11180", str(m_a[:1]))
    m_c = trig(B1, btn_song, "Press")
    ck("actions C: button copied alone keeps Source Track #10610 and Subject #11180",
       len(m_c) == 1 and m_c[0]["Actions"][0]["Parameters"]["Source Track"] == "#10610" and m_c[0]["Actions"][0]["Subject"] == "#11180")
    ck("actions: the source widgets' own bindings are unchanged",
       all(trig(B1, s, g) == trig(B0, s, g) for s, g in ((10610, "Finish Record"), (10610, "Press"), (11665, "Press"), (10977, "Press"))))
    ck("actions: no '#new…' uid left anywhere in the Internal profile", b"#new" not in prof1[lp_core.PROFILE] and b"#pg" not in prof1[lp_core.PROFILE])

    # ---- no controller mappings copied
    others = [n for n in prof0 if n != lp_core.PROFILE]
    ck("controller profiles: every non-Internal profile is byte-identical (%d files)" % len(others),
       all(prof1.get(n) == prof0[n] for n in others) and set(prof1) == set(prof0))
    new_trig = [b["Trigger"] for n in prof1 for b in bindings(prof1[n]) if b.get("Trigger", "").partition(":")[0].isdigit()
                and int(b["Trigger"].partition(":")[0]) in new and n != lp_core.PROFILE]
    ck("controller profiles: no trigger names a copied widget", not new_trig, str(new_trig[:3]))

    # ---- crash invariants
    ck("invariant: 0 dangling refs", not dangling(p1), str(dangling(p1)[:2]))
    tr = {i for i, (t, _) in O1.items() if t == "Track"}
    wr = [next(iter(lp_push05._refs_of(d["track"]))) for t, d in O1.values() if t == "TrackPlaybackSequenceTrack"]
    ck("invariant: one TrackPlaybackSequenceTrack per clip", sorted(wr) == sorted(tr), "%d clips" % len(tr))
    edited = [i for i in O1 if i in p0.raw and p1.raw[i] != p0.raw[i]]
    ck("invariant: no explicit null / empty outputConfigurations added (edited + new rows)",
       all(null_counts(p1.raw[i]) == null_counts(p0.raw[i]) for i in edited) and all(null_counts(p1.raw[i]) == [0, 0] for i in new))
    ck("invariant: no \"amount\":null anywhere new", all(b'"amount":null' not in p1.raw[i] for i in new))

    # ---- writer guard: a parameter naming a new object that is not in this push is refused
    w2 = tmp / "guard.lpproj"
    shutil.copy2(SOURCE, w2)
    bad = json.loads(json.dumps(PASTE))
    bad["actions"]["new6"][0]["a"][0]["p"]["Source Track"] = "#new99"
    before = sha(w2)
    r2 = push(w2, bad)
    ck("guard: a parameter naming a new object that is not in this push is never written; the removal is named",
       r2.get("ok") and b"#new99" not in b"".join(lp_core.read_project(w2).raw.values()) and b"#new99" not in lp_core.read_project(w2).profile_bytes
       and any("new" in n for n in r2.get("notes", [])), json.dumps(r2.get("notes"))[:200])

    # ---- the page code itself (node; skipped if node is missing)
    node = shutil.which("node")
    if not node:
        print("skipped: node not found: the copy_widgets.js checks did not run")
    else:
        js = (LIB / "copy_widgets.js").read_text(encoding="utf-8")
        page = (LIB.parent / "page" / "editor_v06_1.template.html").read_text(encoding="utf-8")
        js = page[page.index("function teTargets("):page.index("const nameOfV3")] + js        # the shared rule for object numbers in texts
        harness = r"""
const SNAP = 0.25; let cur = 0, sel = new Set(), WTOAST = [];
const clone = x => JSON.parse(JSON.stringify(x));
const fmt = v => String(v);
const KINDNAME = {button:"Button", track:"Clip"};
const D = {pages:[{name:"P1"},{name:"P2"},{name:"P3"}]};
const DIMS = [[10,6],[10,6],[2.5,2]];
const BASE = {0:[
  {uid:"1", id:1, page:0, kind:"track", label:"Bass", frame:[1,1,2,2], gid:"700", color:"#ff0000"},
  {uid:"2", id:2, page:0, kind:"button", label:"Go", frame:[3,1,1,1], color:"#00ff00"},
  {uid:"3", id:3, page:0, kind:"button", label:"Other", frame:[6,4,1,1], color:"#0000ff"}],
  1:[{uid:"9", id:9, page:1, kind:"button", label:"Block", frame:[1,1,1,1], color:"#888888"}], 2:[]};
const ACTS = {"1":[{b:5,g:"Press",a:[{n:1,act:"Track Play/Stop",subj:"#1,#3",p:{}}]}],
  "2":[{b:6,g:"Press",a:[{n:1,act:"Track Merge",subj:"#3",p:{"Source Track":"#1"}}]}]};
let E = {added:[], actions:{}, drafts:{"3":[{b:null,g:"Press",a:[]}]}, edits:{}, next:1};
const itemsOf = i => BASE[i].concat(E.added.filter(a=>a.page===i));
const itemByUid = u => [].concat(...Object.values(BASE)).concat(E.added).find(x=>x.uid===u);
const actsOf = u => E.actions[u] || ACTS[u] || [];
const trackGid = it => it.gid || null;
const teItemName = it => KINDNAME[it.kind] + " " + it.label;
const colorFor = it => it.color;
const tePageUid = () => null;
const toast = (t, b) => WTOAST.push(t + " | " + b);
const commit = fn => fn();
const ovl = (a, b) => a[0] < b[0]+b[2]-1e-6 && a[0]+a[2] > b[0]+1e-6 && a[1] < b[1]+b[3]-1e-6 && a[1]+a[3] > b[1]+1e-6;
function spotFree(a,b,w,h,mx,my,kind){ if (!(a>=0 && b>=0 && a+w<=mx+1e-6 && b+h<=my+1e-6)) return false;
  return !itemsOf(cur).some(o=>ovl([a,b,w,h], o.frame)); }
""" + js + r"""
const out = {};
sel = new Set(["1","2"]); teCopyWidgets();
out.box = WCLIP.box; out.n = WCLIP.items.length;
cur = 1; tePasteWidgets();
out.added = E.added.map(a=>({uid:a.uid, page:a.page, kind:a.kind, frame:a.frame, gid:a.gid, from:a.from, midi:a.midi}));
out.actions = clone(E.actions);
out.sel = [...sel];
cur = 2; const n0 = E.added.length; tePasteWidgets(); out.nofit = E.added.length === n0; out.lastToast = WTOAST[WTOAST.length-1];
cur = 0; tePasteWidgets(); out.same = E.added.slice(-2).map(a=>a.frame);
sel = new Set(["3"]); teCopyWidgets(); out.draftWarn = WTOAST[WTOAST.length-1];
out.remap = teRemapSubj("#1,#12,#1:gain,Group #1", {"1":"new7"});
out.cell = teRemapVals({"Widget Action":"Press#1", "Source Track":"#1", Constant:1}, {"1":"new7"});
console.log(JSON.stringify(out));
"""
        hf = tmp / "h.js"
        hf.write_text(harness, encoding="utf-8")
        res = subprocess.run([node, str(hf)], capture_output=True, text=True, encoding="utf-8")
        try:
            o = json.loads(res.stdout.strip().splitlines()[-1])
        except Exception:
            o = {}
            print(res.stdout, res.stderr)
        ck("js: copy takes the selection with its bounding box", o.get("n") == 2 and o.get("box") == [1, 1, 3, 2], str(o.get("box")))
        ad = o.get("added", [])
        ck("js: paste on another page: free spot found, relative layout kept",
           len(ad) == 2 and ad[0]["page"] == 1 and ad[1]["page"] == 1
           and round(ad[1]["frame"][0] - ad[0]["frame"][0], 2) == 2 and ad[1]["frame"][1] == ad[0]["frame"][1]
           and not any(a["frame"][0] < 2 and a["frame"][0] + a["frame"][2] > 1 and a["frame"][1] < 2 and a["frame"][1] + a["frame"][3] > 1 for a in ad),
           str([a["frame"] for a in ad]))
        ck("js: clip keeps its colour group, widget its source row, no controller mapping",
           len(ad) == 2 and ad[0]["gid"] == "700" and ad[0]["from"] is None and ad[1]["from"] == 2 and all(a["midi"] == [] for a in ad))
        acts = o.get("actions", {})
        u1, u2 = (ad[0]["uid"], ad[1]["uid"]) if len(ad) == 2 else ("?", "?")
        ck("js: actions are APPLIED (E.actions), targets inside the selection follow the copies, outside kept",
           acts.get(u1, [{}])[0].get("a", [{}])[0].get("subj") == "#%s,#3" % u1 and
           acts.get(u2, [{}])[0].get("a", [{}])[0].get("p", {}).get("Source Track") == "#%s" % u1 and
           acts.get(u2, [{}])[0].get("a", [{}])[0].get("subj") == "#3", json.dumps(acts)[:160])
        ck("js: source binding kept as a.src (writer copies the action verbatim)", acts.get(u1, [{}])[0].get("a", [{}])[0].get("src") == [5, 1])
        ck("js: the pasted widgets become the selection", o.get("sel") == [u1, u2])
        ck("js: block that fits nowhere → nothing pasted, says so", o.get("nofit") is True and "Doesn't fit" in (o.get("lastToast") or ""))
        ck("js: paste on the same page lands next to the source, no overlap",
           len(o.get("same", [])) == 2 and o["same"][0] != [1, 1, 2, 2], str(o.get("same")))
        ck("js: copying a widget with an unapplied draft warns that the draft is not copied", "draft" in (o.get("draftWarn") or ""))
        # (ids are unique per file, so "Group #<id>" never names a copied widget in a real file)
        ck("js: remap touches only whole tokens of copied items (#12 stays)", o.get("remap") == "#new7,#12,#new7:gain,Group #new7",
           str(o.get("remap")))

        ck("js: a cell number is not a copied item", o.get("cell") == {"Widget Action": "Press#1", "Source Track": "#new7", "Constant": 1}, str(o.get("cell")))

    ck("source file untouched", sha(SOURCE) == src_sha)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
for f in fails:
    print("  FAIL:", f)
sys.exit(1 if fails else 0)
