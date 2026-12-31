r"""2026-12-14 save flow: the three save modes, their archive copy, the next version number and the history CSV.

Save project            /api/push        overwrites the open file (archive copy of the unedited file first)
Save new version        /api/save_version  writes a new file with the next version number, then MOVES the old file into archive\
Save as new project     /api/save_as     a new file elsewhere, no archive copy

Everything here is plain file handling; the project content itself is written by lp_push05.push (the one write path).
No float arithmetic is used for versions (decimal.Decimal only).

Archive (every project, any folder):
    <folder of the project>\archive\<stem>_<YYYY-MM-DD_HHMMSS><suffix>        (a folder project is archived as a folder)
  Dates appear ONLY in these names. Keeps the 5 newest per PROJECT (project key = stem without the version token and
  without the date), oldest by the date IN THE NAME. Only names in this dated format are ever pruned; archive files of
  the previous format (<name>_vX.Y.lpproj) are left alone.

History CSV: <project key>_history.csv next to the project file (see log_history).
"""
import csv
import io
import json
import os
import re
import shutil
import zipfile
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import lp_core
from lp_core import PushError

ARCHIVE_DIR = "archive"
ARCHIVE_KEEP = 5
ARCHIVE_RE = re.compile(r"^(?P<stem>.+)_(?P<date>\d{4}-\d{2}-\d{2}_\d{6})(?:-(?P<n>\d+))?(?P<suffix>\.lpproj|\.zip)$", re.I)
OLD_ARCHIVE_RE = re.compile(r"^(?P<stem>.+)_v\d+\.\d+(?P<suffix>\.lpproj)$", re.I)
HISTORY_COLUMNS = ["Date", "Time", "Action", "File", "Version", "Page", "Item", "Change", "Archive copy"]
HISTORY_ACTIONS = {"save": "Save project", "version": "Save new version", "saveas": "Save as new project"}

# ------------------------------------------------------------------ version in a file name
# A version token is v or V directly after the start or a non-alphanumeric character, then digits with an optional
# ".digits", and then NOT a letter, digit or ".digit" ("Lp8x5", "C27", dates and "v1.2.3" are not versions here).
_TOKEN = re.compile(r"(?<![A-Za-z0-9])([vV])(\d+)(?:\.(\d+))?(?![A-Za-z0-9]|\.\d)")
_STEP = Decimal("0.01")


def find_version(stem):
    """The version token of a name (a re.Match) or None. A token with a decimal part wins over a bare integer;
    among equals the LAST one is taken ('Song_v2_remix_v0.3' -> v0.3)."""
    ms = list(_TOKEN.finditer(stem))
    if not ms:
        return None
    dec = [m for m in ms if m.group(3) is not None]
    return (dec or ms)[-1]


def format_version(d):
    """Decimal -> text without a trailing zero but always with a decimal part: 0.60 -> '0.6', 1.00 -> '1.0', 1.01 -> '1.01'."""
    s = format(d, "f")
    if "." in s:
        s = s.rstrip("0")
        if s.endswith("."):
            s += "0"
    else:
        s += ".0"
    return s


def version_of_name(stem):
    """'0.52' for 'Name_v0.52_TE' (text as written, 'v2' -> '2'), None without a version token."""
    m = find_version(stem)
    return None if m is None else m.group(2) + ("." + m.group(3) if m.group(3) is not None else "")


def project_key(stem):
    """The project a file belongs to: the stem without its version token (and one separator next to it).
    'Name_v0.52_TE' -> 'Name_TE', 'Name_v0.5' -> 'Name', 'Lp8x5_C27' stays."""
    m = find_version(stem)
    if m is None:
        return stem
    a, b = m.start(1), m.end()
    if a > 0 and stem[a - 1] in "_- ":
        a -= 1
    elif b < len(stem) and stem[b] in "_- ":
        b += 1
    out = stem[:a] + stem[b:]
    return out if out.strip("_- ") else stem


