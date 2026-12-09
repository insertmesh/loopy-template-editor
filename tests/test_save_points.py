r"""23_save_points test: iPad-saved projects (Files-zip / package folder), save points kept byte-identical,
the validate fix (old save points no longer block deletes), trim / remove all, resource protection, archive.

Run:  py -3 -X utf8 test_save_points.py
Works on temporary copies; the sources are never written:
  TEMPLATES\SAFE_COPIES\JAM_BASE_2026-11-24.lpproj         (a normal .lpproj with 4 save points)
  TEMPLATES\SAVE_POINTS\Lp8x5_Test_R10.files.zip            (Files-app zip of a Loopy-saved package, 4 save points)
  TEMPLATES\SAVE_POINTS\Lp8x5_Test_R10-nosavepoints.files.zip
"""
import hashlib
import plistlib
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lpproj_zip  # noqa: E402
import save_points  # noqa: E402

T = HERE.parent.parent / "TEMPLATES"
JAM = T / "SAFE_COPIES" / "JAM_BASE_2026-11-24.lpproj"
SP = T / "SAVE_POINTS" / "Lp8x5_Test_R10.files.zip"
NOSP = T / "SAVE_POINTS" / "Lp8x5_Test_R10-nosavepoints.files.zip"
OLD_ONLY_WIDGET = 10789  # JAM '▶ Intro': only the save-point profile copies name it; the pre-23 validate refused its delete
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-80s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return lp_core.file_token(path)["sha256"]


_missing = [f.name for f in (JAM, SP, NOSP) if not f.exists()]
if _missing:
    # the samples are private project files and are not in the repo (fresh clone): skip, don't fail
    print("skipped: samples not in repo (" + ", ".join(_missing) + ")")
    sys.exit(0)

src_sha = {f: sha(f) for f in (JAM, SP, NOSP)}
tmp = Path(tempfile.mkdtemp(prefix="te_s23_"))


def fresh(src, name, folder=None):
    d = tmp / (folder or "")
    d.mkdir(parents=True, exist_ok=True)
    w = d / name
    shutil.copy2(src, w)
    return w


def push(work, payload, **kw):
    p = lp_core.read_project(work)
    try:
        return lp_push05.push(work, dict(p.token), payload, log=lambda *_: None, **kw)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def raw_entries(path):
    """name -> exact stored bytes (local header + compressed data + descriptor)."""
    es, _ = lpproj_zip.read_entries(Path(path).read_bytes())
    return {e.name: bytes(e.local_header) + e.cdata + e.descriptor for e in es}


def content(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist()}


def points(path):
    with zipfile.ZipFile(path) as z:
        return save_points.read(z.namelist(), z.read)


# ---------------------------------------------------------------- 1. open what Loopy saves
print("1. Open a Files-zip, a package folder and a normal .lpproj")
pf = lp_core.read_project(SP)
ck("Files-zip is read as 'fileszip', name from its X.lpproj/ folder", pf.kind == "fileszip" and pf.name == "Lp8x5_Test_R10")
ck("build 725, 59 entries (no __MACOSX, no folders)", pf.build == "725" and len(pf.names) == 59
   and not any("__MACOSX" in n or n.endswith("/") for n in pf.names), str(len(pf.names)))
pkg = tmp / "unzipped"
with zipfile.ZipFile(SP) as z:
    z.extractall(pkg)
pd = lp_core.read_project(pkg / "Lp8x5_Test_R10.lpproj")
ck("package folder is read as 'folder' (__MACOSX next to it ignored)", pd.kind == "folder" and pd.build == "725")
ck("folder and Files-zip give the same entries and bytes", content(pd.zip) == content(pf.zip))
ck("the import copy is a normal .lpproj zip", lp_core.source_kind(pf.zip) == "zip")
ck("normal .lpproj still 'zip', read from the file itself", lp_core.read_project(JAM).kind == "zip"
   and lp_core.read_project(JAM).zip == JAM)
zero = tmp / "zero.lpproj"
zero.write_bytes(b"")
try:
    lp_core.read_project(zero)
    ck("0-byte iCloud placeholder refused with a hint", False)
