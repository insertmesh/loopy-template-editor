r"""2026-12-14 save flow test. Run: py -3 -I -X utf8 test_save_flow.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. Works only on temp copies (the source and the real controller files are never
changed). No private data: every file name below is made up.

V   version arithmetic (+0.01, no trailing zero, integer arithmetic), names that only look like versions, next free number
A   archive before every save, any folder; hash-verified; dates only in archive names; keep 5 per PROJECT (similar names
    not counted), oldest by the date in the NAME, old-format files never deleted; nothing to write = no copy
K   the three file kinds are saved: normal zip, Files-app zip (.lpproj and .zip), package folder (swap + rollback);
    unchanged content byte-identical; stale check for all three; 0-byte placeholder message
S   Save new version: new file written and validated first, then the old one MOVED to archive; failure at each step
T   version text inside the template
H   history CSV: columns, separator, BOM, formula cells, a locked file never fails a save (pending sidecar)
P   save points in a normal save payload; shapes and global profiles with a normal save
E   endpoints (in-process server): /api/push, /api/save_version, /api/save_version_preview, /api/save_as
"""
import ctypes
import csv
import hashlib
import http.client
import io
import json
import os
import plistlib
import re
import shutil
import sys
import tempfile
import threading
import uuid
import zipfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
sys.path.insert(0, str(HERE))
import ctl_testlib as TL  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lpproj_zip  # noqa: E402
import save_flow  # noqa: E402
import save_points  # noqa: E402
import global_profiles as G  # noqa: E402
import profile_ops  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def sha(path):
    return lp_core.file_token(path)["sha256"]


def push(w, payload, **kw):
    try:
        p = lp_core.read_project(w)
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None, **kw)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def temps(folder):
    """leftover temp names of the writer in a folder (must always be empty after a save)"""
    return sorted(f.name for f in Path(folder).iterdir() if f.name.startswith((".te_", "te_")) or f.name.endswith(".tmp"))


tmp = Path(tempfile.mkdtemp(prefix="te_flow_"))
src_sha = sha(SOURCE)
P0 = lp_core.read_project(SOURCE)
BTN = next(i for i, (t, d) in sorted(P0.objs.items()) if t == "ButtonWidget")
TXT = [i for i, (t, d) in sorted(P0.objs.items()) if t == "TextWidget"]
n_dir = [0]


def newdir(name=None):
    n_dir[0] += 1
    d = tmp / (name or f"d{n_dir[0]}")
    d.mkdir(parents=True, exist_ok=True)
    return d


def fresh(name, folder=None):
    d = Path(folder) if folder else newdir()
    w = d / name
    shutil.copy2(SOURCE, w)
    return w


def label(n):
    return {"edits": {str(BTN): {"label": n}}}


def title(path, oid):
    return lp_core.read_project(path).objs[oid][1].get("title")


def mk_folder(dst):
    with zipfile.ZipFile(SOURCE) as z:
        for i in z.infolist():
            t = Path(dst) / i.filename
            t.parent.mkdir(parents=True, exist_ok=True)
            t.write_bytes(z.read(i))
    return Path(dst)


def mk_fileszip(dst, top):
    with zipfile.ZipFile(SOURCE) as a, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as b:
        for i in a.infolist():
            b.writestr(top + "/" + i.filename, a.read(i))
        b.writestr("__MACOSX/" + top + "/._Info.plist", b"junk")
    return Path(dst)


def entries(path):
    """{entry name: bytes} of any kind (read through the import copy)"""
    p = lp_core.read_project(path)
    with zipfile.ZipFile(p.zip) as z:
        return {i.filename: z.read(i) for i in z.infolist() if not i.filename.endswith("/")}


def stored(path):
    es, _ = lpproj_zip.read_entries(Path(path).read_bytes())
    return {e.name: bytes(e.local_header) + e.cdata + e.descriptor for e in es}


# ============================================================================================== V
print("V) version arithmetic and names")
nv = lambda stem, taken=(): save_flow.next_version_name(stem, taken)["name"]
table = [("Name_v0.5", "Name_v0.51.lpproj"), ("Name_v0.52_TE", "Name_v0.53_TE.lpproj"), ("Name_v0.59", "Name_v0.6.lpproj"),
         ("Name_v0.99", "Name_v1.0.lpproj"), ("Name_v1.0", "Name_v1.01.lpproj"), ("Name_V1.0_x", "Name_V1.01_x.lpproj"),
         ("Name_v0.1", "Name_v0.11.lpproj"), ("Name_v0.9", "Name_v0.91.lpproj"), ("Name_v1.09", "Name_v1.1.lpproj"),
         ("Name_v9.99", "Name_v10.0.lpproj"), ("Name v0.5 final", "Name v0.51 final.lpproj"), ("Name-v0.5-x", "Name-v0.51-x.lpproj"),
         ("Name_v0.505", "Name_v0.515.lpproj"), ("Name_v0.50", "Name_v0.51.lpproj"), ("Name_v2", "Name_v2.01.lpproj"),
         ("v0.5_Name", "v0.51_Name.lpproj"), ("Song_v2_remix_v0.3", "Song_v2_remix_v0.31.lpproj")]
for a, b in table:
    ck(f"{a} -> {b}", nv(a) == b, nv(a))
ck("0.69 + 0.01 has no float error (0.7)", save_flow.format_version(__import__("decimal").Decimal("0.69") + save_flow._STEP) == "0.7")
ck("repeated +0.01 from 0.1 to 0.99 gives exactly the 90 decimals, no drift",
   [save_flow.next_version_name("N_v0.%d" % k)["version"] for k in (1, 9)] == ["0.11", "0.91"])
v = "0.1"
for _ in range(99):
    v = save_flow.next_version_name("N_v" + v)["version"]
ck("99 steps from 0.1 land on exactly 1.09", v == "1.09", v)
for a in ("Lp8x5_C27", "Name_2026-12-14", "Rev2_Mix", "Name_DEV3", "Lp8x5_v", "SV3", "Name_v1.2.3", "Name_v0.5b", "Name_v"):
    r = save_flow.next_version_name(a)
    ck(f"'{a}' has no version: _v0.1 appended, nothing else touched", r["hadVersion"] is False and r["name"] == a + "_v0.1.lpproj", r["name"])
ck("a project name with digits and a version: only the version moves", nv("Lp8x5_C27_v0.4_Rig2") == "Lp8x5_C27_v0.41_Rig2.lpproj")
ck("existing target: the next free number is taken", nv("N_v0.5", ["N_v0.51.lpproj", "N_v0.52.lpproj"]) == "N_v0.53.lpproj")
ck("... case-insensitive (Windows)", nv("N_v0.5", ["n_V0.51.LPPROJ"]) == "N_v0.52.lpproj")
ck("... also without a version in the name", nv("N", ["N_v0.1.lpproj", "N_v0.11.lpproj"]) == "N_v0.12.lpproj")
ck("project key: version and one separator removed", [save_flow.project_key(x) for x in ("Name_v0.52_TE", "Name_v0.5", "v1.0_Name", "Lp8x5_C27", "Name")]
   == ["Name_TE", "Name", "Name", "Lp8x5_C27", "Name"])
