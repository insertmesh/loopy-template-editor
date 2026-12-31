"""04_editor_core: read a Loopy Pro .lpproj into the editor's data, and write layout edits back.

Standard library only. The .lpproj is the only source of truth.

Reading  : read_project(path) -> Project (objects, info, internal action profile, token for the stale check)
           build_layout(project) -> dict in the format the editor page uses (window.LP_DATA)
Writing  : push(path, token, edits) -> report. Pipeline:
           build check -> stale check -> timestamped backup -> write (temp file) -> validate -> replace
           Only Project.sqlite is rewritten (byte-exact text edits of the JSON of the changed objects),
           via the tested writer lpproj_zip.repack. Everything else is copied byte for byte.
Layout edits supported in this step: frame (position + size), label (title), colour.
"""
import json
import os
import plistlib
import re
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import lpproj_zip  # noqa: E402  (tested writer from 02_prototype)
import lp_targets  # noqa: E402  (v0.20.007: what counts as an object number in a text)
import lp_names  # noqa: E402  (v0.19 TE-94: names, never object numbers)
import structure_check  # noqa: E402  (v0.20.007 TE-143: projects of other Loopy versions)

SUPPORTED_BUILD = "725"            # Loopy Pro 2.0.5 (build 725): the build the format is known from; other builds: see read_project / may_save
# True: a project of another build that passes the structure check may be overwritten too (the old file goes to the archive first,
# as for 725). False: such a project is only ever saved into a new file.
OVERWRITE_NEWER_BUILDS = True
PROFILE = "Control Profile.lpcontrolprofile/Internal.Internal.controllerprofile"
WIDGET_TYPES = {"ButtonWidget": "button", "SliderWidget": "slider", "SteppedDialWidget": "steppeddial",
                "ButtonGridWidget": "buttongrid", "XYPadWidget": "xypad", "ClipSlicerWidget": "clipslicer",
                "TextWidget": "text", "TutorialWidget": "tutorial",
                "RotaryEncoderWidget": "rotaryencoder"}   # 13_widget_types: Tutorial = (i) row #148; Rotary encoder = row #139 (color/frame) in the base
EDITABLE_TYPES = set(WIDGET_TYPES) | {"Track", "Scene"}   # 2026-11-21: an existing page's title (Scene.title) is editable


class PushError(Exception):
    """A check failed; nothing was written."""


class HardStop(PushError):
    """A check whose failure means the item's own write could damage the project file (STOP_ERRORS.md category A, or "Keep
    stop"): that item is never written. The save leaves the whole item out, keeps the row it would have touched byte for byte
    and writes the rest, like for every other PushError (see save_resilient.py)."""


class WholeStop(HardStop):
    """The written file would be damaged as a whole, whatever item is left out: nothing is written."""


class Gone(PushError):
    """The item names something that is already gone (deleted by an earlier save, or deleted in this same save: a delete
    wins over every other change to the same thing). The save skips the item and lists it as a note, not as a failure."""


class NothingToWrite(PushError):
    """The save list holds nothing that changes the file (everything already matches). A plain message, not a failure."""


# ------------------------------------------------------------------ reading
def file_token(path):
    """Content hash, not the time stamp: Google Drive may touch time stamps without changing the file.
    A package folder hashes every file's relative name and bytes (23_save_points)."""
    import hashlib
    h = hashlib.sha256()
    path = Path(path)
    if path.is_dir():
        size = 0
        for f in sorted(path.rglob("*")):
            if f.is_file():
                rel = f.relative_to(path).as_posix()
                h.update(rel.encode("utf-8") + b"|")
                with open(f, "rb") as fh:
                    for chunk in iter(lambda: fh.read(1 << 20), b""):
                        h.update(chunk)
                size += f.stat().st_size
        return {"size": size, "sha256": h.hexdigest()}
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return {"size": os.path.getsize(path), "sha256": h.hexdigest()}


class Project:
    pass


# ------------------------------------------------------------------ 23_save_points: iPad-saved projects
# Loopy on the iPad saves a project in place as a package FOLDER (X.lpproj/ with Info.plist, Project.sqlite,
# Resources/, Save Points/ ...). The iOS Files app zips such a folder as X.zip with a top folder X.lpproj/
# plus __MACOSX/ junk. Both are read through a normal .lpproj zip built from them ("import zip", cached in
# the temp folder); the source itself is never written. Writes always produce a normal .lpproj zip.
JUNK = re.compile(r"(^|/)(__MACOSX(/|$)|\._|\.DS_Store$)")


def source_kind(path):
    """'zip' (a normal .lpproj zip), 'fileszip' (a zip with the project in one top folder, as the Files app makes it) or 'folder' (a package)."""
    path = Path(path)
    if path.is_dir():
        if not (path / "Info.plist").is_file():
            raise PushError(f"{path.name} is a folder but not a Loopy project (no Info.plist inside). Nothing opened.")
        return "folder"
    if not path.is_file() or path.stat().st_size == 0:
        raise PushError(f"{path.name} is empty (0 bytes). Loopy saves a project into iCloud Drive as a package folder; Windows shows "
                        "such a project as a 0-byte file and its content is not on this PC. On the iPad open the Files app, "
                        "long-press the project, tap Compress, and open the .zip that appears (or copy the project to a "
                        "place that holds its content). Nothing opened.")
    try:
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if not JUNK.search(n)]
    except zipfile.BadZipFile:
        raise PushError(f"{path.name} is not a zip and not a Loopy project. Nothing opened.")
    if "Info.plist" in names:
        return "zip"
    tops = _package_tops(names)
    if len(tops) == 1:
        return "fileszip"
    if tops:
        raise PushError(f"{path.name} holds {len(tops)} Loopy projects ({', '.join(tops[:5])}{' …' if len(tops) > 5 else ''}). "
                        "Unzip it and open one of them. Nothing opened.")
    raise PushError(f"{path.name} holds no Loopy project (no folder in it has both Info.plist and Project.sqlite). Nothing opened.")