except lp_core.PushError as ex:
    ck("0-byte iCloud placeholder refused with a hint", "Files app" in str(ex))
(tmp / "notproj.lpproj").mkdir()
try:
    lp_core.read_project(tmp / "notproj.lpproj")
    ck("folder without Info.plist refused", False)
except lp_core.PushError:
    ck("folder without Info.plist refused", True)
r = push(fresh(SP, "R10.files.zip"), {"edits": {"5731": {"label": "x"}}})
ck("Push into a Files-zip is refused (Save as first)", not r["ok"] and "Save as" in r.get("error", ""), r.get("error", "")[:60])
ck("API contract: read_project of a Files-zip has objs, profile, hw", bool(pf.objs) and bool(pf.profile) and bool(pf.hw))

# ---------------------------------------------------------------- 2. Save as from a Files-zip (what the server does)
print("2. Save as: Files-zip -> normal .lpproj, then a Push into it")
out = tmp / "saveas" / "Lp8x5_Test_R10.lpproj"
out.parent.mkdir()
shutil.copy2(pf.zip, out)
txt = next(i for i, (t, d) in pf.objs.items() if t == "TextWidget")
r = push(out, {"edits": {str(txt): {"label": "S23 save-as"}}}, new_file=True)
ck("Push into the saved-as copy ok", r["ok"], r.get("error", ""))
before, after = content(SP if False else pf.zip), content(out)
sp_names = [n for n in before if save_points.is_save_point_entry(n)]
ck("all %d save-point entries read back identical" % len(sp_names), all(before[n] == after[n] for n in sp_names))
ck("4 save points listed after the Push", len(points(out)) == 4)

# ---------------------------------------------------------------- 3. a normal Push keeps save points byte-identical
print("3. Normal Push on JAM_BASE keeps Save Points/ byte-identical")
w = fresh(JAM, "JAM_edit.lpproj")
r = push(w, {"edits": {"5731": {"label": "S23 normal push"}}})
ck("Push ok", r["ok"], r.get("error", ""))
a, b = raw_entries(JAM), raw_entries(w)
sp_names = [n for n in a if save_points.is_save_point_entry(n)]
ck("%d save-point entries, stored bytes identical" % len(sp_names), len(sp_names) == 41 and all(a[n] == b.get(n) for n in sp_names),
   str(len(sp_names)))
ck("no copy made for a file outside RELEASE", r.get("backup") == "" and not (w.parent / "_backups").exists())

# ---------------------------------------------------------------- 4. the validate fix
print("4. Widget delete that only an old save point still names (was refused)")
w = fresh(JAM, "JAM_del.lpproj")
with zipfile.ZipFile(JAM) as z:
    live_names = any(("#%d" % OLD_ONLY_WIDGET) in z.read(n).decode("utf-8", "replace")
                     for n in z.namelist() if n.endswith(".controllerprofile") and not n.startswith("Save Points/"))
    sp_names_it = any(("#%d" % OLD_ONLY_WIDGET) in z.read(n).decode("utf-8", "replace")
                      for n in z.namelist() if n.endswith(".controllerprofile") and n.startswith("Save Points/"))
ck("precondition: #%d named by a save-point profile, not by a live one" % OLD_ONLY_WIDGET, sp_names_it and not live_names)
r = push(w, {"deleted": [OLD_ONLY_WIDGET], "ghosts": "remove"})
ck("delete of #%d is written" % OLD_ONLY_WIDGET, r["ok"], r.get("error", "")[:120])
p = lp_core.read_project(w)
ck("widget gone from the project", OLD_ONLY_WIDGET not in p.objs)
a, b = raw_entries(JAM), raw_entries(w)
ck("save-point profiles untouched (still name it, byte-identical)",
   all(a[n] == b.get(n) for n in a if save_points.is_save_point_entry(n)))

