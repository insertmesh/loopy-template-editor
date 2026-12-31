r"""v0.20.007: projects of other Loopy versions (TE-143) and zips with the project in any top folder (TE-145).
Run: py -3 -I -X utf8 test_v020_7_versions.py [project.lpproj]      default source: tests\samples\TE_Demo.lpproj; TE_BASE_PROJECT, and every
.lpproj beside it, are used too when set. Works on temp copies only. No real file of another Loopy version exists here: the "other" files are
real ones with Build 760 and invented extras.

A  every real build 725 project passes the check without a finding, and is not checked when it is opened
B  build 760 + extras, with lp_core.OVERWRITE_NEWER_BUILDS off (on: test_v021_builds.py): opens, lists the extras, saves only into a new file; only the wanted change differs, every unknown part is identical
C  another structure (many kinds): view only, can still be shown, every save address is refused, the file is unchanged
D  what a save may not do to unknown parts: lose them, or delete something they use
E  packing: one top folder of any name opens; two or none are refused
F  plugin capture; new projects are build 725
"""
import hashlib
import http.client
import json
import os
import plistlib
import shutil
import sqlite3
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import plugin_lib  # noqa: E402
import structure_check as SC  # noqa: E402
import editor_server as es  # noqa: E402

lp_core.OVERWRITE_NEWER_BUILDS = False

SOURCES = [Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"]
if os.environ.get("TE_BASE_PROJECT"):
    base = Path(os.environ["TE_BASE_PROJECT"])
    SOURCES += [base] + [f for f in sorted(base.parent.glob("*.lpproj")) if f != base]
else:
    print("skipped: TE_BASE_PROJECT is not set: the checks on that project and the ones next to it did not run")
SOURCES = [f for f in SOURCES if f.exists()]
if not SOURCES:
    print("skipped: samples not in repo")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


sha = lambda f: hashlib.sha256(Path(f).read_bytes()).hexdigest()
tmp = Path(tempfile.mkdtemp(prefix="te_ver_"))
es.RECENT_FILE = tmp / "recent.json"
PROFILE = lp_core.PROFILE


def remake(src, dst, build="760", sql=None, profile=None, hw=None, info=None, files=None, drop=()):
    """A copy of a project with another Build; sql(con) / profile(text) / hw(text) change its parts."""
    zin = zipfile.ZipFile(lp_core.read_project(src).zip)
    dst.parent.mkdir(parents=True, exist_ok=True)
    done = {}
    if sql and "Project.sqlite" not in drop:       # first: the profile changes may need the ids it finds
        db = tmp / "x.sqlite"
        db.write_bytes(zin.read("Project.sqlite"))
        con = sqlite3.connect(db)
        sql(con)
        con.commit()
        con.close()
        done["Project.sqlite"] = db.read_bytes()
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
        for i in zin.infolist():
            data = done.get(i.filename) or zin.read(i)
            if i.filename in drop:
                continue
            if i.filename == "Info.plist":
                data = plistlib.dumps({**plistlib.loads(data), "Build": build, **(info or {})})
            if i.filename == PROFILE and profile:
                data = profile(data.decode("utf-8")).encode("utf-8")
            if i.filename.startswith("Control Profiles/") and hw:
                data = hw(data.decode("utf-8")).encode("utf-8")
            z.writestr(i, data)
        for n, data in (files or {}).items():
            z.writestr(n, data)
    return dst


def row(con, typ):
    i, c = con.execute("select id, contents from objects where type=? order by id", (typ,)).fetchone()
    return i, (c if isinstance(c, bytes) else c.encode("utf-8"))


NEW_ACTION = ("\t\t<dict>\n\t\t\t<key>Actions</key>\n\t\t\t<array>\n\t\t\t\t<dict>\n\t\t\t\t\t<key>Identifier</key>\n\t\t\t\t\t<string>Pinch Page</string>\n"
              "\t\t\t\t\t<key>Parameters</key>\n\t\t\t\t\t<dict>\n\t\t\t\t\t\t<key>Pinch Scale</key>\n\t\t\t\t\t\t<real>1.5</real>\n\t\t\t\t\t</dict>\n"
              "\t\t\t\t\t<key>Subject</key>\n\t\t\t\t\t<string>#%d</string>\n\t\t\t\t\t<key>Timing</key>\n\t\t\t\t\t<string>Sequential</string>\n"
              "\t\t\t\t</dict>\n\t\t\t</array>\n\t\t\t<key>Trigger</key>\n\t\t\t<string>%d:Pinch</string>\n\t\t</dict>\n")


def extras(src, dst):
    """Build 760 with an unknown object type, an unknown widget on a page, an unknown field on a button, an unknown action, an unknown file and table."""
    ids = {}

    def sql(con):
        b, raw = row(con, "ButtonWidget")
        ids["button"], ids["other"] = b, con.execute("select id from objects where type='ButtonWidget' order by id desc").fetchone()[0]
        con.execute("update objects set contents=? where id=?", (raw[:-1] + b',"icon":{"name":"star.fill","color":{"_type":"Color","_value":[1,0,0,1]},"title":"Star"}}', b))
        top = con.execute("select value from meta where name='sequence'").fetchone()[0]
        con.execute("insert into objects values (?,?,?)", (top + 1, "IconLibrary", b'{"icons" : [ "star.fill" ],"of":{"_type":"ButtonWidget","_value":%d}}' % ids["other"]))
        con.execute("insert into objects values (?,?,?)", (top + 2, "MeterWidget", b'{"frame":{"_type":"Rect","_value":[0,0,1,1]},"level":0.5}'))
        page = next(i for i, c in con.execute("select id, contents from objects where type='Scene'") if b'"_value":%d}' % b in c)
        c = con.execute("select contents from objects where id=?", (page,)).fetchone()[0]
        con.execute("update objects set contents=? where id=?", (c.replace(b'"widgets":[', b'"widgets":[{"_type":"MeterWidget","_value":%d},' % (top + 2)), page))
        con.execute("update meta set value=? where name='sequence'", (top + 2,))
        con.execute("create table zoom (page integer, scale real)")
        con.execute("insert into zoom values (1, 1.25)")
        ids.update(lib=top + 1, meter=top + 2, page=page)

    remake(src, dst, sql=sql, profile=lambda t: t.replace("<key>Bindings</key>\n\t<array>\n", "<key>Bindings</key>\n\t<array>\n" + NEW_ACTION % (ids["button"], ids["button"]), 1),
           files={"Icons/star.png": b"not really a picture"})
    return ids


# the server, in this process
srv = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
es.Handler.log_message = lambda *a: None


def ask(method, path, body=None):
    c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=120)
    c.request(method, path, None if body is None else json.dumps(body), {"X-TE": "1", "Content-Type": "application/json"})
    r = c.getresponse()
    data = r.read().decode("utf-8")
    c.close()
    return r.status, data