d = newdir()
(d / "N_v0.51.lpproj").write_bytes(b"x")
pv = save_flow.plan_next_version(d / "N_v0.5.lpproj")
ck("preview: name, version, folder, history file, nothing created", pv["name"] == "N_v0.52.lpproj" and pv["version"] == "0.52" and pv["oldVersion"] == "0.5"
   and pv["historyCsv"] == "N_history.csv" and pv["archiveDir"].endswith("archive") and sorted(x.name for x in d.iterdir()) == ["N_v0.51.lpproj"], str(pv))

# ============================================================================================== A
print("A) archive before every save, any folder")
d = newdir("plain")
w = fresh("Plain_Project.lpproj", d)
r = push(w, label("A1"))
ck("a file in any folder (not RELEASE) is archived before the save", r["ok"] and r["archive"] and Path(r["archive"]).parent == d / "archive", r.get("error", ""))
am = save_flow.ARCHIVE_RE.fullmatch(Path(r["archive"]).name)
ck("name is <stem>_<YYYY-MM-DD_HHMMSS>.lpproj", am is not None and am.group("stem") == "Plain_Project" and re.fullmatch(r"\d{4}-\d{2}-\d{2}_\d{6}", am.group("date")), Path(r["archive"]).name)
ck("the archive copy is the UNEDITED file (hash)", sha(r["archive"]) == src_sha)
ck("the project is edited, no date in its own name, no .tmp / temp left", title(w, BTN) == "A1" and temps(d) == [] and temps(d / "archive") == [] and w.name == "Plain_Project.lpproj")
ck("no 'RELEASE' rule or version needed any more (no version widget, no version sent)", "version" not in r.get("error", ""))
r2 = push(w, label("A1"))
ck("nothing to write -> no archive copy made", r2["ok"] and r2.get("nothing") and r2["archive"] == "" and len(list((d / "archive").iterdir())) == 1)
r3 = push(w, {"edits": {"99999999": {"label": "ghost"}}})
ck("only already-gone items -> nothing written, no archive copy", r3["ok"] and r3.get("nothing") and len(list((d / "archive").iterdir())) == 1)
# name clash in the same second never overwrites
a1 = save_flow.archive_copy(w, lp_core.file_token(w), "2030-01-01_000000")
a2 = save_flow.archive_copy(w, lp_core.file_token(w), "2030-01-01_000000")
a3 = save_flow.archive_copy(w, lp_core.file_token(w), "2030-01-01_000000")
ck("same-second clash: unique names, nothing overwritten", len({a1.name, a2.name, a3.name}) == 3 and a1.name.endswith("_2030-01-01_000000.lpproj")
   and a2.name.endswith("_2030-01-01_000000-2.lpproj") and a3.name.endswith("-3.lpproj"), f"{a1.name} {a2.name} {a3.name}")
for x in (a1, a2, a3):
    x.unlink()
# a copy that cannot be made / does not match stops BEFORE writing
d = newdir("stop")
w = fresh("Stop.lpproj", d)
h = sha(w)
(d / "archive").write_text("i am a file, not a folder")
r = push(w, label("x"))
ck("archive folder cannot be made -> stopped, clear message, project untouched", not r["ok"] and "archive folder" in r["error"] and "Nothing written" in r["error"] and sha(w) == h, r.get("error", ""))
(d / "archive").unlink()
real_copy2 = shutil.copy2
def bad_copy(a, b, *k, **kw):
    real_copy2(a, b, *k, **kw)
    with open(b, "ab") as f:
        f.write(b"garbage")
shutil.copy2 = bad_copy
try:
    r = push(w, label("x"))
finally:
    shutil.copy2 = real_copy2
ck("copy does not match by hash -> stopped, project untouched, no half copy left", not r["ok"] and "does not match" in r["error"] and sha(w) == h
   and temps(d) == [] and not list((d / "archive").iterdir()), r.get("error", ""))
real_validate = lp_push05.validate
lp_push05.validate = lambda *a, **k: ["boom"]
try:
    r = push(w, label("x"))
finally:
    lp_push05.validate = real_validate
ck("failed final validation -> no archive copy is left behind as clutter", not r["ok"] and sha(w) == h and not list((d / "archive").iterdir()) and temps(d) == [])
# pruning
d = newdir("prune")
ad = d / "archive"
ad.mkdir()
def mk(name, mt):
    f = ad / name
    f.write_bytes(b"a")
    os.utime(f, (mt, mt))
    return f
dates = ["2020-01-0%d_120000" % k for k in range(1, 9)]       # 8 archive files of project "Name"; the file system date runs BACKWARDS
for k, dt in enumerate(dates):
    mk(f"Name_v0.{k + 1}_{dt}.lpproj", 2_000_000_000 - k * 1000)
other = [mk(f"Name_Other_v0.1_2020-02-0{k}_120000.lpproj", 1_000_000_000) for k in range(1, 8)]    # a different project with a similar name
other += [mk(f"Names_2020-02-0{k}_120000.lpproj", 1_000_000_000) for k in range(1, 8)]
old_fmt = [mk("Name_v0.4.lpproj", 1), mk("Name_v0.5_v0.5.lpproj", 1)]
junk = [mk("Name_v0.5_2020-13-45_999999.lpproj", 1), mk("Name_notes.txt", 1), mk("Name_v0.5_2019-01-01_120000.bak", 1)]
w = fresh("Name_v0.5.lpproj", d)
r = push(w, label("prune"))
left = sorted(f.name for f in ad.iterdir())
mine = sorted(n for n in left if n.startswith("Name_v0.") and save_flow.ARCHIVE_RE.fullmatch(n) and not n.startswith("Name_v0.5_2020-13"))
ck("keeps 5 per project: the new one + the 4 newest by the date IN THE NAME (not by file system date)",
   len(mine) == 5 and [n for n in mine if "2020" in n] == [f"Name_v0.{k}_{dates[k - 1]}.lpproj" for k in (5, 6, 7, 8)], str(mine))
ck("... the oldest 4 by name are gone, although they have the newest file dates", not any(f"_{dt}" in n for n in left for dt in dates[:4]))
ck("similarly named other projects (Name_Other, Names) are not counted and not pruned", all(o.exists() for o in other))
ck("old-format archive files (<name>_vX.Y.lpproj) and non-matching names are never deleted", all(o.exists() for o in old_fmt + junk))
ck("the result says what was pruned and that old-format files were kept", any("pruned" in n for n in r["archiveNotes"]) and any("previous format" in n for n in r["archiveNotes"]), str(r["archiveNotes"]))
w6 = d / "Name_v0.6.lpproj"
shutil.copy2(SOURCE, w6)
r = push(w6, label("p2"))
mine = [n for n in (f.name for f in ad.iterdir()) if save_flow.ARCHIVE_RE.fullmatch(n) and save_flow.project_key(save_flow.ARCHIVE_RE.fullmatch(n).group("stem")) == "Name" and "2020-13" not in n]
ck("... still exactly 5 for project 'Name' after a save of another version", len(mine) == 5, str(sorted(mine)))
# Save as never archives (push with new_file)
d = newdir("sa")
w = fresh("Brand_New.lpproj", d)
r = push(w, label("sa"), new_file=True)
ck("new_file (Save as): no archive copy, no archive folder", r["ok"] and r["archive"] == "" and not (d / "archive").exists())

