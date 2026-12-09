"""R9: read and edit Loopy's GLOBAL controller profiles (app-level, outside the .lpproj).

A global profile is a PACKAGE: a folder `<name>.lpcontrolprofile/` holding one `<device>.controllerprofile`
(XML plist: Bindings, Device, Device Name, Type). iOS / iCloud show the folder as one file of type LPCONTROLPROFILE;
Windows and Google Drive show it as a folder. Downloading it from iCloud zips it (`<name>.lpcontrolprofile.zip`, one
folder entry + the device file). load() reads both forms.
Unlike a project profile, a global one cannot name widgets by object id (it lives outside any project), so its
actions aim at widgets by POSITION:  Subject = "LP<Type>Widget:<page>:<n>"  =  the n-th widget of that type in the
page's widget list, page = index in Project.scenes (both 0-based). Read from a user's two exported global profiles
(2026-12-04); the page-one buttons / grids it points at matched the user's description of them. Widget action "Press#n" = grid cell n.

R11 (iPad-verified 2026-12-06): write_copy() writes the FOLDER `<target>.lpcontrolprofile/` under a new profile name.
The folder was copied from Google Drive (Files app) into Loopy Pro's controller-profiles folder: it showed like the
others, Loopy listed it as a new profile and the edited mapping worked. Loopy takes the profile NAME FROM THE FOLDER.
No zip is written (a zip copied into that folder is not recognised).
Index rule re-checked R11 on both originals: APC A#1+Shift (90227f#0001) -> LPButtonWidget:0:0 = the first button,
C2+Shift (90247f#0001) -> :0:2 = the third button (the user's ground truth); nanoKONTROL faders LPSliderWidget:1:56..63 =
the eight group faders on page 2 in order. So: 0-based, counted per widget type, page = index in Project.scenes.

This module never overwrites anything: write_copy() refuses a target that already exists.
Only these edits are made (everything else in the plist is kept byte for byte through plistlib round-trip):
    retarget a widget action (new position, new widget action) · remove a binding · add a binding (trigger forms as in hw_set)
Other actions (Scene Activate, Clock Pause, Undo, Group Mute ...) are shown read-only and kept as they are.
"""
import copy
import plistlib
import re
import zipfile
from pathlib import Path

from lp_core import PushError, WIDGET_TYPES, refs
import hw_set

RE_POS = re.compile(r"^LP(Button|ButtonGrid|Slider|XYPad|ClipSlicer)Widget:(\d+):(\d+)$")
KIND = {"Button": "ButtonWidget", "ButtonGrid": "ButtonGridWidget", "Slider": "SliderWidget",
        "XYPad": "XYPadWidget", "ClipSlicer": "ClipSlicerWidget"}
RE_TRIG_OK = hw_set.RE_NEW_TRIGGER


def pos_subject(typ, page, n):
    short = typ[:-len("Widget")]
    if typ not in KIND.values():
        raise PushError(f"global profile: {typ} cannot be a target by position")
    return f"LP{short}Widget:{int(page)}:{int(n)}"


def _check_wa(typ, wa):
    allowed = hw_set.WIDGET_ACTIONS.get(typ)
    ok = bool(re.match(r"^Press#\d+$", str(wa))) if allowed == "cell" else bool(allowed) and wa in allowed
    if not ok:
        raise PushError(f"global profile: widget action {wa!r} is not one a controller sends to a {typ}")


def _device_entry(zf):
    es = [n for n in zf.namelist() if n.endswith(".controllerprofile")]
    if len(es) != 1:
        raise PushError(f"global profile: expected exactly one .controllerprofile in the zip, found {len(es)}")
    return es[0]


def load(path):
    """-> {"path", "name", "entry", "plist", "device"}. path = an exported .lpcontrolprofile.zip or the package folder."""
    path = Path(path)
    if path.is_dir():
        devs = [x for x in path.iterdir() if x.is_file() and x.name.endswith(".controllerprofile")]
        if len(devs) != 1:
            raise PushError(f"global profile: expected exactly one .controllerprofile in the folder, found {len(devs)}")
        entry = f"{path.name}/{devs[0].name}"
        plist = plistlib.loads(devs[0].read_bytes())
    else:
        with zipfile.ZipFile(path) as zf:
            entry = _device_entry(zf)
            plist = plistlib.loads(zf.read(entry))
    if "Bindings" not in plist:
        raise PushError("global profile: no Bindings in this file")
    name = entry.split("/")[0]
    name = name[:-len(".lpcontrolprofile")] if name.endswith(".lpcontrolprofile") else name
    return {"path": str(path), "name": name, "entry": entry, "plist": plist, "device": plist.get("Device Name", "")}