def post(path, body):
    return json.loads(ask("POST", path, body)[1])


def openp(path):
    return post("/api/load_path", {"path": str(path)})


def page_te():
    """The page is made without an error; returns what it knows about the file."""
    st, h = ask("GET", "/")
    if st != 200 or "window.TE = " not in h:
        return {"error": h[:1500]}
    return json.JSONDecoder().raw_decode(h, h.index("window.TE = ") + 12)[0]


def picker(target):
    es.native_pick = lambda *a, **k: str(target)


print("A  real build 725 projects")
for f in SOURCES:
    p = lp_core.read_project(f)
    r = SC.run(p.zip)
    ck(f"{f.name}: build {p.build}, no failure, nothing unknown", p.build == "725" and r["ok"] and not r["failures"] and not r["unknown"], str(r)[:600])
    ck(f"{f.name}: opened as before (no check, all saves)", p.check is None and p.saves == "all")

for SOURCE in SOURCES[:1] + [f for f in SOURCES[1:] if f.stem in ("base", "master")]:
    print("B  build 760 with extras, from " + SOURCE.name)
    d = tmp / ("b_" + SOURCE.stem)
    F = d / "New_v0.5.lpproj"
    ids = extras(SOURCE, F)
    h0 = sha(F)
    r = openp(F)
    ck("opens; saves only into new files", r.get("ok") and r["build"] == "760" and r["saves"] == "new", str(r)[:600])
    u = " | ".join((r.get("check") or {}).get("unknown", []))
    ck("the extras are listed", all(x in u for x in ("IconLibrary", "MeterWidget", "“icon”", "Pinch Page", "Icons/star.png", "zoom")), u)
    ck("... without an object number", "#" not in u, u)
    te = page_te()
    ck("the page is made and knows the state", te.get("saves") == "new" and te.get("buildOk") is False, str(te)[:1500])
    B, lid = str(ids["button"]), te.get("loadId")
    edit = {"edits": {B: {"label": "Seven Sixty"}}}
    r = post("/api/push", {"loadId": lid, **edit})
    ck("POST overwrite is refused, the file is unchanged", not r["ok"] and "new file" in r["error"] and sha(F) == h0, str(r)[:300])
    pv = json.loads(ask("GET", "/api/save_version_preview")[1])
    ck("the preview says that the old file stays", pv.get("ok") and pv.get("keepsOld") is True, str(pv))
    ck("the preview of the changes works", post("/api/preview", {"loadId": lid, **edit}).get("ok"))
    r = post("/api/save_version", {"loadId": lid, **edit})
    N = d / "New_v0.51.lpproj"
    ck("Save new version works", r.get("ok") and r["file"] == N.name and not r["skipped"], str(r)[:600])
    ck("the original stays where it is, unchanged, and no archive folder appears", F.exists() and sha(F) == h0 and not (d / "archive").exists())
    ck("the result names the check and what is kept", any("760" in s and "IconLibrary" in s for s in r.get("steps", [])), str(r.get("steps")))
    a, b = lp_core.read_project(F), lp_core.read_project(N)
    ck("the new file is still build 760 and passes the check", b.build == "760" and b.saves == "new")
    diff = [i for i in a.raw if a.raw[i] != b.raw.get(i)]
    allowed = {ids["button"]} | {i for i, (t, x) in a.objs.items() if t == "TextWidget" and a.raw[i] != b.raw.get(i)}
    ck("only the wanted object differs (and the version text)", set(a.raw) == set(b.raw) and ids["button"] in diff and set(diff) <= allowed, str(diff[:9]))
    raw, d0 = a.raw[ids["button"]], a.objs[ids["button"]][1]
    old = (raw.replace(('"title":' + lp_core.json_str(d0["title"])).encode(), b'"title":"Seven Sixty"', 1) if "title" in d0
           else raw[:-1] + b',"title":"Seven Sixty"}')
    ck("in it only the name differs, the unknown field is identical", b.raw[ids["button"]] == old, repr(b.raw[ids["button"]])[:300])
    za, zb = zipfile.ZipFile(F), zipfile.ZipFile(N)
    ck("every other part of the package is byte-identical", za.namelist() == zb.namelist() and all(za.read(n) == zb.read(n) for n in za.namelist() if n != "Project.sqlite"))
    (tmp / "z.sqlite").write_bytes(zb.read("Project.sqlite"))
    con = sqlite3.connect(tmp / "z.sqlite")
    ck("the unknown table is still there", con.execute("select * from zoom").fetchall() == [(1, 1.25)])
    con.close()
    # going on in the new file: again a new file each time
    h1, lid = sha(N), r["loadId"]
    r2 = post("/api/push", {"loadId": lid, **edit})
    ck("the new file cannot be overwritten either", not r2["ok"] and sha(N) == h1)
    W = ids["other"]

    r = post("/api/save_version", {"loadId": lid, "added": [{"uid": "new1", "page": next(i for i, s in enumerate(lp_core.refs(next(x for t, x in b.objs.values() if t == "Project")["scenes"])) if s == ids["page"]),
                                                              "kind": "button", "from": None, "label": "Fresh", "color": "#ff0000", "frame": [0, 0, 1, 1]}]})
    N2 = d / "New_v0.52.lpproj"
    ck("the next save makes the next file (with a new widget)", r.get("ok") and N2.exists() and sha(N) == h1 and not r["skipped"], str(r)[:600])
    c = lp_core.read_project(N2)
    ck("... the unknown widget is still first in the page's list", lp_core.refs(c.objs[ids["page"]][1]["widgets"])[0] == ids["meter"] and c.raw[ids["meter"]] == b.raw[ids["meter"]]
       and c.raw[ids["lib"]] == b.raw[ids["lib"]] and len(c.objs) == len(b.objs) + 1)
    picker(d / "Copy.lpproj")
    r = post("/api/save_as", {"loadId": r["loadId"], "edits": {B: {"label": "As"}}})
    ck("Save as new project works", r.get("ok") and lp_core.read_project(d / "Copy.lpproj").objs[ids["button"]][1]["title"] == "As", str(r)[:400])
    ck("no temporary file is left", not [x.name for x in d.iterdir() if x.name.startswith(".te")])

    if SOURCE is SOURCES[0]:
        print("D  unknown parts are protected")

        def push(payload, dest):
            p = lp_core.read_project(F)
            return p, lp_push05.push(F, dict(p.token), payload, log=lambda *_: None, dest=dest)
        # a deleted color takes its MIDI and audio rows along: the file it leaves passes the check again
        q = lp_core.read_project(F)
        own = {lp_core.ref(x.get("group")) for t, x in q.objs.values() if t in ("GroupMIDISource", "GroupAudioSource")}
        G = next(i for i in lp_core.refs(next(x for t, x in q.objs.values() if t == "Project")["groups"]) if i in own)
        p, r = push({"deletedGroups": [{"id": str(G), "mode": "delete"}]}, d / "kc.lpproj")
        c = lp_core.read_project(d / "kc.lpproj")
        ck("a color with its MIDI row deleted: the file still saves as a new file", r.get("ok") and not r.get("skipped") and G not in c.objs and c.saves == "new", str(r)[:600])
        p, r = push({"edits": {B: {"label": "Kept"}, str(W): {"label": "Other"}}, "deleted": []}, d / "k0.lpproj")
        ck("two edits are both written", not r["skipped"])
        heads = {b["Trigger"].partition(":")[0] for b in lp_core.read_project(F).profile["Bindings"]}
        slider = next(str(i) for i, (t, _) in sorted(p.objs.items()) if t == "SliderWidget" and str(i) in heads)
        p, r = push({"deleted": [slider]}, d / "k4.lpproj")
        before, after = (zipfile.ZipFile(x).read(PROFILE).decode() for x in (F, d / "k4.lpproj"))
        block = NEW_ACTION % (ids["button"], ids["button"])
        ck("the on-screen profile is rewritten, the unknown action in it stays byte for byte", block in before and block in after and before != after)
        p, r = push({"edits": {B: {"color": "#00ff00", "label": "L"}}}, d / "k1.lpproj")
        q = lp_core.read_project(d / "k1.lpproj") if (d / "k1.lpproj").exists() else p
        ck("a second color inside the unknown field is never changed", q.objs[ids["button"]][1]["icon"] == p.objs[ids["button"]][1]["icon"], str(r)[:300])
        try:
            p, r = push({"edits": {B: {"label": "Stays"}}, "deleted": [str(W)]}, d / "k2.lpproj")
            q = lp_core.read_project(d / "k2.lpproj")
            nothing_lost = True
        except lp_core.PushError as ex:
            r, q, nothing_lost = {"error": str(ex)}, None, not (d / "k2.lpproj").exists()
        ck("deleting an object: the unknown row that points at it stays identical", nothing_lost and (q is None or q.raw[ids["lib"]] == p.raw[ids["lib"]]), str(r)[:300])
        mk = lambda **k: type("P", (), k)()
        o1 = {1: ("ButtonWidget", {"icon": {"of": {"_type": "Track", "_value": 2}}}), 2: ("Track", {})}
        ck("kept(): a lost field and a field that still uses a deleted object are found",
           SC.kept(mk(check={}, objs=o1), {1: ("ButtonWidget", {}), 2: o1[2]}) and SC.kept(mk(check={}, objs=o1), {1: o1[1]}) and not SC.kept(mk(check={}, objs=o1), o1)
           and not SC.kept(mk(check=None, objs=o1), {1: ("ButtonWidget", {})}))
        v = remake(F, d / "small.lpproj", files=None)
        ck("a changed number of the build alone is no finding", SC.run(remake(SOURCE, d / "plain.lpproj")) == {"ok": True, "failures": [], "unknown": []} and v.exists())

