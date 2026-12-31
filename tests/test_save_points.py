r"""Save points: a save keeps them byte for byte, trimming removes only what nothing uses any more, recordings stay.
Run: py -3 -I -X utf8 test_save_points.py
Uses only tests\samples\TE_Demo.lpproj. The project with save points is built here in a temporary folder: 4 save points in the
layout Loopy Pro 2.0.5 writes (read from two real projects, 2026-12-08), with short made-up recordings and plugin states."""
import json
import plistlib
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lpproj_zip  # noqa: E402
import plugin_lib  # noqa: E402
import save_points  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
CLIP, TEXT, BUTTON = 10561, 11058, 10787     # BUTTON: no controller of the project itself names it
REC_LIVE = "11111111-AAAA-4AAA-8AAA-000000000001.aiff"     # recording of the project; its Resources.plist does not list it (Loopy does that)
REC_OLD = "22222222-BBBB-4BBB-8BBB-000000000002.aiff"      # recording only the save points list
REC_DB = "33333333-CCCC-4CCC-8CCC-000000000003.aiff"       # listed by save point 1, named only in the database of save point 3
FX_LIVE, FX_1, FX_12 = "aaaaaaaaaaaaaaa1.moduleState", "bbbbbbbbbbbbbbb2.moduleState", "ccccccccccccccc3.moduleState"
IDS = ["%08d-0000-4000-8000-000000000000" % n for n in (1, 2, 3, 4)]
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-88s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return lp_core.file_token(path)["sha256"]


def content(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist()}


def stored(path):
    """name -> the exact stored bytes of each entry."""
    es, _ = lpproj_zip.read_entries(Path(path).read_bytes())
    return {e.name: bytes(e.local_header) + e.cdata + e.descriptor for e in es}


def points(path):
    with zipfile.ZipFile(path) as z:
        return save_points.read(z.namelist(), z.read)


def push(work, payload, **kw):
    p = lp_core.read_project(work)
    try:
        return lp_push05.push(work, dict(p.token), payload, log=lambda *_: None, **kw)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def with_recording(db, name):
    """The database with a clip that names this recording ("resourceId", no extension)."""
    f = tmp / "edit.sqlite"
    f.write_bytes(db)
    con = sqlite3.connect(f)
    raw = con.execute("select contents from objects where id=?", (CLIP,)).fetchone()[0]
    d = json.loads(raw)
    d["resourceId"] = name.rsplit(".", 1)[0]
    s = json.dumps(d, ensure_ascii=False, separators=(",", ":"))
    con.execute("update objects set contents=? where id=?", (s.encode("utf-8") if isinstance(raw, bytes) else s, CLIP))
    con.commit()
    con.close()
    return f.read_bytes()


def build():
    c = content(SOURCE)
    db = c["Project.sqlite"]
    lists = [[FX_LIVE, FX_1, FX_12, REC_LIVE, REC_OLD, REC_DB], [FX_LIVE, FX_12, REC_LIVE, REC_OLD], [FX_LIVE, REC_LIVE, REC_OLD], [FX_LIVE, REC_LIVE, REC_OLD]]
    c["Project.sqlite"] = with_recording(db, REC_LIVE)
    c["Resources.plist"] = plistlib.dumps([FX_LIVE, "en-DE.lproj"])
    c["Save Points.plist"] = plistlib.dumps([{"Date": datetime(2026, 12, 7, 23, 18, n), "Identifier": i} for n, i in enumerate(IDS)])
    for n, (i, names) in enumerate(zip(IDS, lists)):
        c[f"Save Points/{i}.savepoint"] = with_recording(db, REC_DB) if n == 2 else db
        c[f"Save Points/{i}.resources.plist"] = plistlib.dumps(names + ["en-DE.lproj"])
        for k in [k for k in c if k.startswith("Control Profile")]:
            c[f"Save Points/{i}.{k}"] = c[k].replace(b"#10816", b"#%d" % BUTTON)
    for n, name in enumerate([REC_LIVE, REC_OLD, REC_DB, FX_LIVE, FX_1, FX_12]):
        c["Resources/" + name] = b"FORM" + bytes([n]) * 4000
    out = tmp / "Song.lpproj"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in c.items():
            z.writestr(k, v)
    return out


tmp = Path(tempfile.mkdtemp(prefix="te_savepoints_"))
src_sha = sha(SOURCE)


def fresh(src, folder):
    d = tmp / folder
    d.mkdir()
    return Path(shutil.copy2(src, d / src.name))