# ---------------------------------------------------------------- 5. trim + resources
print("5. Trim to the newest 2, then remove all")
pts = points(JAM)
ck("JAM has 4 save points, oldest first", len(pts) == 4 and pts[0]["date"] < pts[-1]["date"])
w = fresh(JAM, "JAM_trim.lpproj")
r = push(w, {"savepoints": {"keep": 2, "remove": 3}})
ck("a wrong confirmation count is refused", not r["ok"] and "confirmation" in r.get("error", ""))
ck("... and nothing was written", sha(w) == src_sha[JAM])
r = push(w, {"savepoints": {"keep": 2, "remove": 2}})
ck("trim to 2 ok", r["ok"], r.get("error", ""))
after = points(w)
ck("the 2 newest are kept", [x["id"] for x in after] == [x["id"] for x in pts[2:]])
names_w = set(content(w))
ck("no entry of a removed save point left", not any(save_points.point_id(n) in {x["id"] for x in pts[:2]} for n in names_w))
a, b = raw_entries(JAM), raw_entries(w)
ck("kept save points byte-identical", all(a[n] == b[n] for x in pts[2:] for n in x["entries"]))
proj_res = save_points.resource_names(content(JAM)["Resources.plist"])
need = proj_res | set().union(*(x["resources"] for x in pts[2:]))
ck("every resource the project or a kept save point lists is still there",
   all("Resources/" + r_ not in a or "Resources/" + r_ in b for r_ in need))
only_old = set().union(*(x["resources"] for x in pts[:2])) - need
gone = {n for n in a if n.startswith("Resources/")} - set(b)
ck("only resources used just by removed save points were removed", gone == {"Resources/" + x for x in only_old if "Resources/" + x in a},
   str(sorted(gone)))
ck("Save Points.plist keeps Loopy's text for the kept items",
   all(x["id"].encode() in content(w)[save_points.LIST] for x in pts[2:]))
r = push(w, {"savepoints": {"keep": 0, "remove": 2}})
ck("remove all ok", r["ok"], r.get("error", ""))
c = content(w)
ck("Save Points.plist is an empty <array/>", b"<array/>" in c[save_points.LIST] and plistlib.loads(c[save_points.LIST]) == [])
ck("no Save Points/ entries left", not any(n.startswith("Save Points/") for n in c))
ck("the project's own resources are all still there", all("Resources/" + x in c for x in proj_res if "Resources/" + x in a))
r = push(w, {"savepoints": {"keep": 0, "remove": 0}})
ck("nothing left to remove: 'Nothing to write'", not r["ok"] and "Nothing to write" in r.get("error", ""))

# R10 from the Files-zip: trim after Save as, resource files are shared and must all stay
out2 = tmp / "saveas2" / "R10.lpproj"
out2.parent.mkdir()
shutil.copy2(pf.zip, out2)
r = push(out2, {"savepoints": {"keep": 1, "remove": 3}}, new_file=True)
ck("R10 (from the Files-zip) trimmed to 1", r["ok"] and len(points(out2)) == 1, r.get("error", ""))
c2 = content(out2)
pts10 = points(pf.zip)
with zipfile.ZipFile(pf.zip) as z:
    need10 = save_points.in_use(z.namelist(), z.read, {pts10[-1]["id"]}, save_points.resource_names(z.read("Resources.plist")))
src10 = {n for n in content(pf.zip) if n.startswith("Resources/")}
gone10 = src10 - set(c2)
ck("R10: every resource the project or the kept save point lists is still there",
   all("Resources/" + x in c2 for x in need10 if "Resources/" + x in src10))
ck("R10: removed resources were used only by the removed save points (old plugin states)",
   all(n[len("Resources/"):] not in need10 for n in gone10), str(sorted(gone10)))

