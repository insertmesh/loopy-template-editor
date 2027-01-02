"""21_controller_remap, slice R2: data for the read-only "Controllers" view (window.LP_CTRL).

One record per binding of every `Control Profiles/*` device file, with the raw trigger decoded and every
action target resolved to plain words and the page it sits on. Controller pictures come from
app\\controllers\\*.tecontroller. Nothing here writes anything.
"""
import json
import os
import plistlib
import re
from pathlib import Path

import controller_files as CF
import lp_core
import profile_ops  # 25_fixes: MIDI devices for a first profile
from lp_push05 import _effect_name

CONTROLLER_DIR = Path(__file__).parent.parent.parent / "controllers"


def _entry(device):
    """The controller file (see controller_files) whose `match` list names this MIDI device, or None."""
    return CF.find(CONTROLLER_DIR, device)


# ---- the list of controllers shown in the page (a small file beside the controller files) ----
LIST_FILE = "controllers.list.json"


def shown_keys():
    """File keys of the controllers on the list. No list file yet: every controller in the folder."""
    ents = CF.entries(CONTROLLER_DIR)
    try:
        raw = json.loads((CONTROLLER_DIR / LIST_FILE).read_text(encoding="utf-8"))
        keys = [k for k in raw.get("shown", []) if isinstance(k, str)]
        return [k for k in dict.fromkeys(keys) if k in ents]
    except (OSError, ValueError, AttributeError):
        return list(ents)


def bare_keys():
    """Controllers without a photo that the user added: they get a row of their own (no photo)."""
    try:
        raw = json.loads((CONTROLLER_DIR / LIST_FILE).read_text(encoding="utf-8"))
        return [k for k in dict.fromkeys(raw.get("bare", [])) if isinstance(k, str)]
    except (OSError, ValueError, AttributeError):
        return []


def _write_list(keys, bare=None):
    CONTROLLER_DIR.mkdir(parents=True, exist_ok=True)
    tmp = CONTROLLER_DIR / (LIST_FILE + ".tmp")
    tmp.write_text(json.dumps({"shown": list(keys), "bare": list(bare_keys() if bare is None else bare)}, indent=1), encoding="utf-8")
    os.replace(tmp, CONTROLLER_DIR / LIST_FILE)


def controller_menu(device_names=None):
    """{"shown": [{key, name}], "available": [{key, name}] (in the folder, not in the dropdown), "problems": {file: message}}"""
    ents, shown = CF.entries(CONTROLLER_DIR), shown_keys()
    in_menu = set()
    for n in visible_names(list(device_names or [])):
        e = _entry(n)
        if e and (e["view"] or e["key"] in bare_keys()):     # a controller without a photo has no row until it is added
            in_menu.add(e["key"])
    return {"shown": [{"key": k, "name": ents[k]["name"]} for k in shown],
            "available": [{"key": k, "name": e["name"]} for k, e in ents.items() if k not in in_menu],
            "problems": CF.problems(CONTROLLER_DIR)}


def list_add(key, device_names=None):
    ents = CF.entries(CONTROLLER_DIR)
    if key not in ents:
        raise ValueError("That controller file is not in the controllers folder.")
    keys, bare = shown_keys(), bare_keys()
    if not ents[key]["view"] and key not in bare:
        bare = bare + [key]
    if key not in keys or bare != bare_keys():
        _write_list(keys if key in keys else keys + [key], bare)
    return controller_menu(device_names)


def list_remove(key, device_names=None):
    keys, bare = shown_keys(), bare_keys()
    if key in keys or key in bare:
        _write_list([k for k in keys if k != key], [k for k in bare if k != key])
    return controller_menu(device_names)


def add_controller_file(raw, filename="", replace=False):
    """Copy a .tecontroller into the folder and put it on the list. -> {"ok", "key", "name", "existed", "replaced"}; an existing name is
    only replaced with replace=True (nothing is written otherwise)."""
    try:
        name, existed = CF.add_file(CONTROLLER_DIR, raw, filename, replace)
    except CF.ControllerFileError as ex:
        return {"ok": False, "error": str(ex)}
    key = name[:-len(CF.EXT)]
    if existed and not replace:
        return {"ok": True, "existed": True, "replaced": False, "key": key, "name": key}
    list_add(key)
    return {"ok": True, "existed": existed, "replaced": existed, "key": key, "name": CF.entries(CONTROLLER_DIR)[key]["name"]}


