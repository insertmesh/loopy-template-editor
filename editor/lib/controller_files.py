"""One file per controller: `<name>.tecontroller` (a zip) = `controller.json` + the photo.

controller.json = {"format": "tecontroller", "version": 1, "name": <list name>, "match": [<lower-case parts of the MIDI device
names this controller answers to>], "controller": <the controller's own data: controls, numbers, draw ...>,
"view": <photo name, size, crop, shapes, hidden, nomap, banks ... (absent: a controller without a photo)>}.
The photo is a file of the zip named by view["img"]. All reading and writing of controllers goes through this module; a missing or
broken file gives a short message (see `problems`), never an exception to the caller of `entries`.
"""
import json
import os
import re
import zipfile
from pathlib import Path

EXT = ".tecontroller"
VERSION = 1
SAFE_IMG = re.compile(r"^[A-Za-z0-9_.\- ]+\.(?:jpg|jpeg|png)$")
_CACHE = {}


class ControllerFileError(ValueError):
    pass


def parse(raw, label=""):
    """bytes of a .tecontroller -> {"name","match","ctl","view","photo": {name: bytes}}. Raises ControllerFileError with a short text."""
    import io
    who = (label + ": ") if label else ""
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        meta = json.loads(z.read("controller.json").decode("utf-8"))
    except KeyError:
        raise ControllerFileError(who + "no controller.json inside.")
    except (zipfile.BadZipFile, ValueError, OSError):
        raise ControllerFileError(who + "this is not a readable controller file.")
    if not isinstance(meta, dict) or meta.get("format") != "tecontroller" or not isinstance(meta.get("controller"), dict):
        raise ControllerFileError(who + "this is not a controller file.")
    match = meta.get("match")
    if not isinstance(match, list) or not all(isinstance(m, str) and m.strip() for m in match):
        raise ControllerFileError(who + "it names no MIDI device.")
    view = meta.get("view")
    if view is not None and not isinstance(view, dict):
        raise ControllerFileError(who + "its view part is damaged.")
    photos = {}
    for n in z.namelist():
        if SAFE_IMG.match(n):
            try:
                photos[n] = z.read(n)
            except (OSError, zipfile.BadZipFile):
                pass
    return {"name": str(meta.get("name") or ""), "match": [m.strip().lower() for m in match], "ctl": meta["controller"],
            "view": view, "photos": photos}


def build(name, match, ctl, view, photos):
    """-> bytes of a .tecontroller. photos = {file name: bytes}."""
    import io
    meta = {"format": "tecontroller", "version": VERSION, "name": name, "match": list(match), "controller": ctl}
    if view is not None:
        meta["view"] = view
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("controller.json", json.dumps(meta, ensure_ascii=False, indent=1))
        for n, b in photos.items():
            z.writestr(n, b, compress_type=zipfile.ZIP_STORED)
    return buf.getvalue()


def entries(folder):
    """{key: entry} for every readable .tecontroller in the folder; entry = parse() + {"key","path"}. Unreadable ones: see problems()."""
    folder = Path(folder)
    out, bad = {}, {}
    try:
        files = sorted(p for p in folder.iterdir() if p.is_file() and p.name.lower().endswith(EXT) and ".bak." not in p.name.lower())
    except OSError:
        files = []
    for p in files:
        try:
            st = p.stat()
            sig = (st.st_mtime_ns, st.st_size)
            hit = _CACHE.get(str(p))
            if hit and hit[0] == sig:
                e = hit[1]
            else:
                e = parse(p.read_bytes(), p.name)
                e["key"], e["path"] = p.name[:-len(EXT)], p
                _CACHE[str(p)] = (sig, e)
            out[e["key"]] = e
        except ControllerFileError as ex:
            bad[p.name] = str(ex)
        except OSError:
            bad[p.name] = p.name + ": it cannot be read."
    _PROBLEMS[str(folder)] = bad
    return out


_PROBLEMS = {}


def problems(folder):
    """{file name: short message} of the files the last entries() call could not read."""
    return dict(_PROBLEMS.get(str(Path(folder)), {}))


def find(folder, device):
    """The entry whose `match` part occurs in the MIDI device name (the first one in file-name order), or None."""
    d = str(device or "").lower()
    ents = entries(folder)
    if device in ents:                      # a controller named by its file name (no MIDI device of the project)
        return ents[device]
    for e in ents.values():
        if any(m in d for m in e["match"]):
            return e
    return None


def photo(folder, name):
    """bytes of the photo `name` (from whichever controller has it), or None."""
    if not isinstance(name, str) or not SAFE_IMG.match(name):
        return None
    for e in entries(folder).values():
        if name in e["photos"] and (e["view"] or {}).get("img") == name:
            return e["photos"][name]
    for e in entries(folder).values():
        if name in e["photos"]:
            return e["photos"][name]
    return None


def write(entry, ctl, view, backup=True):
    """Rewrite the file of `entry` with new controller / view data (None = unchanged). The old file is kept as <name>.bak.tecontroller."""
    path = Path(entry["path"])
    raw = path.read_bytes()
    if backup:
        path.with_name(path.name[:-len(EXT)] + ".bak" + EXT).write_bytes(raw)
    data = build(entry["name"], entry["match"], entry["ctl"] if ctl is None else ctl, entry["view"] if view is None else view, entry["photos"])
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)
    _CACHE.pop(str(path), None)
    return path.name


def add_file(folder, raw, filename="", replace=False):
    """Copy a .tecontroller (bytes) into the folder under a safe name. -> (file name, existed). Existing name and replace False: nothing written."""
    e = parse(raw)
    stem = Path(filename).name[:-len(EXT)] if str(filename).lower().endswith(EXT) else ""
    base = re.sub(r"[^A-Za-z0-9_.\- ]", "_", (stem or e["name"] or "controller").strip()) or "controller"
    name = base + EXT
    path = Path(folder) / name
    existed = path.exists()
    if existed and not replace:
        return name, True
    Path(folder).mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    _CACHE.pop(str(path), None)
    return name, existed