# R10's Project.sqlite names its two clip .aiff files ("resourceId") although its Resources.plist does not list them
w3 = tmp / "saveas4" / "R10_all.lpproj"
w3.parent.mkdir()
shutil.copy2(pf.zip, w3)
aiff = {n for n in content(pf.zip) if n.lower().endswith(".aiff")}
listed = save_points.resource_names(content(pf.zip)["Resources.plist"])
ck("precondition: R10's Resources.plist lists none of its %d .aiff files" % len(aiff), len(aiff) == 2 and not any(n[10:] in listed for n in aiff))
r = push(w3, {"savepoints": {"keep": 0, "remove": 4}}, new_file=True)
c3 = content(w3)
ck("remove all on R10: the clip audio the project's database names stays", r["ok"] and aiff <= set(c3), r.get("error", ""))
ck("remove all on R10: only old plugin states nobody uses went",
   all(n.endswith(".moduleState") for n in set(content(pf.zip)) - set(c3) if n.startswith("Resources/")))

# ---------------------------------------------------------------- 5b. audio strip (07_create) keeps save-point audio
print("5b. Audio strip keeps the audio a save point still lists")
sys.path.insert(0, str(HERE.parent.parent / "07_create"))
import _test_paths  # noqa: E402
st = tmp / "strip"
st.mkdir()
_test_paths.strip_audio(pf.zip, st / "with_sp.lpproj")
c = content(st / "with_sp.lpproj")
sp_audio = {x for pt in points(pf.zip) for x in pt["resources"] if x.lower().endswith((".aiff", ".m4a"))}
ck("R10 save points list %d audio file(s)" % len(sp_audio), len(sp_audio) == 2)
ck("strip with save points: their audio stays", all("Resources/" + x in c for x in sp_audio))
ck("strip: the project's Resources.plist no longer lists audio",
   not any(x.lower().endswith(".aiff") for x in save_points.resource_names(c["Resources.plist"])))
_test_paths.strip_audio(out2, st / "trimmed.lpproj")    # out2 keeps 1 save point, which lists the same audio
ck("strip after a trim to 1: audio still kept for the remaining save point",
   all("Resources/" + x in content(st / "trimmed.lpproj") for x in points(out2)[0]["resources"] if x.lower().endswith(".aiff")))
w0 = tmp / "saveas3" / "R10_nosp.lpproj"
w0.parent.mkdir()
shutil.copy2(out2, w0)
r = push(w0, {"savepoints": {"keep": 0, "remove": 1}})
_test_paths.strip_audio(w0, st / "nosp.lpproj")
ck("strip after remove-all: no audio left", r["ok"] and not any(n.lower().endswith(".aiff") for n in content(st / "nosp.lpproj")))

# ---------------------------------------------------------------- 6. archive (RELEASE files)
print("6. Archive: archive\\<name>_v<version>.lpproj for RELEASE files")
rel = tmp / "RELEASE"
w = fresh(JAM, "Somewhat_Test.lpproj", "RELEASE")
r = push(w, {"edits": {"5731": {"label": "no version yet"}}})
ck("RELEASE file without a version widget or given version: refused", not r["ok"] and "version" in r.get("error", ""))
r = push(w, {"edits": {"5731": {"label": "no version yet"}}, "version": "0.3"})
ck("with version 0.3 from the dialog: archived as Somewhat_Test_v0.3", r["ok"] and r["backup"].endswith("Somewhat_Test_v0.3.lpproj"),
   r.get("error", "") or r.get("backup", ""))
ck("archive copy = the file before the Push", sha(rel / "archive" / "Somewhat_Test_v0.3.lpproj") == src_sha[JAM])
sha_before_2nd = sha(w)                       # the newer v0.3 state (after the first save)
r = push(w, {"edits": {"5731": {"label": "v0.4"}}, "version": "0.3"})
ck("same version saved again: the archive slot takes the NEWEST v0.3 state",
   r["ok"] and r["backup"].endswith("Somewhat_Test_v0.3.lpproj") and sha(rel / "archive" / "Somewhat_Test_v0.3.lpproj") == sha_before_2nd,
   r.get("error", "") or r.get("backup", ""))
ck("... the older v0.3 copy is simply replaced (no _backups folder)", not (rel / "_backups").exists())
ck("... and the result line says so", any("replaced" in x for x in r["steps"]))
ck("... no .tmp left in archive\\", not any(f.name.endswith(".tmp") for f in (rel / "archive").iterdir()))
p = lp_core.read_project(w)
ck("version widget 'v0.4' is read", lp_push05.version_of(p) == "0.4")
for v in ("0.1", "0.2", "1.0", "1.1", "1.2", "1.3"):
    shutil.copy2(JAM, rel / "archive" / f"Somewhat_Test_v{v}.lpproj")