def next_version_name(stem, taken=(), suffix=".lpproj"):
    """The next file name for a new version of `stem` (no suffix): +0.01 on the version in the name, written without a
    trailing zero; no version in the name -> '_v0.1' appended. A name in `taken` (case-insensitive file names) is skipped:
    the next free number is used. Returns {"name", "stem", "version", "oldVersion", "hadVersion", "steps"}."""
    taken = {str(t).casefold() for t in taken}
    m = find_version(stem)
    if m is not None:
        val = Decimal(m.group(2) + "." + (m.group(3) or "0"))
        old = version_of_name(stem)
        head, tail = stem[:m.start(2)], stem[m.end():]
        val = val + _STEP
        first = True
    else:
        old = None
        head, tail = stem + "_v", ""
        val = Decimal("0.1")
        first = True
    steps = 0
    while True:
        v = format_version(val)
        cand = head + v + tail
        if (cand + suffix).casefold() not in taken:
            return {"name": cand + suffix, "stem": cand, "version": v, "oldVersion": old, "hadVersion": m is not None,
                    "steps": steps}
        val += _STEP
        steps += 1
        if steps > 100000:
            raise PushError("No free version number found in this folder. Nothing written.")


def listed_names(folder):
    try:
        return [f.name for f in Path(folder).iterdir()]
    except OSError:
        return []


def plan_next_version(path):
    """Preview for the page: what Save new version would call the new file (nothing is written)."""
    path = Path(path)
    r = next_version_name(path.stem, listed_names(path.parent), ".lpproj")
    r["path"] = str(path.parent / r["name"])
    r["current"] = path.name
    r["archiveDir"] = str(path.parent / ARCHIVE_DIR)
    r["historyCsv"] = history_name(path)
    return r


def keeps_old(p):
    """Save new version of a project from another Loopy build: the old file is never moved or changed (v0.20.007 TE-143)."""
    return p.saves != "all"


# ------------------------------------------------------------------ small file helpers
def remove_path(p):
    p = Path(p)
    try:
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()
        return True
    except OSError:
        return False


def rename_noreplace(src, dst):
    """Rename that never overwrites: Windows refuses by itself, elsewhere the check is explicit."""
    if os.name != "nt" and Path(dst).exists():
        raise FileExistsError(str(dst))
    os.rename(src, dst)


def _same_content(a, b):
    ta, tb = lp_core.file_token(a), lp_core.file_token(b)
    return (ta["size"], ta["sha256"]) == (tb["size"], tb["sha256"])


# ------------------------------------------------------------------ archive
def archive_folder(path):
    return Path(path).parent / ARCHIVE_DIR


def ensure_archive_folder(path):
    folder = archive_folder(path)
    try:
        folder.mkdir(exist_ok=True)
        if not folder.is_dir():
            raise OSError("it is not a folder")
    except OSError as ex:
        raise PushError(f"The archive folder {folder} could not be created ({ex}). Nothing written.")
    return folder


def archive_target(path, stamp):
    """archive\\<stem>_<stamp><suffix>, made unique (-2, -3 ...) when that name exists: nothing is ever overwritten."""
    path = Path(path)
    folder = archive_folder(path)
    have = {n.casefold() for n in listed_names(folder)}
    n = 1
    while True:
        tag = stamp if n == 1 else f"{stamp}-{n}"
        name = f"{path.stem}_{tag}{path.suffix}"
        if name.casefold() not in have and not (folder / name).exists():
            return folder / name
        n += 1


def archive_copy(path, token, stamp):
    """Copy the unedited project (file, or folder as folder) into archive\\, verified by hash against `token` (what the
    save read). Raises PushError - before anything is written - when the copy cannot be made or does not match.
    Returns the archive path."""
    path = Path(path)
    ensure_archive_folder(path)
    dst = archive_target(path, stamp)
    tmp = dst.with_name(dst.name + ".tmp")
    try:
        remove_path(tmp)
        if path.is_dir():
            shutil.copytree(path, tmp)
        else:
            shutil.copy2(path, tmp)
        got = lp_core.file_token(tmp)
        if (got["size"], got["sha256"]) != (token["size"], token["sha256"]):
            raise PushError("The archive copy does not match the file (it changed while it was copied?). Nothing written.")
        rename_noreplace(tmp, dst)
    except PushError:
        remove_path(tmp)
        raise
    except OSError as ex:
        remove_path(tmp)
        raise PushError(f"The archive copy could not be made ({ex}). Nothing written.")
    return dst


