"""21_controller_remap, slice R2: data for the read-only "Controllers" view (window.LP_CTRL).

One record per binding of every `Control Profiles/*` device file, with the raw trigger decoded and every
action target resolved to plain words and the page it sits on. Controller pictures come from
app\\controllers\\*.json. Nothing here writes anything.
"""
import json
import plistlib
import re
from pathlib import Path

import lp_core
import profile_ops  # 25_fixes: MIDI devices for a first profile
from lp_push05 import _effect_name

CONTROLLER_DIR = Path(__file__).parent.parent.parent / "controllers"
# a part of the "Device Name" Loopy writes -> the picture file
DEVICE_FILES = {"apc key 25": "apc_key25_mk2", "nanokontrol2": "nanokontrol2", "mpd232": "mpd232",
                "circuit tracks": "circuit_tracks", "continuum": "haken_slim21"}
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
            pages.append({"id": sid, "n": None, "title": d.get("title") or f"#{sid}", "listed": False})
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
        key = next((v for k, v in DEVICE_FILES.items() if k in device.lower()), None)
        path = CONTROLLER_DIR / f"{key}.json" if key else None
        if not path or not path.is_file():
            continue
        d = json.loads(path.read_text(encoding="utf-8"))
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


def view_file(device):
    """'APC Key 25 mk2 Control' -> app/controllers/apc_key25_mk2_view.json (or None)."""
    key = next((v for k, v in DEVICE_FILES.items() if k in str(device).lower()), None)
    return CONTROLLER_DIR / f"{key}_view.json" if key else None