print("C  another structure")
S = SOURCES[0]


def ren_col(con):
    con.execute("alter table objects rename column contents to payload")


def on_row(typ, fn):
    def f(con):
        i, raw = row(con, typ)
        con.execute("update objects set contents=? where id=?", (fn(raw), i))
    return f


def key(old, new):
    return lambda raw: raw.replace(old, new, 1)


broken = {
    "a missing column (contents)": dict(sql=ren_col),
    "a missing column (type)": dict(sql=lambda c: (c.execute("drop index if exists types"), c.execute("alter table objects rename column type to kind"))),
    "a missing table (meta)": dict(sql=lambda c: c.execute("drop table meta")),
    "a missing table (objects)": dict(sql=lambda c: c.execute("drop table objects")),
    "bindings of another shape": dict(profile=lambda t: t.replace("<key>Trigger</key>", "<key>Source</key>")),
    "actions of another shape": dict(hw=lambda t: t.replace("<key>Identifier</key>", "<key>Name</key>")),
    "the bindings list renamed": dict(profile=lambda t: t.replace("<key>Bindings</key>", "<key>Mappings</key>")),
    "triggers written in another way": dict(profile=lambda t: t.replace("<key>Trigger</key>\n\t\t\t<string>", "<key>Trigger</key>\n\t\t\t<string>w/")),
    "a profile that is no plist": dict(profile=lambda t: "{}"),
    "no internal profile": dict(drop=(PROFILE,)),
    "no database": dict(drop=("Project.sqlite",)),
    "pages under another name": dict(sql=lambda c: c.execute("update objects set type='Page' where type='Scene'")),
    "no project row": dict(sql=lambda c: c.execute("delete from objects where type='Project'")),
    "a widget without a position": dict(sql=on_row("SliderWidget", key(b'"frame"', b'"bounds"'))),
    "a position of another form": dict(sql=on_row("ButtonWidget", key(b'{"_type":"Rect","_value":[', b'{"_type":"Rect","_value":["a",'))),
    "text instead of a number": dict(sql=on_row("SliderWidget", key(b'"type":', b'"type":"x","was":'))),
    "a list written with spaces": dict(sql=on_row("Scene", key(b'"widgets":[', b'"widgets": ['))),
    "a reference to nothing": dict(sql=on_row("TrackPlaybackSequenceTrack", key(b'"_type":"Track","_value":', b'"_type":"Track","_value":99'))),
    "an object that is no JSON": dict(sql=on_row("Track", lambda raw: b"bplist00")),
    "a counter that is too low": dict(sql=lambda c: c.execute("update meta set value=5")),
}
SAVES = ("/api/push", "/api/save_version", "/api/save_as", "/api/save_mockup", "/api/ctrl_shapes")
for n, (what, kw) in enumerate(broken.items()):
    f = remake(S, tmp / f"c{n}" / "Other_v1.lpproj", **kw)
    h = sha(f)
    r = openp(f)
    te = page_te() if r.get("ok") else {}
    picker(f.parent / "Never.lpproj")
    B = next(i for i, (t, _) in lp_core.read_project(S).objs.items() if t == "ButtonWidget")
    ans = [post(a, {"loadId": te.get("loadId"), "edits": {str(B): {"label": "X"}}, "device": "x", "shapes": {}}) for a in SAVES] if te else [{"ok": True}]
    pv = json.loads(ask("GET", "/api/save_version_preview")[1])
    ok = r.get("ok") and r["saves"] == "none" and r["check"]["failures"] and te.get("saves") == "none"
    ck(f"{what}: opens, view only, can be shown", ok, str(r)[:400] + str(te)[:1500])
    ck("   every save is refused, nothing is written", not pv.get("ok") and all(not a.get("ok") and "view-only" in a.get("error", "") for a in ans)
       and sha(f) == h and [x.name for x in f.parent.iterdir()] == [f.name], str(ans)[:500] + str([x.name for x in f.parent.iterdir()]))