def _package_tops(names):
    """The top folders of a zip that hold a project (Info.plist and Project.sqlite), whatever they are called."""
    names = set(names)
    return sorted({n.split("/", 1)[0] for n in names if "/" in n and {n.split("/", 1)[0] + "/Info.plist", n.split("/", 1)[0] + "/Project.sqlite"} <= names})


def _package_top(names):
    """The one top folder of a zip that holds a project, else None."""
    tops = _package_tops(names)
    return tops[0] if len(tops) == 1 else None


def package_name(path):
    """The project's own name: 'X' for X.lpproj, X.lpproj/ or a Files zip whose top folder is X.lpproj/. A top folder with any
    other name (TE-145) says nothing about the project: the file's name is used."""
    path = Path(path)
    if source_kind(path) == "fileszip":
        with zipfile.ZipFile(path) as z:
            top = _package_top([n for n in z.namelist() if not JUNK.search(n)])
        if top.lower().endswith(".lpproj"):
            return Path(top).stem
        return Path(path.stem).stem if path.stem.lower().endswith(".lpproj") else path.stem     # "X.lpproj.zip" -> X
    return path.stem


def package_entries(path):
    """[(name inside the .lpproj, date_time, bytes)] of a package folder or a Files zip, in source order;
    folders, __MACOSX/, ._* and .DS_Store are left out."""
    path = Path(path)
    out = []
    if path.is_dir():
        for f in sorted(path.rglob("*")):
            rel = f.relative_to(path).as_posix()
            if f.is_file() and not JUNK.search(rel):
                t = datetime.fromtimestamp(f.stat().st_mtime).timetuple()[:6]
                out.append((rel, max(t, (1980, 1, 1, 0, 0, 0)), f.read_bytes()))
        return out
    with zipfile.ZipFile(path) as z:
        top = _package_top([n for n in z.namelist() if not JUNK.search(n)]) + "/"
        for i in z.infolist():
            n = i.filename
            if n.endswith("/") or JUNK.search(n) or not n.startswith(top):
                continue
            out.append((n[len(top):], i.date_time, z.read(i)))
    return out


def _import_folder():
    folder = Path(tempfile.gettempdir()) / "te_import"
    folder.mkdir(exist_ok=True)
    return folder


def import_zip(path, token=None):
    """Path of a normal .lpproj zip with the content of a package folder / Files zip (cached per content
    hash in the temp folder; built the same way 07_create builds files Loopy opens)."""
    token = token or file_token(path)
    out = _import_folder() / f"{package_name(path)}.{token['sha256'][:16]}.lpproj"
    if out.is_file():
        return out
    tmp = out.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for name, dt, data in package_entries(path):
            zi = zipfile.ZipInfo(name, date_time=dt)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, data)
    with zipfile.ZipFile(tmp) as z:
        if z.testzip() is not None or "Info.plist" not in z.namelist():
            raise PushError(f"Could not build a readable copy of {Path(path).name}. Nothing opened.")
    os.replace(tmp, out)
    return out


def read_project(path):
    path = Path(path)
    p = Project()
    p.path = path
    p.kind = source_kind(path)
    p.token = file_token(path)
    p.zip = path if p.kind == "zip" else import_zip(path, p.token)   # what every reader opens
    p.name = package_name(path)
    p.check = None                                                   # build 725: no check (v0.20.007 TE-143)
    with zipfile.ZipFile(p.zip) as z:
        p.info = plistlib.loads(z.read("Info.plist"))
    if str(p.info.get("Build")) != SUPPORTED_BUILD:
        p.check = structure_check.run(p.zip, p.token["sha256"])
        if not p.check["ok"]:                                        # view-only: the readers get what could be read; no save accepts this project
            p.zip = structure_check.view_copy(p.zip, _import_folder() / f"{p.name}.{p.token['sha256'][:16]}.view.lpproj")
    p.saves = "all" if p.check is None else "none" if not p.check["ok"] else "all" if OVERWRITE_NEWER_BUILDS else "new"
    with zipfile.ZipFile(p.zip) as z:
        p.names = z.namelist()
        sqlite_bytes = z.read("Project.sqlite")
        p.profile_bytes = z.read(PROFILE)
        p.hw = {}
        for n in p.names:
            m = re.match(r"Control Profiles/([^/]+)\.lpcontrolprofile/(.+)\.controllerprofile$", n)
            if m:
                p.hw[(m.group(1), m.group(2))] = z.read(n)
    p.build = str(p.info.get("Build"))
    p.date = p.info.get("Date")
    p.date_s = "" if not p.date else p.date.isoformat() if hasattr(p.date, "isoformat") else str(p.date)
    p.token["info_date"] = p.date_s
    p.objs, p.meta, p.raw = load_objects(sqlite_bytes)
    p.profile = plistlib.loads(p.profile_bytes)
    return p