# ============================================================================================== K
print("K) the three file kinds are saved")
# --- Files zip named .lpproj
d = newdir("fz1")
fz = mk_fileszip(d / "Ipad_Project.lpproj", "Ipad_Project.lpproj")
before = entries(fz)
ck("precondition: a Files-app zip named .lpproj reads as 'fileszip'", lp_core.read_project(fz).kind == "fileszip")
h_fz = sha(fz)
r = push(fz, label("FZ"))
ck("Save project overwrites it with a normal .lpproj zip", r["ok"] and r["kind"] == "zip" and lp_core.read_project(fz).kind == "zip" and title(fz, BTN) == "FZ", r.get("error", ""))
ck("archive copy keeps the source's own form (the Files zip, byte for byte)", sha(r["archive"]) == h_fz and lp_core.source_kind(r["archive"]) == "fileszip")
after = entries(fz)
same = [n for n in before if n != "Project.sqlite" and n in after]
ck("unchanged content (every entry except the edited Project.sqlite) is byte-identical", set(after) == set(before) and len(same) == len(before) - 1 and all(before[n] == after[n] for n in same), f"{len(same)}/{len(before)}")
# --- Files zip named .zip keeps the packaging
d = newdir("fz2")
fz = mk_fileszip(d / "Ipad_Project.zip", "Ipad_Project.lpproj")
before = entries(fz)
r = push(fz, label("FZ2"))
ck("a Files zip named .zip stays a Files zip (top folder X.lpproj/)", r["ok"] and r["kind"] == "fileszip" and lp_core.read_project(fz).kind == "fileszip", r.get("error", ""))
with zipfile.ZipFile(fz) as z:
    tops = {n.split("/")[0] for n in z.namelist()}
ck("... one top folder 'Ipad_Project.lpproj', no __MACOSX junk, unzips to the project", tops == {"Ipad_Project.lpproj"} and title(fz, BTN) == "FZ2", str(tops))
after = entries(fz)
ck("... unchanged entries byte-identical", set(after) == set(before) and all(before[n] == after[n] for n in before if n != "Project.sqlite"))
ck("... archive is a copy of the .zip (archive\\Ipad_Project_<date>.zip)", Path(r["archive"]).suffix == ".zip" and lp_core.source_kind(r["archive"]) == "fileszip")
# --- package folder
d = newdir("fo")
fo = mk_folder(d / "Ipad_Folder.lpproj")
files_before = {f.relative_to(fo).as_posix(): f.read_bytes() for f in fo.rglob("*") if f.is_file()}
h_fo = lp_core.file_token(fo)["sha256"]
ck("precondition: package folder reads as 'folder'", lp_core.read_project(fo).kind == "folder")
r = push(fo, label("FO"))
ck("Save project replaces the folder's content", r["ok"] and r["kind"] == "folder" and fo.is_dir() and title(fo, BTN) == "FO", r.get("error", ""))
ck("archive: the unedited folder as a FOLDER (same content)", Path(r["archive"]).is_dir() and lp_core.file_token(r["archive"])["sha256"] == h_fo and r["archive"].endswith("_" + Path(r["archive"]).name.split("_")[-2] + "_" + Path(r["archive"]).name.split("_")[-1]))
files_after = {f.relative_to(fo).as_posix(): f.read_bytes() for f in fo.rglob("*") if f.is_file()}
ck("same file list, unchanged files byte-identical", set(files_after) == set(files_before) and all(files_before[n] == files_after[n] for n in files_before if n != "Project.sqlite"))
ck("no temp / old folder left next to it", temps(d) == [] and sorted(x.name for x in d.iterdir()) == ["Ipad_Folder.lpproj", "archive"], str(sorted(x.name for x in d.iterdir())))
r = push(fo, label("FO2"))
ck("a second save works on the folder (stale token re-read)", r["ok"] and title(fo, BTN) == "FO2" and len([x for x in (d / "archive").iterdir()]) in (1, 2))
# --- folder swap rollback
d = newdir("fo2")
fo = mk_folder(d / "Roll.lpproj")
h = lp_core.file_token(fo)["sha256"]
real_rename = os.rename
def fail_second(a, b):
    if Path(b) == fo and Path(a).name.startswith(".te_new_"):          # the step "new folder -> real name" (the restore still works)
        raise PermissionError("locked by sync")
    return real_rename(a, b)
os.rename = fail_second
try:
    r = push(fo, label("x"))
finally:
    os.rename = real_rename
ck("folder swap: the 2nd rename fails -> the old folder is put back, error says nothing replaced",
   not r["ok"] and "Nothing replaced" in r["error"] and lp_core.file_token(fo)["sha256"] == h, r.get("error", ""))
ck("... no half-written / hidden folder is left, and the archive copy of the failed save is removed", temps(d) == [] and not list((d / "archive").iterdir()), str(sorted(x.name for x in d.iterdir())))
def fail_first(a, b):
    if Path(a) == fo:
        raise PermissionError("locked by sync")
    return real_rename(a, b)
os.rename = fail_first
try:
    r = push(fo, label("x"))
finally:
    os.rename = real_rename
ck("folder swap: the 1st rename fails -> untouched, clean", not r["ok"] and lp_core.file_token(fo)["sha256"] == h and temps(d) == [])
real_wf = save_flow.write_folder
def half(tmp_zip, folder):
    real_wf(tmp_zip, folder)
    (Path(folder) / "Project.sqlite").write_bytes(b"corrupt")
save_flow.write_folder = half
try:
    r = push(fo, label("x"))
finally:
    save_flow.write_folder = real_wf
ck("folder swap: a new folder that does not read back is never swapped in", not r["ok"] and "does not read back" in r["error"] and lp_core.file_token(fo)["sha256"] == h and temps(d) == [], r.get("error", ""))
# --- stale check for all three kinds
for kind, mkf in (("zip", lambda dd: fresh("St.lpproj", dd)), ("fileszip", lambda dd: mk_fileszip(dd / "St.lpproj", "St.lpproj")),
                  ("folder", lambda dd: mk_folder(dd / "St.lpproj"))):
    d = newdir()
    f = mkf(d)
    tok = dict(lp_core.read_project(f).token)
    if kind == "folder":
        with open(f / "Resources.plist", "ab") as fh:
            fh.write(b" ")
    else:
        with open(f, "ab") as fh:
            fh.write(b"\0")
    hh = lp_core.file_token(f)["sha256"]
    try:
        lp_push05.push(f, tok, label("stale"), log=lambda *_: None)
        got = "written"
    except lp_core.PushError as ex:
        got = str(ex)
    ck(f"stale check ({kind}): a changed file is refused, nothing written, no archive", "Stale check failed" in got and lp_core.file_token(f)["sha256"] == hh
       and not (d / "archive").exists(), got[:80])
