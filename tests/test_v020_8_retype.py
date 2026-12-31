r"""v0.20.008: every widget kind and clip kind can be swapped for every other one (payload "retype"), through the real save.

Run: py -3 -I -X utf8 test_v020_8_retype.py [project.lpproj]. Source: the argument, or TE_BASE_PROJECT, or tests\samples\TE_Demo.lpproj.
Temp copies only. Kinds the source has no object of are created first (by a save of a copy)."""
import json
import os
import plistlib
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lp_targets  # noqa: E402
import save_points  # noqa: E402
import structure_check  # noqa: E402

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    if not cond:
        fails.append(label)
        print("FAIL " + label + (("  [" + str(extra)[:600] + "]") if extra else ""))


def step(label):
    print("-- " + label)


def payload(**kw):
    d = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    d.update(kw)
    return d


def save(src, dest, pl):
    p = lp_core.read_project(src)
    return lp_push05.push(src, dict(p.token), pl, log=lambda *_: None, dest=dest)


WIDGETS = ["button", "slider", "steppeddial", "buttongrid", "xypad", "clipslicer", "text", "tutorial", "rotaryencoder"]
CLIPS = ["audio loop", "audio one-shot", "midi loop", "midi one-shot"]
NEWKEYS = {w: set(json.loads(lp_push05.new_widget_json({"kind": w, "frame": [0, 0, 1, 1], "color": "#888888"}))) for w in WIDGETS}
CLIPKEYS = {"speed", "volume", "rate", "pitch", "renderedPitch", "renderedSpeed", "gain", "loop", "type", "title", "layers", "sends", "frame"}
OBJTYPES = set(lp_core.WIDGET_TYPES) | {"Track", "TrackPlaybackSequenceTrack", "Scene", "Group", "Sequence", "Layer", "AudioSegment", "MIDISegment"}


def kind_of(t, d):
    if t == "Track":
        return ("midi" if d.get("type") == 1 else "audio") + (" loop" if d.get("loop", True) is not False else " one-shot")
    return lp_core.WIDGET_TYPES.get(t)


def spec_of(kind):
    if kind in CLIPS:
        m, l = kind.split()
        return {"to": "track", "midi": m == "midi", "loop": l == "loop"}
    return {"to": "slider", "style": "fader"} if kind == "slider" else {"to": kind}


def read(path):
    p = lp_core.read_project(path)
    with zipfile.ZipFile(p.zip) as z:
        p.entries = {i.filename: i.CRC for i in z.infolist()}
        p.profs = {n: z.read(n) for n in p.names if n.endswith(".controllerprofile") and not save_points.is_save_point_entry(n)}
    return p


def bindings(p, name):
    return plistlib.loads(p.profs[name]).get("Bindings", [])


def own(p, oid):
    """The object's own actions: gesture -> actions (mixer marks do not count)."""
    return {b["Trigger"]: b["Actions"] for b in bindings(p, lp_core.PROFILE) if b["Trigger"].partition(":")[0] == str(oid)}


def all_refs(v):
    if isinstance(v, dict):
        if "_type" in v and isinstance(v.get("_value"), int):
            yield v["_type"], v["_value"]
        else:
            for x in v.values():
                yield from all_refs(x)
    elif isinstance(v, list):
        for x in v:
            yield from all_refs(x)


def bad_refs(p):
    """Object references that point nowhere or name the wrong type."""
    return {(o, t, rt, x) for o, (t, d) in p.objs.items() for rt, x in all_refs(d)
            if rt in OBJTYPES and (x not in p.objs or p.objs[x][0] != rt)}


def aimed(a, ids):
    sub = str(a.get("Subject") or "")
    vals = [v for v in (a.get("Parameters") or {}).values() if isinstance(v, str)]
    return any(x in ids for t in [sub] + vals for x in lp_targets.ids(t))


def without(v, ids):
    """A row's JSON without the references to `ids`."""
    if isinstance(v, dict):
        return {k: without(x, ids) for k, x in v.items()}
    if isinstance(v, list):
        return [without(x, ids) for x in v if not (isinstance(x, dict) and "_value" in x and x.get("_value") in ids)]
    return v