def may_save(p, new_file):
    """The build check of every save. Build 725: always. Another build that passed the structure check: only into a new file
    (OVERWRITE_NEWER_BUILDS: any save).
    Another build that did not pass: never. Raises PushError, or returns the line for the result."""
    if p.saves == "all" and p.check is None:
        return f"Build check: Loopy Pro build {p.build} - supported"
    if p.saves == "none":
        raise PushError(f"Build check failed: this project comes from Loopy Pro build {p.build} and is built differently ("
                        + "; ".join(p.check["failures"][:3]) + (" …" if len(p.check["failures"]) > 3 else "") + "). It is view-only. Nothing written.")
    if not new_file and p.saves != "all":
        raise PushError(f"Build check failed: this project comes from Loopy Pro build {p.build}; it can only be saved into a new file "
                        "(Save new version or Save as new project). Nothing written.")
    u = p.check["unknown"]
    return (f"Build check: Loopy Pro build {p.build} - structure as expected"
            + (f"; unknown to the editor and kept as it is: {', '.join(u[:12])}{' …' if len(u) > 12 else ''}" if u else ""))


def load_objects(sqlite_bytes):
    """id -> (type, dict) ; meta dict ; id -> raw contents bytes."""
    fd, tmp = tempfile.mkstemp(suffix=".sqlite")
    with os.fdopen(fd, "wb") as f:
        f.write(sqlite_bytes)
    try:
        con = sqlite3.connect("file:" + tmp + "?mode=ro", uri=True)
        objs, raw = {}, {}
        for oid, typ, contents in con.execute("select id, type, contents from objects"):
            b = contents if isinstance(contents, bytes) else str(contents).encode("utf-8")
            raw[oid] = b
            try:
                d = json.loads(b)
            except ValueError:
                d = {}
            objs[oid] = (typ, d if isinstance(d, dict) else {})
        meta = dict(con.execute("select name, value from meta"))
        con.close()
        return objs, meta, raw
    finally:
        os.remove(tmp)


def ref(v):
    return v["_value"] if isinstance(v, dict) and isinstance(v.get("_value"), int) else None


def refs(v):
    if isinstance(v, dict) and isinstance(v.get("_value"), list):
        v = v["_value"]
    return [r for r in (ref(x) for x in (v or [])) if r is not None]


def hexcol(c):
    v = c.get("_value") if isinstance(c, dict) else None
    if not v:
        return None
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(x * 255))) for x in v[:3])


# ------------------------------------------------------------------ layout data for the page
def cells_of(typ, d):
    """The names of a grid's or dial's cells, in order ("" = no name)."""
    t = d.get("titles") if isinstance(d.get("titles"), dict) else {}
    return [str(n + 1) if typ == "ClipSlicerWidget" else str(t.get(str(n)) or "") for n in range(int(d.get("count") or 0))]


def _fmt_params(p, cells=()):
    """`cells` = the cell names of the action's target: "Press#1" is its second cell."""
    def word(k, v):
        m = re.fullmatch(r"Press#(\d+)", v) if k == "Widget Action" and isinstance(v, str) else None
        if not m:
            return f"{k}={v}"
        n = int(m.group(1))
        return f"cell {n + 1}" + (f" “{cells[n]}”" if n < len(cells) and cells[n] else "")
    return ",".join(word(k, v) for k, v in (p or {}).items())