def archive_move(path, stamp):
    """Save new version: MOVE the old project into archive\\ (one rename; a folder moves as a folder).
    Returns (archive path or None, note or None). A failure keeps the old file where it is and is reported, never raised."""
    path = Path(path)
    try:
        ensure_archive_folder(path)
        dst = archive_target(path, stamp)
        rename_noreplace(path, dst)
        return dst, None
    except (PushError, OSError) as ex:
        return None, (f"The old file {path.name} could not be moved into archive\\ ({ex}). It stays where it is "
                      "(a cloud sync or another program may be using it); move it by hand when it is free.")


def prune_archive(path, keep=ARCHIVE_KEEP, protect=None):
    """After a successful save: keep the `keep` newest archive files of THIS project (key = stem without version and date),
    judged by the date in the NAME (then the clash number). Only names in the dated format are touched.
    Returns (deleted names, notes)."""
    path = Path(path)
    folder = archive_folder(path)
    key = project_key(path.stem).casefold()
    found, old = [], 0
    for f in (folder.iterdir() if folder.is_dir() else []):
        m = ARCHIVE_RE.fullmatch(f.name)
        if m:
            try:
                datetime.strptime(m.group("date"), "%Y-%m-%d_%H%M%S")
            except ValueError:
                continue
            if project_key(m.group("stem")).casefold() == key:
                found.append((m.group("date"), int(m.group("n") or 1), f))
            continue
        m = OLD_ARCHIVE_RE.fullmatch(f.name)
        if m and project_key(m.group("stem")).casefold() == key:
            old += 1
    found.sort(key=lambda x: (x[0], x[1]), reverse=True)
    deleted, notes = [], []
    for _, _, f in found[keep:]:
        if protect is not None and Path(f) == Path(protect):
            continue
        if remove_path(f):
            deleted.append(f.name)
        else:
            notes.append(f"archive: {f.name} could not be deleted (in use?); it stays")
    if deleted:
        notes.append("archive pruned (older than the newest %d of this project): %s" % (keep, ", ".join(deleted)))
    if old:
        notes.append(f"archive: {old} older file(s) in the previous format (<name>_vX.Y.lpproj) are kept; "
                     "they are never deleted automatically")
    return deleted, notes


# ------------------------------------------------------------------ writing a validated zip over the source, per kind
def _safe_name(n):
    parts = n.split("/")
    if not n or n.startswith("/") or ".." in parts or ":" in parts[0] or "\\" in n:
        raise PushError(f"Unsafe entry name in the project: {n!r}. Nothing replaced.")
    return n


def package_top_of(path):
    """Top folder name 'X.lpproj' of a Files-app zip."""
    with zipfile.ZipFile(path) as z:
        top = lp_core._package_top([n for n in z.namelist() if not lp_core.JUNK.search(n)])
    if not top:
        raise PushError(f"{Path(path).name} has no single top folder with a project. Nothing replaced.")
    return top


def wrap_zip(tmp_zip, out, top, source=None):
    """A Files-app style zip: every entry of the normal .lpproj zip under `top`/ (so unzipping gives top/ on the iPad).
    `source`: the zip that is replaced; what lies beside its project folder is taken along unchanged."""
    with zipfile.ZipFile(tmp_zip) as a, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as b:
        for i in a.infolist():
            if i.filename.endswith("/"):
                continue
            zi = zipfile.ZipInfo(top + "/" + _safe_name(i.filename), date_time=i.date_time)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            b.writestr(zi, a.read(i))
        if source is not None:
            with zipfile.ZipFile(source) as s:
                for i in s.infolist():
                    if not i.filename.startswith(top + "/") and not lp_core.JUNK.search(i.filename):
                        b.writestr(i, s.read(i))
    problems = verify_wrapped(out, tmp_zip, top)
    if problems:
        raise PushError("The re-packed Files zip does not read back: " + "; ".join(problems[:5]) + ". Nothing replaced.")