def visible_names(device_names):
    """The project's MIDI devices whose controller is on the list, plus (by file key) listed controllers with a photo that no device matches."""
    shown, out, used = shown_keys(), [], set()
    for d in device_names:
        e = _entry(d)
        if e and e["key"] in shown:
            out.append(d)
            used.add(e["key"])
    ents = CF.entries(CONTROLLER_DIR)
    bare = bare_keys()
    out += [k for k in shown if k not in used and (ents[k]["view"] or k in bare)]
    return out


# trigger prefixes; the meaning is inferred from real files (app\controllers\SOURCES.md)
GESTURES = {"": "press", "h": "hold", "d": "double-tap", "r": "turn / range"}
RE_TRIGGER = re.compile(r"^(?:([a-z]):)?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?(?:#([0-9a-f]+))?$", re.I)


def parse_trigger(raw):
    """'90207f' / 'h:9020' / 'r:b030#0006' -> {type, num, ch, gesture, q}; None if the form is unknown."""
    m = RE_TRIGGER.match(raw or "")
    if not m:
        return None
    prefix, status, number, value, qual = m.groups()
    status = int(status, 16)
    kind = {0x80: "note", 0x90: "note", 0xB0: "cc", 0xC0: "pc"}.get(status & 0xF0)
    if kind is None:
        return None
    gesture = GESTURES.get((prefix or "").lower(), prefix)
    if kind == "cc" and not prefix and value is None:
        gesture = "turn / range"
    return {"type": kind, "num": int(number, 16), "ch": (status & 0x0F) + 1, "gesture": gesture, "q": qual or ""}


def _object_names(objs):
    out = {}
    for oid, (typ, d) in objs.items():
        name = d.get("title") or d.get("name") or (_effect_name(d) if typ == "Effect" else "")
        out[oid] = (typ, name if isinstance(name, str) else "")
    return out


def _pages(objs):
    """[(page id, title)] in project order, and object id -> page id for everything placed on a page."""
    project = next((d for t, d in objs.values() if t == "Project"), {})
    order = lp_core.refs(project.get("scenes")) or [i for i, (t, _) in objs.items() if t == "Scene"]
    pages, where = [], {}
    for n, sid in enumerate(order, 1):
        if sid not in objs:
            continue
        d = objs[sid][1]
        pages.append({"id": sid, "n": n, "title": d.get("title") or f"Page {n}", "listed": True})
    # pages that were removed from the project's page list but whose objects are still in the file
    for sid, (typ, d) in objs.items():
        if typ == "Scene" and sid not in order:
            pages.append({"id": sid, "n": None, "title": d.get("title") or "page without name", "listed": False})
    for page in pages:                       # listed pages come first, so they win a double placement
        d = objs[page["id"]][1]
        for key in ("widgets", "tracks"):
            for oid in lp_core.refs(d.get(key)):
                where.setdefault(oid, page["id"])
    return pages, where


def resolve_subject(subject, names, where):
    """A Subject ('#12', '#12:param', '#1,#2', or free text) -> list of targets."""
    if subject in (None, ""):
        return []
    text = str(subject)
    if not text.startswith("#"):
        return [{"id": None, "name": text, "type": "", "page": None, "gone": False}]
    out = []
    for token in (t.strip() for t in text.split(",")):
        m = re.match(r"^#(\d+)(?::(.*))?$", token)
        if not m:
            out.append({"id": None, "name": token, "type": "", "page": None, "gone": False})
            continue
        oid, param = int(m.group(1)), m.group(2) or ""
        if oid not in names:
            out.append({"id": oid, "name": "", "type": "", "page": None, "gone": True, "param": param})
            continue
        typ, name = names[oid]
        out.append({"id": oid, "name": name, "type": typ.replace("Widget", ""), "page": where.get(oid),
                    "gone": False, "param": param})
    return out


def load_pictures(device_names):
    out = {}
    for device in device_names:
        e = _entry(device)
        if not e:
            continue
        d = e["ctl"]
        controls = []
        for c in d.get("controls", []):
            msg, draw = c.get("message") or {}, c.get("draw")
            if not draw:
                continue
            channel = msg.get("channel")
            controls.append({"id": c.get("id"), "label": c.get("label", ""), "type": c.get("type", ""),
                             "kind": msg.get("type"),
                             "num": msg.get("number") if isinstance(msg.get("number"), int) else None,
                             "ch": int(channel) if str(channel).isdigit() else None, "draw": draw})
        out[device] = {"draw": d.get("draw") or {"w": 100, "h": 60}, "controls": controls}
    return out


