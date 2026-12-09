r"""R10 test: delete pages WITH their clips (+ clips on no page). Run: py -3 -I -X utf8 test_r10.py [project.lpproj]
Source default TEMPLATES\Lp8x5_Test_R9.lpproj (7 hidden old pages, 8 clips on no page). Works on temp copies only."""
import hashlib
import json
import plistlib
import re
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / "TEMPLATES" / "Lp8x5_Test_R9.lpproj"
# 25_fixes: this suite needs private sample files (not in the repo, not in tests\samples): skip cleanly without them
_missing = [f.name for f in (SOURCE,) if not f.exists()]
if _missing:
    print("skipped: samples not in repo (" + ", ".join(_missing) + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-78s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


tmp = Path(tempfile.mkdtemp(prefix="te_r10_"))
src_sha = sha(SOURCE)


def fresh(n):
    w = tmp / n
    shutil.copy2(SOURCE, w)
    return w


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def dangling(p):
    bad = []
    for oid, (t, d) in p.objs.items():
        for k, v in d.items():
            for x in lp_push05._refs_of(v):
                if x not in p.objs:
                    bad.append((oid, t, k, x))
    return bad


def profiles(p):
    out = {"INTERNAL": plistlib.loads(p.profile_bytes)}
    out.update({k: plistlib.loads(d) for k, d in p.hw.items()})
    return out


try:
    p0 = lp_core.read_project(SOURCE)
    O = p0.objs
    proj = next(d for t, d in O.values() if t == "Project")
    vis = lp_core.refs(proj["scenes"])
    hid = [i for i, (t, _) in O.items() if t == "Scene" and i not in vis]
    on_page = {x for s in vis + hid for x in lp_core.refs(O[s][1]["tracks"])}
    orph = {i for i, (t, _) in O.items() if t == "Track"} - on_page
    hid_clips = {x for s in hid for x in lp_core.refs(O[s][1]["tracks"])}
    ck("source: %d hidden pages, %d clips on them, %d clips on no page" % (len(hid), len(hid_clips), len(orph)),
       len(hid) == 7 and len(hid_clips) == 94 and len(orph) == 8)
    ck("source has no dangling refs", not dangling(p0))
    n_tracks0 = sum(1 for t, _ in O.values() if t == "Track")

    print("A) refusals (file unchanged)")
    for label, payload in [("page with clips, no withClips", {"deletedScenes": hid[:1]}),
                           ("not a page", {"deletedScenes": [next(iter(hid_clips))], "withClips": True})]:
        w = fresh("r.lpproj")
        b = sha(w)
        r = push(w, payload)
        ck("refused: " + label, not r.get("ok") and sha(w) == b, r.get("error", "")[:45])
    # a clip a surviving page also lists
    w = fresh("s.lpproj")
    p = lp_core.read_project(w)
    live_clip = lp_core.refs(O[vis[0]][1]["tracks"])[0]
    raw = p.raw[hid[0]]
    # build the shared clip by editing the hidden page's tracks list text
    txt = raw.decode("utf-8")
    ins = '{"_type":"Track","_value":%d},' % live_clip
    txt = txt.replace('"tracks":[', '"tracks":[' + ins, 1)
    import sqlite3, zipfile, os
    # edit through sqlite in a copy of the zip's Project.sqlite
    zin = zipfile.ZipFile(w)
    db = tmp / "p.sqlite"
    db.write_bytes(zin.read("Project.sqlite"))
    c = sqlite3.connect(db)
    c.execute("update objects set contents=? where id=?", (txt.encode("utf-8"), hid[0]))
    c.commit()
    c.close()
    w2 = tmp / "shared.lpproj"
    with zipfile.ZipFile(w2, "w") as zo:
        for i in zin.infolist():
            zo.writestr(i, db.read_bytes() if i.filename == "Project.sqlite" else zin.read(i.filename))
    b = sha(w2)
    r = push(w2, {"deletedScenes": [hid[0]], "withClips": True})
    ck("refused: a clip that a page which stays also lists", not r.get("ok") and sha(w2) == b, r.get("error", "")[:45])

    print("B) delete the hidden pages WITH their clips + the clips on no page")
    w = fresh("main.lpproj")
    size0 = w.stat().st_size
    r = push(w, {"deletedScenes": hid, "withClips": True, "orphanClips": True})
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(w)
    O1 = p1.objs
    print("   size %d -> %d bytes, objects %d -> %d" % (size0, w.stat().st_size, len(O), len(O1)))
    ck("no hidden page left, visible pages unchanged list",
       [i for i, (t, _) in O1.items() if t == "Scene"] == vis and
       lp_core.refs(next(d for t, d in O1.values() if t == "Project")["scenes"]) == vis)
    ck("clips: only the visible pages' clips remain (%d)" % (n_tracks0 - len(hid_clips) - len(orph)),
       {i for i, (t, _) in O1.items() if t == "Track"} == {x for s in vis for x in lp_core.refs(O[s][1]["tracks"])})
    ck("0 dangling references anywhere", not dangling(p1), str(dangling(p1)[:2]))
    tr = {i for i, (t, _) in O1.items() if t == "Track"}
    seq = next(d for t, d in O1.values() if t == "Sequence")
    wr = [i for i, (t, d) in O1.items() if t == "TrackPlaybackSequenceTrack"]
    ck("one playback wrapper per remaining clip, all listed in Sequence.sequenceTracks",
       len(wr) == len(tr) and set(lp_core.refs(seq["sequenceTracks"])) == set(wr) and
       sorted(next(iter(lp_push05._refs_of(O1[i][1]["track"]))) for i in wr) == sorted(tr))
    ck("no Layer / segment row of a deleted clip left", all(next(iter(lp_push05._refs_of(d["track"]))) in tr
                                                          for t, d in O1.values() if t == "Layer" and "track" in d))
    def nulls(raw):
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
    edited = [i for i in O1 if p1.raw[i] != p0.raw[i]]
    ck("edited rows: no explicit null and no empty outputConfigurations added",
       all(nulls(p1.raw[i]) == nulls(p0.raw[i]) for i in edited), "%d rows" % len(edited))
    changed = {i for i in O1 if p1.raw[i] != p0.raw[i]}
    kinds = {O1[i][0] for i in changed}
    ck("only Group / Sequence / (Project) rows were edited, no live page, widget or clip", kinds <= {"Group", "Sequence", "Project"}, str(sorted(kinds)))
    ck("every live widget and clip row byte-identical",
       all(p1.raw[i] == p0.raw[i] for i, (t, _) in O1.items() if t in ("ButtonWidget", "SliderWidget", "Track", "Scene")))
    gone = set(O) - set(O1)
    live_pages = set(vis)
    bad_subj = []
    for n, pl in profiles(p1).items():
        for b in pl["Bindings"]:
            if n == "INTERNAL" and b["Trigger"].partition(":")[0].isdigit() and int(b["Trigger"].partition(":")[0]) in gone:
                bad_subj.append(b["Trigger"])
            for a in b["Actions"]:
                for t in str(a.get("Subject") or "").split(","):
                    m = re.match(r"^#(\d+)", t)
                    if m and int(m.group(1)) in gone:
                        bad_subj.append((n, b["Trigger"], t))
    ck("no profile binding or action aims at a deleted object", not bad_subj, str(bad_subj[:2]))
    s0, s1 = profiles(p0), profiles(p1)
    ck("controller files: live bindings kept (counts only drop)", all(len(s1[k]["Bindings"]) <= len(s0[k]["Bindings"]) for k in s0))
    ck("page links + other profile headers unchanged",
       [b for b in s1["INTERNAL"]["Bindings"] if b["Trigger"].startswith("Select Scene:")] ==
       [b for b in s0["INTERNAL"]["Bindings"] if b["Trigger"].startswith("Select Scene:")])
    ck("a second delete finds nothing to do", not push(w, {"deletedScenes": [], "orphanClips": True}).get("ok"))
finally:
    ck("source file unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