f = tmp / "c0" / "Other_v1.lpproj"
p = lp_core.read_project(f)
for kw in ({}, {"new_file": True}, {"dest": tmp / "c0" / "n.lpproj"}):
    try:
        lp_push05.push(f, dict(p.token), {"edits": {}}, **kw)
        ck(f"the writer itself refuses {kw}", False)
    except lp_core.PushError:
        ck(f"the writer itself refuses {list(kw)}", not (tmp / "c0" / "n.lpproj").exists())
f = remake(S, tmp / "old" / "o.lpproj")
p = lp_core.read_project(f)
try:
    lp_core.push(f, dict(p.token), {str(B): {"label": "X"}})
    ck("the old layout writer refuses an overwrite of build 760", False)
except lp_core.PushError as ex:
    ck("the old layout writer refuses an overwrite of build 760", "new file" in str(ex))

print("E  packing")
E = tmp / "e"
E.mkdir()


def pack(name, tops, more=()):
    with zipfile.ZipFile(E / name, "w", zipfile.ZIP_DEFLATED) as z, zipfile.ZipFile(lp_core.read_project(S).zip) as s:
        for t in tops:
            for n in s.namelist():
                z.writestr(t + n, s.read(n))
        for n in more:
            z.writestr(n, b"hello")
    return E / name