def _clean(v):
    """plist values -> JSON-safe (bytes are never shown)."""
    if isinstance(v, bytes):
        return "<data>"
    if isinstance(v, dict):
        return {str(k): _clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    return v if isinstance(v, (str, int, float, bool)) or v is None else str(v)


def load_views(device_names):
    """R6: photo, shapes (percent of the photo), can't-map keys and layers per controller."""
    out = {}
    for device in device_names:
        e = _entry(device)
        if e and e["view"]:
            out[device] = dict(json.loads(json.dumps(e["view"])), ctl=e["key"])
        elif e and e["key"] in bare_keys():     # a controller without a photo: a row with no photo and no shapes
            out[device] = {"short": e["name"], "img": "", "imgW": 1, "imgH": 1, "shapes": {}, "nomap": [], "banks": [], "ctl": e["key"]}
    return out


def page_links(profile_bytes):
    """Internal profile: trigger 'Select Scene:<page id>' -> 'Switch Control Profile' (Subject = profile name)."""
    out = {}
    try:
        bindings = plistlib.loads(profile_bytes).get("Bindings", []) if profile_bytes else []
    except Exception:
        return out
    for b in bindings:
        trig = str(b.get("Trigger", ""))
        if trig.startswith("Select Scene:"):
            for a in b.get("Actions", []):
                if a.get("Identifier") == "Switch Control Profile":
                    out[trig.split(":", 1)[1]] = str(a.get("Subject", ""))
    return out


def _layout_pages(p):
    """The listed pages with every item's grid frame (what the Controllers view draws on the left)."""
    out = []
    for pg in lp_core.build_layout(p)["pages"]:
        items = [{k: it.get(k) for k in ("kind", "id", "label", "color", "frame", "options", "gestures", "group", "midiclip", "loop")}
                 for it in pg["items"] if it.get("frame")]
        for it in items:
            typ, d = p.objs.get(it["id"], ("", {}))
            it["type"] = typ
            if typ == "ClipSlicerWidget":
                it["count"] = int(d.get("count") or 0)
        out.append({"n": pg["n"], "name": pg["name"], "sid": pg["sid"], "rows": pg["rows"], "cols": pg["cols"], "items": items})
    return out


def _picker_targets(p):
    """Widgets and clips on the listed pages: what a control can be pointed at."""
    out = []
    for page in lp_core.build_layout(p)["pages"]:
        for it in page["items"]:
            if it["kind"] in ("text", "tutorial"):
                continue
            typ, d = p.objs[it["id"]]
            cells = []
            if typ == "ButtonGridWidget":
                cells = it.get("options") or []
            elif typ == "ClipSlicerWidget":
                cells = [str(n + 1) for n in range(int(d.get("count") or 0))]
            label = "" if it["label"] == "(no label)" else it["label"]
            frame = it.get("frame") or [0, 0]
            out.append({"id": it["id"], "type": typ, "kind": it["kind"], "name": label,
                        "group": it.get("group", ""), "color": it.get("color") or "", "pageId": page["sid"],
                        "pos": "x %g, y %g" % (round(frame[0], 2), round(frame[1], 2)), "cells": cells})
    return out


def _on_screen(p):
    """widget id -> {gesture: [action signature]} from the on-screen (Internal) profile."""
    out = {}
    for b in p.profile.get("Bindings", []):
        oid, _, gesture = b.get("Trigger", "").partition(":")
        if oid.isdigit():
            sig = sorted(json.dumps([a.get("Identifier"), a.get("Subject"), a.get("Parameters") or {}],
                                    sort_keys=True, default=str) for a in b.get("Actions", []))
            out.setdefault(int(oid), {})[gesture] = sig
    return out


def _twins(p, referenced, targets, screen):
    """old widget id -> candidates on listed pages. Suggestions only; the page never applies them unasked."""
    out = {}
    by_type = {}
    for t in targets:
        if t["type"] != "Track":
            by_type.setdefault(t["type"], []).append(t)
    for oid in sorted(referenced):
        if oid not in p.objs or p.objs[oid][0] not in lp_core.WIDGET_TYPES:
            continue
        typ, d = p.objs[oid]
        mine, title, colour = screen.get(oid), d.get("title") or "", lp_core.hexcol(d.get("color"))
        found = []
        for t in by_type.get(typ, []):
            if t["id"] == oid:
                continue
            if mine and screen.get(t["id"]) == mine:
                found.append({"id": t["id"], "why": "same on-screen actions"})
            elif title and t["name"] == title and t["color"] == colour:
                found.append({"id": t["id"], "why": "same name and color"})
        if found:
            out[oid] = found
    return out


def build(p):
    names = _object_names(p.objs)
    pages, where = _pages(p.objs)
    bindings = []
    for (profile, dev_file), data in sorted(p.hw.items()):
        try:
            plist = plistlib.loads(data)
        except Exception:
            continue
        device = plist.get("Device Name") or dev_file.split(".")[-1]
        for i, b in enumerate(plist.get("Bindings", [])):
            actions = [{"id": a.get("Identifier", ""), "subj": a.get("Subject") or "",
                        "wa": (a.get("Parameters") or {}).get("Widget Action", ""),
                        "params": _clean(a.get("Parameters") or {}),
                        "range": a.get("Value Range"),      # R9: [min, max] of a slider value (0..1), or None
                        "targets": resolve_subject(a.get("Subject"), names, where)}
                       for a in b.get("Actions", [])]
            bindings.append({"prof": profile, "dev": dev_file, "device": device, "i": i, "trig": b.get("Trigger", ""),
                             "msg": parse_trigger(b.get("Trigger", "")), "actions": actions})
    targets = _picker_targets(p)
    screen = _on_screen(p)
    for t in targets:
        t["gestures"] = sorted(screen.get(t["id"], {}))
    referenced = {t["id"] for b in bindings for a in b["actions"] for t in a["targets"] if t["id"] is not None}
    files = [{"prof": prof, "dev": dev, "device": plistlib.loads(data).get("Device Name") or dev.split(".")[-1]}
             for (prof, dev), data in sorted(p.hw.items())]
    switch_refs = {}                      # profile name -> how many 'Switch Control Profile' actions name it
    for data in [p.profile_bytes] + list(p.hw.values()):
        for b in plistlib.loads(data).get("Bindings", []):
            for a in b.get("Actions", []):
                if a.get("Identifier") == "Switch Control Profile":
                    for name in {a.get("Subject")} | set((a.get("Parameters") or {}).get("List") or []):
                        switch_refs[name] = switch_refs.get(name, 0) + 1
    # 25_fixes: MIDI devices the project knows (CoreMIDISource rows) that no profile file names yet: a new
    # profile can use them, so a project with no profile at all can get its first one in the editor
    known = {f["dev"] for f in files}
    midi = [{"dev": dev, "device": hd["Device Name"]} for dev, hd in profile_ops.midi_devices(p.objs).items()
            if dev not in known]
    devices = sorted({b["device"] for b in bindings} | {f["device"] for f in files} | {m["device"] for m in midi})
    groups = []                          # the project's group names, once each (a global profile names them: "Group <name>")
    for t, d in p.objs.values():
        nm = d.get("name") if t == "Group" else None
        if isinstance(nm, str) and nm and nm not in groups:
            groups.append(nm)
    return {"pages": pages, "bindings": bindings, "targets": targets, "files": files, "switchRefs": switch_refs,
            "midiDevices": midi, "groups": groups,
            "twins": _twins(p, referenced, targets, screen),
            "pictures": load_pictures(visible_names(devices)), "devNames": devices, "menu": controller_menu(devices),
            # R6 (Controllers v2): page frames, page -> profile links, photo + shapes per controller
            "layout": _layout_pages(p), "pageLinks": page_links(p.profile_bytes), "views": load_views(visible_names(devices))}


def script_tag(p):
    return "<script>window.LP_CTRL = " + json.dumps(build(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"


# ------------------------------------------------------------------ R6: the Controllers v2 page
_V2 = Path(__file__).parent
# read once, when the server starts (never a newer file than the running code)
_V2_PAGE = ((_V2 / "ctrl_v2.html").read_text(encoding="utf-8")
            .replace("<!--CSS-->", (_V2 / "ctrl_v2.css").read_text(encoding="utf-8"))
            .replace("<!--JS-->", (_V2 / "ctrl_v2.js").read_text(encoding="utf-8")
                     + "\n" + (_V2 / "marquee_page.js").read_text(encoding="utf-8")))
_SHAPE_TYPES = ("button", "encoder", "fader")
_SAFE_IMG = re.compile(r"^[A-Za-z0-9_.\- ]+\.(?:jpg|jpeg|png)$")


def v2_page():
    """The iframe page: ctrl_v2.html with its css + js inlined. The data comes from the parent page."""
    return _V2_PAGE


def image_bytes(name):
    """A controller photo by file name (from inside the .tecontroller files), or None (no folders, no odd characters)."""
    return CF.photo(CONTROLLER_DIR, name)


def save_shapes(device, shapes, crop=None, hidden=None):
    """Write the edited shapes (and crop) into the view part of app/controllers/<key>.tecontroller.
    Only 'shapes', 'crop' and 'hidden' change; the old file is kept as <key>.bak.tecontroller.
    Every number is a percent of the photo (0-100).
    hidden: None = leave the file's "hidden" list alone; a list = the ids of deleted shapes. A deleted shape keeps its place in
    "shapes" (Restore brings it back) and its control stays in <key>.json with its MIDI numbers: only the picture hides it."""
    ent = _entry(device)
    if not ent or not ent["view"]:
        raise ValueError("No shapes file for this controller: " + str(device))
    if not isinstance(shapes, dict) or not shapes:
        raise ValueError("No shapes were sent.")
    clean = {}
    for sid, s in shapes.items():
        if not isinstance(sid, str) or not re.match(r"^[A-Za-z0-9_\-]{1,40}$", sid) or not isinstance(s, dict):
            raise ValueError("Bad shape id: " + repr(sid))
        row = {}
        for k in ("x", "y", "w", "h"):
            v = s.get(k)
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not -50 <= v <= 150:
                raise ValueError("Shape " + sid + ": " + k + " must be a number between -50 and 150.")
            row[k] = round(float(v), 3)
        if row["w"] <= 0 or row["h"] <= 0:
            raise ValueError("Shape " + sid + " has no size.")
        typ = s.get("type")
        if typ not in _SHAPE_TYPES:
            raise ValueError("Shape " + sid + ": type must be one of " + ", ".join(_SHAPE_TYPES) + ".")
        row["type"] = typ
        if s.get("grp") is not None:
            row["grp"] = str(s["grp"])[:40]
        if s.get("label"):
            row["label"] = str(s["label"])[:40]
        clean[sid] = row
    if hidden is not None:
        if not isinstance(hidden, list) or any(not isinstance(h, str) for h in hidden):
            raise ValueError("Bad list of deleted shapes.")
        hidden = sorted({h for h in hidden if h in clean})
    data = json.loads(json.dumps(ent["view"]))
    if crop is not None:
        if not isinstance(crop, dict) or any(not isinstance(crop.get(k), (int, float)) for k in ("x", "y", "w", "h")):
            raise ValueError("Bad crop.")
        data["crop"] = {k: round(float(crop[k]), 3) for k in ("x", "y", "w", "h")}
    data["shapes"] = clean
    if hidden is not None:
        if hidden:
            data["hidden"] = hidden
        else:
            data.pop("hidden", None)
    fname = CF.write(ent, None, data)
    return {"ok": True, "file": fname, "count": len(clean), "backup": fname[:-len(CF.EXT)] + ".bak" + CF.EXT,
            "hidden": data.get("hidden", [])}


# ------------------------------------------------------------------ MIDI numbers (Controllers page, "Save numbers")
_MSG_TYPES = ("note", "cc")


def _device_key(device):
    e = _entry(device)
    return e["key"] if e else None


def _int_in(v, lo, hi, what):
    if isinstance(v, str) and re.fullmatch(r"-?\d+", v.strip()):
        v = int(v)
    if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
        raise ValueError(what + " must be a whole number from %d to %d." % (lo, hi))
    return v


_BANK_KINDS = ("shift", "bank")
_RE_ID = re.compile(r"^[A-Za-z0-9_\-]{1,40}$")


def _clean_banks(banks, control_ids):
    """Validate a whole `banks` block of <device>_view.json and return it in file form (known fields only).
    bank = {name, kind?: "shift"|"bank", ids: <regex> | members: [control ids], keys: [key]};
    key = {id?, label, numOffset?, ch?, ownOnly?, own?: {control id: {type?, number?, channel?}}}.
    bank.requires? = the id of a button of ANOTHER bank: this bank only leaves state 0 while that button is on.
    key.ownOnly? (not on key 0) = the controls have only their own numbers in this state; a control without an own number has none yet.
    `own` is an own message for ONE control in ONE bank; it wins over numOffset and over the key's ch. Key 0 (bank A /
    Normal) is the controller's plain set and takes no `own`. A "shift" bank has key 0 Normal (no button) and 1 or more Shift buttons."""
    if not isinstance(banks, list):
        raise ValueError("The banks must be a list.")
    out, key_ids, seen_names = [], set(), set()
    for b in banks:
        if not isinstance(b, dict):
            raise ValueError("A bank is not an object.")
        name = b.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 40:
            raise ValueError("Every bank needs a name (1 to 40 characters).")
        if name.strip().lower() in seen_names:
            raise ValueError("Two banks are called " + repr(name) + ".")
        seen_names.add(name.strip().lower())
        kind = b.get("kind")
        if kind is not None and kind not in _BANK_KINDS:
            raise ValueError("Bank " + name + ": kind must be shift or bank.")
        row = {"name": name.strip()}
        if kind:
            row["kind"] = kind
        ids, members = b.get("ids"), b.get("members")
        if (ids is None) == (members is None):
            raise ValueError("Bank " + name + ": give either ids (a pattern) or members (a list of controls).")
        if ids is not None:
            if not isinstance(ids, str) or not ids:
                raise ValueError("Bank " + name + ": ids must be a pattern.")
            try:
                re.compile(ids)
            except re.error:
                raise ValueError("Bank " + name + ": ids is not a valid pattern.")
            row["ids"] = ids
        else:
            if not isinstance(members, list) or any(not isinstance(m, str) or not _RE_ID.match(m) for m in members):
                raise ValueError("Bank " + name + ": members must be a list of control ids.")
            if len(set(members)) != len(members):
                raise ValueError("Bank " + name + ": a control is listed twice.")
            unknown = [m for m in members if m not in control_ids]
            if unknown:
                raise ValueError("Bank " + name + ": unknown control " + repr(unknown[0]) + ".")
            row["members"] = list(members)
        keys = b.get("keys")
        if not isinstance(keys, list) or not keys:
            raise ValueError("Bank " + name + " has no keys.")
        if kind == "shift" and len(keys) < 2:
            raise ValueError("Bank " + name + ": a Shift bank has Normal and at least one Shift button.")
        req = b.get("requires")
        if req is not None:
            if not isinstance(req, str) or not _RE_ID.match(req):
                raise ValueError("Bank " + name + ": requires must be the id of a button.")
            row["requires"] = req
        row["keys"] = []
        for ki, k in enumerate(keys):
            if not isinstance(k, dict):
                raise ValueError("Bank " + name + ": a key is not an object.")
            label = k.get("label")
            if not isinstance(label, str) or not label.strip() or len(label) > 20:
                raise ValueError("Bank " + name + ": every key needs a label (1 to 20 characters).")
            kid = k.get("id")
            if kid is None:
                if ki != 0:   # the first key is the plain set: it may have no button
                    raise ValueError("Bank " + name + " / " + label + ": the key has no button on the photo.")
            else:
                if not isinstance(kid, str) or not _RE_ID.match(kid):
                    raise ValueError("Bank " + name + " / " + label + ": bad button id.")
                if kid in key_ids:
                    raise ValueError("The button " + repr(kid) + " is used by two keys.")
                key_ids.add(kid)
            kr = {}
            if kid is not None:
                kr["id"] = kid
            kr["label"] = label.strip()
            q = k.get("q")
            if q is not None:
                if not isinstance(q, str) or not re.fullmatch(r"[0-9a-f]{4}", q):
                    raise ValueError("Bank " + name + " / " + label + ": q must be 4 hex digits.")
                kr["q"] = q
            if k.get("unmapped") is True:
                kr["unmapped"] = True
            if k.get("setName") is not None:
                kr["setName"] = str(k["setName"])[:40]
            nm = k.get("names")
            if nm:
                if not isinstance(nm, dict) or any(not isinstance(a, str) or not isinstance(b, str) for a, b in nm.items()):
                    raise ValueError("Bank " + name + " / " + label + ": names must map control ids to texts.")
                kr["names"] = {a: b[:40] for a, b in nm.items()}
            if k.get("numOffset") is not None:
                kr["numOffset"] = _int_in(k["numOffset"], -127, 127, "Bank offset")
            if k.get("ch") is not None:
                kr["ch"] = _int_in(k["ch"], 1, 16, "Channel")
            oo = k.get("ownOnly")
            if oo is not None:
                if oo is not True and oo is not False:
                    raise ValueError("Bank " + name + " / " + label + ": ownOnly must be true or false.")
                if oo and ki == 0:
                    raise ValueError("Bank " + name + ": the first key is the controller's plain set; it cannot be ownOnly.")
                if oo:
                    kr["ownOnly"] = True
            own = k.get("own")
            if own:
                if ki == 0:
                    raise ValueError("Bank " + name + ": the first key is the controller's plain set; it takes no own numbers.")
                if not isinstance(own, dict):
                    raise ValueError("Bank " + name + " / " + label + ": own numbers must be an object.")
                orow = {}
                for cid, m in own.items():
                    if not isinstance(m, dict) or not any(m.get(f) is not None for f in ("type", "number", "channel")):
                        raise ValueError("Bank " + name + " / " + label + " / " + str(cid) + ": the own message is empty.")
                    in_bank = (cid in members) if members is not None else bool(re.match(ids, str(cid)))
                    if cid not in control_ids or not in_bank:
                        raise ValueError("Bank " + name + " / " + label + ": " + str(cid) + " is not a control of this bank.")
                    mr = {}
                    if m.get("type") is not None:
                        if m["type"] not in _MSG_TYPES:
                            raise ValueError("Type must be Note or CC.")
                        mr["type"] = m["type"]
                    if m.get("number") is not None:
                        mr["number"] = _int_in(m["number"], 0, 127, "Number")
                    if m.get("channel") is not None:
                        mr["channel"] = _int_in(m["channel"], 1, 16, "Channel")
                    orow[cid] = mr
                if orow:
                    kr["own"] = orow
            row["keys"].append(kr)
        out.append(row)
    # a control may be switched by one bank only (the page takes the first match)
    for i, a in enumerate(out):
        for b in out[i + 1:]:
            for cid in control_ids:
                if _bank_has(a, cid) and _bank_has(b, cid):
                    raise ValueError("The control " + repr(cid) + " is switched by two banks (" + a["name"] + ", " + b["name"] + ").")
    # requires: a button of another bank, no loops
    owner = {}
    for bi, b in enumerate(out):
        for k in b["keys"]:
            if k.get("id"):
                owner[k["id"]] = bi
    for bi, b in enumerate(out):
        if "requires" not in b:
            continue
        seen, cur = {bi}, b["requires"]
        while True:
            if cur not in owner:
                raise ValueError("Bank " + b["name"] + ": requires " + repr(cur) + ", which is not a button of a bank.")
            ob = owner[cur]
            if ob in seen:
                raise ValueError("Bank " + b["name"] + ": requires itself (directly or through other banks).")
            seen.add(ob)
            if "requires" not in out[ob]:
                break
            cur = out[ob]["requires"]
    return out


def _bank_has(bank, cid):
    if "members" in bank:
        return cid in bank["members"]
    return bool(re.match(bank["ids"], cid))


def _plan_device(device, controls, offsets, banks=None):
    """Validate one device's number edits and build the new file texts. Nothing is written.
    controls: [{id, type, number, channel}] (a later entry for the same id wins). offsets: None or one list per bank.
    banks: None or a whole new `banks` block for the view file (see _clean_banks); it replaces the old one (after offsets)."""
    ent = _entry(device)
    if not ent:
        raise ValueError("No controller file for this device: " + str(device))
    if not isinstance(controls, list):
        raise ValueError("Number edits of " + str(device) + " must be a list.")
    data = json.loads(json.dumps(ent["ctl"]))
    by_id = {c.get("id"): c for c in data.get("controls", [])}
    for e in controls:
        if not isinstance(e, dict):
            raise ValueError("Number edit of " + str(device) + " is not an object.")
        cid = e.get("id")
        ctrl = by_id.get(cid) if isinstance(cid, str) else None
        if ctrl is None:
            raise ValueError("Unknown control: " + repr(cid))
        if e.get("type") not in _MSG_TYPES:
            raise ValueError("Type must be Note or CC.")
        number = _int_in(e.get("number"), 0, 127, "Number")
        channel = _int_in(e.get("channel"), 1, 16, "Channel")
        msg = ctrl.get("message")
        if not isinstance(msg, dict):
            msg = ctrl["message"] = {}
        msg["type"], msg["number"], msg["channel"] = e["type"], number, channel
    vdata = None
    if offsets is not None or banks is not None:
        if not ent["view"]:
            raise ValueError("This controller has no banks.")
        vdata = json.loads(json.dumps(ent["view"]))
        file_banks = vdata.get("banks") or []
        if offsets is not None and (not isinstance(offsets, list) or len(offsets) != len(file_banks)):
            raise ValueError("Bank offsets do not match the banks of this controller.")
        clean = []
        for b, row in zip(file_banks, offsets or []):
            keys = b.get("keys") or []
            if not isinstance(row, list) or len(row) != len(keys):
                raise ValueError("Bank offsets do not match the keys of bank " + str(b.get("name")) + ".")
            clean.append([_int_in(v, -127, 127, "Bank offset") for v in row])
        for b, row in zip(file_banks, clean):
            for k, v in zip(b["keys"], row):
                if "numOffset" in k or v != 0:
                    k["numOffset"] = v
        if banks is not None:
            new_banks = _clean_banks(banks, set(by_id))
            if new_banks:
                vdata["banks"] = new_banks
            else:
                vdata.pop("banks", None)
    return {"entry": ent, "ctl": data if controls else None, "view": vdata}


def _plan_all(devices):
    if not isinstance(devices, list) or not devices:
        raise ValueError("No number edits were given.")
    plans, seen = [], set()
    for d in devices:
        if not isinstance(d, dict):
            raise ValueError("A number edit is not an object.")
        dev = d.get("device")
        if _device_key(dev) in seen:
            raise ValueError("The same controller is listed twice: " + str(dev))
        seen.add(_device_key(dev))
        plans.append((d, _plan_device(dev, d.get("controls") if d.get("controls") is not None else [], d.get("offsets"), d.get("banks"))))
    return plans


def filter_numbers(devices):
    """2026-12-14 save overhaul. -> (devices that are fine, [(what, why)] for every entry that is not). Each control entry
    and each bank-offset list is checked on its own, so one bad number costs that number only. Nothing is written."""
    bad = []
    if not devices:
        return None, bad
    if not isinstance(devices, list):
        return None, [("all of them", "the number edits are not in the expected shape")]
    clean, seen = [], set()
    for d in devices:
        if not isinstance(d, dict):
            bad.append(("an entry", "it is not in the expected shape"))
            continue
        dev = d.get("device")
        key = _device_key(dev)
        if key is None:
            bad.append((str(dev), "no controller file for this device"))
            continue
        if key in seen:
            bad.append((str(dev), "the same controller is listed twice"))
            continue
        ctrls = d.get("controls") if d.get("controls") is not None else []
        if not isinstance(ctrls, list):
            bad.append((str(dev), "its number edits are not a list"))
            continue
        good = []
        for e in ctrls:
            try:
                _plan_device(dev, [e], None)
            except (ValueError, OSError, json.JSONDecodeError) as ex:
                bad.append((f"{dev} / {e.get('id') if isinstance(e, dict) else '?'}", str(ex)))
                continue
            good.append(e)
        offs = d.get("offsets")
        if offs is not None:
            try:
                _plan_device(dev, [], offs)
            except (ValueError, OSError, json.JSONDecodeError) as ex:
                bad.append((f"{dev} / bank offsets", str(ex)))
                offs = None
        bks = d.get("banks")
        if bks is not None:
            try:
                _plan_device(dev, [], None, bks)
            except (ValueError, OSError, json.JSONDecodeError) as ex:
                bad.append((f"{dev} / banks", str(ex)))
                bks = None
        if good or offs is not None or bks is not None:
            seen.add(key)
            clean.append(dict(d, controls=good, offsets=offs, banks=bks))
    return (clean or None), bad


def check_numbers(devices):
    """Validate number edits exactly like save_numbers_batch, but write nothing. Raises ValueError."""
    _plan_all(devices)
    return True


def save_numbers_batch(devices):
    """All-or-nothing: write the number edits of several devices.
    devices: [{device, controls: [{id, type, number, channel}], offsets: None | [[numOffset per key] per bank]}].
    Everything is validated (and every new file built) before the first file is touched. The old files are kept
    as *.bak.tecontroller. Returns {ok, files: [names written], backups: [names], controls: n, devices: n}."""
    plans = _plan_all(devices)
    out = {"ok": True, "files": [], "backups": [], "controls": 0, "devices": len(plans)}
    for d, plan in plans:
        if plan["ctl"] is not None or plan["view"] is not None:
            name = CF.write(plan["entry"], plan["ctl"], plan["view"])
            out["files"].append(name)
            out["backups"].append(name[:-len(CF.EXT)] + ".bak" + CF.EXT)
        out["controls"] += len(d.get("controls") or [])
    return out


def save_numbers(device, control_id, msg_type, number, channel, offsets=None):
    """Write message {type, number, channel} of one control into app/controllers/<device>.json.
    offsets (optional): one list per bank of the view file, one numOffset per bank key (key 0 = bank A has none);
    written into the view part of controllers/<device>.tecontroller -> banks[i].keys[k].numOffset.
    Everything is validated before anything is written. Other keys stay; the old file is kept as *.bak.tecontroller.
    (The editor's own save uses save_numbers_batch; this one-control form is kept for scripts and tests.)"""
    r = save_numbers_batch([{"device": device, "controls": [{"id": control_id, "type": msg_type, "number": number, "channel": channel}],
                             "offsets": offsets}])
    out = {"ok": True, "file": r["files"][0], "backup": r["backups"][0]}
    if offsets is not None:
        out["viewFile"] = r["files"][0]
    return out


def fresh_data(device_names):
    """Views + pictures read from disk right now (the iframe asks for these, so it never shows the page-load copy)."""
    names = visible_names(device_names)
    return {"views": load_views(names), "pictures": load_pictures(names), "menu": controller_menu(device_names)}