(rel / "archive" / "Other_v0.1.lpproj").write_bytes(b"x")
r = push(w, {"edits": {"5731": {"label": "v1.4"}}})
ck("version taken from the widget (no dialog value): archived as v0.4", r["ok"] and r["backup"].endswith("_v0.4.lpproj"), r.get("backup", ""))
left = sorted(f.name for f in (rel / "archive").iterdir())
ck("keeps the 5 newest + 1.0 forever; other files untouched", left == sorted(
    ["Other_v0.1.lpproj"] + [f"Somewhat_Test_v{v}.lpproj" for v in ("1.0", "1.1", "1.2", "1.3", "0.4")]), str(left))
w2 = tmp / "RELEASE" / "Somewhat_New.lpproj"
shutil.copy2(w, w2)
r = push(w2, {"edits": {"5731": {"label": "v0.1"}}}, new_file=True)
ck("Save as into RELEASE: no archive copy of the new file", r["ok"] and r["backup"] == "" and
   not any(f.name.startswith("Somewhat_New") for f in (rel / "archive").iterdir()))

# ---------------------------------------------------------------- 7. no copy for files outside RELEASE
print("7. Files outside RELEASE: no safety copy, an old _backups folder is left as it is")
w = fresh(JAM, "Plain.lpproj", "plain")
bd = w.parent / "_backups"
bd.mkdir()
(bd / "Plain.2026-11-01_120000.lpproj").write_bytes(b"old")
r = push(w, {"edits": {"5731": {"label": "plain"}}})
ck("push ok, no copy made (result says so)", r["ok"] and r["backup"] == "" and any("Archive: none" in x for x in r["steps"]))
ck("no archive folder, the existing _backups copy untouched",
   not (w.parent / "archive").exists() and [f.name for f in bd.iterdir()] == ["Plain.2026-11-01_120000.lpproj"])

# ---------------------------------------------------------------- 8. create_project + plugin library follow the same rule
print("8. create_project over an existing file, and the plugin library: same rule (no _backups)")
import json as _json  # noqa: E402
import plugin_lib  # noqa: E402
jp = lp_core.read_project(JAM)
clock = next(d for t, d in jp.objs.values() if t == "Clock")
spec = {"objects": [{"id": 1, "type": "Clock", "json": clock}], "sequence": 1, "thumbnail": None}
cp = tmp / "create"
cp.mkdir()
lp_push05.create_project(cp / "New.lpproj", spec)
r = lp_push05.create_project(cp / "New.lpproj", spec)
ck("create_project over a plain file: no copy, no _backups", not (cp / "_backups").exists() and not (cp / "archive").exists()
   and any("Archive: none" in x for x in r.get("steps", [])))
cr = tmp / "create" / "RELEASE"
cr.mkdir()
lp_push05.create_project(cr / "Tpl.lpproj", spec)
before_c = sha(cr / "Tpl.lpproj")
lp_push05.create_project(cr / "Tpl.lpproj", dict(spec, version="0.2"))
ck("create_project over a RELEASE template: archived as _v0.2", (cr / "archive" / "Tpl_v0.2.lpproj").exists()
   and sha(cr / "archive" / "Tpl_v0.2.lpproj") == before_c and not (cr / "_backups").exists())
lib = tmp / "lib.json"
lib.write_text("{}", encoding="utf-8")
plugin_lib._write_json(lib, {"a": 1})
ck("plugin library write: new content, no _backups", _json.loads(lib.read_text(encoding="utf-8")) == {"a": 1}
   and not (tmp / "_backups").exists())

# ---------------------------------------------------------------- sources untouched
ck("sources never written", all(sha(f) == h for f, h in src_sha.items()))
shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{total} checks, {len(fails)} failed")
for f in fails:
    print("  FAILED:", f)
sys.exit(1 if fails else 0)