def build_layout(p):
    """Same format as the mockup's window.LP_DATA (pages -> items)."""
    O = p.objs
    project = next((d for t, d in O.values() if t == "Project"), {})
    group_of = {}
    for i, (t, d) in O.items():
        if t == "Group":
            for tr in refs(d.get("tracks")):
                group_of[tr] = i

    NAMER = lp_names.Namer(O)

    def subj_name(s):
        out = []
        for tok in [x for x in str(s or "").split(",") if x]:
            m = re.fullmatch(r"#(\d+)", tok.strip())
            if m:
                i = int(m.group(1))
                if i in O:
                    t, d = O[i]
                    out.append(f"{t.replace('Widget','')} {d.get('title') or d.get('name') or ''} #{i}".replace("  ", " "))
                else:
                    out.append(f"⚠deleted#{i}")
            else:
                out.append(tok)
        return ", ".join(out)

    # on-screen gestures per object id: gesture -> [action text]
    G = {}
    profile_of_scene = {}
    for b in p.profile.get("Bindings", []):
        trig = b.get("Trigger", "")
        a, _, g = trig.partition(":")
        if a == "Select Scene" and g.isdigit():
            for act in b.get("Actions", []):
                if act.get("Identifier") == "Switch Control Profile":
                    profile_of_scene[int(g)] = act.get("Subject", "")
        if not a.isdigit():
            continue
        lst = G.setdefault(int(a), {}).setdefault(g, [])
        for act in b.get("Actions", []):
            txt = f"{act.get('Identifier','')} [{subj_name(act.get('Subject'))}]"
            if act.get("Parameters"):
                txt += " " + _fmt_params(act["Parameters"], next((cells_of(*O[i]) for i in lp_targets.ids(act.get("Subject")) if i in O), ()))
            lst.append(txt.replace(" []", ""))

    # hardware bindings that target an object id (short text, for tooltips and counts)
    HW = {}
    for (prof, dev), data in p.hw.items():
        try:
            pl = plistlib.loads(data)
        except Exception:
            continue
        devname = pl.get("Device Name") or dev.split(".")[-1]
        for b in pl.get("Bindings", []):
            for act in b.get("Actions", []):
                for oid in lp_targets.ids(act.get("Subject")):
                    HW.setdefault(oid, []).append(f"{devname} {b.get('Trigger','')} → {act.get('Identifier','')}   [profile {prof}]")

    scenes = refs(project.get("scenes")) or [i for i, (t, _) in O.items() if t == "Scene"]

    pages = []
    for pi, sid in enumerate(scenes):
        sd = O[sid][1]
        items = []
        for tid in refs(sd.get("tracks")):
            if tid not in O:
                continue
            t, d = O[tid]
            g = group_of.get(tid)
            gd = O[g][1] if g else {}
            ges = G.get(tid, {})
            gl = [f"{k}: {'; '.join(v)}" for k, v in ges.items()]
            flags, notes = [], []
            if any("⚠deleted" in x for x in gl):
                flags.append("ghost")
                notes.append("Some gesture targets point at deleted tracks (ghost).")
            layers = refs(d.get("layers"))
            items.append({"kind": "track", "id": tid, "label": d.get("title") or "",
                          "group": gd.get("name", "—"), "color": hexcol(gd.get("color")) or "#888888",
                          "frame": ref_rect(d), "filled": bool(layers), "midiclip": d.get("type") == 1, "loop": d.get("loop", True) is not False,
                          "content": "empty" if not layers else "%d layer(s), %g beats" % (len(layers), d.get("duration", 0)),
                          "gestures": gl, "swipes": {k: v for k, v in ges.items() if k.startswith("Swipe") or k == "Two-Finger Tap"},
                          "midi": HW.get(tid, []), "flags": flags, "notes": notes})
        for wid in refs(sd.get("widgets")):
            if wid not in O or O[wid][0] not in WIDGET_TYPES:
                continue
            t, d = O[wid]
            kind = WIDGET_TYPES[t]
            label = d.get("title") or ""
            ges = G.get(wid, {})
            gl = [f"{k}: {'; '.join(v)}" for k, v in ges.items()]
            flags, notes = [], []
            if "⚠deleted" in json.dumps(gl, ensure_ascii=False):
                flags.append("ghost")
                notes.append("Has actions that point at deleted objects (ghost).")
            if kind not in ("text", "tutorial") and not ges:
                flags.append("noaction")
                notes.append("No on-screen action: touching it does nothing.")
            item = {"kind": kind, "id": wid, "label": label or "(no label)", "options": [],
                    "frame": ref_rect(d), "color": hexcol(d.get("color")), "gestures": gl,
                    "midi": HW.get(wid, []), "flags": sorted(set(flags)), "notes": notes}
            if kind == "tutorial":
                # real row #148: {"text": "...", "frame": ..., "title": "Note", "color": ...}
                item["text"] = d.get("text", "")
            if kind == "buttongrid":
                tt = d.get("titles") or {}
                cnt = d.get("count") or len(tt)
                item["options"] = [tt.get(str(k), str(k + 1)) for k in range(cnt)]
            if kind == "slider":
                item["style"] = "fader" if d.get("type") == 1 else "dial"
                item["value"] = d.get("value", 0)
            if kind == "button":
                item["on"] = bool((d.get("state") or 0) & 1)
                item["toggle"] = "Toggle" in ges
                item["feedback"] = d.get("feedbackMode") == 1
                acts = " ".join(x for al in ges.values() for x in al)
                if re.search(r"(Mute|Solo) \[", acts) and "Next Tapped" not in acts and not item["toggle"] and not item["feedback"]:
                    item["flags"] = sorted(set(item["flags"] + ["nostate"]))
                    item["notes"].append("Mute/solo on a fixed target, but the button can't show on/off.")
            if kind == "steppeddial":
                tt = d.get("titles") or {}
                cnt = d.get("count") or (max(int(k) for k in tt) + 1 if tt else 8)
                item["titles"] = [tt.get(str(k), str(k + 1)) for k in range(cnt)]
                item["options"] = [tt[str(k)] for k in range(cnt) if str(k) in tt]
                item["count"] = cnt
                item["index"] = d.get("selectedIndex", 0)
                # the real settings of this dial in the file (a key that is not in the file is left out, so the page shows no value for it)
                item["dial"] = {k: d[k] for k in DIAL_FLAGS if k in d}
            items.append(item)
        # v0.19 TE-94: the numbers stay in the texts above while the flags are worked out (reach / ghost / hand notes read them);
        # what the page SHOWS gets names instead
        for _it in items:
            for _k in ("gestures", "swipes", "notes"):
                if _k in _it:
                    _it[_k] = NAMER.scrub_all(json.loads(re.sub(r"⚠deleted#\d+", "⚠ deleted object", json.dumps(_it[_k]))))
        title = sd.get("title") or f"Page {pi + 1}"
        pages.append({"n": pi + 1, "name": title, "icon": title[:2].strip() or str(pi + 1),
                      "sid": sid,   # 2026-11-21: the Scene row id, so the page UI can stage an edits[sid] = {label: name} page rename
                      "profile": profile_of_scene.get(sid) or "— (no profile switch: previous profile stays active)",
                      "rows": sd.get("rows"), "cols": sd.get("columns"), "items": items})
    # 08.3/visibility: make_mixer_js.py (read-only) exposes `hidden` on input / MIDI strips but not on
    # Effects. Carry the real file values here so the generated page can seed MO[id].hidden for every
    # row type before the right-click "Show / Hide button in layout" toggle is offered. No row is changed.
    mixer_hidden = {str(oid): bool(d.get("hidden")) for oid, (t, d) in O.items()
                    if t in ("Effect", "PluginAudioSource", "HardwareAudioSource", "KeyboardMIDISource",
                             "CoreMIDISource", "PluginMIDISource", "GroupMIDISource", "AudioBusAudioSource")}
    return {"source": f"{p.path.name} (read live from the .lpproj)", "pages": pages,
            "mixerHidden": mixer_hidden}


