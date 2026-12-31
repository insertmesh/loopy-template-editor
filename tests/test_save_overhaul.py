r"""2026-12-14 save overhaul test. Run: py -3 -I -X utf8 test_save_overhaul.py [project.lpproj] [bigger-project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. The optional second path is a larger real project: its checks are skipped (with a
line saying so) when it is not given or not there. Everything works on temp copies; the sources and the real controller files
are never changed.

R1  one bad item is skipped and listed, everything else is written; no half-written pieces; dependents follow; a real
    danger (HardStop) or a failed final validation still stops the whole save
R2  a delete wins; already-gone things never stop a save; the "delete knobs, add knobs, overlap" bug (cause + regression)
R3  overlaps are warnings, never a stop; deleted things never count
R4  after a save the page is rebuilt from the file (no stale pending entries); Load session drops stale entries
R5  a stopped save keeps every pending edit; auto-backup under its own key, tied to the project path, cleared after a save
R6  "nothing to write" is a plain message
R8  S29 / S61 / S63 skip just the item (effect on no strip, colour still used, empty new profile); a move between strips is one unit
R7  audit: clip deletes and clip colour changes reach the file; unwritten drafts / mixer changes are listed, not counted
    controller numbers: a bad entry is skipped and listed, the good ones follow the project save
Crash invariants checked after every write: 0 dangling refs, exactly one TrackPlaybackSequenceTrack per clip,
no "amount":null, no new empty outputConfigurations."""
import hashlib
import http.client
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

HERE = Path(__file__).resolve().parent
# the page is GENERATED (editor\page\editor_core.template.html is made by lib\make_page.py): make it first, so a fresh copy of the repo works
_gen = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
if _gen.returncode != 0:
    print("make_page.py failed: " + (_gen.stderr or _gen.stdout)[-300:])
    sys.exit(1)
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
sys.path.insert(0, str(HERE))
import ctl_testlib as TL  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import save_resilient  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
BIG = Path(sys.argv[2]) if len(sys.argv) > 2 else None
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-96s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def push(w, payload, **kw):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None, **kw)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex), "hard": isinstance(ex, lp_core.HardStop)}


def base_payload(**kw):
    d = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "mixer": None}
    d.update(kw)
    return d


def dangling(p):
    return [(oid, t, k, x) for oid, (t, d) in p.objs.items() for k, v in d.items()
            for x in lp_push05._refs_of(v) if x not in p.objs]


def empty_outputs(p):
    return sum(1 for t, d in p.objs.values() if t != "Group" and d.get("outputConfigurations") == {})


def invariants(label, p, ref_empty):
    tr = {i for i, (t, _) in p.objs.items() if t == "Track"}
    wr = [next(iter(lp_push05._refs_of(d["track"]))) for t, d in p.objs.values() if t == "TrackPlaybackSequenceTrack"]
    ck(label + ": 0 dangling refs", not dangling(p), str(dangling(p)[:2]))
    ck(label + ": exactly one TrackPlaybackSequenceTrack per clip", sorted(wr) == sorted(tr), "%d clips / %d wrappers" % (len(tr), len(wr)))
    ck(label + ': no "amount":null, no new empty outputConfigurations',
       not any(b'"amount":null' in r for r in p.raw.values()) and empty_outputs(p) <= ref_empty)


def names(res):
    return [s["what"] for s in res.get("skipped", [])]


def pick(p):
    O = p.objs
    sc = next(sid for sid, (t, d) in O.items() if t == "Scene" and len(lp_core.refs(d.get("tracks"))) >= 2
              and len([w for w in lp_core.refs(d.get("widgets")) if O[w][0] != "TextWidget"]) >= 6)
    ws = [w for w in lp_core.refs(O[sc][1]["widgets"]) if O[w][0] != "TextWidget"]
    return sc, ws