def verify_wrapped(wrapped, tmp_zip, top):
    problems = []
    with zipfile.ZipFile(wrapped) as w, zipfile.ZipFile(tmp_zip) as a:
        if w.testzip() is not None:
            problems.append("corrupt entry")
        names = [n for n in w.namelist() if not n.endswith("/")]
        if lp_core._package_top(names) != top:
            problems.append("top folder wrong")
        names = [n for n in names if n.startswith(top + "/")]
        want = {i.filename: a.read(i) for i in a.infolist() if not i.filename.endswith("/")}
        got = {n[len(top) + 1:]: w.read(n) for n in names}
        if got != want:
            problems.append("content differs")
    return problems


def write_folder(tmp_zip, folder):
    """Extract a normal .lpproj zip into a new package folder (the entries' own dates as file times)."""
    folder = Path(folder)
    folder.mkdir()
    with zipfile.ZipFile(tmp_zip) as z:
        for i in z.infolist():
            if i.filename.endswith("/"):
                continue
            target = folder / _safe_name(i.filename)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(z.read(i))
            try:
                t = datetime(*i.date_time).timestamp()
                os.utime(target, (t, t))
            except (ValueError, OSError, OverflowError):
                pass


def verify_folder(folder, tmp_zip):
    problems = []
    folder = Path(folder)
    if not (folder / "Info.plist").is_file():
        problems.append("no Info.plist")
    with zipfile.ZipFile(tmp_zip) as z:
        want = {i.filename: z.read(i) for i in z.infolist() if not i.filename.endswith("/")}
    got = {n: b for n, _, b in lp_core.package_entries(folder)}
    if got != want:
        problems.append("content differs from the validated project")
    return problems


def swap_folder(path, tmp_zip, stamp):
    """Replace a package folder's content safely: build the complete new folder next to it, verify, then swap by rename
    (old -> hidden temp name, new -> the real name); if a rename fails the old name is restored. Never leaves a
    half-written folder under the real name. Returns a note (or None) when the old copy could not be deleted."""
    path = Path(path)
    new = path.with_name(f".te_new_{stamp}_{path.name}")
    old = path.with_name(f".te_old_{stamp}_{path.name}")
    remove_path(new)
    try:
        write_folder(tmp_zip, new)
        problems = verify_folder(new, tmp_zip)
        if problems:
            raise PushError("The new package folder does not read back: " + "; ".join(problems) + ". Nothing replaced.")
        try:
            os.rename(path, old)
        except OSError as ex:
            raise PushError(f"{path.name} could not be replaced ({ex}); a cloud sync or another program may be using it. "
                            "Nothing replaced.")
        try:
            os.rename(new, path)
        except OSError as ex:
            try:
                os.rename(old, path)
            except OSError as ex2:
                raise PushError(f"The new folder could not be put in place ({ex}) AND the old one could not be restored ({ex2}). "
                                f"The old project is in {old.name}; rename it back to {path.name}.")
            raise PushError(f"{path.name} could not be replaced ({ex}); the old folder was put back. Nothing replaced.")
    except BaseException:
        remove_path(new)
        raise
    if not remove_path(old):
        return f"The previous folder copy {old.name} could not be deleted (in use?); it can be deleted by hand."
    return None


def commit_over(path, kind, tmp_zip, stamp):
    """Put the validated normal zip `tmp_zip` in place of the source `path` (the temp zip is consumed or left to the caller).
    zip, or a Files zip not named .zip -> a normal .lpproj zip; Files zip named .zip -> same packaging (same top folder);
    package folder -> folder swap. Returns (new kind, note or None). Raises PushError; the old project then stays."""
    path = Path(path)
    try:
        if kind == "folder":
            return "folder", swap_folder(path, tmp_zip, stamp)
        if kind == "fileszip" and path.suffix.lower() == ".zip":
            top = package_top_of(path)
            wrapped = path.with_name(f".te_push_{stamp}.zip.tmp")
            try:
                wrap_zip(tmp_zip, wrapped, top, path)
                os.replace(wrapped, path)
            finally:
                remove_path(wrapped)
            return "fileszip", None
        os.replace(tmp_zip, path)
        return "zip", None
    except PermissionError as ex:
        raise PushError(f"{path.name} could not be replaced ({ex}); a cloud sync or another program may be using it. Nothing replaced.")
    except OSError as ex:
        raise PushError(f"{path.name} could not be replaced ({ex}). Nothing replaced.")