def recordings(a, oid):
    """The Resources/ entries of clip #oid's audio."""
    rids = set()
    if a.objs[oid][0] == "Track":
        for lay in lp_core.refs(a.objs[oid][1].get("layers")):
            rids |= {a.objs[s][1].get("resourceId") for s in lp_core.refs(a.objs[lay][1].get("segments")) if a.objs[s][0] == "AudioSegment"}
    return {n for n in a.entries if n.startswith("Resources/") and any(x and x in n for x in rids)}


def used_by_save_points(a, files):
    used = set()
    with zipfile.ZipFile(a.zip) as z:
        for x in save_points.read(list(a.names), z.read):
            db = f"{save_points.PREFIX}{x['id']}.savepoint"
            used |= x["resources"] | save_points.named_in({f[len("Resources/"):] for f in files}, z.read(db) if db in a.names else b"")
    return {f for f in files if f[len("Resources/"):] in used}


def verify(label, a, out, swaps):
    """a = the source (read), out = the saved file's path, swaps = {id: target kind}."""
    b = read(out)
    cut, gone, born = set(), set(), set()
    # the recording goes with a swap to a widget or between audio and MIDI (a file a save point uses stays)
    lose = set()
    for oid, kind in swaps.items():
        t0, d0 = a.objs[oid]
        if t0 == "Track" and not (kind in CLIPS and (d0.get("type") == 1) == kind.startswith("midi")):
            lose |= recordings(a, oid)
    res_gone = lose - used_by_save_points(a, lose)
    for oid, kind in swaps.items():
        t0, d0 = a.objs[oid]
        t1, d1 = b.objs[oid]
        lab = f"{label}: {kind_of(t0, d0)} -> {kind}"
        ck(lab + " type", kind_of(t1, d1) == kind, (t1, d1))
        is_clip, was_clip = kind in CLIPS, t0 == "Track"
        if is_clip != was_clip:
            cut.add(oid)
        same_media = is_clip and was_clip and (d0.get("type") == 1) == (kind.startswith("midi"))
        if is_clip:
            if same_media:
                ck(lab + " only the loop key changes", {k: v for k, v in d0.items() if k != "loop"} == {k: v for k, v in d1.items() if k != "loop"})
            else:
                ck(lab + " keys", set(d1) == CLIPKEYS and d1["layers"] == [], sorted(d1))
        else:
            want = set(NEWKEYS[kind])
            ck(lab + " keys", set(d1) == want, (sorted(d1), sorted(want)))
        ck(lab + " frame", d1["frame"] == d0["frame"])
        if "color" in d1:
            src_col = d0.get("color")
            if was_clip:
                src_col = next((d.get("color") for t, d in a.objs.values() if t == "Group" and oid in lp_core.refs(d.get("tracks"))), None)
            ck(lab + " colour", d1["color"] == src_col, (d1.get("color"), src_col))
        if "title" in d1 and d0.get("title"):
            ck(lab + " name", d1["title"] == d0["title"], (d0.get("title"), d1.get("title")))
        for key, typ in (("widgets", None), ("tracks", "Track")):
            want_in = (key == "tracks") == is_clip
            pages = [s for s, (t, d) in b.objs.items() if t == "Scene" and oid in lp_core.refs(d.get(key))]
            was = [s for s, (t, d) in a.objs.items() if t == "Scene" and oid in lp_core.refs(d.get("widgets")) + lp_core.refs(d.get("tracks"))]
            ck(lab + " page list " + key, pages == (was if want_in else []), (pages, was))
        n_groups = sum(1 for t, d in b.objs.values() if t == "Group" and oid in lp_core.refs(d.get("tracks")))
        wraps = [i for i, (t, d) in b.objs.items() if t == "TrackPlaybackSequenceTrack" and (d.get("track") or {}).get("_value") == oid]
        ck(lab + " colour group / playback row", n_groups == len(wraps) == (1 if is_clip else 0), (n_groups, wraps))
    # actions
    for oid in swaps:
        ck(f"{label}: actions of the swapped {kind_of(*b.objs[oid])} unchanged", own(a, oid) == own(b, oid), (own(a, oid), own(b, oid)))
    ck(f"{label}: no new dangling / mistyped reference", not (bad_refs(b) - bad_refs(a)), list(bad_refs(b) - bad_refs(a))[:4])
    chk = structure_check.run(out)
    ck(f"{label}: structure check clean", chk["ok"], chk.get("failures"))
    # profiles: only actions aimed at something that went from clip to widget (or back) may change
    for n in a.profs:
        old = bindings(a, n)
        want = []
        for bd in old:
            head = bd["Trigger"].partition(":")[0]
            c = cut - ({int(head)} if n == lp_core.PROFILE and head.isdigit() else set())
            if not any(aimed(x, c) for x in bd["Actions"]):
                want.append(bd)
        got = bindings(b, n)
        untouched = {json.dumps(x, sort_keys=True, default=str) for x in got}
        miss = [x["Trigger"] for x in want if json.dumps(x, sort_keys=True, default=str) not in untouched]
        ck(f"{label}: other bindings unchanged ({n.split('/')[-1][:30]})", not miss, miss[:5])
        left = [x["Trigger"] for x in got for y in x["Actions"]
                if aimed(y, cut - ({int(x["Trigger"].partition(':')[0])} if n == lp_core.PROFILE and x["Trigger"].partition(':')[0].isdigit() else set()))]
        ck(f"{label}: nothing aims at a swapped-away kind", not left, left[:5])
        if not any(aimed(y, cut) for x in old for y in x["Actions"]):
            ck(f"{label}: profile byte-identical ({n.split('/')[-1][:30]})", a.profs[n] == b.profs[n])
    # objects
    moved = set(swaps)
    for i in set(a.objs) - set(b.objs):
        ck(f"{label}: only recording rows are removed", a.objs[i][0] in ("Layer", "AudioSegment", "MIDISegment", "TrackPlaybackSequenceTrack", "TrackPlaybackSequenceTrackSegment"), a.objs[i][0])
        gone.add(i)
    born = set(b.objs) - set(a.objs)
    ck(f"{label}: only playback rows are added", all(b.objs[i][0] == "TrackPlaybackSequenceTrack" for i in born))
    other = []
    for i in set(a.objs) & set(b.objs):
        if i in moved or a.raw[i] == b.raw[i]:
            continue
        t = a.objs[i][0]
        if t in ("Scene", "Group", "Sequence"):
            if without(a.objs[i][1], moved | gone | born) == without(b.objs[i][1], moved | gone | born):
                continue
        if t == "TrackPlaybackSequenceTrack" and (a.objs[i][1]["track"]["_value"] in moved):
            continue
        other.append((i, t))
    ck(f"{label}: every other object byte-identical", not other, other[:6])
    # files
    changed = {n for n in set(a.entries) & set(b.entries) if a.entries[n] != b.entries[n]}
    ok_changed = {"Project.sqlite"} | set(a.profs) | ({"Resources.plist"} if res_gone else set())
    ck(f"{label}: only the expected files change", changed <= ok_changed, changed - ok_changed)
    ck(f"{label}: files removed / added", set(a.entries) - set(b.entries) == set(res_gone) and not set(b.entries) - set(a.entries),
       (set(a.entries) - set(b.entries), set(b.entries) - set(a.entries)))
    return b