def load_views(device_names):
    """R6: photo, shapes (percent of the photo), can't-map keys and layers per controller."""
    out = {}
    for device in device_names:
        path = view_file(device)
        if path and path.is_file():
            try:
                out[device] = json.loads(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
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
        items = [{k: it.get(k) for k in ("kind", "id", "label", "color", "frame", "options", "gestures", "group")}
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
                found.append({"id": t["id"], "why": "same name and colour"})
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
    return {"pages": pages, "bindings": bindings, "targets": targets, "files": files, "switchRefs": switch_refs,
            "midiDevices": midi,
            "twins": _twins(p, referenced, targets, screen),
            "pictures": load_pictures(devices),
            # R6 (Controllers v2): page frames, page -> profile links, photo + shapes per controller
            "layout": _layout_pages(p), "pageLinks": page_links(p.profile_bytes), "views": load_views(devices)}


def script_tag(p):
    return "<script>window.LP_CTRL = " + json.dumps(build(p), ensure_ascii=False).replace("</", "<\\/") + ";</script>"


# ------------------------------------------------------------------ R6: the Controllers v2 page
_V2 = Path(__file__).parent
_SHAPE_TYPES = ("button", "encoder", "fader")
_SAFE_IMG = re.compile(r"^[A-Za-z0-9_.\- ]+\.(?:jpg|jpeg|png)$")


def v2_page():
    """The iframe page: ctrl_v2.html with its css + js inlined. The data comes from the parent page."""
    html = (_V2 / "ctrl_v2.html").read_text(encoding="utf-8")
    return (html.replace("<!--CSS-->", (_V2 / "ctrl_v2.css").read_text(encoding="utf-8"))
                .replace("<!--JS-->", (_V2 / "ctrl_v2.js").read_text(encoding="utf-8")))


def image_path(name):
    """A controller photo by file name, or None (no folders, no odd characters)."""
    if not isinstance(name, str) or not _SAFE_IMG.match(name):
        return None
    path = CONTROLLER_DIR / "images" / name
    return path if path.is_file() else None


def save_shapes(device, shapes, crop=None, hidden=None):
    """Write the edited shapes (and crop) into app/controllers/<key>_view.json.
    Only 'shapes', 'crop' and 'hidden' change; the old file is kept as <key>_view.bak.json.
    Every number is a percent of the photo (0-100).
    hidden: None = leave the file's "hidden" list alone; a list = the ids of deleted shapes. A deleted shape keeps its place in
    "shapes" (Restore brings it back) and its control stays in <key>.json with its MIDI numbers: only the picture hides it."""
    path = view_file(device)
    if not path or not path.is_file():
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
    data = json.loads(path.read_text(encoding="utf-8"))
    if crop is not None:
        if not isinstance(crop, dict) or any(not isinstance(crop.get(k), (int, float)) for k in ("x", "y", "w", "h")):
            raise ValueError("Bad crop.")
        data["crop"] = {k: round(float(crop[k]), 3) for k in ("x", "y", "w", "h")}
    bak = path.with_name(path.stem + ".bak.json")
    bak.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    data["shapes"] = clean
    if hidden is not None:
        if hidden:
            data["hidden"] = hidden
        else:
            data.pop("hidden", None)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"ok": True, "file": path.name, "count": len(clean), "backup": bak.name,
            "hidden": data.get("hidden", [])}


# ------------------------------------------------------------------ MIDI numbers (Controllers page, "Save numbers")
_MSG_TYPES = ("note", "cc")


def _device_key(device):
    return next((v for k, v in DEVICE_FILES.items() if k in str(device).lower()), None)


def _indent_of(text):
    """The indent a JSON file already uses (first indented line), so a save does not reformat the file."""
    m = re.search(r"^\n?[^\n]*\n( +)\S", text)
    return len(m.group(1)) if m else 1


def _int_in(v, lo, hi, what):
    if isinstance(v, str) and re.fullmatch(r"-?\d+", v.strip()):
        v = int(v)
    if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
        raise ValueError(what + " must be a whole number from %d to %d." % (lo, hi))
    return v


def _plan_device(device, controls, offsets):
    """Validate one device's number edits and build the new file texts. Nothing is written.
    controls: [{id, type, number, channel}] (a later entry for the same id wins). offsets: None or one list per bank."""
    key = _device_key(device)
    path = CONTROLLER_DIR / f"{key}.json" if key else None
    if not path or not path.is_file():
        raise ValueError("No controller file for this device: " + str(device))
    if not isinstance(controls, list):
        raise ValueError("Number edits of " + str(device) + " must be a list.")
    text = path.read_text(encoding="utf-8")
    data = json.loads(text)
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
    vpath = view_file(device)
    vtext = vdata = None
    if offsets is not None:
        if not vpath or not vpath.is_file():
            raise ValueError("This controller has no banks.")
        vtext = vpath.read_text(encoding="utf-8")
        vdata = json.loads(vtext)
        banks = vdata.get("banks") or []
        if not isinstance(offsets, list) or len(offsets) != len(banks):
            raise ValueError("Bank offsets do not match the banks of this controller.")
        clean = []
        for b, row in zip(banks, offsets):
            keys = b.get("keys") or []
            if not isinstance(row, list) or len(row) != len(keys):
                raise ValueError("Bank offsets do not match the keys of bank " + str(b.get("name")) + ".")
            clean.append([_int_in(v, -127, 127, "Bank offset") for v in row])
        for b, row in zip(banks, clean):
            for k, v in zip(b["keys"], row):
                if "numOffset" in k or v != 0:
                    k["numOffset"] = v
    plan = {"path": path, "old": text,
            "new": json.dumps(data, ensure_ascii=False, indent=_indent_of(text)) if controls else None}
    if vdata is not None:
        plan["vpath"], plan["vold"] = vpath, vtext
        plan["vnew"] = json.dumps(vdata, ensure_ascii=False, indent=_indent_of(vtext))
    return plan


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
        plans.append((d, _plan_device(dev, d.get("controls") if d.get("controls") is not None else [], d.get("offsets"))))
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
        if key is None or not (CONTROLLER_DIR / f"{key}.json").is_file():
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
        if good or offs is not None:
            seen.add(key)
            clean.append(dict(d, controls=good, offsets=offs))
    return (clean or None), bad


def check_numbers(devices):
    """Validate number edits exactly like save_numbers_batch, but write nothing. Raises ValueError."""
    _plan_all(devices)
    return True


def save_numbers_batch(devices):
    """All-or-nothing: write the number edits of several devices.
    devices: [{device, controls: [{id, type, number, channel}], offsets: None | [[numOffset per key] per bank]}].
    Everything is validated (and every new file text built) before the first file is touched. The old files are kept
    as *.bak.json. Returns {ok, files: [names written], backups: [names], controls: n, devices: n}."""
    plans = _plan_all(devices)
    out = {"ok": True, "files": [], "backups": [], "controls": 0, "devices": len(plans)}
    for d, plan in plans:
        for tag in ("", "v"):
            if tag + "new" not in plan or plan[tag + "new"] is None:
                continue
            path = plan[tag + "path"] if tag else plan["path"]
            bak = path.with_name(path.stem + ".bak.json")
            bak.write_text(plan[tag + "old"], encoding="utf-8")
            path.write_text(plan[tag + "new"], encoding="utf-8")
            out["files"].append(path.name)
            out["backups"].append(bak.name)
        out["controls"] += len(d.get("controls") or [])
    return out


def save_numbers(device, control_id, msg_type, number, channel, offsets=None):
    """Write message {type, number, channel} of one control into app/controllers/<device>.json.
    offsets (optional): one list per bank of the view file, one numOffset per bank key (key 0 = bank A has none);
    written into controllers/<device>_view.json -> banks[i].keys[k].numOffset.
    Everything is validated before anything is written. Other keys stay; the old files are kept as *.bak.json.
    (The editor's own save uses save_numbers_batch; this one-control form is kept for scripts and tests.)"""
    r = save_numbers_batch([{"device": device, "controls": [{"id": control_id, "type": msg_type, "number": number, "channel": channel}],
                             "offsets": offsets}])
    out = {"ok": True, "file": r["files"][0], "backup": r["backups"][0]}
    if offsets is not None:
        out["viewFile"] = r["files"][1]
    return out


def fresh_data(device_names):
    """Views + pictures read from disk right now (the iframe asks for these, so it never shows the page-load copy)."""
    return {"views": load_views(device_names), "pictures": load_pictures(device_names)}