# ------------------------------------------------------------------ version text inside the template
VERSION_IN_TEXT = re.compile(r"(?<![\w.])(?P<pre>v|version\s*)(?P<num>\d+\.\d+)(?![\w.])", re.I)


def version_text_scan(p):
    """{widget id: title} of the short TextWidget labels that hold a version like 'v0.3' / 'Version 1.0', and the set of
    distinct numbers ('0.3')."""
    hits, found = {}, set()
    for oid, (typ, d) in p.objs.items():
        t = d.get("title")
        if typ == "TextWidget" and isinstance(t, str) and len(t.strip()) <= 32:
            ms = list(VERSION_IN_TEXT.finditer(t))
            if ms:
                hits[oid] = t
                for m in ms:
                    found.add(f"{int(m.group('num').split('.')[0])}.{int(m.group('num').split('.')[1])}")
    return hits, found


def version_text_edits(p, new_version, payload):
    """Edits that put `new_version` into the template's version text(s), when exactly one version is found.
    Returns (edits {str(id): {"label": new title}}, [result notes]). None found / several different ones / a text
    the same save edits or deletes: nothing is changed and a note says so."""
    hits, found = version_text_scan(p)
    if not hits:
        return {}, ["Version text: none found in the template (a short text like 'v0.3'); nothing changed."]
    if len(found) != 1:
        return {}, ["Version text: several different versions found (%s); nothing changed." % ", ".join(sorted(found))]
    old = next(iter(found))
    edits, notes = {}, []
    deleted = {str(x) for x in (payload.get("deleted") or [])}
    mine = payload.get("edits") or {}
    for oid, title in hits.items():
        if str(oid) in deleted or (isinstance(mine.get(str(oid)), dict) and "label" in mine[str(oid)]):
            notes.append(f"Version text #{oid}: this save already renames or deletes it; left as it is.")
            continue
        new_title = VERSION_IN_TEXT.sub(lambda m: m.group("pre") + new_version, title)
        if new_title != title:
            edits[str(oid)] = {"label": new_title}
    if edits:
        notes.insert(0, "Version text: %s -> %s in %d text(s) (%s)" % (
            old, new_version, len(edits), "; ".join(f'"{hits[int(k)]}" -> "{v["label"]}"' for k, v in edits.items())))
    elif old == new_version:
        notes.append(f"Version text: already {new_version}; nothing changed.")
    return edits, notes


# ------------------------------------------------------------------ history CSV
def history_name(path):
    return project_key(Path(path).stem) + "_history.csv"


def history_path(path):
    return Path(path).parent / history_name(path)


def pending_path(path):
    return Path(path).parent / (project_key(Path(path).stem) + "_history_pending.json")