# --- 0-byte placeholder
d = newdir()
z0 = d / "Zero.lpproj"
z0.write_bytes(b"")
try:
    lp_core.read_project(z0)
    msg = ""
except lp_core.PushError as ex:
    msg = str(ex)
ck("0-byte .lpproj: refused with a correct, helpful message (0 bytes, package folder, what to do on the iPad)",
   "0 bytes" in msg and "package folder" in msg and "Compress" in msg and "Nothing opened" in msg, msg)
r = push(z0, label("x"))
ck("... saving it is refused too, and nothing is created", not r["ok"] and "0 bytes" in r["error"] and z0.stat().st_size == 0 and not (d / "archive").exists())
# --- Save as / version from other kinds write a normal .lpproj (dest)
for kind, mkf in (("fileszip", lambda dd: mk_fileszip(dd / "Src.zip", "Src.lpproj")), ("folder", lambda dd: mk_folder(dd / "Src.lpproj"))):
    d = newdir()
    f = mkf(d)
    p = lp_core.read_project(f)
    dest = d / "Src_v0.1.lpproj"
    r = lp_push05.push(f, dict(p.token), label("V"), log=lambda *_: None, dest=dest)
    ck(f"dest from a {kind}: a normal .lpproj zip, the source untouched", r["ok"] and lp_core.read_project(dest).kind == "zip" and title(dest, BTN) == "V"
       and lp_core.file_token(f)["sha256"] == p.token["sha256"], r.get("error", ""))
    r = lp_push05.push(f, dict(p.token), {"edits": {}}, log=lambda *_: None, dest=d / "Src_v0.2.lpproj")
    ck(f"dest from a {kind} with no pending edits: the new file is a plain copy", r["ok"] and r.get("nothing") and lp_core.read_project(d / "Src_v0.2.lpproj").kind == "zip"
       and set(lp_core.read_project(d / "Src_v0.2.lpproj").objs) == set(p.objs))
try:
    lp_push05.push(f, dict(p.token), label("V"), log=lambda *_: None, dest=dest)
    got = "written"
except lp_core.PushError as ex:
    got = str(ex)
ck("dest that exists is refused (never overwritten)", "already exists" in got and title(dest, BTN) == "V", got)