try:
    SONG = build()
    song_sha, C = sha(SONG), content(SONG)
    SP = [n for n in C if save_points.is_save_point_entry(n)]

    print("1. Every form Loopy and the Files app give is read")
    folder = tmp / "folder" / "Song.lpproj"
    with zipfile.ZipFile(SONG) as z:
        z.extractall(folder)
    files_zip = tmp / "Song.files.zip"
    with zipfile.ZipFile(files_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in C.items():
            z.writestr("Song.lpproj/" + k, v)
        z.writestr("__MACOSX/Song.lpproj/._Info.plist", b"x")
    pn, pd, pz = (lp_core.read_project(x) for x in (SONG, folder, files_zip))
    ck("normal file, package folder and zip from the Files app", [pn.kind, pd.kind, pz.kind] == ["zip", "folder", "fileszip"], str([pn.kind, pd.kind, pz.kind]))
    ck("all three have the same content, no __MACOSX", content(pd.zip) == content(pz.zip) == C)
    ck("4 save points, oldest first", [x["id"] for x in points(SONG)] == IDS)
    (tmp / "zero.lpproj").write_bytes(b"")
    (tmp / "empty.lpproj").mkdir()
    for label, bad, word in (("empty iCloud placeholder: refused with a hint", "zero", "Files app"), ("folder that is no project: refused", "empty", "")):
        try:
            lp_core.read_project(tmp / (bad + ".lpproj"))
            ck(label, False)
        except lp_core.PushError as ex:
            ck(label, word in str(ex))

    print("2. A normal save keeps the save points and recordings")
    edit = {"edits": {str(TEXT): {"label": "Changed"}}}
    w = fresh(SONG, "edit")
    r = push(w, edit)
    a, b = stored(SONG), stored(w)
    ck("saved, the text is changed", r["ok"] and lp_core.read_project(w).objs[TEXT] != pn.objs[TEXT], r.get("error", ""))
    ck("all %d save point entries: stored bytes identical" % len(SP), len(SP) > 20 and all(a[n] == b.get(n) for n in SP))
    ck("all recordings and plugin states: stored bytes identical", all(a[n] == b.get(n) for n in a if n.startswith("Resources/")))
    ck("the unedited file is in the archive folder", sha(r["archive"]) == song_sha and Path(r["archive"]).parent == w.parent / "archive")
    w = fresh(files_zip, "fileszip")
    r = push(w, edit)
    ck("zip from the Files app: saved as such a zip, unedited one archived",
       r["ok"] and lp_core.read_project(w).kind == "fileszip" and sha(r["archive"]) == sha(files_zip), r.get("error", ""))
    ck("... and its save points are unchanged", all(content(lp_core.read_project(w).zip)[n] == C[n] for n in SP))

    print("3. A widget that only a save point still names can be deleted")
    live = [n for n in C if n.endswith(".controllerprofile") and n not in SP]
    name = b"#%d" % BUTTON
    ck("setup: named by the save points, not by the project's own controllers",
       any(name in C[n] for n in SP) and not any(name in C[n] for n in live))
    w = fresh(SONG, "delete")
    r = push(w, {"deleted": [BUTTON], "ghosts": "remove"})
    ck("deleted", r["ok"] and not r.get("skipped") and BUTTON not in lp_core.read_project(w).objs, str(r.get("error") or r.get("skipped") or "")[:120])
    b = stored(w)
    ck("save points unchanged", all(a[n] == b.get(n) for n in SP))

    print("4. Trim to the newest 2")
    w = fresh(SONG, "trim")
    r = push(w, {"savepoints": {"keep": 2, "remove": 3}})
    ck("a wrong count is left out and named, nothing written", r["ok"] and r.get("nothing") and "confirmation" in str(r.get("skipped")) and sha(w) == song_sha, str(r)[:200])
    r = push(w, {"savepoints": {"keep": 2, "remove": 2}})
    c, b = content(w), stored(w)
    ck("the 2 newest are kept, byte-identical", r["ok"] and [x["id"] for x in points(w)] == IDS[2:] and
       all(a[n] == b.get(n) for n in SP if save_points.point_id(n) in IDS[2:]), r.get("error", ""))
    ck("nothing of the removed ones is left", not any(save_points.point_id(n) in IDS[:2] for n in c))
    gone = {n[10:] for n in C if n.startswith("Resources/")} - {n[10:] for n in c if n.startswith("Resources/")}
    ck("only the 2 plugin states nobody uses any more are gone", gone == {FX_1, FX_12}, str(sorted(gone)))
    ck("a recording that only a kept save point's database names stays", "Resources/" + REC_DB in c)

    with zipfile.ZipFile(SONG) as z:
        used = save_points.protected_resources(z.namelist(), z.read, include_project=False)
    ck("taking the audio out of a project: the recordings its save points need are named as protected", {REC_LIVE, REC_OLD, REC_DB} <= used)

    print("5. Remove all save points")
    r = push(w, {"savepoints": {"keep": 0, "remove": 2}})
    c = content(w)
    ck("the list is empty the way Loopy writes it", r["ok"] and b"<array/>" in c[save_points.LIST] and plistlib.loads(c[save_points.LIST]) == [], r.get("error", ""))
    ck("no save point entries left", not any(n.startswith("Save Points/") for n in c))
    ck("the project's own recording stays although Resources.plist does not list it", "Resources/" + REC_LIVE in c and "Resources/" + FX_LIVE in c)
    ck("the recording only save points used is gone", "Resources/" + REC_OLD not in c)
    h = sha(w)
    r = push(w, {"savepoints": {"keep": 0, "remove": 0}})
    ck("once more: nothing to write, file unchanged", r.get("nothing") and sha(w) == h, r.get("error", ""))

    print("6. Other files that are overwritten")
    clock = next(d for t, d in pn.objs.values() if t == "Clock")
    spec = {"objects": [{"id": 1, "type": "Clock", "json": clock}], "sequence": 1, "thumbnail": None}
    new = tmp / "create" / "New.lpproj"
    new.parent.mkdir()
    lp_push05.create_project(new, spec)
    first = sha(new)
    lp_push05.create_project(new, spec)
    ck("a new project over an existing file: the old one is archived", [sha(f) for f in (new.parent / "archive").iterdir()] == [first])
    lib = tmp / "lib.json"
    lib.write_text("{}", encoding="utf-8")
    plugin_lib._write_json(lib, {"a": 1})
    ck("the plugin library is written, no extra backup folder", json.loads(lib.read_text(encoding="utf-8")) == {"a": 1} and not (tmp / "_backups").exists())
    ck("the project used for all of this is unchanged", sha(SONG) == song_sha)
finally:
    ck("the sample itself is unchanged", sha(SOURCE) == src_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