def build_hw(p):
    """Hardware (APC / nano / …) controller bindings, for the editor page (window.LP_HW). One record per
    binding of every `Control Profiles/*` file: its profile, device, binding index, raw trigger, and one
    entry per action (Identifier, Subject, Parameters, Timing). Read-only; 06.4 makes one binding's Subject
    writable through the Push. The Internal profile is not part of p.hw (that is the on-screen one)."""
    out = []
    for (prof, dev), data in sorted(p.hw.items()):
        try:
            pl = plistlib.loads(data)
        except Exception:
            continue
        device = pl.get("Device Name") or dev.split(".")[-1]
        for i, b in enumerate(pl.get("Bindings", [])):
            acts = [{"j": j, "id": a.get("Identifier", ""), "subj": a.get("Subject"),
                     "params": a.get("Parameters") or {}, "t": a.get("Timing", "")}
                    for j, a in enumerate(b.get("Actions", []))]
            out.append({"prof": prof, "dev": dev, "device": device, "i": i,
                        "trig": b.get("Trigger", ""), "acts": acts})
    return out


def ref_rect(d):
    f = d.get("frame")
    v = f.get("_value") if isinstance(f, dict) else None
    return list(v) if v and len(v) == 4 else [0, 0, 1, 1]


# ------------------------------------------------------------------ writing: byte-exact JSON text edits
def num(x):
    s = ("%.6f" % float(x)).rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def col_num(x):
    s = ("%.9f" % float(x)).rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def json_str(s):
    """Loopy's JSON style: UTF-8 characters as they are, '/' escaped as '\\/'."""
    return json.dumps(s, ensure_ascii=False).replace("/", "\\/")


RE_FRAME = re.compile(rb'"frame":\{"_type":"Rect","_value":\[[^\]]*\]\}')
RE_COLOR = re.compile(rb'"color":\{"_type":"Color","_value":\[[^\]]*\]\}')
RE_TITLE = re.compile(rb'"title":"(?:[^"\\]|\\.)*"')