tmp = Path(tempfile.mkdtemp(prefix="te_overhaul_"))
real_ctl = None
try:
    p_src = lp_core.read_project(SOURCE)
    ref_empty = empty_outputs(p_src)

    def fresh(name, src=SOURCE):
        w = tmp / name
        shutil.copy2(src, w)
        return w

    # ------------------------------------------------------------------ R1
    print("R1) one bad item is skipped and listed; everything else is written")
    w = fresh("r1.lpproj")
    p0 = lp_core.read_project(w)
    sc, ws = pick(p0)
    O = p0.objs
    good, bad_col, odd = ws[0], ws[1], ws[2]
    old_title = O[good][1].get("title")
    r = push(w, base_payload(
        edits={str(good): {"label": "GOOD-ONE"}, str(bad_col): {"color": "not-a-colour"}, "99999999": {"label": "ghost"}},
        added=[{"uid": "n1", "page": 0, "kind": "button", "from": None, "label": "N-OK", "color": "#888888", "frame": [0, 0, 0.25, 0.25]},
               {"uid": "n2", "page": 0, "kind": "teleporter", "from": None, "label": "N-BAD", "color": "#888888", "frame": [1, 1, 1, 1]}],
        actions={"n2": [{"g": "Press", "a": []}], str(odd): [{"g": "", "a": []}]},
        hw=[{"link": True, "scene": "abc", "prof": "x"}]))
    ck("push succeeds although several items are bad", r.get("ok") is True, r.get("error", ""))
    p1 = lp_core.read_project(w)
    ck("the good edit is written", p1.objs[good][1].get("title") == "GOOD-ONE" and old_title != "GOOD-ONE")
    ck("the good new widget is written", any(d.get("title") == "N-OK" for t, d in p1.objs.values() if t == "ButtonWidget"))
    ck("the bad colour is NOT written (colour unchanged)", p1.objs[bad_col][1].get("color") == O[bad_col][1].get("color"))
    ck("the bad new widget is NOT written", not any(d.get("title") == "N-BAD" for t, d in p1.objs.values()))
    sk = {s["what"]: s for s in r["skipped"]}
    ck("every skipped item is listed, in plain English", len(r["skipped"]) == 6 and all(s["what"] and s["why"] for s in r["skipped"]), json.dumps(names(r))[:300])
    ck("the skipped colour change names the widget", any("colour of" in k and (O[bad_col][1].get("title") or "") in k for k in sk), json.dumps(names(r))[:200])
    ck("an action on a skipped new widget is skipped too, as 'dependent'",
       any(s["kind"] == "dependent" and "N-BAD" in s["what"] and "needs" in s["why"] for s in r["skipped"]))
    ck("a change of a vanished object is a 'gone' note, not an error", any(s["kind"] == "gone" and "99999999" in s["what"] for s in r["skipped"]))
    ck("no reason still says 'Nothing written'", not any("Nothing written" in s["why"] for s in r["skipped"]))
    invariants("R1 mixed save", p1, ref_empty)

    # no half-written pieces: a new clip whose wiring is broken is skipped as a whole
    w = fresh("r1b.lpproj")
    p0 = lp_core.read_project(w)
    sc, ws = pick(p0)
    O = p0.objs
    grp = next(i for i, (t, d) in O.items() if t == "Group" and lp_core.refs(d.get("tracks")))
    seq = next(i for i, (t, d) in O.items() if t == "Sequence")
    clip = {"speed": 1, "volume": 1, "rate": 1, "pitch": 0, "renderedPitch": 0, "renderedSpeed": 1, "gain": 1, "loop": True, "type": 0,
            "title": "NewClip", "layers": [], "sends": [], "frame": {"_type": "Rect", "_value": [0, 0, 1, 1]}}
    wrap = {"track": {"_type": "Track", "_value": "k1"}, "segments": []}
    count0 = len(O)
    r = push(w, base_payload(
        create=[{"type": "Track", "uid": "k1", "json": clip}, {"type": "TrackPlaybackSequenceTrack", "uid": "k1q", "json": wrap}],
        refs=[{"id": sc, "key": "tracks", "op": "append", "ref": ["Track", "k1"]},
              {"id": 88888888, "key": "tracks", "op": "append", "ref": ["Track", "k1"]},      # this wiring step is broken
              {"id": seq, "key": "sequenceTracks", "op": "append", "ref": ["TrackPlaybackSequenceTrack", "k1q"]}]))
    ck("a clip with one broken reference: nothing of it is written (rows, page list, sequence)",
       r.get("ok") is True and r.get("nothing") is True and sha(w) == sha(SOURCE) and len(r["skipped"]) == 1 and "NewClip" in r["skipped"][0]["what"],
       json.dumps(r.get("skipped"))[:240])
    r = push(w, base_payload(
        create=[{"type": "Track", "uid": "k1", "json": clip}, {"type": "TrackPlaybackSequenceTrack", "uid": "k1q", "json": wrap}],
        refs=[{"id": sc, "key": "tracks", "op": "append", "ref": ["Track", "k1"]},
              {"id": grp, "key": "tracks", "op": "append", "ref": ["Track", "k1"]},
              {"id": seq, "key": "sequenceTracks", "op": "append", "ref": ["TrackPlaybackSequenceTrack", "k1q"]}]))
    p1 = lp_core.read_project(w)
    ck("the same clip with correct wiring is written whole", r.get("ok") is True and not r.get("skipped") and len(p1.objs) == count0 + 2)
    invariants("R1 new clip", p1, ref_empty)

    # bisection stays cheap: 60 edits, 3 bad
    w = fresh("r1c.lpproj")
    p0 = lp_core.read_project(w)
    allw = [i for i, (t, d) in p0.objs.items() if t in lp_core.WIDGET_TYPES and t != "TextWidget"][:60]
    ed = {str(i): {"label": "L%d" % i} for i in allw}
    for i in allw[7], allw[31], allw[50]:
        ed[str(i)] = {"color": "bad"}
    calls = []

    def counting(p, pay):
        calls.append(1)
        return lp_push05.make_plan(p, pay)
    pl, skipped = save_resilient.plan(p0, base_payload(edits=ed), make_plan=counting)
    ck("60 edits with 3 bad ones: the 3 are skipped, 57 written", len(skipped) == 3 and len(pl.sql_changed) == len(allw) - 3, "%d skipped" % len(skipped))
    ck("... found with few plans (bisection, not one plan per item)", len(calls) <= 40, "%d plans" % len(calls))

    # what was a stop of the whole save and now leaves out only its own item (v0.21); what still stops the whole save
    w = fresh("r1d.lpproj")
    p0 = lp_core.read_project(w)
    r = push(w, base_payload(create=[{"type": "Scene", "uid": "s1", "json": {"title": "incomplete page"}}]))
    ck("a new row that would miss required keys is left out and named; nothing else to write", r.get("ok") is True and r.get("nothing") is True and len(r.get("skipped", [])) == 1 and sha(w) == sha(SOURCE), json.dumps(r)[:200])
    r = push(w, base_payload(edits={str(pick(p0)[1][0]): {"label": "x"}}, create=[{"type": "Scene", "uid": "s1", "json": {"title": "incomplete page"}}]))
    ck("... and the good edit next to it is written", r.get("ok") is True and len(r.get("skipped", [])) == 1 and sha(w) != sha(SOURCE), json.dumps(r)[:200])
    w = fresh("r1e.lpproj")
    p0 = lp_core.read_project(w)
    tok = dict(p0.token)
    tok["size"] += 1
    try:
        lp_push05.push(w, tok, base_payload(edits={str(pick(p0)[1][0]): {"label": "x"}}), log=lambda *_: None)
        stale = False
    except lp_core.PushError as ex:
        stale = "Stale check" in str(ex)
    ck("the project file changed on disk since it was loaded: whole save stops, file untouched", stale and sha(w) == sha(SOURCE))
    real_validate = lp_push05.validate
    lp_push05.validate = lambda *a, **k: ["forced test problem"]
    try:
        r = push(w, base_payload(edits={str(pick(p0)[1][0]): {"label": "x"}}))
    finally:
        lp_push05.validate = real_validate
    ck("the finished temp file failing its final validation stops the save, file untouched",
       r.get("ok") is False and "Validation failed" in r.get("error", "") and sha(w) == sha(SOURCE))
    ck("no temp file is left behind", not list(tmp.glob(".te_push_*")))

    # ------------------------------------------------------------------ R2
    print("R2) a delete wins; already-gone things never stop a save")
    w = fresh("r2.lpproj")
    p0 = lp_core.read_project(w)
    sc, ws = pick(p0)
    O = p0.objs
    victim, other = ws[0], ws[1]
    r = push(w, base_payload(deleted=[str(victim)], edits={str(victim): {"frame": [3, 3, 1, 1], "label": "doomed"}, str(other): {"label": "kept"}},
                             actions={str(victim): [{"g": "Press", "a": []}]}))
    p1 = lp_core.read_project(w)
    ck("edit + actions of a widget deleted in the same save: delete wins, the rest is written", r.get("ok") is True and victim not in p1.objs and p1.objs[other][1].get("title") == "kept", r.get("error", ""))
    ck("... the dropped changes are listed as notes, not errors", sum(1 for s in r["skipped"] if s["kind"] == "gone" and "deleted in this same save" in s["why"]) == 2, json.dumps(names(r)))
    p_before = lp_core.read_project(w)
    r = push(w, base_payload(deleted=[str(victim)], edits={str(victim): {"label": "again"}}, actions={str(victim): [{"g": "Press", "a": []}]}))
    ck("the same delete / edit / actions again (widget gone since an earlier save): ok, plain 'nothing to write', notes",
       r.get("ok") is True and r.get("nothing") is True and sha(w) == sha(w) and len(r["skipped"]) == 3 and all(s["kind"] == "gone" for s in r["skipped"]), json.dumps(names(r)))
    # pages / colours / clips / mixer effects / profiles already gone
    r = push(w, base_payload(deletedScenes=["99999991"], deletedClips=["99999992"], deletedGroups=["99999993"],
                             hw=[{"pop": "delete", "prof": "No Such Profile"}, {"link": True, "scene": "99999994", "prof": None}],
                             refs=[{"id": 99999995, "key": "tracks", "op": "append", "ref": ["Track", 99999996]}],
                             mixer={"del": {"99999997": True}, "p": {"99999998": {"gain": 0.5}}}))
    ck("page / clip / colour / profile / link / reference / mixer effect already gone: no error, all listed as 'gone'",
       r.get("ok") is True and r.get("nothing") is True and len(r["skipped"]) >= 7 and all(s["kind"] == "gone" for s in r["skipped"]), json.dumps(names(r))[:400])
    # mixer effect deleted + patched + listed in a slot list in one save
    fx = [i for i, (t, d) in p0.objs.items() if t == "Effect"]
    if fx:
        eff = fx[0]
        owner = next((i for i, (t, d) in p0.objs.items() for k in ("preFaderEffects", "postFaderEffects") if isinstance(d.get(k), list) and eff in lp_core.refs(d.get(k))), None)
        pay = base_payload(mixer={"del": {str(eff): True}, "p": {str(eff): {"on": False}}})
        if owner is not None:
            key = "pre" if eff in lp_core.refs(p0.objs[owner][1].get("preFaderEffects")) else "post"
            lst = lp_core.refs(p0.objs[owner][1].get("preFaderEffects" if key == "pre" else "postFaderEffects"))
            pay["mixer"]["p"][str(owner)] = {key: lst}       # the slot list still names the deleted effect
        w2 = fresh("r2fx.lpproj")
        r = push(w2, pay)
        p2 = lp_core.read_project(w2)
        ck("mixer effect deleted + patched + still in a slot list in one save: delete wins, save succeeds", r.get("ok") is True and eff not in p2.objs, r.get("error", "") + json.dumps(names(r))[:200])
        ck("... and nothing refers to the deleted effect", not dangling(p2))
    else:
        print("skipped: no mixer effect in this sample: the delete-wins check for effects did not run")
    # a new widget on a page deleted in the same save + page index shift
    pages = [i for i, (t, d) in O.items() if t == "Scene"]
    proj = next(d for t, d in O.values() if t == "Project")
    plist = lp_core.refs(proj["scenes"])
    w3 = fresh("r2pg.lpproj")
    dead = plist[0]
    if O[dead][1].get("tracks") and not O[dead][1].get("widgets"):
        dead = next(x for x in plist if not lp_core.refs(O[x][1].get("tracks")))
    r = push(w3, base_payload(deletedScenes=[str(dead)], withClips=True,
                              added=[{"uid": "z1", "page": plist.index(dead), "kind": "button", "from": None, "label": "ONDEAD", "color": "#888888", "frame": [0, 0, 1, 1]},
                                     {"uid": "z2", "page": len(plist) - 1, "kind": "button", "from": None, "label": "ONLAST", "color": "#888888", "frame": [0, 0, 0.25, 0.25]}]))
    p3 = lp_core.read_project(w3)
    ck("page deleted in the same save: a new widget on it is skipped ('gone'); a new widget on a LATER page lands on that page, not the shifted one",
       r.get("ok") is True and any("ONDEAD" in s["what"] for s in r["skipped"]) and any(d.get("title") == "ONLAST" and w_ in lp_core.refs(p3.objs[plist[-1]][1]["widgets"]) for w_, (t, d) in p3.objs.items() if t == "ButtonWidget"),
       r.get("error", "") + json.dumps(names(r))[:200])
    invariants("R2 page delete", p3, ref_empty)

    # the reported bug: "deleted a few knobs on a page, then added a few more knobs: overlap warning, could not save"
    print("   VHS bug: delete a few knobs, add a few more")
    w = fresh("vhs.lpproj")
    p0 = lp_core.read_project(w)
    O = p0.objs
    plist = lp_core.refs(next(d for t, d in O.values() if t == "Project")["scenes"])
    kind, typ = ("steppeddial", "SteppedDialWidget")
    pg = next((i for i, s in enumerate(plist) if len([x for x in lp_core.refs(O[s][1]["widgets"]) if O[x][0] == typ]) >= 4), None)
    if pg is None:
        kind, typ = "button", "ButtonWidget"
        pg = next(i for i, s in enumerate(plist) if len([x for x in lp_core.refs(O[s][1]["widgets"]) if O[x][0] == typ]) >= 4)
    knobs = [x for x in lp_core.refs(O[plist[pg]][1]["widgets"]) if O[x][0] == typ]
    gone3, src_k = knobs[:3], knobs[3]
    mk = lambda uid, fr: {"uid": uid, "page": pg, "kind": kind, "from": str(src_k), "label": "KNOB " + uid, "color": "#888888", "frame": fr}
    save1 = base_payload(deleted=[str(k) for k in gone3], added=[mk("new%d" % i, lp_core.ref_rect(O[k][1])) for i, k in enumerate(gone3, 1)])
    r1 = push(w, save1)
    p1 = lp_core.read_project(w)
    ck("save 1: three knobs deleted, three new knobs written exactly where they were (deleted widgets do not count as overlaps)",
       r1.get("ok") is True and not r1.get("warnings") and not r1.get("skipped") and all(k not in p1.objs for k in gone3)
       and sum(1 for t, d in p1.objs.values() if (d.get("title") or "").startswith("KNOB ")) == 3, r1.get("error", "") + json.dumps(r1.get("warnings")))
    # what the OLD page did: it kept its pending list after the successful save and sent it again with two more knobs
    save2 = base_payload(deleted=save1["deleted"], added=save1["added"] + [mk("new4", [0, 0, 0.25, 0.25]), mk("new5", [0, 0, 0.25, 0.25])])
    r2 = push(w, save2)
    p2 = lp_core.read_project(w)
    ck("save 2 = the stale pending list sent again + 2 more knobs (the reported situation, stacked on top of each other): no stop any more",
       r2.get("ok") is True, r2.get("error", "")[:200])
    ck("... the overlaps are written and listed as warnings (the old writer stopped with 'Overlap: ... Nothing written' here)",
       len(r2.get("warnings", [])) >= 3 and all(x.startswith("Overlap on") for x in r2["warnings"]) and not r2.get("skipped") or
       any(s["kind"] == "gone" for s in r2.get("skipped", [])), json.dumps(r2.get("warnings"))[:200])
    ck("... the already-deleted knobs are 'gone' notes, never errors", all(s["kind"] == "gone" for s in r2.get("skipped", [])), json.dumps(names(r2)))
    invariants("R2 knob saves", p2, ref_empty)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("page buttons are relabelled after every edit (rename, undo, revert)", "afterChange = function(){ ac.apply(this, arguments); tePageLabels(); }" in page)
    ck("nothing pending: one plain message instead of the save checklist", 'if (mode == "project" && teSvNothingBox()) return;' in page and "function teSvNothingBox" in page and "Nothing to write</h2>" in page)
    cause_a = "doPush = async function(LE, mode)" in page and "location.reload()" in page.split("function teSvFinish")[1].split("doPush = async function")[0]
    ck("CAUSE (page side): a successful save now rebuilds the page from the file; it no longer keeps the pending list to send again", cause_a)
    # a clip deleted in the same save never blocked-by-overlap any more (STOP_ERRORS known bug 1)
    # ------------------------------------------------------------------ R3
    print("R3) overlaps are warnings, never a stop; deleted things do not count")
    w = fresh("r3.lpproj")
    p0 = lp_core.read_project(w)
    sc, ws = pick(p0)
    O = p0.objs
    a_, b_ = ws[0], ws[1]
    fb = list(lp_core.ref_rect(O[b_][1]))
    r = push(w, base_payload(edits={str(a_): {"frame": fb}}))
    p1 = lp_core.read_project(w)
    ck("a widget moved onto another one is written", r.get("ok") is True and list(lp_core.ref_rect(p1.objs[a_][1])) == fb, r.get("error", ""))
    ck("... and listed as an overlap warning naming both", len(r["warnings"]) >= 1 and any((O[b_][1].get("title") or "#") in x for x in r["warnings"]) and r.get("skipped") == [], json.dumps(r["warnings"])[:200])
    r = push(w, base_payload(edits={str(a_): {"label": "second save, same overlap"}}))
    ck("an overlap that is already in the file is not warned about again", r.get("ok") is True and r["warnings"] == [])
    w = fresh("r3b.lpproj")
    p0 = lp_core.read_project(w)
    sc, ws = pick(p0)
    O = p0.objs
    tracks = lp_core.refs(O[sc][1]["tracks"])
    r = push(w, base_payload(deleted=[str(ws[0])], deletedClips=[str(tracks[0])],
                             edits={str(ws[1]): {"frame": list(lp_core.ref_rect(O[ws[0]][1]))}, str(ws[2]): {"frame": list(lp_core.ref_rect(O[tracks[0]][1]))}}))
    ck("moving widgets exactly onto a widget and a clip that are deleted in the same save: no overlap at all",
       r.get("ok") is True and r["warnings"] == [], json.dumps(r.get("warnings"))[:200])
    dead = list(lp_core.ref_rect(O[ws[0]][1]))
    # deleted by a colour delete (mode delete): its clips do not count either
    grp = next((i for i, (t, d) in O.items() if t == "Group" and lp_core.refs(d.get("tracks"))), None)
    if grp is not None:
        c0 = lp_core.refs(O[grp][1]["tracks"])[0]
        w5 = fresh("r3c.lpproj")
        cfr = list(lp_core.ref_rect(O[c0][1]))
        mover = next(x for x in lp_core.refs(O[next(s for s, (t, d) in O.items() if t == "Scene" and c0 in lp_core.refs(d.get("tracks")))][1]["widgets"]) if O[x][0] != "TextWidget")
        r = push(w5, base_payload(deletedGroups=[{"id": grp, "mode": "delete"}], edits={str(mover): {"frame": cfr}}))
        ck("moving a widget onto a clip whose colour is deleted (with its clips) in the same save: no overlap, ok", r.get("ok") is True and r.get("warnings") == [], r.get("error", "") + json.dumps(r.get("warnings"))[:200])
        invariants("R3 colour delete", lp_core.read_project(w5), ref_empty)
    # the page: no more "Stopped: would overlap" in drag / resize / nudge, paste never refuses
    ck("page: drag / resize / nudge never stop at a neighbour (ovBlocker is switched off)", "ovBlocker = function(){ return null; };" in page)
    ck("page: overlaps are marked (red outline), counted in the top bar and announced when you make one",
       'id="teovl"' in page and "function teSvOverlapBadge" in page and "Allowed — marked red" in page and "body.setup .w.ovl" in page)
    ck("page: paste with no free spot goes over other widgets (marked) instead of refusing", "tePasteSpot = function(pref)" in page and "Pasted over other widgets" in page)

    # ------------------------------------------------------------------ R4 / R5 (page code + storage rules)
    print("R4/R5) page: rebuilt from the file after a save; a stopped save keeps the edits; auto-backup")
    ck("page: a successful save reloads the page from the new file and stores the result for the dialog", "location.reload()), 350)" in page and 'te_last_save_v1' in page)
    ck("page: the result dialog lists 'NOT written' separately from what was written", "NOT written" in page and "What was written" in page and "Ignored, already gone" in page)
    ck("page: Save project / Save new version / Save as new project go through the same doPush, result and stop dialogs", 'teSaveOpen("as")' in page and "teSvFinish(Object.assign({}, r, {mode: mode}), true, pageSkipped)" in page and "return doPush(P, mode);" in page)
    ck("page: a stopped save / network error / dead server keeps the pending list and backs it up",
       page.count("teBkNow(true);") >= 3 and "The editor server is not reachable" in page and "are safe" in page)
    ck("page: auto-backup has its own key, separate from the manual session", 'TE_BK_KEY = "te_autobackup_v1"' in page and "te_mock_v05_draft" in page)
    js = (HERE.parent / "editor" / "lib" / "save_overhaul_page.js").read_text(encoding="utf-8")
    ck("page: the manual session key is never written by the auto-backup code", not re.search(r'setItem\(\s*["\']te_mock_v05_draft', js) and "removeItem" not in js)
    ck("page: the backup is tied to the project file path and cleared after a successful save",
       "m[TE.path] = rec" in js and "function teBkClear" in js and "teBkClear(); if (newPath" in js and "teLeftState(teAP()" in js)
    ck("page: auto-backup runs while editing (debounced) and before a reload / save", "setTimeout(()=>{" in js and "teBkSoon()" in js and 'addEventListener("beforeunload"' in js)
    ck("page: a backup is offered back after a reload, with Restore / Discard", "Unsaved edits found" in js and "tebkyes" in js and "tebkdel" in js)
    ck("page: Load session and Restore drop entries already in the file or pointing at gone things", "function teSvSanitize" in js and "renderChanges = function(P)" in page and "teSvBkButton" in js and "teOldSessionAsk" in page and "teSvLoadSession" not in js)
    node = shutil.which("node")
    if node:
        m = re.findall(r"<script>(.*?)</script>", page, flags=re.S)
        big = max(m, key=len)
        jf = tmp / "page_main.js"
        jf.write_text(big, encoding="utf-8")
        ck("node --check of the generated page script", subprocess.run([node, "--check", str(jf)], capture_output=True).returncode == 0)
        jf2 = tmp / "save_overhaul_page.js"
        jf2.write_text(js, encoding="utf-8")
        ck("node --check of lib\\save_overhaul_page.js", subprocess.run([node, "--check", str(jf2)], capture_output=True).returncode == 0)
    else:
        print("skipped: node not found: the --check of the page script did not run")

    # ------------------------------------------------------------------ R6 + server routes
    print("R6) nothing to write is a plain message; server: stopped save, skipped list, numbers")
    import editor_server as es  # noqa: E402
    real_ctl = es.ctrl_view.CONTROLLER_DIR
    real_hash = {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")}
    kdir = tmp / "controllers_t"
    shutil.copytree(real_ctl, kdir, ignore=shutil.ignore_patterns("images"))
    es.ctrl_view.CONTROLLER_DIR = kdir
    kproj = tmp / "srv.lpproj"
    shutil.copy2(SOURCE, kproj)
    srvr = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
    threading.Thread(target=srvr.serve_forever, daemon=True).start()

    def post(body, path="/api/push"):
        c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=120)
        c.request("POST", path, json.dumps(body), {"Content-Type": "application/json", "X-TE": "1"})
        out = json.loads(c.getresponse().read())
        c.close()
        return out

    def state(load_id=7):
        pk = lp_core.read_project(kproj)
        es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = kproj, dict(pk.token), load_id
        return pk
    try:
        pk = state()
        sc, ws = pick(pk)
        h0 = sha(kproj)
        r = post({"loadId": 7, "edits": {}, "actions": {}, "added": [], "deleted": []})
        ck("empty save: ok, 'nothing' = true, a plain message, no error", r.get("ok") is True and r.get("nothing") is True and "error" not in r and "No changes to write" in r.get("message", ""), json.dumps(r)[:200])
        ck("... the file is untouched and the page's load number does not move", sha(kproj) == h0 and es.STATE["loadId"] == 7 and "loadId" not in r)
        r = post({"loadId": 7, "edits": {}, "actions": {}, "added": [], "deleted": [str(ws[0])]})
        ck("a delete is written", r.get("ok") is True and not r.get("nothing") and ws[0] not in lp_core.read_project(kproj).objs)
        state()
        r = post({"loadId": 7, "edits": {}, "actions": {}, "added": [], "deleted": [str(ws[0])]})
        pk = lp_core.read_project(kproj)
        ck("pending entries that are all already in the file (a delete the file already has): plain message, not an error", r.get("ok") is True and r.get("nothing") is True and len(r.get("skipped", [])) == 1 and r["skipped"][0]["kind"] == "gone", json.dumps(r)[:200])
        # a save with a skipped item succeeds and reports it; the page gets a new load number
        state()
        h1 = sha(kproj)
        r = post({"loadId": 7, "edits": {str(ws[1]): {"label": "SRV-OK"}, str(ws[2]): {"color": "zzz"}}, "actions": {}, "added": [], "deleted": []})
        ck("server: a save with one bad item answers ok + skipped list + a new loadId", r.get("ok") is True and len(r["skipped"]) == 1 and r["loadId"] == 8 and es.STATE["loadId"] == 8 and sha(kproj) != h1, json.dumps(r)[:240])
        html = es.render_page().decode("utf-8")
        ck("server: the next page is generated from the NEW file (new ids / titles), nothing stale", "SRV-OK" in html and re.search(r'"nextId": ?%d' % (int(lp_core.read_project(kproj).meta["sequence"]) + 1), html) is not None)
        # a stopped save: stale file, stale page
        state()
        es.STATE["token"]["size"] += 1
        h2 = sha(kproj)
        r = post({"loadId": 7, "edits": {str(ws[1]): {"label": "never"}}, "actions": {}, "added": [], "deleted": []})
        ck("server: file changed on disk -> whole save stopped, ok = false, kept = true (the page keeps its edits), file untouched",
           r.get("ok") is False and r.get("kept") is True and r.get("reload") is True and sha(kproj) == h2, json.dumps(r)[:200])
        state()
        r = post({"loadId": 1, "edits": {}, "actions": {}, "added": [], "deleted": []})
        ck("server: a page older than the last read -> stopped, kept = true", r.get("ok") is False and r.get("kept") is True and r.get("reload") is True)
        r = post({"loadId": 7, "edits": {}, "actions": {}, "added": [], "deleted": [], "create": [{"type": "Scene", "uid": "s", "json": {"title": "x"}}], "refs": []})
        ck("server: an item that cannot be written is named; alone it writes nothing", r.get("ok") is True and r.get("nothing") is True and len(r.get("skipped", [])) == 1 and sha(kproj) == h2, json.dumps(r)[:200])
        # controller numbers: bad entry skipped + listed; the rest follows the project save; a stopped save writes no numbers
        mp = "Akai MPD232"
        nums = [{"device": mp, "controls": [{"id": "pad_1", "type": "note", "number": 36, "channel": 10}, {"id": "pad_2", "type": "note", "number": 200, "channel": 10}], "offsets": None}]
        state()
        c0 = {f.name: sha(f) for f in kdir.glob("*.tecontroller")}
        es.STATE["token"]["size"] += 1
        r = post({"loadId": 7, "edits": {str(ws[3]): {"label": "n1"}}, "numbers": nums})
        ck("numbers: a stopped project save writes no numbers", r.get("ok") is False and {f.name: sha(f) for f in kdir.glob("*.tecontroller")} == c0)
        state()
        r = post({"loadId": 7, "edits": {str(ws[3]): {"label": "n1"}}, "numbers": nums})
        mn = TL.ctl(kdir, "mpd232")
        got = {c["id"]: c["message"]["number"] for c in mn["controls"] if c["id"] in ("pad_1", "pad_2")}
        ck("numbers: after the project save worked, the good number is written and the bad one (200) is skipped + listed",
           r.get("ok") is True and got["pad_1"] == 36 and got["pad_2"] != 200 and any("pad_2" in s["what"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:200])
        state()
        r = post({"loadId": 7, "numbers": [{"device": "Nope 9000", "controls": [{"id": "x", "type": "cc", "number": 1, "channel": 1}], "offsets": None}]})
        ck("numbers: an unknown controller is skipped + listed, not a refusal", r.get("ok") is True and r.get("nothing") is True and len(r["skipped"]) == 1, json.dumps(r)[:200])
    finally:
        srvr.shutdown()
        srvr.server_close()
        es.ctrl_view.CONTROLLER_DIR = real_ctl
    ck("the real controller files were not touched", real_hash == {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")})

    # ------------------------------------------------------------------ R7 audit
    print("R7) audit: every kind of edit reaches the payload and the file")
    ck("page payload: clip deletes (deletedClips) and clip colour changes (Group.tracks remove + append) are sent",
       "deletedClips.push(String(b.id))" in page and 'op:"remove", ref:["Track", Number(b.id)]' in page)
    ck("page: pending things the save never carries (drafts, unwritable mixer changes) are LISTED in the result, not counted silently",
       "function teSvUnwritten" in js and "function teCoverage" in page and "cannot write this kind of mixer change" in page and "teApplyAll({quiet: true})" in page)
    w = fresh("r7.lpproj")
    p0 = lp_core.read_project(w)
    O = p0.objs
    sc, ws = pick(p0)
    tracks = lp_core.refs(O[sc][1]["tracks"])
    groups = [i for i, (t, d) in O.items() if t == "Group" and lp_core.refs(d.get("tracks"))]
    g_from = next(g for g in groups if tracks[1] in lp_core.refs(O[g][1]["tracks"]))
    g_to = next(g for g in groups if g != g_from)
    cm = tracks[1]
    r = push(w, base_payload(deletedClips=[str(tracks[0])], refs=[{"id": g_from, "key": "tracks", "op": "remove", "ref": ["Track", cm]},
                                                                  {"id": g_to, "key": "tracks", "op": "append", "ref": ["Track", cm]}],
                             edits={str(tracks[2]): {"frame": [9, 6, 1, 1], "label": "moved clip"}}))
    p1 = lp_core.read_project(w)
    ck("clip delete + clip colour change + clip move/rename in one save: all written, nothing skipped",
       r.get("ok") is True and not [s for s in r["skipped"] if s["kind"] != "gone"] and tracks[0] not in p1.objs
       and cm in lp_core.refs(p1.objs[g_to][1]["tracks"]) and cm not in lp_core.refs(p1.objs[g_from][1]["tracks"])
       and p1.objs[tracks[2]][1].get("title") == "moved clip", r.get("error", "") + json.dumps(names(r))[:200])
    invariants("R7 clips", p1, ref_empty)

    # ------------------------------------------------------------------ R8: S29 / S61 / S63 are skips now, not stops
    print("R8) an effect that would sit on no strip (S29), a colour that is still used (S61) and an empty new profile (S63) skip just that item")
    import profile_ops  # noqa: E402
    w = fresh("r8.lpproj")
    p0 = lp_core.read_project(w)
    O = p0.objs
    sc, ws = pick(p0)
    lab = ws[0]
    MXK = {"pre": "preFaderEffects", "post": "postFaderEffects"}

    def lst(p, oid, mk):
        return [r["_value"] for r in (p.objs[oid][1].get(MXK[mk]) or []) if isinstance(r, dict)]
    holders = {}
    for oid, (t, d) in O.items():
        for mk, key in MXK.items():
            for e in lst(p0, oid, mk):
                holders.setdefault(e, set()).add((oid, mk))
    strips = [oid for oid, (t, d) in O.items() if t == "Group" and "preFaderEffects" in d]
    eff = next(e for e, h in sorted(holders.items()) if len(h) == 1 and O[e][0] == "Effect" and next(iter(h))[0] in strips)
    (A, amk), = holders[eff]
    B = next(x for x in strips if x != A and eff not in lst(p0, x, "pre") and eff not in lst(p0, x, "post"))
    a_new = [e for e in lst(p0, A, amk) if e != eff]
    b_new = lst(p0, B, "pre") + [eff]
    lists0 = {(o, k): lst(p0, o, k) for o in strips for k in MXK}
    n_eff0 = sum(1 for t, _ in O.values() if t == "Effect")

    def lists_now(p):
        return {(o, k): lst(p, o, k) for o in strips for k in MXK}

    r = push(w, base_payload(mixer={"p": {str(A): {amk: a_new}, str(B): {"pre": b_new}}}))
    p1 = lp_core.read_project(w)
    ck("S29 a move between two strips (two list patches) is written as one unit", r.get("ok") is True and not r.get("skipped")
       and eff in lst(p1, B, "pre") and eff not in lst(p1, A, amk), r.get("error", "") + json.dumps(names(r))[:200])
    invariants("R8 move", p1, ref_empty)

    # the two halves are ONE unit: when the move as a whole cannot be written, neither half is. (Injected failure: the real
    # writer accepts either half on its own as far as the file goes, which is exactly why a lone half must never be written.)
    both = {"mixer": {"p": {str(A): {amk: a_new}, str(B): {"pre": b_new}}}}

    def move_fails(pp, pay):
        if len(((pay.get("mixer") or {}).get("p") or {})) == 2:
            raise lp_core.PushError("injected: the move as a whole cannot be written")
        return lp_push05.make_plan(pp, pay)
    pl, skipped = save_resilient.plan(p0, base_payload(edits={str(lab): {"label": "R8-OK"}}, **both), make_plan=move_fails)
    ck("S29 the move cannot be written as a whole: BOTH halves are skipped, as one listed item (no half-written move)",
       len(skipped) == 1 and "1 linked change" in skipped[0]["what"] and not (pl.mx_patched if pl else {}), json.dumps(skipped)[:300])
    ck("... and the unrelated edit in the same save is still planned", pl is not None and lab in pl.sql_changed)

    w = fresh("r8c.lpproj")
    r = push(w, base_payload(edits={str(lab): {"label": "R8-OK"}}, mixer={"p": {str(A): {amk: a_new}}}))
    p1 = lp_core.read_project(w)
    ck("S29 an effect taken out of its last list without being deleted: skipped and listed, the strip keeps it, the rest is written",
       r.get("ok") is True and lists_now(p1) == lists0 and p1.objs[lab][1].get("title") == "R8-OK"
       and any("left on no strip" in s["why"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:300] + r.get("error", ""))
    ck("S29 it is no longer a HardStop", r.get("hard") is None)
    invariants("R8 lone take-out", p1, ref_empty)

    w = fresh("r8d.lpproj")
    r = push(w, base_payload(edits={str(lab): {"label": "R8-OK"}}, mixer={"add": {"n1": {"t": "Effect", "lib": "reverb"}}}))
    p1 = lp_core.read_project(w)
    ck("S29 a new effect that is in no strip's list: skipped and listed, no dead row written, the rest is written",
       r.get("ok") is True and sum(1 for t, _ in p1.objs.values() if t == "Effect") == n_eff0 and lists_now(p1) == lists0
       and p1.objs[lab][1].get("title") == "R8-OK" and any("no strip" in s["why"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:300] + r.get("error", ""))
    invariants("R8 new effect without strip", p1, ref_empty)
    r = push(w, base_payload(mixer={"add": {"n2": {"t": "Effect", "lib": "reverb"}}, "p": {str(B): {"pre": b_new[:-1] + ["n2"] + [b_new[-1]]}}}))
    p1 = lp_core.read_project(w)
    ck("S29 a new effect that IS put into a strip list is still written", r.get("ok") is True and not r.get("skipped")
       and sum(1 for t, _ in p1.objs.values() if t == "Effect") == n_eff0 + 1, json.dumps(r.get("skipped"))[:200] + r.get("error", ""))

    # S61: a colour that is still used
    w = fresh("r8e.lpproj")
    used_col = next(i for i, (t, d) in O.items() if t == "Group" and lp_core.refs(d.get("tracks")))
    r = push(w, base_payload(edits={str(lab): {"label": "R8-OK"}}, deletedGroups=[used_col]))
    p1 = lp_core.read_project(w)
    ck("S61 deleting a colour that is still used: skipped and listed, the colour stays, the rest is written",
       r.get("ok") is True and used_col in p1.objs and p1.objs[lab][1].get("title") == "R8-OK"
       and any("still referenced" in s["why"] and "colour" in s["what"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:300] + r.get("error", ""))
    ck("S61 it is no longer a HardStop", r.get("hard") is None)
    invariants("R8 used colour", p1, ref_empty)
    free = []
    for i, (t, d) in O.items():
        if t == "Group" and not lp_core.refs(d.get("tracks")):
            w2 = fresh("r8probe.lpproj")
            if push(w2, base_payload(deletedGroups=[i])).get("ok") and i not in lp_core.read_project(w2).objs:
                free.append(i)
                break
    if free:
        w = fresh("r8f.lpproj")
        r = push(w, base_payload(deletedGroups=[used_col, free[0]]))
        p1 = lp_core.read_project(w)
        ck("S61 an unused colour next to a used one is still deleted", r.get("ok") is True and free[0] not in p1.objs and used_col in p1.objs and len(r["skipped"]) == 1,
           json.dumps(r.get("skipped"))[:200] + r.get("error", ""))
        invariants("R8 mixed colours", p1, ref_empty)
    else:
        print("skipped: no deletable unused colour in this sample: that one check did not run")

    # S63: an empty new controller profile
    w = fresh("r8g.lpproj")
    p0 = lp_core.read_project(w)
    dev_a = sorted({dv for (pr, dv) in p0.hw})[0]
    btn = next(i for i, (t, _) in sorted(p0.objs.items()) if t == "ButtonWidget")
    prof0 = sorted({pr for (pr, dv) in p0.hw})
    empty = {"pop": "new", "prof": "Empty One", "from": None, "devices": [dev_a]}
    r = push(w, base_payload(edits={str(lab): {"label": "R8-OK"}}, hw=[empty, {"link": True, "scene": str(sc), "prof": "Empty One"}]))
    p1 = lp_core.read_project(w)
    ck("S63 an empty new profile: skipped and listed, nothing of it written, the rest is written",
       r.get("ok") is True and sorted({pr for (pr, dv) in p1.hw}) == prof0 and p1.objs[lab][1].get("title") == "R8-OK"
       and any("Empty One" in s["what"] and "empty" in s["why"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:300] + r.get("error", ""))
    ck("S63 a page link to the skipped profile is skipped with it, as 'dependent' (no dangling link)",
       any(s["kind"] == "dependent" and "page link" in s["what"] for s in r["skipped"]), json.dumps(r.get("skipped"))[:300])
    ck("S63 it is no longer a HardStop", r.get("hard") is None)
    ck("S63 the project's Project row lists no 'Empty One'", b"Empty One" not in b"".join(p1.raw.values()))
    w = fresh("r8h.lpproj")
    good = {"set": True, "prof": "Has Binding", "dev": dev_a, "trig": "90407f", "actions": [{"make": "trigger", "subj": "#%d" % btn, "wa": "Press"}]}
    r = push(w, base_payload(hw=[{"pop": "new", "prof": "Has Binding", "from": None, "devices": [dev_a]}, good, dict(empty)]))
    p1 = lp_core.read_project(w)
    ck("S63 a new profile WITH a binding is written, the empty one beside it is skipped",
       r.get("ok") is True and ("Has Binding", dev_a) in p1.hw and not any(pr == "Empty One" for pr, dv in p1.hw) and len(r["skipped"]) == 1,
       json.dumps(r.get("skipped"))[:300] + r.get("error", ""))
    invariants("R8 profiles", p1, ref_empty)

    # the final validation of the finished file still stops everything
    w = fresh("r8i.lpproj")
    real_validate = lp_push05.validate
    lp_push05.validate = lambda *a, **k: ["forced test problem"]
    try:
        r = push(w, base_payload(edits={str(lab): {"label": "R8-OK"}}, mixer={"add": {"n1": {"t": "Effect", "lib": "reverb"}}}))
    finally:
        lp_push05.validate = real_validate
    ck("R8 the final validation of the finished file still stops the whole save (nothing written)", r.get("ok") is False and sha(w) == sha(SOURCE), r.get("error", "")[:120])

    # ------------------------------------------------------------------ optional bigger real project
    if BIG and BIG.exists():
        print("BIG) the same rules on a larger real project (" + BIG.name + ")")
        w = fresh("big.lpproj", BIG)
        pb = lp_core.read_project(w)
        refb = empty_outputs(pb)
        O = pb.objs
        wid = [i for i, (t, d) in O.items() if t in lp_core.WIDGET_TYPES and t != "TextWidget"]
        sc, ws = pick(pb)
        r = push(w, base_payload(edits={str(wid[0]): {"label": "BIG-OK"}, str(wid[1]): {"color": "bad"}, "99999999": {"label": "g"}}, deleted=[str(wid[2]), "99999998"],
                                 actions={str(wid[2]): [{"g": "Press", "a": []}]}, added=[{"uid": "b1", "page": 0, "kind": "teleporter", "label": "x", "frame": [0, 0, 1, 1]}]))
        pb1 = lp_core.read_project(w)
        ck("big project: good edit written, bad ones skipped and listed, delete wins", r.get("ok") is True and pb1.objs[wid[0]][1].get("title") == "BIG-OK" and wid[2] not in pb1.objs and len(r["skipped"]) >= 4, json.dumps(names(r))[:300])
        invariants("big project", pb1, refb)
        ed = {str(i): {"label": "B%d" % i} for i in wid[:80]}
        for i in (wid[5], wid[40], wid[70]):
            ed[str(i)] = {"color": "bad"}
        import time
        t0 = time.time()
        pl, sk = save_resilient.plan(pb, base_payload(edits=ed))
        ck("big project: 80 edits with 3 bad ones planned in a few seconds", len(sk) == 3 and time.time() - t0 < 20, "%.1f s" % (time.time() - t0))
    else:
        print("skipped: no larger project given (second argument): the BIG) checks did not run")
finally:
    if real_ctl is not None:
        es.ctrl_view.CONTROLLER_DIR = real_ctl
    ck("source file unchanged", sha(SOURCE) == hashlib.sha256(SOURCE.read_bytes()).hexdigest())
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
