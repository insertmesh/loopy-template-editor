"""R9: read and edit Loopy's GLOBAL controller profiles (app-level, outside the .lpproj).

A global profile is a PACKAGE: a folder `<name>.lpcontrolprofile/` holding one `<device>.controllerprofile`
(XML plist: Bindings, Device, Device Name, Type). iOS / iCloud show the folder as one file of type LPCONTROLPROFILE;
Windows and Google Drive show it as a folder. Downloading it from iCloud zips it (`<name>.lpcontrolprofile.zip`, one
folder entry + the device file). load() reads both forms.
Unlike a project profile, a global one cannot name widgets by object id (it lives outside any project), so its
actions aim at widgets by POSITION:  Subject = "LP<Type>Widget:<page>:<n>"  =  the n-th widget of that type in the
page's widget list, page = index in Project.scenes (both 0-based). Read from a user's two exported global profiles
(2026-12-04); the page-one buttons / grids it points at matched the user's description of them. Widget action "Press#n" = grid cell n.

R11 (iPad-verified 2026-12-06): a profile written as a FOLDER `<name>.lpcontrolprofile/` copied into Loopy Pro's controller-profiles
folder works; Loopy takes the profile NAME FROM THE FOLDER. 2026-12-15: a save no longer makes `_edited` copies, it overwrites
the profile under its own name after a verified backup in `archive\\` (see "writing" at the end).
Index rule re-checked R11 on both originals: APC A#1+Shift (90227f#0001) -> LPButtonWidget:0:0 = the first button,
C2+Shift (90247f#0001) -> :0:2 = the third button (the user's ground truth); nanoKONTROL faders LPSliderWidget:1:56..63 =
the eight group faders on page 2 in order. So: 0-based, counted per widget type, page = index in Project.scenes.

This module overwrites a profile only through prepare() + commit() (backup first, checked, swapped in by rename).
Only these edits are made (everything else in the plist is kept byte for byte through plistlib round-trip):
    retarget a widget action (new position, new widget action) · remove a binding · add a binding (trigger forms as in hw_set)
Other actions in the file are shown read-only and kept as they are. A NEW binding may also get one of the actions in MAKE_ACTIONS,
written in exactly the form found in real profiles (Loopy Pro exports of a nanoKONTROL2 and an APC Key 25 profile).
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
# A clip is named by position too (2026-12-16, from a Loopy export): Subject = "<page>:<n>", both from 0, n = the place in that page's
# Scene.tracks list ("0:0" = the first clip of page 1). Here a clip position is ["Track", page, n]. "Track Play/Stop" may be made and
# retargeted (only its Subject changes); every other clip action ("Track Merge" ...) is shown with the clip's name and kept byte for byte.
RE_CLIP = re.compile(r"^(\d+):(\d+)$")
CLIP = "Track"
CLIP_ACTION = "Track Play/Stop"
# Actions a global profile may be given besides "Trigger Widget", each in the form seen in real files:
#   "none"  = no Subject, Parameters {}                         ("Clock Pause", "Undo", "Redo")
#   "group" = Subject "Group <name>", fixed Parameters          ("Group Mute", "Group Mixer Solo", "Group Parameter")
#   "scene" = Subject = the 0-based page index as text, Parameters {}   ("Scene Activate")
MAKE_ACTIONS = {
    "Clock Pause": ("none", {}),
    "Undo": ("none", {}),
    "Redo": ("none", {}),
    "Group Mute": ("group", {}),
    "Group Mixer Solo": ("group", {"All Channels": False}),
    "Group Parameter": ("group", {"Parameter": "Balance"}),
    "Scene Activate": ("scene", {}),
}


def _made_action(s, project, pages):
    ident = s.get("id")
    if ident not in MAKE_ACTIONS:
        raise PushError(f"global profile: {ident!r} is not an action this editor may create in a global profile")
    kind, params = MAKE_ACTIONS[ident]
    act = {"Identifier": ident, "Parameters": dict(params), "Timing": "Sequential"}
    subj = s.get("subj")
    if kind == "none":
        if subj:
            raise PushError(f"global profile: {ident} has no subject")
    elif kind == "group":
        m = re.fullmatch(r"Group (.+)", str(subj or ""))
        if not m:
            raise PushError(f"global profile: {ident} needs a group (Group <name>)")
        if project is not None:
            names = {d.get("name") for t, d in project.objs.values() if t == "Group"}
            if m.group(1) not in names:
                raise PushError(f"global profile: this project has no group {m.group(1)!r}")
        act["Subject"] = str(subj)
    else:
        if not re.fullmatch(r"\d+", str(subj or "")):
            raise PushError(f"global profile: {ident} needs a page number from 0")
        if pages is not None and int(subj) >= len(pages):
            raise PushError(f"global profile: this project has no page {int(subj) + 1}")
        act["Subject"] = str(int(subj))
    return act


def pos_subject(typ, page, n):
    if typ == CLIP:
        return f"{int(page)}:{int(n)}"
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
        by[CLIP] = [t for t in refs(O[sid][1].get("tracks")) if t in O and O[t][0] == "Track"]   # the clips, in the page's own list order
        pages.append({"sid": sid, "title": O[sid][1].get("title") or "", "by_type": by})
    return pages


def resolve(subject, project=None, pages=None):
    """'LPButtonWidget:0:2' -> {"pos": [type, page, n], "id": widget id | None, "title": ...}; None when not a position."""
    m = RE_POS.match(str(subject or ""))
    mc = None if m else RE_CLIP.match(str(subject or ""))
    if not m and not mc:
        return None
    typ, page, n = (KIND[m.group(1)], int(m.group(2)), int(m.group(3))) if m else (CLIP, int(mc.group(1)), int(mc.group(2)))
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
                         "wa": (a.get("Parameters") or {}).get("Widget Action", ""), "params": (a.get("Parameters") or {}) if str(a.get("Identifier", "")).endswith("Mute") else {},
                         "editable": bool(r and ((a.get("Identifier") == "Trigger Widget" and r["pos"][0] != CLIP) or (a.get("Identifier") == CLIP_ACTION and r["pos"][0] == CLIP))), "target": r})
        rows.append({"i": i, "trig": b.get("Trigger", ""), "actions": acts})
    return rows


def apply_edits(g, edits, project=None):
    """edits = [{"trig": t, "remove": true} | {"trig": t, "actions": [{"keep": j, "pos": [type, page, n], "wa": ..}
    | {"make": "trigger", "pos": [type, page, n], "wa": ..} | {"make": "action", "id": <MAKE_ACTIONS key>, "subj": ..}]}].
    A keep may carry "from": <trigger>: the action is then taken from the binding of THAT trigger as the profile was when it was read (v0.17: a mapping
    moves to another trigger when its control gets another channel / value; the old trigger is removed by its own edit). Returns (new plist, lines). Nothing is written."""
    plist = copy.deepcopy(g["plist"])
    binds = plist["Bindings"]
    orig_binds = g["plist"]["Bindings"]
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
                src = old
                if s.get("from") is not None:
                    if not isinstance(s["from"], str) or not any(b.get("Trigger") == s["from"] for b in orig_binds):
                        raise PushError(f"global profile: {trig}: there is no binding {s['from']!r} to move an action from")
                    src = [a for b in orig_binds if b.get("Trigger") == s["from"] for a in b.get("Actions", [])]
                if not isinstance(j, int) or not 0 <= j < len(src):
                    raise PushError(f"global profile: {trig}: there is no existing action #{j}")
                a = copy.deepcopy(src[j])
                is_clip = a.get("Identifier") == CLIP_ACTION and bool(RE_CLIP.match(str(a.get("Subject") or "")))
                if is_clip and "pos" in s and "wa" not in s:      # a clip action: only the Subject changes, nothing else is touched
                    typ, page, n = _pos(s["pos"], pages)
                    if typ != CLIP:
                        raise PushError(f"global profile: {trig}: {CLIP_ACTION} needs a clip, not a {typ}")
                    a["Subject"] = pos_subject(typ, page, n)
                elif "pos" in s or "wa" in s:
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
                if typ == CLIP:
                    raise PushError(f"global profile: {trig}: a clip is made with make 'clip'")
                _check_wa(typ, s.get("wa"))
                out.append({"Identifier": "Trigger Widget", "Parameters": {"Widget Action": s["wa"]},
                            "Subject": pos_subject(typ, page, n), "Timing": "Sequential"})
            elif s.get("make") == "clip":
                typ, page, n = _pos(s.get("pos"), pages)
                if typ != CLIP:
                    raise PushError(f"global profile: {trig}: {CLIP_ACTION} needs a clip, not a {typ}")
                out.append({"Identifier": CLIP_ACTION, "Parameters": {}, "Subject": pos_subject(typ, page, n), "Timing": "Sequential"})
            elif s.get("make") == "action":
                out.append(_made_action(s, project, pages))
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
    if typ not in KIND.values() and typ != CLIP:
        raise PushError(f"global profile: {typ!r} is not a widget type that can be a target")
    if not (isinstance(page, int) and isinstance(n, int) and page >= 0 and n >= 0):
        raise PushError("global profile: page and number must be whole numbers from 0")
    if pages is not None:
        if page >= len(pages):
            raise PushError(f"global profile: this project has no page {page + 1}")
        if n >= len(pages[page]["by_type"].get(typ, [])):
            raise PushError(f"global profile: page {page + 1} has no {'clip' if typ == CLIP else typ} number {n + 1}")
    return typ, page, n


# ------------------------------------------------------------------ writing (2026-12-15)
# A save overwrites the global profile under its OWN name; before that the current one is copied into `archive\\` beside it
# (date + time in the name, checked by hash). Three small steps so the save can be refused BEFORE the project is written:
#   prepare(): the file is as the page read it (token), backup made and verified            -> a plan
#   commit():  edits applied, new profile written under a temp name, checked, swapped in     -> the profile is new
#   abort():   the backup of a plan that will not be used is removed again
# Folder or .zip stays what it was. A failure at any point leaves the profile as it was.
import os
import shutil
import time
from datetime import datetime

import save_flow
import lp_core


def token_of(path):
    """What the page must send back for this profile: {size, sha256} of the file (zip) or of all files in the folder."""
    return lp_core.file_token(path)


def _same(a, b):
    return bool(a) and bool(b) and (a.get("size"), a.get("sha256")) == (b.get("size"), b.get("sha256"))


def _check_kind(path):
    path = Path(path)
    if (path.name.endswith(".lpcontrolprofile.zip") and path.is_file()) or (path.name.endswith(".lpcontrolprofile") and path.is_dir()):
        return path
    raise PushError(f"{path.name}: not an existing global profile (*.lpcontrolprofile folder or exported .zip)")


def _backup_target(path, stamp):
    """archive\\<name>_<stamp>.lpcontrolprofile[.zip], unique (-2, -3 ...)."""
    path = Path(path)
    zipped = path.name.endswith(".zip")
    base = path.name[:-len(".lpcontrolprofile.zip")] if zipped else path.name[:-len(".lpcontrolprofile")]
    ext = ".lpcontrolprofile.zip" if zipped else ".lpcontrolprofile"
    folder = save_flow.archive_folder(path)
    have = {n.casefold() for n in save_flow.listed_names(folder)}
    n = 1
    while True:
        name = f"{base}_{stamp if n == 1 else f'{stamp}-{n}'}{ext}"
        if name.casefold() not in have:
            return folder / name
        n += 1


def make_backup(path, token, stamp):
    """Copy the profile into archive\\ beside it and check the copy by hash. -> the backup path. Raises PushError."""
    path = Path(path)
    save_flow.ensure_archive_folder(path)
    dst = _backup_target(path, stamp)
    tmp = dst.with_name(".te_tmp_" + dst.name)
    try:
        save_flow.remove_path(tmp)
        if path.is_dir():
            shutil.copytree(path, tmp)
        else:
            shutil.copy2(path, tmp)
        if not _same(token_of(tmp), token):
            raise PushError(f"The backup of {path.name} does not match the profile. Nothing written.")
        save_flow.rename_noreplace(tmp, dst)
    except PushError:
        save_flow.remove_path(tmp)
        raise
    except OSError as ex:
        save_flow.remove_path(tmp)
        raise PushError(f"The backup of {path.name} could not be made ({ex}). Nothing written.")
    return dst


def prepare(path, token, stamp=None):
    """Check the profile is still as the page read it, then back it up. -> plan {path, token, backup}. Raises PushError."""
    path = _check_kind(path)
    stamp = stamp or datetime.now().strftime("%Y-%m-%d_%H%M%S")
    try:
        now = token_of(path)
    except OSError as ex:
        raise PushError(f"{path.name} could not be read ({ex}). Nothing written.")
    if not _same(token, now):
        raise PushError(f"{path.name} changed on disk since the editor read it. Nothing written; reload the editor to read it again.")
    load(path)                                               # it must still be a readable profile
    return {"path": path, "token": now, "backup": make_backup(path, now, stamp)}


def abort(plan):
    """The save did not go on: the backup of this plan is not needed."""
    if plan and plan.get("backup"):
        save_flow.remove_path(plan["backup"])


def _dump(plist, like):
    fmt = plistlib.FMT_BINARY if like.startswith(b"bplist00") else plistlib.FMT_XML
    data = plistlib.dumps(plist, fmt=fmt, sort_keys=True)
    if plistlib.loads(data) != plist:
        raise PushError("global profile: the new plist does not read back identically. Nothing written.")
    return data


def _move(fn, a, b, tries=6, wait=0.5):
    """A cloud sync often locks a file for a moment: try again for a few seconds before giving up."""
    for n in range(tries):
        try:
            return fn(a, b)
        except PermissionError:
            if n == tries - 1:
                raise
            time.sleep(wait)


def _swap_zip(path, new):
    _move(os.replace, new, path)


def _swap_dir(path, new, old):
    _move(os.rename, path, old)
    try:
        _move(os.rename, new, path)
    except OSError as ex:
        try:
            _move(os.rename, old, path)
        except OSError as ex2:
            raise PushError(f"The new profile could not be put in place ({ex}) AND the old one could not be restored ({ex2}). "
                            f"The old profile is in {old.name}; rename it back to {path.name}.")
        raise
    if not save_flow.remove_path(old):
        return f"The previous copy {old.name} could not be deleted (in use?); delete it by hand."
    return None


def commit(plan, edits, project=None):
    """Apply the edits and put the result under the profile's own name. Returns (lines, note). Raises PushError (profile unchanged)."""
    path = Path(plan["path"])
    if not _same(plan["token"], token_of(path)):
        raise PushError(f"{path.name} changed on disk while the save ran. Not written.")
    g = load(path)
    plist, lines = apply_edits(g, edits, project)
    dev_file = g["entry"].split("/", 1)[1]
    note = None
    if path.is_dir():
        old_bytes = (path / dev_file).read_bytes()
        data = _dump(plist, old_bytes)
        new, old = path.with_name(".te_new_" + path.name), path.with_name(".te_old_" + path.name)
        save_flow.remove_path(new)
        try:
            shutil.copytree(path, new)
            (new / dev_file).write_bytes(data)
            if plistlib.loads((new / dev_file).read_bytes()) != plist or sorted(x.name for x in new.iterdir()) != sorted(x.name for x in path.iterdir()):
                raise PushError(f"The new {path.name} failed its check. Not written.")
            try:
                note = _swap_dir(path, new, old)
            except OSError as ex:
                raise PushError(f"{path.name} could not be replaced ({ex}); a cloud sync or another program may be using it. Not written.")
        finally:
            save_flow.remove_path(new)
    else:
        with zipfile.ZipFile(path) as zf:
            old_bytes = zf.read(g["entry"])
        data = _dump(plist, old_bytes)
        new = path.with_name(".te_new_" + path.name)
        save_flow.remove_path(new)
        try:
            with zipfile.ZipFile(path) as zin, zipfile.ZipFile(new, "w", zipfile.ZIP_DEFLATED) as zout:
                for zi in zin.infolist():
                    zout.writestr(zi, data if zi.filename == g["entry"] else zin.read(zi.filename))
            with zipfile.ZipFile(new) as zc:
                if zc.testzip() is not None or plistlib.loads(zc.read(g["entry"])) != plist or zc.namelist() != zipfile.ZipFile(path).namelist():
                    raise PushError(f"The new {path.name} failed its check. Not written.")
            try:
                _swap_zip(path, new)
            except OSError as ex:
                raise PushError(f"{path.name} could not be replaced ({ex}); a cloud sync or another program may be using it. Not written.")
        finally:
            save_flow.remove_path(new)
    return lines + [f"written under its own name: {path.name}; the old one is in archive\\{Path(plan['backup']).name}"], note