f = pack("My dials.lpproj", ["Preset v1.2 dials/"])
p = lp_core.read_project(f)
ck("one top folder of any name opens; the name is the file's", p.kind == "fileszip" and p.name == "My dials" and len(p.objs) == len(lp_core.read_project(S).objs), p.name)
ck("X.lpproj.zip is called X", lp_core.package_name(pack("Song.lpproj.zip", ["stuff/"])) == "Song")
ck("a top folder X.lpproj still gives the name", lp_core.package_name(pack("other.zip", ["Real.lpproj/"])) == "Real")
f = pack("beside.zip", ["stuff/"], ["read me.txt", "notes/a.txt"])
r = openp(f)
te = page_te()
r2 = post("/api/push", {"loadId": te.get("loadId"), "edits": {str(B): {"label": "Zipped"}}})
with zipfile.ZipFile(f) as z:
    ck("other files beside it are fine, and are kept by Save project", r.get("ok") and r2.get("ok") and z.read("read me.txt") == b"hello" and z.read("notes/a.txt") == b"hello"
       and "stuff/Info.plist" in z.namelist() and lp_core.read_project(f).objs[B][1]["title"] == "Zipped", str(r2)[:400])
for name, tops, more, word in (("two.zip", ["a/", "b/"], (), "2 Loopy projects"), ("none.zip", [], ["a/Info.plist", "b/x"], "no Loopy project"),
                               ("deep.zip", ["x/y/"], (), "no Loopy project")):
    r = openp(pack(name, tops, more))
    ck(f"{name} is refused with a clear message", not r.get("ok") and word in r.get("error", ""), str(r))