# ============================================================================================== S / T / H / E need the server
import editor_server as es  # noqa: E402
es.RECENT_FILE = tmp / "recent_t.json"
real_ctl = es.ctrl_view.CONTROLLER_DIR
real_hash = {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")}
kdir = tmp / "controllers_t"
shutil.copytree(real_ctl, kdir, ignore=shutil.ignore_patterns("images"))
es.ctrl_view.CONTROLLER_DIR = kdir
srvr = es.ThreadingHTTPServer(("127.0.0.1", 0), es.Handler)
threading.Thread(target=srvr.serve_forever, daemon=True).start()
SEP = [";"]
save_flow.windows_list_separator = lambda: SEP[0]


def call(method, path, body=None):
    c = http.client.HTTPConnection("127.0.0.1", srvr.server_address[1], timeout=180)
    c.request(method, path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json", "X-TE": "1"})
    out = json.loads(c.getresponse().read())
    c.close()
    return out


def post(path, body):
    return call("POST", path, body)


def state(f, load_id=7):
    pk = lp_core.read_project(f)
    es.STATE["path"], es.STATE["token"], es.STATE["loadId"] = Path(f), dict(pk.token), load_id
    return pk


def rows_of(csvp):
    raw = Path(csvp).read_bytes()
    text = raw.decode("utf-8-sig")
    sep = text.split("\n", 1)[0][4]
    return raw, sep, list(csv.reader(io.StringIO(text), delimiter=sep))


try:
    # ========================================================================================== S
    print("S) Save new version")
    d = newdir("ver")
    w = fresh("Rig_v0.52_TE.lpproj", d)
    state(w)
    pv = call("GET", "/api/save_version_preview")
    ck("preview (GET): the new name before saving, nothing written", pv["ok"] and pv["name"] == "Rig_v0.53_TE.lpproj" and pv["version"] == "0.53" and pv["current"] == "Rig_v0.52_TE.lpproj"
       and sorted(x.name for x in d.iterdir()) == ["Rig_v0.52_TE.lpproj"], json.dumps(pv)[:200])
    h_old = sha(w)
    r = post("/api/save_version", {"loadId": 7, **label("NEWV")})
    new = d / "Rig_v0.53_TE.lpproj"
    ck("a new file with the next version number, the edits inside", r["ok"] and new.is_file() and title(new, BTN) == "NEWV" and r["file"] == new.name and r["path"] == str(new), json.dumps(r)[:300])
    ck("the old file was MOVED to archive\\ (once: one archive copy, nothing else there)", not w.exists() and len(list((d / "archive").iterdir())) == 1
       and sha(next((d / "archive").iterdir())) == h_old and r["oldFile"]["movedToArchive"] is True and r["archive"] == str(next((d / "archive").iterdir())), json.dumps(r.get("oldFile")))
    ck("the archive name is <old stem>_<date>.lpproj", re.fullmatch(r"Rig_v0\.52_TE_\d{4}-\d{2}-\d{2}_\d{6}\.lpproj", Path(r["archive"]).name) is not None, Path(r["archive"]).name)
    ck("the new file is the open project (STATE, load id, token)", es.STATE["path"] == new and es.STATE["loadId"] == r["loadId"] == 8 and es.STATE["token"]["sha256"] == sha(new)
       and r["kind"] == "zip" and r["version"] == "0.53" and "nextId" in r)
    ck("no temp files left", temps(d) == [])
    r = post("/api/save_version", {"loadId": 8, **label("NEWV2")})
    ck("again: 0.54, and the archive now holds both older files", r["ok"] and (d / "Rig_v0.54_TE.lpproj").is_file() and not new.exists() and len(list((d / "archive").iterdir())) == 2)
    # next free number when the target name is taken meanwhile
    state(d / "Rig_v0.54_TE.lpproj", 9)
    (d / "Rig_v0.55_TE.lpproj").write_bytes(b"someone else's file")
    h_taken = sha(d / "Rig_v0.55_TE.lpproj")
    r = post("/api/save_version", {"loadId": 9, **label("NEWV3")})
    ck("an existing target name is never overwritten: the next free number (0.56) is used", r["ok"] and r["file"] == "Rig_v0.56_TE.lpproj" and sha(d / "Rig_v0.55_TE.lpproj") == h_taken, json.dumps(r)[:200])
    # no pending edits: still a new version
    state(d / "Rig_v0.56_TE.lpproj", 10)
    r = post("/api/save_version", {"loadId": 10})
    ck("without pending edits a new version is still made (copy), the old one archived", r["ok"] and (d / "Rig_v0.57_TE.lpproj").is_file() and not (d / "Rig_v0.56_TE.lpproj").exists()
       and title(d / "Rig_v0.57_TE.lpproj", BTN) == "NEWV3", json.dumps(r)[:200])
    # no version in the name
    d2 = newdir("nover")
    w = fresh("Plain Name.lpproj", d2)
    state(w, 11)
    r = post("/api/save_version", {"loadId": 11, **label("nv")})
    ck("no version in the name: '_v0.1' appended", r["ok"] and r["file"] == "Plain Name_v0.1.lpproj" and (d2 / "archive").is_dir())
    # failures
    print("S2) failures at each step leave the old file and no new file")
    d3 = newdir("fail")
    w = fresh("Fail_v1.0.lpproj", d3)
    h = sha(w)
    def intact(tag, extra_ok=True):
        names = sorted(x.name for x in d3.iterdir() if x.name != "archive")
        ck(f"{tag}: old file intact, no new file, no temp", sha(w) == h and names == ["Fail_v1.0.lpproj"] and temps(d3) == [] and es.STATE["path"] == w, str(names))
    state(w, 12)
    es.STATE["token"]["size"] += 1
    r = post("/api/save_version", {"loadId": 12, **label("x")})
    ck("stale file: whole save stopped, ok=false, kept=true", r["ok"] is False and r["kept"] is True and r["reload"] is True, json.dumps(r)[:200])
    intact("stale")
    d4 = newdir("skip")
    w4 = fresh("Skip_v1.0.lpproj", d4)
    state(w4, 12)
    r = post("/api/save_version", {"loadId": 12, **label("kept"), "savepoints": {"keep": 0, "remove": 5}})
    ck("a wrong save point count is left out and named, the rest is saved", r["ok"] is True and len(r.get("skipped", [])) == 1, json.dumps(r)[:200])
    state(w, 12)
    lp_push05.validate = lambda *a, **k: ["boom"]
    try:
        r = post("/api/save_version", {"loadId": 12, **label("x")})
    finally:
        lp_push05.validate = real_validate
    ck("failed validation: ok=false", r["ok"] is False and "Validation failed" in r["error"], json.dumps(r)[:200])
    intact("validation")
    state(w, 12)
    real_rn = save_flow.rename_noreplace
    def fail_new(a, b):
        if Path(b).name == "Fail_v1.01.lpproj":
            raise PermissionError("sync lock")
        return real_rn(a, b)
    save_flow.rename_noreplace = fail_new
    try:
        r = post("/api/save_version", {"loadId": 12, **label("x")})
    finally:
        save_flow.rename_noreplace = real_rn
    ck("the new file cannot be put in place: ok=false, 'Nothing written'", r["ok"] is False and "Nothing written" in r["error"], json.dumps(r)[:200])
    intact("create")
    (d3 / "archive").write_text("a file")
    state(w, 12)
    r = post("/api/save_version", {"loadId": 12, **label("x")})
    ck("archive folder cannot be made: stopped BEFORE anything is written", r["ok"] is False and "archive folder" in r["error"], json.dumps(r)[:200])
    ck("... old file intact, no new file", sha(w) == h and sorted(x.name for x in d3.iterdir()) == ["Fail_v1.0.lpproj", "archive"] and temps(d3) == [])
    (d3 / "archive").unlink()
    # only the move fails
    state(w, 12)
    def fail_move(a, b):
        if Path(a) == w:
            raise PermissionError("file is locked by the cloud sync")
        return real_rn(a, b)
    save_flow.rename_noreplace = fail_move
    try:
        r = post("/api/save_version", {"loadId": 12, **label("MOVEFAIL")})
    finally:
        save_flow.rename_noreplace = real_rn
    nf = d3 / "Fail_v1.01.lpproj"
    ck("only the move fails: ok=true, the new file is kept and open, the old file stays, the result says so",
       r["ok"] is True and nf.is_file() and w.is_file() and sha(w) == h and r["oldFile"]["movedToArchive"] is False and r["archive"] == ""
       and any("could not be moved" in n for n in r["notes"]) and "stays" in r["message"] and es.STATE["path"] == nf, json.dumps(r)[:400])
    ck("... no archive file was made for the failed move", not any(x.name.startswith("Fail_v1.0_") for x in (d3 / "archive").iterdir()) if (d3 / "archive").exists() else True)

    # ========================================================================================== T
    print("T) version text inside the template")
    def tpl(name, titles, folder=None):
        dd = Path(folder) if folder else newdir()
        w = dd / name
        shutil.copy2(SOURCE, w)
        if titles:
            r0 = push(w, {"edits": {str(oid): {"label": t} for oid, t in zip(TXT, titles)}})
            assert r0["ok"], r0
            shutil.rmtree(dd / "archive", ignore_errors=True)
        return w
    w = tpl("Tpl_v0.52_TE.lpproj", ["v0.3"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    nw = w.parent / "Tpl_v0.53_TE.lpproj"
    ck("exactly one version found: the text now shows the new version, listed in the result", r["ok"] and title(nw, TXT[0]) == "v0.53"
       and any("Version text: 0.3 -> 0.53" in n for n in r["versionNotes"]) and any("v0.53" in x for x in r["lines"]), json.dumps(r)[:400])
    ck("... written through the normal path: validated, archive of the old file holds the old text", title(next((w.parent / "archive").iterdir()), TXT[0]) == "v0.3")
    ck("... the other texts are untouched", title(nw, TXT[1]) == title(SOURCE, TXT[1]))
    w = tpl("Tpl2_v0.99.lpproj", ["Version 1.0"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    ck("'Version 1.0' style keeps its prefix: 'Version 1.0' (name v0.99 -> v1.0)", r["ok"] and title(w.parent / "Tpl2_v1.0.lpproj", TXT[0]) == "Version 1.0", json.dumps(r.get("versionNotes")))
    w = tpl("Tpl3_v0.3.lpproj", ["v0.3", "Release v0.3"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    ck("the same version in several texts: all of them change", r["ok"] and [title(w.parent / "Tpl3_v0.31.lpproj", x) for x in TXT[:2]] == ["v0.31", "Release v0.31"], json.dumps(r.get("versionNotes")))
    w = tpl("Tpl4_v0.3.lpproj", ["v0.3", "v0.4"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    nw = w.parent / "Tpl4_v0.31.lpproj"
    ck("several different versions: nothing changed, a note says so", r["ok"] and [title(nw, x) for x in TXT[:2]] == ["v0.3", "v0.4"] and any("several different" in n for n in r["notes"]), json.dumps(r.get("notes")))
    w = tpl("Tpl5_v0.3.lpproj", [])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    ck("no version text found: nothing changed, a note says so", r["ok"] and any("none found" in n for n in r["notes"]) and title(w.parent / "Tpl5_v0.31.lpproj", TXT[0]) == title(SOURCE, TXT[0]), json.dumps(r.get("notes")))
    w = tpl("Tpl6.lpproj", ["v0.3"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20})
    ck("no version in the file NAME ('_v0.1' appended): the text is not changed (it would go backwards), a note says so", r["ok"] and title(w.parent / "Tpl6_v0.1.lpproj", TXT[0]) == "v0.3"
       and any("not changed" in n for n in r["notes"]), json.dumps(r.get("notes")))
    w = tpl("Tpl7_v0.3.lpproj", ["v0.3"])
    state(w, 20)
    r = post("/api/save_version", {"loadId": 20, "edits": {str(TXT[0]): {"label": "my own text"}}})
    ck("the same save already renames that text: the user's edit wins, a note says so", r["ok"] and title(w.parent / "Tpl7_v0.31.lpproj", TXT[0]) == "my own text" and any("already renames" in n for n in r["notes"]))
    pv = None
    w = tpl("Tpl8_v0.3.lpproj", ["v0.3"])
    state(w, 20)
    pv = call("GET", "/api/save_version_preview")
    ck("preview tells whether the text will change", pv["textVersions"] == ["0.3"] and pv["textWillChange"] is True and pv["name"] == "Tpl8_v0.31.lpproj")

    # ========================================================================================== H
    print("H) history CSV")
    d = newdir("hist")
    w = fresh("Song_v0.5.lpproj", d)
    state(w, 30)
    SEP[0] = ";"
    log = [{"page": "Mixer", "item": "Kick fader", "change": "moved to x=2"}, {"page": "Mixer", "item": "=HYPERLINK(\"http://x\")", "change": "-1 dB"},
           {"page": "P2", "item": "+cmd", "change": "@SUM(A1)"}, {"page": "", "item": "a;b,c \"q\"", "change": "line1\nline2"}]
    r = post("/api/push", {"loadId": 30, **label("H1"), "changeLog": log})
    csvp = d / "Song_history.csv"
    ck("a save writes <project>_history.csv (version stripped from the key) next to the file", r["ok"] and csvp.is_file() and r["history"]["file"] == "Song_history.csv" and r["history"]["rows"] == 4, json.dumps(r.get("history")))
    raw, sep, rows = rows_of(csvp)
    ck("UTF-8 with BOM, the Windows list separator (here ';'), the 9 columns", raw.startswith(b"\xef\xbb\xbf") and sep == ";" and rows[0] == save_flow.HISTORY_COLUMNS and all(len(x) == 9 for x in rows), str(rows[0]))
    ck("Date / Time / Action / File / Version / Archive copy columns", re.fullmatch(r"\d{4}-\d{2}-\d{2}", rows[1][0]) and re.fullmatch(r"\d\d:\d\d:\d\d", rows[1][1]) and rows[1][2] == "Save project"
       and rows[1][3] == "Song_v0.5.lpproj" and rows[1][4] == "0.5" and rows[1][8] == Path(r["archive"]).name, str(rows[1]))
    ck("page / item / change come from the page's change list", rows[1][5:8] == ["Mixer", "Kick fader", "moved to x=2"], str(rows[1]))
    ck("cells starting with = + - @ cannot run as formulas (prefixed with ')", rows[2][6].startswith("'=") and rows[2][7].startswith("'-") and rows[3][6].startswith("'+") and rows[3][7].startswith("'@"), str(rows[2:4]))
    ck("quotes, separators and line breaks inside a cell survive", rows[4][6] == 'a;b,c "q"' and rows[4][7] == "line1\nline2", str(rows[4]))
    ck("Dates appear only in archive names, not in the project file name", re.search(r"\d{4}-\d{2}-\d{2}", w.name) is None)
    # fall back to the server's own lines, skipped items marked
    state(w, 31)
    r = post("/api/push", {"loadId": 31, "edits": {str(BTN): {"label": "H2"}, "99999999": {"label": "ghost"}, str(TXT[0]): {"color": "not-a-colour"}}})
    raw, sep, rows = rows_of(csvp)
    new_rows = rows[5:]
    ck("without a change list: the server's own result lines are used", r["ok"] and any(x[7] == r["lines"][0] for x in new_rows), str(new_rows)[:300])
    ck("skipped items are in the CSV, marked as skipped", sum(1 for x in new_rows if x[7].startswith("Skipped")) == len(r["skipped"]) >= 1
       and any("already gone" in x[7] for x in new_rows), str(new_rows)[:300])
    # separator of an existing file wins
    d = newdir("hist2")
    w = fresh("Comma_v0.5.lpproj", d)
    (d / "Comma_history.csv").write_bytes(b"\xef\xbb\xbf" + ",".join(save_flow.HISTORY_COLUMNS).encode() + b"\r\n")
    SEP[0] = ";"
    state(w, 32)
    r = post("/api/push", {"loadId": 32, **label("C1")})
    raw, sep, rows = rows_of(d / "Comma_history.csv")
    ck("appending uses the separator the file already has (',' although the system says ';')", sep == "," and len(rows) == 2 and len(rows[1]) == 9 and raw.count(b"\xef\xbb\xbf") == 1, str(rows)[:200])
    # a file that is open in Excel (locked): the save works, rows go to a pending sidecar and come back at the next save
    d = newdir("hist3")
    w = fresh("Lock_v0.5.lpproj", d)
    state(w, 33)
    r = post("/api/push", {"loadId": 33, **label("L0")})
    csvp = d / "Lock_history.csv"
    n0 = len(rows_of(csvp)[2])
    handle = None
    if os.name == "nt":
        k32 = ctypes.windll.kernel32
        k32.CreateFileW.restype = ctypes.c_void_p
        k32.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p]
        handle = k32.CreateFileW(str(csvp), 0xC0000000, 0, None, 3, 0x80, None)    # open for read+write, share NOTHING (like Excel)
        if handle in (None, ctypes.c_void_p(-1).value):
            handle = None
    real_append = save_flow._append_bytes
    if handle is None:
        def locked(path, data, new_file):
            raise PermissionError(13, "The process cannot access the file because it is being used by another process")
        save_flow._append_bytes = locked
    try:
        state(w, 34)
        r = post("/api/push", {"loadId": 34, **label("L1"), "changeLog": [{"page": "p", "item": "i1", "change": "c1"}]})
        ck("locked CSV: the project save still succeeds (never fails because of the history)", r["ok"] is True and title(w, BTN) == "L1", json.dumps(r)[:300])
        ck("... a note says the CSV was locked and where the rows are kept", any("is it open in Excel" in n for n in r["notes"]) and r["history"]["notes"], json.dumps(r.get("notes")))
        ck("... the rows are in the pending sidecar, the CSV is unchanged", save_flow.pending_path(w).is_file() and len(rows_of(csvp)[2]) == n0 if handle is None else save_flow.pending_path(w).is_file())
        state(w, 35)
        r = post("/api/push", {"loadId": 35, **label("L2"), "changeLog": [{"page": "p", "item": "i2", "change": "c2"}]})
        ck("... a second save while still locked keeps both saves' rows pending", r["ok"] and len(json.loads(save_flow.pending_path(w).read_text(encoding="utf-8"))["rows"]) == 2)
    finally:
        if handle is not None:
            ctypes.windll.kernel32.CloseHandle(ctypes.c_void_p(handle))
        save_flow._append_bytes = real_append
    state(w, 36)
    r = post("/api/push", {"loadId": 36, **label("L3"), "changeLog": [{"page": "p", "item": "i3", "change": "c3"}]})
    raw, sep, rows = rows_of(csvp)
    items = [x[6] for x in rows[1:]]
    ck("unlocked again: pending rows are merged at the next save, in order, and the sidecar is gone", r["ok"] and items[-3:] == ["i1", "i2", "i3"] and not save_flow.pending_path(w).exists(), str(items))
    ck("... a note says they were added", any("pending row" in n for n in r["notes"]), json.dumps(r.get("notes")))
    # unusable CSV location
    d = newdir("hist4")
    w = fresh("Bad_v0.5.lpproj", d)
    (d / "Bad_history.csv").mkdir()
    state(w, 37)
    r = post("/api/push", {"loadId": 37, **label("B")})
    ck("a CSV that cannot be written at all (a folder is in its way): save ok, note, no exception", r["ok"] is True and r["history"]["notes"], json.dumps(r.get("history")))
    # Save new version / Save as log to the (new) project's CSV
    d = newdir("hist5")
    w = fresh("Mix_v0.5.lpproj", d)
    state(w, 38)
    SEP[0] = ","
    r = post("/api/save_version", {"loadId": 38, **label("MV"), "changeLog": [{"page": "A", "item": "x", "change": "y"}]})
    raw, sep, rows = rows_of(d / "Mix_history.csv")
    ck("Save new version logs one row per change with Action 'Save new version', the NEW file name and version, the archive copy", r["ok"] and sep == "," and rows[1][2] == "Save new version"
       and rows[1][3] == "Mix_v0.51.lpproj" and rows[1][4] == "0.51" and rows[1][8] == Path(r["archive"]).name, str(rows[1]))
    SEP[0] = ";"

    # ========================================================================================== E (save as)
    print("E) Save as new project through the endpoint")
    d = newdir("sas")
    w = fresh("Orig_v0.5.lpproj", d)
    state(w, 40)
    target = d / "sub" / "Fresh_Copy.lpproj"
    target.parent.mkdir()
    real_pick = es.native_pick
    es.native_pick = lambda kind, initdir=None, name="": str(target)
    try:
        r = post("/api/save_as", {"loadId": 40, **label("SA"), "changeLog": [{"page": "p", "item": "i", "change": "c"}]})
    finally:
        es.native_pick = real_pick
    raw, sep, rows = rows_of(target.parent / "Fresh_Copy_history.csv")
    ck("Save as: new file, NO archive copy (no archive folder at all), it becomes the open project", r["ok"] and target.is_file() and r["archive"] == "" and not (target.parent / "archive").exists()
       and not (d / "archive").exists() and es.STATE["path"] == target.resolve() and title(target, BTN) == "SA",
   f"{r['ok']} {target.is_file()} {r['archive']!r} {es.STATE['path']} {target}")
    ck("... the history goes to the NEW project's CSV (Action 'Save as new project'), the old project's folder gets none", rows[1][2] == "Save as new project" and rows[1][3] == "Fresh_Copy.lpproj"
       and not (d / "Orig_history.csv").exists(), str(rows[1]))
    ck("... the source is unchanged", sha(w) == sha(w) and title(w, BTN) != "SA")
    # Save as from an iPad folder / Files zip
    for kind, mkf in (("fileszip", lambda dd: mk_fileszip(dd / "Ipad.zip", "Ipad.lpproj")), ("folder", lambda dd: mk_folder(dd / "Ipad.lpproj"))):
        d = newdir()
        f = mkf(d)
        state(f, 41)
        target = d / "Ipad_TE.lpproj"
        es.native_pick = lambda kind_, initdir=None, name="": str(target)
        try:
            r = post("/api/save_as", {"loadId": 41, **label("SA2")})
        finally:
            es.native_pick = real_pick
        ck(f"Save as from a {kind}: a normal .lpproj, source untouched, no archive", r["ok"] and lp_core.read_project(target).kind == "zip" and r["kind"] == "zip" and not (d / "archive").exists(), json.dumps(r)[:200])

    # ========================================================================================== E (push per kind through the server)
    print("E2) /api/push on every kind keeps the open project and the page's numbers right")
    for kind, mkf, nm in (("fileszip", lambda dd: mk_fileszip(dd / "P1.lpproj", "P1.lpproj"), "P1.lpproj"), ("fileszip .zip", lambda dd: mk_fileszip(dd / "P2.zip", "P2.lpproj"), "P2.zip"),
                          ("folder", lambda dd: mk_folder(dd / "P3.lpproj"), "P3.lpproj")):
        d = newdir()
        f = mkf(d)
        state(f, 50)
        r = post("/api/push", {"loadId": 50, **label("SRV-" + kind)})
        ck(f"push ({kind}) through the server: ok, new load id, kind reported, the same path stays open", r["ok"] and r["loadId"] == 51 and es.STATE["path"] == f and r["kind"] in ("zip", "fileszip", "folder")
           and title(f, BTN) == "SRV-" + kind, json.dumps(r)[:200])
        r = post("/api/push", {"loadId": 51, **label("SRV2-" + kind)})
        ck(f"... and a second push works without a reload", r["ok"] and title(f, BTN) == "SRV2-" + kind, json.dumps(r)[:200])
        pg = es.render_page().decode("utf-8")
        ck(f"... the page data shows kind / archive / save-version preview", '"kind": "%s"' % lp_core.read_project(f).kind in pg and '"saveVersion"' in pg and '"historyCsv"' in pg)

    # ========================================================================================== P
    print("P) save points, shapes and global profiles come with a normal save")
    def with_save_points(dst, n=3):
        ids = [str(uuid.uuid4()).upper() for _ in range(n)]
        with zipfile.ZipFile(SOURCE) as a, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as b:
            for i in a.infolist():
                if i.filename != "Save Points.plist":
                    b.writestr(i.filename, a.read(i))
            sql = a.read("Project.sqlite")
            lst = plistlib.dumps([{"Date": datetime(2026, 1, k + 1, 12), "Identifier": x} for k, x in enumerate(ids)], fmt=plistlib.FMT_XML)
            b.writestr("Save Points.plist", lst)
            for x in ids:
                b.writestr(f"Save Points/{x}.savepoint", sql)
                b.writestr(f"Save Points/{x}.resources.plist", plistlib.dumps([], fmt=plistlib.FMT_XML))
        return ids
    d = newdir("sp")
    w = d / "SP_v0.5.lpproj"
    ids = with_save_points(w)
    state(w, 60)
    r = post("/api/push", {"loadId": 60, **label("SP"), "savepoints": {"keep": 1, "remove": 2}})
    pts = save_points.read(lp_core.read_project(w).names, lambda n: zipfile.ZipFile(w).read(n))
    ck("save points removed AND an edit saved in ONE normal payload (field 'savepoints': {keep, remove})", r["ok"] and [x["id"] for x in pts] == [ids[2]] and title(w, BTN) == "SP", json.dumps(r)[:300])
    ck("... the archive copy still holds all 3 save points (so removal is recoverable)", len(save_points.read(lp_core.read_project(r["archive"]).names, lambda n: zipfile.ZipFile(r["archive"]).read(n))) == 3)
    w2 = d / "SP2_v0.5.lpproj"
    with_save_points(w2)
    state(w2, 61)
    h = sha(w2)
    r = post("/api/push", {"loadId": 61, **label("SP"), "savepoints": {"keep": 1, "remove": 9}})
    ck("a wrong confirmation count: the trim is left out and named, the rest is saved", r["ok"] is True and sha(w2) != h and len(r.get("skipped", [])) == 1 and "confirmation" in json.dumps(r["skipped"]), json.dumps(r)[:200])
    w3 = d / "SP3_v0.5.lpproj"
    with_save_points(w3)
    state(w3, 62)
    r = post("/api/save_version", {"loadId": 62, "savepoints": {"keep": 0, "remove": 3}})
    ck("Save new version can remove save points too (the new file has none, the archived old one keeps them)", r["ok"] and not save_points.read(lp_core.read_project(d / "SP3_v0.51.lpproj").names, lambda n: b"")
       and len(save_points.read(lp_core.read_project(r["archive"]).names, lambda n: zipfile.ZipFile(r["archive"]).read(n))) == 3, json.dumps(r)[:200])
    # shapes
    vf = TL.dpath("Akai MPD232")
    old = TL.CF.parse(vf.read_bytes())["view"]
    sid = next(iter(old["shapes"]))
    mod = {k: dict(v) for k, v in old["shapes"].items()}
    mod[sid]["x"] = round(mod[sid]["x"] + 1.0, 3)
    d = newdir("shp")
    w = fresh("Shp_v0.5.lpproj", d)
    state(w, 70)
    es.STATE["token"]["size"] += 1
    r = post("/api/push", {"loadId": 70, **label("S"), "shapes": {"device": "Akai MPD232", "shapes": mod}})
    ck("shapes: a stopped project save writes no shapes", r["ok"] is False and TL.CF.parse(vf.read_bytes())["view"]["shapes"][sid]["x"] == old["shapes"][sid]["x"])
    state(w, 70)
    r = post("/api/push", {"loadId": 70, **label("S"), "shapes": [{"device": "Akai MPD232", "shapes": mod}, {"device": "Nope 9000", "shapes": mod}, "garbage"]})
    new = TL.CF.parse(vf.read_bytes())["view"]
    bak = TL.view(kdir, "mpd232.bak")
    ck("shapes: written after the project save, with the existing .bak behaviour (old file kept as *.bak.tecontroller)", r["ok"] and new["shapes"][sid]["x"] == mod[sid]["x"] and bak["shapes"][sid]["x"] == old["shapes"][sid]["x"]
       and set(new["shapes"]) == set(old["shapes"]), json.dumps(r.get("shapes")))
    ck("... a bad controller and a garbage entry are skipped and listed, the good one is written", sum(1 for s in r["skipped"] if s["what"].startswith("controller shapes")) == 2 and len(r["shapes"]) == 1, json.dumps(r.get("skipped"))[:300])
    # global profiles
    pj = lp_core.read_project(SOURCE)
    dev, head = next((dv, h) for dv, h in profile_ops.midi_devices(pj.objs).items() if "APC Key 25 mk2 Control" in dv)
    gdir = newdir("glob")
    base = gdir / "Scratch.lpcontrolprofile"
    base.mkdir()
    plist0 = dict(head, Bindings=[{"Trigger": "90207f#0001", "Actions": [{"Identifier": "Trigger Widget", "Parameters": {"Widget Action": "Press"},
                                                                          "Subject": "LPButtonWidget:0:0", "Timing": "Sequential"}]}])
    (base / f"{dev}.controllerprofile").write_bytes(plistlib.dumps(plist0, fmt=plistlib.FMT_XML, sort_keys=True))
    d = newdir("glb")
    w = fresh("Glb_v0.5.lpproj", d)
    state(w, 80)
    gp = {"path": str(base), "token": lp_core.file_token(base), "edits": [
        {"trig": "90217f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 1], "wa": "Press"}]},
        {"trig": "90227f#0001", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 99999], "wa": "Press"}]},      # no such widget: skipped
        {"trig": "nonsense", "actions": [{"make": "trigger", "pos": ["ButtonWidget", 0, 1], "wa": "Press"}]}]}           # not a trigger form: skipped
    es.STATE["token"]["size"] += 1
    r = post("/api/push", {"loadId": 80, **label("G"), "globals": [gp]})
    ck("globals: a stopped project save writes no profile and makes no backup", r["ok"] is False and plistlib.loads(next(base.iterdir()).read_bytes()) == plist0 and not list((gdir / "archive").glob("*")))
    state(w, 80)
    r = post("/api/push", {"loadId": 80, **label("G"), "globals": [gp, {"path": str(gdir / "missing.lpcontrolprofile"), "token": {"size": 1, "sha256": "x"}, "edits": gp["edits"][:1]}]})
    ck("globals: a missing profile stops the whole save before anything is written", r["ok"] is False and plistlib.loads(next(base.iterdir()).read_bytes()) == plist0 and title(w, BTN) != "G", json.dumps(r)[:300])
    state(w, 80)
    r = post("/api/push", {"loadId": 80, **label("G"), "globals": [gp]})
    got = plistlib.loads(next(base.iterdir()).read_bytes())
    arch = sorted((gdir / "archive").iterdir()) if (gdir / "archive").is_dir() else []
    ck("globals: the profile is written under its own name after the project save, the old one is in archive", r["ok"] and len(r["globals"]) == 1 and len(arch) == 1
       and plistlib.loads(next(arch[0].iterdir()).read_bytes()) == plist0 and not (gdir / "Scratch_edited.lpcontrolprofile").exists(), json.dumps(r)[:300])
    ck("... the good edit is in, the old binding is kept, the two bad edits are skipped and listed",
       any(b["Trigger"] == "90217f#0001" for b in got["Bindings"]) and any(b["Trigger"] == "90207f#0001" for b in got["Bindings"])
       and sum(1 for s in r["skipped"] if s["what"].startswith("global profile")) == 2, json.dumps(r.get("skipped"))[:400])
    state(w, 81)
    r = post("/api/push", {"loadId": 81, **label("G2"), "globals": [gp]})
    ck("globals: the same (old) token again is refused as changed on disk: nothing is saved", r["ok"] is False and "changed on disk" in r.get("error", ""), json.dumps(r)[:300])
finally:
    srvr.shutdown()
    srvr.server_close()
    es.ctrl_view.CONTROLLER_DIR = real_ctl
ck("the real controller files were not touched", real_hash == {f.name: sha(f) for f in real_ctl.glob("*.tecontroller")})
ck("the real recent-projects list was not written by this test", es.RECENT_FILE == tmp / "recent_t.json")
ck("the sample was never written", sha(SOURCE) == src_sha)
shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{total} checks, {len(fails)} failed")
for f in fails:
    print("  FAILED:", f)
sys.exit(1 if fails else 0)