def page_map(project):
    """From an opened project (lp_core.Project): pages[i] = {"sid", "title", "by_type": {type: [widget ids in list order]}}"""
    O = project.objs
    proj = next((d for t, d in O.values() if t == "Project"), {})
    pages = []
    for sid in refs(proj.get("scenes")):
        by = {}
        for w in refs(O[sid][1].get("widgets")):
            t = O[w][0]
            if t in KIND.values():
                by.setdefault(t, []).append(w)
        pages.append({"sid": sid, "title": O[sid][1].get("title") or "", "by_type": by})
    return pages


def resolve(subject, project=None, pages=None):
    """'LPButtonWidget:0:2' -> {"pos": [type, page, n], "id": widget id | None, "title": ...}; None when not a position."""
    m = RE_POS.match(str(subject or ""))
    if not m:
        return None
    typ, page, n = KIND[m.group(1)], int(m.group(2)), int(m.group(3))
    out = {"pos": [typ, page, n], "id": None, "title": "", "page_title": ""}
    if project is not None or pages is not None:
        pages = pages if pages is not None else page_map(project)
        if page < len(pages):
            out["page_title"] = pages[page]["title"]
            ids = pages[page]["by_type"].get(typ, [])
            if n < len(ids):
                out["id"] = ids[n]
                if project is not None:
                    out["title"] = project.objs[ids[n]][1].get("title") or ""
    return out


def describe(g, project=None):
    """The mappings of a loaded global profile as plain rows for the editor page."""
    pages = page_map(project) if project is not None else None
    rows = []
    for i, b in enumerate(g["plist"]["Bindings"]):
        acts = []
        for a in b.get("Actions", []):
            r = resolve(a.get("Subject"), project, pages)
            acts.append({"id": a.get("Identifier", ""), "subj": a.get("Subject") or "",
                         "wa": (a.get("Parameters") or {}).get("Widget Action", ""),
                         "editable": bool(a.get("Identifier") == "Trigger Widget" and r), "target": r})
        rows.append({"i": i, "trig": b.get("Trigger", ""), "actions": acts})
    return rows


def apply_edits(g, edits, project=None):
    """edits = [{"trig": t, "remove": true} | {"trig": t, "actions": [{"keep": j, "pos": [type, page, n], "wa": ..}
    | {"make": "trigger", "pos": [type, page, n], "wa": ..}]}]. Returns (new plist, lines). Nothing is written."""
    plist = copy.deepcopy(g["plist"])
    binds = plist["Bindings"]
    pages = page_map(project) if project is not None else None
    lines, seen = [], set()
    for e in edits:
        if not isinstance(e, dict) or not isinstance(e.get("trig"), str):
            raise PushError("global profile: every edit needs a trigger")
        trig = e["trig"]
        if trig in seen:
            raise PushError(f"global profile: {trig} is edited twice")
        seen.add(trig)
        idx = [i for i, b in enumerate(binds) if b.get("Trigger") == trig]
        if e.get("remove"):
            if not idx:
                raise PushError(f"global profile: there is no binding {trig} to remove")
            for i in reversed(idx):
                del binds[i]
            lines.append(f"{trig}: binding removed")
            continue
        specs = e.get("actions")
        if not isinstance(specs, list) or not specs:
            raise PushError(f"global profile: {trig}: give actions or remove")
        if not idx and not RE_TRIG_OK.match(trig):
            raise PushError(f"global profile: {trig!r} is not a trigger form this editor may create")
        old = [a for i in idx for a in binds[i].get("Actions", [])]
        out = []
        for s in specs:
            if "keep" in s:
                j = s["keep"]
                if not isinstance(j, int) or not 0 <= j < len(old):
                    raise PushError(f"global profile: {trig}: there is no existing action #{j}")
                a = copy.deepcopy(old[j])
                if "pos" in s or "wa" in s:
                    if a.get("Identifier") != "Trigger Widget" or not RE_POS.match(str(a.get("Subject") or "")):
                        raise PushError(f"global profile: {trig}: action {a.get('Identifier')!r} has no widget position to change")
                    cur = RE_POS.match(a["Subject"])
                    typ = KIND[cur.group(1)]
                    if "pos" in s:
                        typ, page, n = _pos(s["pos"], pages)
                        a["Subject"] = pos_subject(typ, page, n)
                    wa = s.get("wa", (a.get("Parameters") or {}).get("Widget Action"))
                    _check_wa(typ, wa)
                    a["Parameters"] = dict(a.get("Parameters") or {}, **{"Widget Action": wa})
                out.append(a)
            elif s.get("make") == "trigger":
                typ, page, n = _pos(s.get("pos"), pages)
                _check_wa(typ, s.get("wa"))
                out.append({"Identifier": "Trigger Widget", "Parameters": {"Widget Action": s["wa"]},
                            "Subject": pos_subject(typ, page, n), "Timing": "Sequential"})
            else:
                raise PushError(f"global profile: {trig}: unknown action spec")
        if idx:
            binds[idx[0]] = dict(binds[idx[0]], Actions=out)
            for i in reversed(idx[1:]):
                del binds[i]
            lines.append(f"{trig}: binding changed ({len(out)} action(s))")
        else:
            binds.append({"Actions": out, "Trigger": trig})
            lines.append(f"{trig}: new binding ({len(out)} action(s))")
    return plist, lines


