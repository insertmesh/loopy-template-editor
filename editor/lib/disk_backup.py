"""The pending changes of the editor page, kept as files on this PC (besides the browser's own backup).

Folder (outside the app folder and outside every project, so an app update never touches it):
    %LOCALAPPDATA%\\LoopyTemplateEditor\\backups\\<project name>_<hash of the project's path>\\
        current.json                      what is pending now
        older\\<YYYY-MM-DD_HHMMSS_ffffff>.json   the states before (the newest KEEP of them)
The environment variable TE_BACKUP_DIR names another folder (the tests use it).
Every write goes into a temp file that then replaces the old one. A state is only ever moved into older\\, never lost by a clear.
"""
import hashlib
import json
import os
import re
import threading
from datetime import datetime
from pathlib import Path

KEEP = 30
GAP = 120          # seconds: while one page keeps adding changes, an older state is kept this often
_ID = re.compile(r"\d{4}-\d{2}-\d{2}_\d{6}_\d{6}")
_LOCK = threading.Lock()


def root():
    given = os.environ.get("TE_BACKUP_DIR")
    if given:
        return Path(given)
    base = os.environ.get("LOCALAPPDATA")
    return (Path(base) / "LoopyTemplateEditor" if base else Path.home() / ".loopy_template_editor") / "backups"


def folder(project):
    full = os.path.normcase(os.path.abspath(str(project)))
    name = re.sub(r"[^\w.-]+", "_", Path(str(project)).stem)[:40]
    return root() / (name + "_" + hashlib.sha1(full.encode("utf-8")).hexdigest()[:12])


def _read(path):
    try:
        rec = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return rec if isinstance(rec, dict) and isinstance(rec.get("E"), dict) else None


def current(project):
    return _read(folder(project) / "current.json")


def _older_files(d):
    return sorted((f for f in (d / "older").glob("*.json") if _ID.fullmatch(f.stem)), reverse=True)


def older(project):
    """[{id, at, n}], newest first."""
    out = []
    for f in _older_files(folder(project)):
        rec = _read(f)
        if rec:
            out.append({"id": f.stem, "at": rec.get("at"), "n": rec.get("n")})
    return out


def older_count(project):
    return len(_older_files(folder(project)))


def get(project, ident):
    if not isinstance(ident, str) or not _ID.fullmatch(ident):
        return None
    return _read(folder(project) / "older" / (ident + ".json"))


def _write(path, rec):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _keep(d, rec):
    _write(d / "older" / (datetime.now().strftime("%Y-%m-%d_%H%M%S_%f") + ".json"), rec)
    for f in _older_files(d)[KEEP:]:
        f.unlink(missing_ok=True)


def put(project, rec):
    if not isinstance(rec, dict) or not isinstance(rec.get("E"), dict):
        raise ValueError("not a backup")
    with _LOCK:
        d = folder(project)
        old = _read(d / "current.json")
        if old and old.get("E") != rec["E"]:
            files = _older_files(d)
            age = datetime.now().timestamp() - files[0].stat().st_mtime if files else None
            # another page (a reload, a second tab), fewer changes than before, or some time passed: the old state is kept
            if old.get("session") != rec.get("session") or (rec.get("n") or 0) < (old.get("n") or 0) or age is None or age > GAP:
                _keep(d, old)
        _write(d / "current.json", rec)


def clear(project):
    with _LOCK:
        d = folder(project)
        old = _read(d / "current.json")
        if old:
            _keep(d, old)
        (d / "current.json").unlink(missing_ok=True)
