r"""2026-12-09 test: single clips deleted in the editor are written (payload deletedClips), not silently skipped.
Run: py -3 -I -X utf8 test_clip_delete.py [project.lpproj]. Default source: tests\samples\TE_Demo.lpproj. Temp copies only.
Checks: clips + their playback wrappers / layers gone, their pages no longer list them, 0 dangling refs, one
TrackPlaybackSequenceTrack per remaining clip, a clip already gone is skipped (not a stop), and a widget may move
onto the place of a clip deleted in the same save (the overlap check ignores deleted clips)."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print(("ok   " if cond else "FAIL ") + label + (("  [" + extra + "]") if extra else ""))
    if not cond:
        fails.append(label)


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def dangling(p):
    return [(oid, t, k, x) for oid, (t, d) in p.objs.items() for k, v in d.items()
            for x in lp_push05._refs_of(v) if x not in p.objs]


def base_payload(**kw):
    d = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    d.update(kw)
    return d


tmp = Path(tempfile.mkdtemp(prefix="te_clipdel_"))
try:
    import editor_server  # noqa: E402
    ck("server forwards deletedClips", "deletedClips" in editor_server.PAYLOAD_KEYS)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("page sends deletedClips", "deletedClips.push(String(b.id))" in page and "deleted, deletedClips, create" in page)

    w = tmp / "a.lpproj"
    shutil.copy(SOURCE, w)
    p0 = lp_core.read_project(w)
    O = p0.objs
    sc = next(sid for sid, (t, d) in O.items() if t == "Scene" and len(lp_core.refs(d.get("tracks"))) >= 2
              and lp_core.refs(d.get("widgets")))
    tracks = lp_core.refs(O[sc][1]["tracks"])
    c1, c2 = tracks[0], tracks[1]
    # a widget of the same page moves exactly onto c1's place (allowed: c1 is deleted in the same save)
    wid = next(x for x in lp_core.refs(O[sc][1]["widgets"]) if O[x][0] != "TextWidget")
    fr = list(lp_core.ref_rect(O[c1][1]))
    r = push(w, base_payload(deletedClips=[str(c1), str(c2)], edits={str(wid): {"frame": fr}}))
    ck("push with 2 deleted clips + a widget moved onto a deleted clip's place", r.get("ok") is not False, r.get("error", ""))
    p1 = lp_core.read_project(w)
    ck("both clips gone", c1 not in p1.objs and c2 not in p1.objs)
    ck("their page no longer lists them", not ({c1, c2} & set(lp_core.refs(p1.objs[sc][1].get("tracks")))))
    ck("other clips of the page kept", set(tracks[2:]) <= set(p1.objs))
    ck("0 dangling refs", not dangling(p1), str(dangling(p1)[:2]))
    tr = {i for i, (t, _) in p1.objs.items() if t == "Track"}
    wr = [next(iter(lp_push05._refs_of(d["track"]))) for t, d in p1.objs.values() if t == "TrackPlaybackSequenceTrack"]
    ck("one TrackPlaybackSequenceTrack per remaining clip", sorted(wr) == sorted(tr), "%d clips" % len(tr))
    ck("widget moved", list(lp_core.ref_rect(p1.objs[wid][1])) == fr)

    # the same delete again (page still holds it in its list): skipped, not a stop
    r = push(w, base_payload(deletedClips=[str(c1)], edits={str(wid): {"label": "renamed"}}))
    ck("already-deleted clip is skipped, save goes on", r.get("ok") is not False, r.get("error", ""))
    # a widget id passed as a clip is still refused
    r = push(w, base_payload(deletedClips=[str(wid)]))
    # round 1 (2026-12-15): this no longer stops the save: only that item is skipped and named, the object stays as it is
    ck("a widget passed as a clip is skipped and named (no stop)", r.get("ok") is not False and any("not a clip" in x.get("why", "") for x in (r.get("skipped") or [])), json.dumps(r.get("skipped") or r.get("error"))[:200])
    ck("... and the widget is still there", wid in lp_core.read_project(w).objs)
    # a NEW clip on the same page + a clip delete in ONE save (Samuel 2026-12-09: "did not land as intended")
    p2 = lp_core.read_project(w)
    O2 = p2.objs
    left = lp_core.refs(O2[sc][1]["tracks"])
    c3 = left[0]
    grp = next(i for i, (t, d) in O2.items() if t == "Group" and c3 in lp_core.refs(d.get("tracks")))
    seq = next(i for i, (t, d) in O2.items() if t == "Sequence")
    fr3 = list(lp_core.ref_rect(O2[c3][1]))
    newclip = {"speed": 1, "volume": 1, "rate": 1, "pitch": 0, "renderedPitch": 0, "renderedSpeed": 1, "gain": 1, "loop": True,
               "type": 0, "title": "New", "layers": [], "sends": [], "frame": {"_type": "Rect", "_value": fr3}}
    r = push(w, base_payload(deletedClips=[str(c3)],
        create=[{"type": "Track", "uid": "n1", "json": newclip},
                {"type": "TrackPlaybackSequenceTrack", "uid": "n1q", "json": {"track": {"_type": "Track", "_value": "n1"}, "segments": []}}],
        refs=[{"id": sc, "key": "tracks", "op": "append", "ref": ["Track", "n1"]},
              {"id": grp, "key": "tracks", "op": "append", "ref": ["Track", "n1"]},
              {"id": seq, "key": "sequenceTracks", "op": "append", "ref": ["TrackPlaybackSequenceTrack", "n1q"]}]))
    ck("new clip + clip delete on the same page in one save", r.get("ok") is not False, r.get("error", ""))
    p3 = lp_core.read_project(w)
    ck("deleted clip gone, new clip listed by the page", c3 not in p3.objs and len(lp_core.refs(p3.objs[sc][1]["tracks"])) == len(left))
    ck("0 dangling refs after new + delete", not dangling(p3), str(dangling(p3)[:2]))
    # clip colour change = move between Group.tracks (Samuel 2026-12-09: colour changes were never saved)
    ck("page sends clip colour changes", 'op:"remove", ref:["Track", Number(b.id)]' in page)
    p4 = lp_core.read_project(w)
    O4 = p4.objs
    groups = [i for i, (t, d) in O4.items() if t == "Group" and lp_core.refs(d.get("tracks"))]
    g_from = groups[0]
    g_to = next(g for g in groups if g != g_from)
    cm = lp_core.refs(O4[g_from][1]["tracks"])[0]
    r = push(w, base_payload(refs=[{"id": g_from, "key": "tracks", "op": "remove", "ref": ["Track", cm]},
                                   {"id": g_to, "key": "tracks", "op": "append", "ref": ["Track", cm]}]))
    ck("clip colour change saved", r.get("ok") is not False, r.get("error", ""))
    p5 = lp_core.read_project(w)
    ck("clip now in the new colour only", cm in lp_core.refs(p5.objs[g_to][1]["tracks"]) and cm not in lp_core.refs(p5.objs[g_from][1]["tracks"]))
    ck("0 dangling refs after colour change", not dangling(p5), str(dangling(p5)[:2]))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"{total} checks, {len(fails)} failed")
sys.exit(1 if fails else 0)