def _pos(pos, pages):
    if not (isinstance(pos, (list, tuple)) and len(pos) == 3):
        raise PushError("global profile: a position is [widget type, page, number]")
    typ, page, n = pos
    if typ not in KIND.values():
        raise PushError(f"global profile: {typ!r} is not a widget type that can be a target")
    if not (isinstance(page, int) and isinstance(n, int) and page >= 0 and n >= 0):
        raise PushError("global profile: page and number must be whole numbers from 0")
    if pages is not None:
        if page >= len(pages):
            raise PushError(f"global profile: this project has no page {page + 1}")
        if n >= len(pages[page]["by_type"].get(typ, [])):
            raise PushError(f"global profile: page {page + 1} has no {typ} number {n + 1}")
    return typ, page, n


RE_TARGET = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.()+&,-]{0,59}$")   # ASCII: it becomes a folder name on the iPad


def target_name(g, target=None):
    t = target if target is not None else g["name"] + "_edited"
    if not isinstance(t, str) or not RE_TARGET.match(t) or t != t.rstrip(" .") or t.endswith(".lpcontrolprofile"):
        raise PushError(f"global profile: name {t!r}: use 1-60 letters, digits, spaces or _ . ( ) + & , -")
    if t.lower() == g["name"].lower():
        raise PushError("global profile: the new name must differ from the original (the original is never replaced)")
    return t


def write_copy(g, edits, out_folder, project=None, target=None):
    """Write the edited profile as a NEW package folder `<target>.lpcontrolprofile/` in out_folder (the shape Loopy reads;
    copy it as it is into Loopy Pro's controller-profiles folder). The source is never changed; an existing target is
    refused. Returns (folder path, lines)."""
    import shutil
    plist, lines = apply_edits(g, edits, project)
    name = target_name(g, target)
    out_dir = Path(out_folder) / f"{name}.lpcontrolprofile"
    if out_dir.exists() or out_dir.with_name(out_dir.name + ".zip").exists():
        raise PushError(f"global profile: {out_dir.name} already exists; choose another name (nothing is overwritten)")
    data = plistlib.dumps(plist, fmt=plistlib.FMT_XML, sort_keys=True)
    if plistlib.loads(data) != plist:
        raise PushError("global profile: the written plist does not read back identically. Nothing written.")
    dev_file = g["entry"].split("/", 1)[1]
    tmp = out_dir.with_name(out_dir.name + ".part")
    if tmp.exists():
        shutil.rmtree(tmp)
    try:
        tmp.mkdir()
        (tmp / dev_file).write_bytes(data)
        if [x.name for x in tmp.iterdir()] != [dev_file] or plistlib.loads((tmp / dev_file).read_bytes()) != plist:
            raise PushError("global profile: the new folder failed its check. Nothing kept.")
        tmp.rename(out_dir)
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)
    return out_dir, lines + [f"written as profile {name!r}: folder {out_dir.name}"]