def windows_list_separator():
    """The Windows list separator (HKCU\\Control Panel\\International, sList); ';' when unreadable or not Windows."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\International") as k:
            v = winreg.QueryValueEx(k, "sList")[0]
        if isinstance(v, str) and len(v.strip()) == 1:
            return v.strip()
    except Exception:  # noqa: BLE001 - any failure: default
        pass
    return ";"


def csv_cell(v):
    """One cell as text: never starts with = + - @ (or a tab / CR) so a spreadsheet cannot run it as a formula."""
    s = "" if v is None else str(v)
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    if s and s[0] in "=+-@\t":
        s = "'" + s
    return s


def detect_separator(path):
    """The separator an existing history file already uses (from its header line), else None."""
    try:
        with open(path, "rb") as f:
            head = f.read(2000)
    except OSError:
        return None
    text = head.decode("utf-8-sig", "replace").split("\n", 1)[0]
    m = re.match(r'\s*"?Date"?(.)', text)
    return m.group(1) if m and m.group(1) in ";,\t|" else None


def _encode_rows(rows, sep, header):
    buf = io.StringIO(newline="")
    w = csv.writer(buf, delimiter=sep, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    if header:
        w.writerow(HISTORY_COLUMNS)
    for r in rows:
        w.writerow([csv_cell(c) for c in r])
    return buf.getvalue()


def _append_bytes(path, data, new_file):
    """Append (or create with a BOM). Raises OSError (e.g. the file is open in Excel) - the caller never lets that fail a save."""
    path = Path(path)
    if new_file:
        with open(path, "wb") as f:
            f.write(b"\xef\xbb\xbf" + data)
        return
    with open(path, "r+b") as f:
        f.seek(0, os.SEEK_END)
        if f.tell() > 0:
            f.seek(-1, os.SEEK_END)
            if f.read(1) not in (b"\n", b"\r"):
                f.write(b"\r\n")
        f.seek(0, os.SEEK_END)
        f.write(data)


def _read_pending(path):
    pp = pending_path(path)
    try:
        d = json.loads(pp.read_text(encoding="utf-8"))
        rows = d.get("rows") if isinstance(d, dict) else None
        return [list(map(str, r))[:len(HISTORY_COLUMNS)] for r in rows if isinstance(r, list)] if rows else []
    except (OSError, ValueError):
        return []


def _write_pending(path, rows):
    pp = pending_path(path)
    tmp = pp.with_name(pp.name + ".tmp")
    tmp.write_text(json.dumps({"note": "History rows that could not be written yet (the CSV was locked). "
                                        "They are added at the next save.", "rows": rows}, ensure_ascii=False, indent=1),
                   encoding="utf-8")
    os.replace(tmp, pp)


def log_history(path, rows):
    """Append rows (lists of the 9 columns) to the project's history CSV. NEVER raises: a locked or otherwise failing CSV
    keeps the rows in a pending sidecar (merged at the next save) and returns a note. Returns a list of notes."""
    path = Path(path)
    notes = []
    try:
        pending = _read_pending(path)
        rows = pending + [list(r) for r in rows]
        if not rows:
            return notes
        csvp = history_path(path)
        exists = csvp.is_file() and csvp.stat().st_size > 0
        sep = (detect_separator(csvp) if exists else None) or windows_list_separator()
        try:
            _append_bytes(csvp, _encode_rows(rows, sep, not exists).encode("utf-8"), not exists)
        except OSError as ex:
            try:
                _write_pending(path, rows)
                notes.append(f"History CSV {csvp.name} could not be written ({ex.strerror or ex}); is it open in Excel? "
                             f"{len(rows)} row(s) are kept in {pending_path(path).name} and added at the next save.")
            except OSError as ex2:
                notes.append(f"History CSV {csvp.name} could not be written ({ex}) and the rows could not be kept either ({ex2}).")
            return notes
        if pending:
            try:
                pending_path(path).unlink()
            except OSError:
                notes.append(f"History: {len(pending)} earlier pending row(s) were added; {pending_path(path).name} could not be deleted.")
            else:
                notes.append(f"History: {len(pending)} earlier pending row(s) were added to {csvp.name}.")
    except Exception as ex:  # noqa: BLE001 - the history must never fail a save
        notes.append(f"History CSV not written ({type(ex).__name__}: {ex}).")
    return notes


def build_rows(action, file_name, version, archive_name, change_log=None, lines=(), skipped=(), extra=(), now=None):
    """History rows for one save. Item / change texts come from the page's changeLog [{page,item,change}]; without one,
    from the server's own result `lines`. Skipped items are always listed, marked as skipped. `extra` = [(item, change)]."""
    now = now or datetime.now()
    d, t = now.strftime("%Y-%m-%d"), now.strftime("%H:%M:%S")
    base = [d, t, HISTORY_ACTIONS.get(action, action), file_name or "", version or ""]
    arch = archive_name or ""

    def row(page, item, change):
        return base + [str(page or "")[:300], str(item or "")[:300], str(change or "")[:1000], arch]

    out = []
    log = [x for x in (change_log or []) if isinstance(x, dict)] if isinstance(change_log, list) else []
    if log:
        for x in log[:5000]:
            out.append(row(x.get("page"), x.get("item"), x.get("change")))
    else:
        for s in lines or []:
            out.append(row("", "", s))
    for item, change in extra:
        out.append(row("", item, change))
    for s in skipped or []:
        if not isinstance(s, dict):
            continue
        tag = "Skipped (already gone)" if s.get("kind") == "gone" else "Skipped"
        out.append(row("", s.get("what"), f"{tag}: {s.get('why', '')}"))
    if not out:
        out.append(row("", "", "(no change lines)"))
    return out