for f in SOURCES:
    if f.stem == "dials":
        c = tmp / "dials.lpproj"
        shutil.copy2(f, c)
        r = openp(c)
        ck("the sample dials.lpproj opens as it is", r.get("ok") and page_te().get("stem") == "dials", str(r)[:300])

print("F  plugin capture, new projects")
lib = tmp / "plugins"
real_dir = plugin_lib.lib_dir
shutil.copytree(real_dir(), lib)
plugin_lib.lib_dir = lambda: lib
try:
    ck("capture from another build that passed", plugin_lib.capture(remake(S, tmp / "p1.lpproj")).get("ok"))
    try:
        plugin_lib.capture(tmp / "c4" / "Other_v1.lpproj")
        ck("capture from one that did not pass is refused", False)
    except lp_core.PushError as ex:
        ck("capture from one that did not pass is refused", "760" in str(ex))
finally:
    plugin_lib.lib_dir = real_dir
try:
    lp_push05.create_project(tmp / "new.lpproj", {"build": "760"})
    made = True
except Exception as ex:  # noqa: BLE001
    made = (tmp / "new.lpproj").exists()
ck("a new project is always build 725", lp_core.SUPPORTED_BUILD == "725" and not made
   and 'build = str(spec.get("build") or lp_core.SUPPORTED_BUILD)' in (HERE.parent / "editor" / "lib" / "lp_push05.py").read_text(encoding="utf-8"))

srv.shutdown()
srv.server_close()
shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{total - len(fails)} of {total} passed" + ("" if not fails else "; FAILED: " + "; ".join(fails)))
sys.exit(1 if fails else 0)