tmp = Path(tempfile.mkdtemp(prefix="te_retype_"))
try:
    src = tmp / "src.lpproj"
    shutil.copy(SOURCE, src)
    p0 = read(src)

    step("prepare: one object of every kind")
    O = p0.objs
    live = lp_core.refs(next(d for t, d in O.values() if t == "Project")["scenes"])
    on_page = [w for s in live for w in lp_core.refs(O[s][1].get("widgets"))]
    clips = [c for s in live for c in lp_core.refs(O[s][1].get("tracks"))]
    have = {}
    for i in on_page + clips:
        have.setdefault(kind_of(*O[i]), i)
    added = [{"uid": f"new{n}", "page": 0, "kind": k, "frame": [n, 0, 1, 1], "color": "#33aa55", "label": "made " + k}
             for n, k in enumerate(k for k in WIDGETS if k not in have)]
    # clip kinds the project lacks: swap further clips
    spare = [c for c in clips if c not in have.values() and not O[c][1].get("layers")]
    make = {spare.pop(): k for k in CLIPS if k not in have}
    base = tmp / "base.lpproj"
    r = save(src, base, payload(added=added, retype={str(c): spec_of(k) for c, k in make.items()}))
    ck("prepare save", r.get("ok") and not r.get("skipped"), r)
    for a in added:
        have[a["kind"]] = r["new_ids"][a["uid"]]
    have.update({k: c for c, k in make.items()})
    pb = read(base)
    ck("13 kinds present", sorted(have) == sorted(WIDGETS + CLIPS), sorted(have))
    ck("sources are of their kind", all(kind_of(*pb.objs[i]) == k for k, i in have.items()))

    step("every ordered pair (one save per target kind)")
    for target in WIDGETS + CLIPS:
        swaps = {i: target for k, i in have.items() if k != target}
        out = tmp / ("to_" + target.replace(" ", "_") + ".lpproj")
        r = save(base, out, payload(retype={str(i): spec_of(target) for i in swaps}))
        ck(f"to {target}: saved, nothing skipped", r.get("ok") and not r.get("skipped"), r.get("skipped"))
        verify("to " + target, pb, out, swaps)
        out.unlink()

    step("a text label attached to a widget that becomes a clip is detached, not dangling")
    host = have["button"]
    text = {"weight": 1, "color": {"_type": "Color", "_value": [1, 1, 1, 1]}, "frame": {"_type": "Rect", "_value": [0, 0, 1, 0.5]}, "title": "tag",
            "size": 14, "autoSizeToContent": False, "anchorPosition": 0, "anchor": {"_type": "ButtonWidget", "_value": host, "_weak": True}}
    labelled = tmp / "labelled.lpproj"
    r = save(base, labelled, payload(create=[{"type": "TextWidget", "uid": "lab1", "json": text}],
                                     refs=[{"id": live[0], "key": "widgets", "op": "append", "ref": ["TextWidget", "lab1"]}]))
    lab = r["new_object_ids"]["lab1"]
    pl_ = read(labelled)
    for kind, want in (("xypad", "XYPadWidget"), ("midi loop", None)):
        out = tmp / "anchor.lpproj"
        r = save(labelled, out, payload(retype={str(host): spec_of(kind)}))
        b = read(out)
        anchor = b.objs[lab][1].get("anchor")
        ck(f"attached label, host -> {kind}: " + ("follows the new type" if want else "detached"),
           r.get("ok") and not r.get("skipped") and (anchor == {"_type": want, "_value": host, "_weak": True} if want else anchor is None)
           and not (bad_refs(b) - bad_refs(pl_)), (anchor, r.get("skipped")))
        out.unlink()

    step("a clip with a recording -> button")
    filled = next((c for c in clips if any(pb.objs[s["_value"]][0] == "AudioSegment"
                                           for lay in lp_core.refs(O[c][1].get("layers")) for s in O[lay][1].get("segments", []))), None)
    if filled is None:
        print("skipped: the project has no recorded audio clip")
    else:
        rids = {O[s][1]["resourceId"] for lay in lp_core.refs(O[filled][1]["layers"]) for s in lp_core.refs(O[lay][1]["segments"])}
        files = {n for n in pb.entries if n.startswith("Resources/") and any(x in n for x in rids)}
        with zipfile.ZipFile(pb.zip) as z:
            points = save_points.read(list(pb.names), z.read)
        # 1) with the save points: a file one of them uses stays
        out = tmp / "filled.lpproj"
        r = save(base, out, payload(retype={str(filled): spec_of("button")}))
        ck("filled clip -> button saved", r.get("ok") and not r.get("skipped"), r)
        verify("filled clip -> button", pb, out, {filled: "button"})
        # 2) with the save points trimmed in the same save: the recording file goes
        if points:
            out2 = tmp / "filled2.lpproj"
            r = save(base, out2, payload(retype={str(filled): spec_of("button")}, savepoints={"keep": 0, "remove": len(points)}))
            b = read(out2)
            ck("filled clip -> button, save points removed: saved", r.get("ok") and not r.get("skipped"), r)
            ck("the recording file is gone", files and not (files & set(b.entries)), (files, r.get("lines")))
            lost = {n for n in set(pb.entries) - set(b.entries) if not save_points.is_save_point_entry(n)}
            ck("no other project file is gone", {n for n in lost if not any(x in n for x in rids)} <= {f"Resources/{f}" for x in points for f in x["resources"]}, lost)
            with zipfile.ZipFile(out2) as z:
                listed = plistlib.loads(z.read("Resources.plist"))
            ck("Resources.plist does not name it", not any(x in f for f in listed for x in rids), listed)

    step("swap + layout edit + changed actions in one save")
    wid, clip = have["button"], have["audio loop"]
    act = [{"g": "Press", "a": [{"act": "Toggle Metronome", "subj": "", "p": {}, "t": "Sequential"}]}]
    out = tmp / "combo.lpproj"
    r = save(base, out, payload(
        retype={str(wid): spec_of("xypad"), str(clip): spec_of("button"), str(have["xypad"]): spec_of("midi one-shot")},
        edits={str(wid): {"frame": [0, 0, 2, 2], "label": "Both", "color": "#112233"},
               str(clip): {"label": "Was a clip", "color": "#445566"},
               str(have["xypad"]): {"frame": [1, 1, 1, 1], "label": "Now a clip"}},
        actions={str(wid): act}))
    ck("combined save", r.get("ok") and not r.get("skipped"), r.get("skipped"))
    b = read(out)
    d = b.objs[wid][1]
    ck("swap + edit: widget", b.objs[wid][0] == "XYPadWidget" and d["title"] == "Both" and lp_core.ref_rect(d) == [0, 0, 2, 2]
       and lp_core.hexcol(d["color"]) == "#112233", b.objs[wid])
    d = b.objs[clip][1]
    ck("swap + edit: clip -> button", b.objs[clip][0] == "ButtonWidget" and d["title"] == "Was a clip" and lp_core.hexcol(d["color"]) == "#445566", b.objs[clip])
    d = b.objs[have["xypad"]][1]
    ck("swap + edit: XY pad -> clip", b.objs[have["xypad"]][0] == "Track" and d["title"] == "Now a clip" and lp_core.ref_rect(d) == [1, 1, 1, 1], b.objs[have["xypad"]])
    got = own(b, wid)
    ck("swap + changed actions", list(got) == [f"{wid}:Press"] and [x["Identifier"] for x in got[f"{wid}:Press"]] == ["Toggle Metronome"], got)
    ck("combined: references fine", not (bad_refs(b) - bad_refs(pb)))

    step("a clip that a page or colour remembers as previously playing -> widget")
    remembered = next((x for t, d in pb.objs.values() if t in ("Scene", "Group") for x in lp_core.refs(d.get("previouslyPlayingTracks"))
                       if x in pb.objs and x in clips), None)
    if remembered is not None:
        out = tmp / "remembered.lpproj"
        r = save(base, out, payload(retype={str(remembered): spec_of("button")}))
        ck("remembered clip -> button saved", r.get("ok") and not r.get("skipped"), r.get("skipped"))
        verify("remembered clip -> button", pb, out, {remembered: "button"})

    step("the old clip form {loop} still works")
    out = tmp / "oldform.lpproj"
    r = save(base, out, payload(retype={str(have["midi loop"]): {"loop": False}}))
    b = read(out)
    ck("{loop: false} -> one-shot, recording kept", b.objs[have["midi loop"]][1]["loop"] is False
       and b.objs[have["midi loop"]][1]["layers"] == pb.objs[have["midi loop"]][1]["layers"], r)

    step("refused swaps: a reason each, the rest of the save is written")
    bad = {have["button"]: {"to": "bogus"}, have["xypad"]: {"to": "track", "loop": True}, have["text"]: {"to": "slider"},
           have["audio loop"]: {"to": "nonsense"}, have["midi loop"]: {"to": "track", "midi": "yes", "loop": True}}
    scene = live[0]
    bad[scene] = {"to": "button"}
    out = tmp / "refused.lpproj"
    r = save(base, out, payload(retype={**{str(k): v for k, v in bad.items()}, str(have["tutorial"]): {"to": "button"}},
                                edits={str(have["button"]): {"label": "still renamed"}}))
    sk = r.get("skipped") or []
    ck("six refusals, each with a reason", len(sk) == 6 and all(x.get("why") for x in sk), sk)
    for x in sk:
        print("   refused:", x["what"], "-", x["why"])
    b = read(out)
    ck("the good swap and the edit of a refused object are written", b.objs[have["tutorial"]][0] == "ButtonWidget"
       and b.objs[have["button"]][1]["title"] == "still renamed")
    ck("refused objects untouched", all(b.raw[k] == pb.raw[k] for k in bad if k not in (have["button"], scene)))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"\n{total - len(fails)} of {total} checks passed")
sys.exit(1 if fails else 0)