def edit_object(raw, edit, typ):
    """Apply {frame, label, color} to one object's JSON bytes; every other byte stays."""
    out, held = structure_check.hold_unknown(raw, typ)
    if "frame" in edit:
        f = edit["frame"]
        if len(f) != 4 or not all(isinstance(x, (int, float)) for x in f) or f[2] <= 0 or f[3] <= 0:
            raise PushError(f"bad frame {f!r}")
        new = ('"frame":{"_type":"Rect","_value":[%s]}' % ",".join(num(x) for x in f)).encode()
        if len(RE_FRAME.findall(out)) != 1:
            raise PushError("frame not found exactly once")
        out = RE_FRAME.sub(lambda m: new, out, count=1)
    if "label" in edit:
        new = ('"title":' + json_str(str(edit["label"]))).encode("utf-8")
        n = len(RE_TITLE.findall(out))
        if n == 1:
            out = RE_TITLE.sub(lambda m: new, out, count=1)
        elif n == 0 and edit["label"]:
            if not out.rstrip().endswith(b"}"):
                raise PushError("cannot add a title")
            i = out.rstrip().rfind(b"}")
            out = out[:i] + b"," + new + out[i:]
        elif n > 1:
            raise PushError("title found more than once")
    if "color" in edit:
        c = edit["color"]
        m = re.fullmatch(r"#([0-9a-fA-F]{6})", c or "")
        if not m:
            raise PushError(f"bad colour {c!r}")
        if typ == "Track":
            raise PushError("clips have no own colour (they take their colour group's)")
        h = m.group(1)
        old = RE_COLOR.findall(out)
        if len(old) != 1:
            raise PushError("colour not found exactly once")
        alpha = "1"
        mm = re.search(rb"\[[^\]]*,([^,\]]+)\]\}$", old[0])
        if mm:
            alpha = mm.group(1).decode()
        rgb = [col_num(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
        new = ('"color":{"_type":"Color","_value":[%s,%s]}' % (",".join(rgb), alpha)).encode()
        out = RE_COLOR.sub(lambda m: new, out, count=1)
    if "options" in edit:
        # 2026-11-23 (Pass10): step / cell names of a stepped dial or button grid -> "titles" + "count".
        if typ not in ("SteppedDialWidget", "ButtonGridWidget"):
            raise PushError(f"{typ} has no options")
        opts = edit["options"]
        if not isinstance(opts, list) or not opts or not all(isinstance(x, str) for x in opts):
            raise PushError(f"bad options {opts!r}")
        new_t = ('"titles":{' + ",".join('"%d":%s' % (i, json_str(s)) for i, s in enumerate(opts)) + "}").encode("utf-8")
        new_c = ('"count":%d' % len(opts)).encode()
        for rx, new in ((RE_TITLES, new_t), (RE_COUNT, new_c)):
            n = len(rx.findall(out))
            if n == 1:
                out = rx.sub(lambda m: new, out, count=1)
            elif n == 0:
                i = out.rstrip().rfind(b"}")
                out = out[:i] + b"," + new + out[i:]
            else:
                raise PushError("titles/count found more than once")
        m = RE_SELIDX.search(out)
        if m and int(m.group(1)) >= len(opts):
            out = RE_SELIDX.sub(b'"selectedIndex":0', out, count=1)
    if "feedback" in edit:
        # 2026-12-15: the "feedback" switch of a button: Loopy writes feedbackMode 1 (seen on buttons and button grids in files Loopy saved;
        # the key is absent when the switch is off). On = 1, off = key removed.
        if typ not in ("ButtonWidget", "ButtonGridWidget"):
            raise PushError(f"{typ} has no feedback switch")
        rx = re.compile(rb'"feedbackMode":-?\d+')
        n = len(rx.findall(out))
        if not edit["feedback"]:      # off = the key is absent (every button Loopy saved with feedback off has none)
            if n == 1:
                out, k = re.subn(rb',"feedbackMode":-?\d+', b"", out, count=1)
                if not k:
                    out = re.sub(rb'"feedbackMode":-?\d+,', b"", out, count=1)
            elif n > 1:
                raise PushError("feedbackMode found more than once")
        elif n == 1:
            out = rx.sub(b'"feedbackMode":1', out, count=1)
        elif n == 0:
            i = out.rstrip().rfind(b"}")
            out = out[:i] + b',"feedbackMode":1' + out[i:]
        else:
            raise PushError("feedbackMode found more than once")
    if "flags" in edit:
        # stepped-dial behaviour flags copied from a dial Samuel set up by hand (whitelist only)
        for k, v in edit["flags"].items():
            if k not in DIAL_FLAGS or typ != "SteppedDialWidget":
                raise PushError(f"flag {k!r} not allowed on {typ}")
            val = ("true" if v else "false") if isinstance(v, bool) else str(int(v))
            rx = re.compile(('"%s":(?:true|false|-?\\d+)' % k).encode())
            new = ('"%s":%s' % (k, val)).encode()
            n = len(rx.findall(out))
            if n == 1:
                out = rx.sub(lambda m: new, out, count=1)
            elif n == 0:
                i = out.rstrip().rfind(b"}")
                out = out[:i] + b"," + new + out[i:]
            else:
                raise PushError(f"{k} found more than once")
    out = structure_check.give_back(out, held)
    json.loads(out)  # still valid JSON
    return out


# ---- v0.19 Find & replace, build B + v0.20.008: swap any widget kind for any other (same id, same place)
# The new row is the row a NEW widget of the target kind gets (lp_push05.new_widget_json: key sets Loopy itself wrote), with the frame,
# the colour and the name of the old row put back byte for byte. A kind without a name key (rotary encoder, clip slicer) loses the name.
# fader <-> dial only changes the `type` number, so the value stays. Everything else the old kind stored is not kept.
RETYPE_STYLE = {"fader": 1, "dial": 0}
KIND_WORDS = {"ButtonWidget": "button", "SliderWidget": "slider / dial", "SteppedDialWidget": "stepped dial", "ButtonGridWidget": "button grid",
              "XYPadWidget": "XY pad", "ClipSlicerWidget": "clip slicer", "TextWidget": "text", "TutorialWidget": "info widget",
              "RotaryEncoderWidget": "rotary encoder"}
RE_TYPENUM = re.compile(rb'"type":(-?\d+)')


def row_parts(raw, what="widget"):
    """(frame, colour or None, name or None) of one row, as the exact bytes `"key":value`."""
    fr, co, ti = RE_FRAME.findall(raw), RE_COLOR.findall(raw), RE_TITLE.findall(raw)
    if len(fr) != 1 or len(co) > 1 or len(ti) > 1:
        raise PushError(f"the {what} row is not in the expected shape (frame / colour / title not found exactly once)")
    return fr[0], co[0] if co else None, ti[0] if ti else None


def put_parts(blank, frame, color=None, title=None):
    """A blank new row with the given `"key":value` bytes in place of its own (a key the blank row lacks is left out)."""
    out = blank
    for rx, val in ((RE_FRAME, frame), (RE_COLOR, color), (RE_TITLE, title)):
        if val is not None:
            out = rx.sub(lambda m: val, out, count=1)
    json.loads(out)
    return out


def retype_slider(raw, style):
    """fader <-> dial: only the `type` number changes."""
    if style not in RETYPE_STYLE:
        raise PushError(f"swap to slider: the style must be fader or dial, not {style!r}")
    if len(RE_TYPENUM.findall(raw)) != 1:
        raise PushError("the slider has no single type key")
    return RE_TYPENUM.sub(('"type":%d' % RETYPE_STYLE[style]).encode(), raw, count=1)


def empty_clip_row(frame, title, midi, loop, sends=b"[]"):
    """A brand-new empty clip, in the form the editor's "add clip" writes (`frame` / `title` = exact `"key":value` bytes)."""
    out = (b'{"speed":1,"volume":1,"rate":1,"pitch":0,"renderedPitch":0,"renderedSpeed":1,"gain":1,"loop":' + (b"true" if loop else b"false")
           + b',"type":' + (b"1" if midi else b"0") + b"," + title + b',"layers":[],"sends":' + sends + b"," + frame + b"}")
    json.loads(out)
    return out


# ---- v0.19 Find & replace, build D: a clip swapped between loop and one-shot (audio stays audio, MIDI stays MIDI).
# The four clip variants are Track rows that differ only in `type` (0 audio / 1 MIDI) and `loop` (true / false); see docs/file-format/plugin-library.md 1.2.
# So the swap flips the one `loop` key and nothing else: id, frame, title, colour group, layers and actions stay.
RE_LOOPKEY = re.compile(rb'"loop":(true|false)')


def retype_clip(raw, typ, loop):
    """One clip row -> (type name, new row bytes) with loop set to `loop` (True = loop, False = one-shot). Refuses anything but a Track."""
    if typ != "Track":
        raise PushError(f"{typ} is not a clip (only clips swap between loop and one-shot)")
    if not isinstance(loop, bool):
        raise PushError("a clip swap must say loop or one-shot")
    found = RE_LOOPKEY.findall(raw)
    if len(found) > 1:
        raise PushError("the clip row has more than one loop key")
    new = b'"loop":true' if loop else b'"loop":false'
    if found:
        out = RE_LOOPKEY.sub(lambda m: new, raw, count=1)
    elif loop:
        out = raw                      # no key = Loopy's default, which is loop
    else:
        i = raw.rstrip().rfind(b"}")
        out = raw[:i] + b"," + new + raw[i:]
    json.loads(out)
    return "Track", out


RE_TITLES = re.compile(rb'"titles":\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*\}')
RE_COUNT = re.compile(rb'"count":\d+')
RE_SELIDX = re.compile(rb'"selectedIndex":(\d+)')
DIAL_FLAGS = ("performActionsOnChange", "applyOnRelease", "titleSize")


def check_edits(p, edits):
    """Edits {id_str: {frame?,label?,color?}} -> {id:int: edit}; refuses anything unknown."""
    clean = {}
    if not edits:
        raise PushError("No layout changes to write.")
    for k, e in edits.items():
        try:
            oid = int(k)
        except ValueError:
            raise PushError(f"bad object id {k!r}")
        if oid not in p.objs or p.objs[oid][0] not in EDITABLE_TYPES:
            raise PushError(f"object #{k} is not an editable widget/clip in this file")
        if not isinstance(e, dict):
            raise PushError(f"the edit of #{k} is not in the expected shape")
        e = {a: b for a, b in e.items() if a in ("frame", "label", "color", "options", "flags", "feedback")}
        if e.get("label") == "(no label)":   # the page's stand-in for an empty title
            e["label"] = ""
        # 2026-12-15: a value of the wrong kind is refused HERE (this one edit is skipped and listed), not found by the final check
        # of the finished file, which would stop the whole save
        if "label" in e and not isinstance(e["label"], str):
            raise PushError("a name must be text")
        if "color" in e and not isinstance(e["color"], str):
            raise PushError(f"bad colour {e['color']!r}")
        if "flags" in e and not isinstance(e["flags"], dict):
            raise PushError("dial settings must be a list of named settings")
        if "feedback" in e and not isinstance(e["feedback"], bool):
            raise PushError("feedback must be on or off")
        if e:
            clean[oid] = e
    if not clean:
        raise PushError("the edit holds no change the editor can write (position, size, label, colour, option names)")
    return clean


def push(path, token, edits, log=print):
    """The shared Push. Returns a report dict; raises PushError (nothing written) on a failed check."""
    path = Path(path)
    steps = []

    # 1. build check
    p = read_project(path)
    steps.append(may_save(p, new_file=False))

    # 2. stale check
    cur = dict(p.token)
    if (cur["info_date"], cur["size"], cur["sha256"]) != (token["info_date"], token["size"], token["sha256"]):
        raise PushError("Stale check failed: the .lpproj changed since this editor loaded it (saved date, size or content differ). "
                        "Reload the editor first so no iPad/other edits get lost. Nothing written.")
    steps.append(f"Stale check: file unchanged since the editor loaded it (saved {p.date_s})")

    edits = check_edits(p, edits)
    changed = {}                      # id -> new JSON bytes (computed first: a refused edit must not leave a backup behind)
    for oid, e in edits.items():
        new_raw = edit_object(p.raw[oid], e, p.objs[oid][0])
        if new_raw != p.raw[oid]:
            changed[oid] = new_raw
    if not changed:
        raise PushError("The edits equal what is already in the file; nothing to write.")

    # 3. backup
    bdir = path.parent / "_backups"
    bdir.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    backup, k = bdir / f"{path.stem}.{stamp}{path.suffix}", 1
    while backup.exists():          # two pushes in one second must not overwrite a backup
        k += 1
        backup = bdir / f"{path.stem}.{stamp}-{k}{path.suffix}"
    shutil.copy2(path, backup)
    if backup.stat().st_size != path.stat().st_size:
        raise PushError("Backup size differs; stopped before writing.")
    steps.append(f"Backup: {backup}")

    # 4. write into a temp file next to the project (the project itself is replaced only after validation)
    work = Path(tempfile.mkdtemp(prefix="te_push_"))
    tmp_out = path.parent / f".te_push_{stamp}.lpproj"
    try:
        with zipfile.ZipFile(path) as z:
            sqlite_bytes = z.read("Project.sqlite")
        tdb = work / "Project.sqlite"
        tdb.write_bytes(sqlite_bytes)
        con = sqlite3.connect(tdb)
        for oid, new_raw in changed.items():
            was_bytes = isinstance(con.execute("select contents from objects where id=?", (oid,)).fetchone()[0], bytes)
            con.execute("update objects set contents=? where id=?", (new_raw if was_bytes else new_raw.decode("utf-8"), oid))
        con.commit()
        con.close()
        steps.append(f"Write: {len(changed)} object(s) changed in Project.sqlite")
        if tmp_out.exists():
            tmp_out.unlink()
        lpproj_zip.repack(path, tmp_out, {"Project.sqlite": tdb.read_bytes()})

        # 5. validate
        problems = validate(path, tmp_out, p, changed, edits)
        if problems:
            raise PushError("Validation failed, nothing replaced: " + "; ".join(problems))
        steps.append("Validate: zip intact, only Project.sqlite rewritten, SQLite integrity ok, only the edited objects differ, edited values read back correctly")

        # 6. replace the project file
        os.replace(tmp_out, path)
        steps.append(f"Replaced {path.name}")
    finally:
        if tmp_out.exists():
            try:
                tmp_out.unlink()
            except OSError:
                pass
        shutil.rmtree(work, ignore_errors=True)

    return {"ok": True, "steps": steps, "backup": str(backup), "changed_ids": sorted(changed),
            "lines": [describe(p, oid, edits[oid]) for oid in sorted(changed)]}


def describe(p, oid, e):
    typ, d = p.objs[oid]
    parts = []
    if "frame" in e:
        parts.append(f"frame {ref_rect(d)} → {e['frame']}")
    if "label" in e:
        parts.append(f"title {d.get('title')!r} → {e['label']!r}")
    if "color" in e:
        parts.append(f"colour {hexcol(d.get('color'))} → {e['color']}")
    if "options" in e:
        parts.append(f"options {d.get('count')} → {len(e['options'])}")
    if "flags" in e:
        parts.append(f"flags {e['flags']}")
    return f"#{oid} {typ} \"{d.get('title') or ''}\": " + "; ".join(parts)


def validate(src, new, p, changed, edits):
    """Returns a list of problems (empty = ok)."""
    problems = []
    try:
        with zipfile.ZipFile(src) as a, zipfile.ZipFile(new) as b:
            if b.testzip() is not None:
                problems.append("zip has a corrupt entry")
            if [i.filename for i in a.infolist()] != [i.filename for i in b.infolist()]:
                problems.append("entry list/order differs")
            for x, y in zip(a.infolist(), b.infolist()):
                if x.filename != "Project.sqlite" and x.CRC != y.CRC:
                    problems.append(f"entry changed: {x.filename}")
            if plistlib.loads(b.read("Info.plist")).get("Build") != p.info.get("Build"):
                problems.append("Info.plist build changed")
            nb = b.read("Project.sqlite")
        fd, tmp = tempfile.mkstemp(suffix=".sqlite")
        with os.fdopen(fd, "wb") as f:
            f.write(nb)
        try:
            con = sqlite3.connect("file:" + tmp + "?mode=ro", uri=True)
            if con.execute("pragma integrity_check").fetchone()[0] != "ok":
                problems.append("SQLite integrity check failed")
            con.close()
        finally:
            os.remove(tmp)
        objs, meta, raw = load_objects(nb)
        if set(objs) != set(p.objs):
            problems.append("object id list changed")
        if meta != p.meta:
            problems.append("meta table changed")
        for oid, r in raw.items():
            if oid in changed:
                if r != changed[oid]:
                    problems.append(f"#{oid} differs from intended bytes")
            elif r != p.raw.get(oid):
                problems.append(f"#{oid} changed but was not edited")
        for oid, e in edits.items():
            if oid not in changed:
                continue
            t, d = objs[oid]
            if "frame" in e and any(abs(x - y) > 1e-5 for x, y in zip(ref_rect(d), e["frame"])):
                problems.append(f"#{oid} frame read back wrong")
            if "label" in e and (d.get("title") or "") != e["label"]:
                problems.append(f"#{oid} title read back wrong")
            if "color" in e and hexcol(d.get("color")) != e["color"].lower():
                problems.append(f"#{oid} colour read back wrong")
    except Exception as ex:  # any surprise = fail closed
        problems.append(f"validation error: {ex}")
    return problems
