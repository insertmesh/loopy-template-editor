"""05_actions: the shared Push, extended to actions and new / deleted widgets.
06.2: extended to mixer objects (slice 1: delete an effect).

push(path, token, payload) with payload = {edits, actions, added, deleted, mixer} (see 05_actions\\PAGE_SPEC.md §1
and 06_bulk\\BULK.md -> 06.2).
Pipeline (same as 04): build check -> stale check -> compute everything (refusals leave no backup)
-> backup -> write temp file -> validate -> replace.

Mixer (06.2): payload["mixer"] = the page's E.mx ({p, add, del, refs, order}).
- slice 1: only an Effect can be deleted - the objects row goes and the {"_type":"Effect","_value":id}
  reference is removed from every list that holds it (each strip's preFaderEffects / postFaderEffects,
  Project.effects). Deleting creates no ids, so meta.sequence is not touched.
- slice 2: an Effect can be added as a byte copy of an existing instance's row; its id is meta.sequence + 1
  and meta.sequence is raised.
- slice 3: a whitelisted field of an object (MX_PATCH_TYPES), a whole effect slot list, or a plugin swap
  (blobFrom) can be patched into an existing row.
- slice 4: Project.mixerChannelsOrder can be rewritten - a permutation of all strips of the project (lp_names.strip_order).
Everything outside those is refused, so nothing is silently dropped. Actions that target a deleted effect
are left as they are (ghost targets, like Loopy) - 06.3 re-points them.

Write-back rules (approved by Samuel 2026-11-18, 05_actions\\ACTIONS.md §2):
- per widget and gesture: existing binding replaced in place; new gesture appended at the end; gesture
  without actions removed. Untouched bindings keep their original text bytes.
- new widget: id = meta.sequence + 1 ...; meta.sequence raised; id appended to its page's Scene.widgets.
  Duplicate = copy of the source's JSON; brand-new = built-in template per type.
- deleted widget: row removed, removed from Scene.widgets, its bindings removed, actions whose Subject
  points at it ("Trigger Widget" #id) removed in every profile (empty bindings removed), attached text
  labels (TextWidget.anchor) deleted with it.
- clips (tracks) are never created or deleted here.
- overlaps: a widget/clip moved, resized or added must not overlap another (text widgets ignored).
"""
import base64
import copy
import json
import math
import os
import plistlib
import re
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

import lp_core
import lpproj_zip
import lp_plist
import lp_names
import lp_targets
import mx_delete
from lp_core import PushError, HardStop, WholeStop, Gone, NothingToWrite, ref, refs, WIDGET_TYPES
import decode_actions  # gesture words in the report lines
import hw_set  # 21_controller_remap R3
RE_RETRIG = re.compile(r"^(?:[a-z]:)?[89abc][0-9a-f][0-7][0-9a-f](?:[0-7][0-9a-f])?(?:#[0-9a-f]+)?$")   # v0.19 build F: a controller trigger as the page writes it
import profile_ops  # 21_controller_remap R4
import save_points  # 23_save_points
import structure_check  # v0.20.007 TE-143: projects of other Loopy versions
import save_flow  # 2026-12-14 save flow: archive, versions, history
import save_resilient  # 2026-12-14 save overhaul: one bad item is skipped, the rest is written

KIND2TYPE = {v: k for k, v in WIDGET_TYPES.items()}
CORE_KEYS = ("Identifier", "Parameters", "Subject", "Timing")


# ------------------------------------------------------------------ helpers
def _wref(typ, oid):
    return '{"_type":"%s","_value":%d}' % (typ, oid)


def _effect_name(d):
    """The plugin name Loopy stores inside the effect's base64 plist (same read as make_mixer_js.effect())."""
    dr = d.get("dictionaryRepresentation")
    try:
        p = plistlib.loads(base64.b64decode(dr["_value"]))
        c = (p.get("Components") or [{}])[0]
        return c.get("Title") or c.get("Name") or ""
    except Exception:
        return ""


RE_REF = re.compile(r'\{"_type":"\w+","_value":\d+\}')


def _strip_refs(raw, key, drop):
    """Remove {_type, _value: <id in drop>} entries from raw's "key":[...] list (byte-exact text edit).
    Returns the new bytes, or None when there is nothing to remove (key absent / no hit)."""
    tag = ('"%s":[' % key).encode()
    n = raw.count(tag)
    if n == 0:
        return None
    if n != 1:
        raise HardStop(f"{key} found {n} times in one object")
    i = raw.index(tag)
    j = raw.index(b"]", i)
    body = raw[i + len(tag):j].decode("utf-8")
    items = RE_REF.findall(body)
    if ",".join(items) != body:
        raise HardStop(f"{key} list has an unexpected layout")
    keep = [x for x in items if int(re.search(r"(\d+)\}$", x).group(1)) not in drop]
    if keep == items:
        return None
    out = raw[:i + len(tag)] + ",".join(keep).encode() + raw[j:]
    json.loads(out)
    return out


def _reorder_refs(raw, key, order):
    """Put the references of raw's "key":[...] list in the order of `order` (a list of ids; an id that is not in the list is
    skipped, a reference that is not named stays after the named ones in its old order). Byte-exact text edit.
    Returns the new bytes, or None when the order does not change."""
    tag = ('"%s":[' % key).encode()
    n = raw.count(tag)
    if n != 1:
        raise HardStop(f"{key} found {n} times in one object (expected 1)")
    i = raw.index(tag)
    j = raw.index(b"]", i)
    body = raw[i + len(tag):j].decode("utf-8")
    items = RE_REF.findall(body)
    if ",".join(items) != body:
        raise HardStop(f"{key} list has an unexpected layout")
    by_id = {int(re.search(r"(\d+)\}$", x).group(1)): x for x in items}
    first = [by_id[o] for o in order if o in by_id]
    new = first + [x for x in items if x not in first]
    if new == items:
        return None
    out = raw[:i + len(tag)] + ",".join(new).encode() + raw[j:]
    json.loads(out)
    return out


def _append_refs(raw, key, nids):
    """Append {"_type":"Effect","_value":n} refs to the END of raw's "key":[...] list (byte-exact text edit)."""
    tag = ('"%s":[' % key).encode()
    n = raw.count(tag)
    if n != 1:
        raise HardStop(f"{key} found {n} times in one object (expected 1)")
    i = raw.index(tag)
    j = raw.index(b"]", i)
    body = raw[i + len(tag):j].decode("utf-8")
    if ",".join(RE_REF.findall(body)) != body:
        raise HardStop(f"{key} list has an unexpected layout")
    add = ",".join(_wref("Effect", x) for x in nids)
    out = raw[:i + len(tag)] + ((body + "," + add) if body else add).encode() + raw[j:]
    json.loads(out)
    return out


# ------------------------------------------------------------------ 06.2 slice 3: byte-exact field edits
def _value_end(raw, i):
    """Index just past the JSON value that starts at i (object, array, string or literal)."""
    c = raw[i:i + 1]
    if c in (b"{", b"["):
        depth, j, instr, esc = 0, i, False, False
        while j < len(raw):
            ch = raw[j:j + 1]
            if instr:
                if esc:
                    esc = False
                elif ch == b"\\":
                    esc = True
                elif ch == b'"':
                    instr = False
            elif ch == b'"':
                instr = True
            elif ch in (b"{", b"["):
                depth += 1
            elif ch in (b"}", b"]"):
                depth -= 1
                if depth == 0:
                    return j + 1
            j += 1
        raise HardStop("unterminated value")
    if c == b'"':
        j, esc = i + 1, False
        while j < len(raw):
            ch = raw[j:j + 1]
            if esc:
                esc = False
            elif ch == b"\\":
                esc = True
            elif ch == b'"':
                return j + 1
            j += 1
        raise HardStop("unterminated string")
    j = i
    while j < len(raw) and raw[j:j + 1] not in (b",", b"}", b"]"):
        j += 1
    return j


def _set_field(raw, key, text):
    """Replace the value of "key" (exactly one occurrence) or add the key before the closing brace."""
    tag = ('"%s":' % key).encode()
    n = raw.count(tag)
    if n == 0:
        if not raw.rstrip().endswith(b"}"):
            raise HardStop(f"cannot add the field {key}")
        i = raw.rstrip().rfind(b"}")
        out = raw[:i] + b"," + tag + text.encode() + raw[i:]
    elif n > 1:
        raise HardStop(f"{key} found {n} times in one object")
    else:
        i = raw.index(tag) + len(tag)
        out = raw[:i] + text.encode() + raw[_value_end(raw, i):]
    json.loads(out)
    return out


def _del_field(raw, key):
    """Remove "key":value from raw (and one comma). Returns raw when the key is absent."""
    tag = ('"%s":' % key).encode()
    n = raw.count(tag)
    if n == 0:
        return raw
    if n > 1:
        raise HardStop(f"{key} found {n} times in one object")
    i = raw.index(tag)
    end = _value_end(raw, i + len(tag))
    if raw[i - 1:i] == b",":
        out = raw[:i - 1] + raw[end:]
    elif raw[end:end + 1] == b",":
        out = raw[:i] + raw[end + 1:]
    else:
        out = raw[:i] + raw[end:]
    json.loads(out)
    return out


def _set_ref_list(raw, key, ids, typ="Effect"):
    """Rewrite raw's "key":[...] ref list as exactly ids (byte-exact; adds the key when it is absent)."""
    tag = ('"%s":[' % key).encode()
    n = raw.count(tag)
    new = ",".join(_wref(typ, x) for x in ids)
    if n == 0:
        return _set_field(raw, key, "[" + new + "]")
    if n != 1:
        raise HardStop(f"{key} found {n} times in one object")
    i = raw.index(tag)
    j = raw.index(b"]", i)
    body = raw[i + len(tag):j].decode("utf-8")
    if ",".join(RE_REF.findall(body)) != body:
        raise HardStop(f"{key} list has an unexpected layout")
    out = raw[:i + len(tag)] + new.encode() + raw[j:]
    json.loads(out)
    return out


# --- 2026-11-22: colour delete / move: byte-exact re-point or drop of references -------------------
# A confirmed colour delete stages {"id", "mode", "to"}. Two things must change in Project.sqlite:
# (1) every reference to the deleted Group (source targets, monitor targets, MIDI source group, ...)
#     is dropped ("delete") or re-pointed to the surviving Group ("move");
# (2) every reference to a deleted clip row (Scene.tracks, Sequence.sequenceTracks, ...) is dropped.
# The helpers below handle a plain array, a {"_type":"Set","_value":[...]} wrapper and a single ref.
REF_OBJ = re.compile(r'\{"_type":"\w+","_value":-?\d+(?:,[^{}]*)?\}')
REF_ID = re.compile(r'"_type":"(\w+)","_value":(-?\d+)')


def _map_ref_list(items, mapping, types, strict):
    """Map a list of ref-object strings. mapping: old id -> None (drop) | (new type, new id)."""
    out, changed = [], False
    for x in items:
        m = REF_ID.search(x)
        if not m:
            if strict:
                raise HardStop(f"color delete: cannot read a reference {x!r}")
            out.append(x)
            continue
        t, v = m.group(1), int(m.group(2))
        if (types is None or t in types) and v in mapping:
            rep = mapping[v]
            changed = True
            if rep is None:
                continue
            nt, nv = rep
            x = re.sub(r'"_type":"\w+"', '"_type":"%s"' % nt, x, count=1)
            x = re.sub(r'"_value":-?\d+', '"_value":%d' % nv, x, count=1)
        out.append(x)
    return out, changed


def _touch_refs(raw, key, mapping, types=None, strict=True):
    """Byte-exact drop / re-point of refs in raw's "key". Returns new bytes, or None when nothing
    changed. A single ref mapped to None is removed as a whole field; a single ref re-pointed keeps
    its other fields (e.g. _weak). `strict` fails closed on an unexpected layout (used for named keys)."""
    tag = ('"%s":' % key).encode()
    n = raw.count(tag)
    if n == 0:
        if strict:
            raise HardStop(f"color delete: {key} is missing in this object")
        return None
    if n != 1:
        raise HardStop(f"color delete: {key} found {n} times in one object")
    i = raw.index(tag) + len(tag)
    c = raw[i:i + 1]
    if c == b"[":
        j = raw.index(b"]", i)
        body = raw[i + 1:j].decode("utf-8")
        items = REF_OBJ.findall(body)
        if ",".join(items) != body:
            if strict:
                raise HardStop(f"color delete: {key} list has an unexpected layout")
            return None
        new, changed = _map_ref_list(items, mapping, types, strict)
        if not changed:
            return None
        out = raw[:i + 1] + ",".join(new).encode("utf-8") + raw[j:]
    elif c == b"{":
        end = _value_end(raw, i)
        body = raw[i:end].decode("utf-8")
        set_head = '{"_type":"Set","_value":['
        if body.startswith(set_head):
            k = raw.index(b"]", i + len(set_head))
            inner = raw[i + len(set_head):k].decode("utf-8")
            items = REF_OBJ.findall(inner)
            if ",".join(items) != inner:
                if strict:
                    raise HardStop(f"color delete: {key} Set has an unexpected layout")
                return None
            new, changed = _map_ref_list(items, mapping, types, strict)
            if not changed:
                return None
            out = raw[:i + len(set_head)] + ",".join(new).encode("utf-8") + raw[k:]
        else:
            items = REF_OBJ.findall(body)
            if len(items) != 1 or ",".join(items) != body:
                if strict:
                    raise HardStop(f"color delete: {key} is not a reference")
                return None
            new, changed = _map_ref_list(items, mapping, types, strict)
            if not changed:
                return None
            out = raw[:i] + new[0].encode("utf-8") + raw[end:] if new else _del_field(raw, key)
    else:
        if strict:
            raise HardStop(f"color delete: {key} is not a reference list or a reference")
        return None
    json.loads(out)
    return out if out != raw else None


def _clip_rows(tid, O):
    """Every row owned by clip #tid: the Track, its Layers + their Audio/MIDI segments, and its
    TrackPlaybackSequenceTrack rows + their segments. Both directions of the Layer.track / TPST.track
    link are covered, because Loopy writes the link on the child and sometimes on the parent too."""
    out = {tid}
    if tid not in O or O[tid][0] != "Track":
        return out
    for lid in refs(O[tid][1].get("layers")):
        out.add(lid)
        if lid in O:
            out.update(refs(O[lid][1].get("segments")))
    for oid, (typ, d) in O.items():
        if typ in ("Layer", "TrackPlaybackSequenceTrack") and tid in _refs_of(d.get("track")):
            out.add(oid)
            out.update(_refs_of(d.get("segments")))
    return out


# --- the slice-3 patch whitelist -------------------------------------------------------------------
# Model key (what the page sends) -> which object types may carry it. Evidence: make_mixer_js.py (what the
# mixer model reads) + the T04 sample (which keys each type actually has). Loopy omits false/zero values,
# so a missing key is ADDED rather than refused. Everything else is refused, so nothing is dropped silently.
MX_PATCH_TYPES = {
    "Group":               {"gain", "balance", "muted", "solo", "name", "pre", "post", "color", "volume"},   # 2026-12-15: colour of a colour group
    "AudioBus":            {"gain", "balance", "muted", "solo", "name", "pre", "post"},
    "MasterOutputChannel": {"gain", "balance", "muted", "solo", "pre", "post", "tracksGain"},
    "HardwareAudioSource": {"gain", "balance", "muted", "solo", "name", "pre", "post", "hidden", "monitor",
                            "inputConf", "mutedAuto", "inputGain", "muteAtInput"},   # 2026-11-22 dummy iPad-mic inputs (shape: #11208)
    "PluginAudioSource":   {"gain", "balance", "muted", "solo", "name", "pre", "post", "hidden", "monitor", "blobFrom", "lib", "inputGain", "muteAtInput"},   # blobFrom / lib: the instrument itself is swapped (Find & replace)
    "KeyboardMIDISource":  {"gain", "muted", "solo", "hidden"},
    "CoreMIDISource":      {"gain", "muted", "solo", "name", "hidden"},
    "PluginMIDISource":    {"gain", "muted", "solo", "name", "hidden", "blobFrom", "lib"},
    "GroupMIDISource":     {"gain", "muted", "solo", "hidden"},
    "AudioBusSend":        {"amount", "pos", "bus"},
    "Effect":              {"on", "hidden", "blobFrom", "dropResource", "lib"},
}
MX_FILE_KEY = {"gain": "gain", "balance": "balance", "muted": "muted", "solo": "solo", "on": "enabled",
               "amount": "amount", "pos": "position", "bus": "bus",
               "pre": "preFaderEffects", "post": "postFaderEffects", "hidden": "hidden",
               "monitor": "monitor", "inputConf": "inputConfigurations", "mutedAuto": "mutedAutomatically", "color": "color",
               "volume": "volume", "inputGain": "inputGain", "tracksGain": "tracksGain", "muteAtInput": "mixerMuteControlsInput"}   # 2026-11-22 stage 06 routing: input monitoring on/off
MX_GAINS = ("gain", "volume", "inputGain", "tracksGain")   # linear factors: 0 = silent, 15.8489 = +24 dB
MX_RANGE = {**{k: (0.0, 16.0) for k in MX_GAINS}, "balance": (-1.0, 1.0), "amount": (0.0, 1.0)}


def _name_key(typ, d):
    """The file key a strip's display name lives in (Group/MIDI device: name; bus / hardware input / AUv3 instrument / MIDI plugin: title)."""
    if typ in ("AudioBus", "HardwareAudioSource", "PluginAudioSource", "PluginMIDISource"):
        return "title"
    return "name" if "name" in d else ("title" if "title" in d else "name")


def _file_key(typ, d, mk):
    return _name_key(typ, d) if mk == "name" else MX_FILE_KEY[mk]


def _id_list(v):
    if not isinstance(v, (list, tuple)):
        raise PushError("mixer: an effect slot list must be a list of object ids")
    out = []
    for x in v:
        if isinstance(x, bool):
            raise PushError("mixer: an effect slot list must contain object ids")
        try:
            out.append(int(x))
        except (TypeError, ValueError):
            raise PushError(f"mixer: bad id {x!r} in an effect slot list")
    return out


def _patch_text(typ, d, mk, value, O):
    """JSON text for one whitelisted field value, in Loopy's style."""
    if mk == "name":
        if not isinstance(value, str) or not value.strip() or len(value) > 100:
            raise PushError("mixer: a name must be a non-empty string (max 100 characters)")
        return lp_core.json_str(value.strip())
    if mk == "color":
        cur = d.get("color")
        alpha = "1"
        if isinstance(cur, dict) and isinstance(cur.get("_value"), list) and len(cur["_value"]) == 4:
            alpha = lp_core.col_num(cur["_value"][3])
        if not isinstance(value, str):
            raise PushError(f"mixer: bad color {value!r}")
        return _color_json(value, alpha)
    if mk == "inputConf":
        if not isinstance(value, dict) or not value or not all(
                isinstance(k, str) and isinstance(v, str) and k for k, v in value.items()):
            raise PushError("mixer: inputConf must be null (remove) or a non-empty {device: channels} map")
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    if mk in ("muted", "solo", "on", "hidden", "monitor", "mutedAuto", "muteAtInput"):
        if not isinstance(value, bool):
            raise PushError(f"mixer: {mk} must be true or false")
        return "true" if value else "false"
    if mk == "pos":
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 3:
            raise PushError("mixer: a send position must be a whole number 0..3")
        return str(value)
    if mk in MX_RANGE:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise PushError(f"mixer: {mk} must be a number")
        lo, hi = MX_RANGE[mk]
        if not lo <= float(value) <= hi:
            raise PushError(f"mixer: {mk} {value} is outside {lo}..{hi}")
        return lp_core.num(value)
    if mk == "bus":
        try:
            bid = int(value)
        except (TypeError, ValueError):
            raise PushError("mixer: a send's bus must be an object id")
        if bid not in O or O[bid][0] != "AudioBus":
            raise PushError(f"mixer: #{value} is not a bus in this file")
        return _wref("AudioBus", bid)
    raise PushError(f"mixer: {mk!r} is not a writable field")


# 15_plugin_browser (iPad P15 A4/A8, 2026-12-07): every AUv3 effect's stored state holds ONE instance id
# (Components/0/Identifier, "<seconds since 2001>-<UUID>"). Loopy treats two rows with the same id as ONE
# shared instance (same letter, every change on both). So each new instance gets a fresh id of the SAME length,
# swapped in place in the binary plist: every other byte of the state stays as it was.
RE_INSTANCE = re.compile(rb"\d{9}-[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}")
RE_DICTREP = re.compile(rb'"dictionaryRepresentation":\{"_type":"Data","_value":"([^"]*)"\}')


def _fresh_state(data, what="plugin state"):
    """(bytes with a fresh instance id, old id, new id); (data, None, None) when the state holds no id
    (built-in effects). Refuses an ambiguous state (several ids or one id twice)."""
    ids = set(RE_INSTANCE.findall(data))
    if not ids:
        return data, None, None
    old = ids.pop()
    if ids or data.count(old) != 1:
        raise HardStop(f"{what}: its plugin state holds more than one instance id; a copy would not be "
                        "independent. Nothing written.")
    new = ("%d-%s" % (int(datetime.now().timestamp()) - 978307200, str(uuid.uuid4()).upper())).encode()
    if len(new) != len(old):
        raise HardStop(f"{what}: a fresh instance id would change the state's length. Nothing written.")
    out = data.replace(old, new)
    if data.startswith(b"bplist"):
        if RE_INSTANCE.sub(b"#", plistlib.dumps(plistlib.loads(out), fmt=plistlib.FMT_XML)) !=                 RE_INSTANCE.sub(b"#", plistlib.dumps(plistlib.loads(data), fmt=plistlib.FMT_XML)):
            raise HardStop(f"{what}: the state did not read back after the instance id swap. Nothing written.")
    return out, old.decode(), new.decode()


def _fresh_inline(raw, what="plugin state"):
    """The same for an inline dictionaryRepresentation (base64 in the row). Returns (raw, (old, new) | None)."""
    m = RE_DICTREP.search(raw)
    if not m:
        return raw, None
    enc = m.group(1)
    esc = b"\/" in enc
    data = base64.b64decode(enc.replace(b"\/", b"/"))
    out, old, new = _fresh_state(data, what)
    if old is None:
        return raw, None
    e2 = base64.b64encode(out)
    if esc:
        e2 = e2.replace(b"/", b"\/")
    res = raw[:m.start(1)] + e2 + raw[m.end(1):]
    json.loads(res)
    return res, (old, new)


def _instance_id_of(d, res_bytes=None):
    """The instance id inside an effect row's state (inline or its resource bytes), or None."""
    dr = d.get("dictionaryRepresentation")
    data = base64.b64decode(dr["_value"]) if isinstance(dr, dict) else (res_bytes or b"")
    m = RE_INSTANCE.search(data)
    return m.group().decode() if m else None


STRIP_PLUGIN_KEYS = ("moduleIdentifier", "moduleName", "audioComponentDescription")


def _swap_strip(p, pl, raw, src, what):
    """Swap an instrument / MIDI plugin strip for another plugin of the same strip type: its plugin identity
    (moduleIdentifier, moduleName, audioComponentDescription) and its plugin state are copied from the source
    strip. The strip keeps its own id, moduleUID / audioUnitIdentifier, routing, gain, destinations and
    targets, so every action, send and MIDI destination that points at it keeps working."""
    sd = p.objs[src][1]
    for k in STRIP_PLUGIN_KEYS:
        if k not in sd:
            raise HardStop(f"{what}: the source #{src} has no {k}. Nothing written.")
        raw = _set_field(raw, k, lp_core.json_str(sd[k]))
    raw = _del_field(raw, "state")
    raw = _del_field(raw, "resourcePath")
    if isinstance(sd.get("state"), dict):
        raw = _set_field(raw, "state", json.dumps(sd["state"], separators=(",", ":")))
    elif sd.get("resourcePath"):
        data = _zip_bytes(p, "Resources/" + sd["resourcePath"])
        raw, _rn = _attach_state(p, pl, raw, data, what)
    else:
        raise HardStop(f"{what}: the source #{src} stores no plugin state. Nothing written.")
    return raw


def _swap_plugin(raw, src_raw, drop_resource=False):
    """Copy the source instance's plugin identity into this row: its dictionaryRepresentation (the source
    must carry inline state - a source with a resourcePath is refused before this is called). `resourcePath`
    is removed ONLY when the caller asked for it explicitly (dropResource): that file is the slot's own
    stored plugin state, so dropping it silently would orphan it."""
    tag = b'"dictionaryRepresentation":'
    if src_raw.count(tag) != 1:
        raise HardStop("mixer: the source instance has no single dictionaryRepresentation")
    i = src_raw.index(tag) + len(tag)
    out = _set_field(raw, "dictionaryRepresentation", src_raw[i:_value_end(src_raw, i)].decode("utf-8"))
    if drop_resource:
        out = _del_field(out, "resourcePath")
    return out


def _state_data(row):
    """The decoded inline state of a strip row ({"_type":"Data","_value":base64}), or None."""
    st = row.get("state")
    return base64.b64decode(st["_value"]) if isinstance(st, dict) and isinstance(st.get("_value"), str) else None


def _swap_library(p, pl, raw, typ, old, e, what):
    """Replace the plugin of an existing strip / effect by a plugin library entry: only the plugin identity and its
    state change (as in _swap_strip), the state gets its own instance id; the row keeps its id and everything else.
    A refusal is a PushError: this change is left out, the rest of the save continues."""
    row = json.loads(_row_bytes(e["row"]))
    state = plugin_lib.state_bytes(e) if e.get("resource") else None
    if e.get("resource") and state is None:
        raise PushError(f"mixer: {e['name']!r}: its .moduleState file cannot be found in the library "
                        "(plugin_states) or its source export. Nothing written.")
    if state is not None:
        state = _fresh_state(state, what)[0]
    if typ != "Effect":
        for k in STRIP_PLUGIN_KEYS:
            if k not in row:
                raise PushError(f"{what}: library entry {e['key']!r} has no {k}. Nothing written.")
            raw = _set_field(raw, k, lp_core.json_str(row[k]))
        raw = _del_field(raw, "state")
        raw = _del_field(raw, "resourcePath")
        if state is not None:
            raw, _rn = _attach_state(p, pl, raw, state, what)
        elif "state" in row:
            st, data = dict(row["state"]), _state_data(row)
            if data is not None:
                out, was, _new = _fresh_state(data, what)
                if was is not None:
                    st["_value"] = base64.b64encode(out).decode("ascii")
            raw = _set_field(raw, "state", json.dumps(st, ensure_ascii=False, separators=(",", ":")))
        elif typ == "PluginAudioSource":
            raise PushError(f"{what}: library entry {e['key']!r} has no plugin state. Nothing written.")
    elif state is not None:
        raw = _del_field(raw, "dictionaryRepresentation")
        raw = _del_field(raw, "resourcePath")
        raw, _rn = _attach_state(p, pl, raw, state, what)
    elif "dictionaryRepresentation" in row:
        raw = _del_field(raw, "resourcePath")
        raw = _set_field(raw, "dictionaryRepresentation", json.dumps(row["dictionaryRepresentation"], ensure_ascii=False, separators=(",", ":")))
        raw = _fresh_inline(raw, what)[0]
    else:
        raise PushError(f"{what}: library entry {e['key']!r} has no plugin state. Nothing written.")
    if old.get("resourcePath"):
        pl.res_candidates.add(old["resourcePath"])   # removed unless something (or a save point) still uses it
        pl.res_states.add(old["resourcePath"])
    return raw


def _check_library_swap(objs, res, oid, typ, old, e, todo, bad):
    """validate(): the swapped object holds the library entry's plugin and state, and nothing else about it changed."""
    d = objs[oid][1]
    row = e["row"]
    changed = {"resourcePath", "state"} | set(STRIP_PLUGIN_KEYS) if typ != "Effect" else {"resourcePath", "dictionaryRepresentation"}
    others = {_file_key(typ, old, mk) for mk in todo if mk != "lib"}
    for k in set(old) | set(d):
        if k not in changed and k not in others and old.get(k) != d.get(k):
            bad.append(f"#{oid}: the plugin swap changed {k}")
    if typ != "Effect":
        for k in STRIP_PLUGIN_KEYS:
            if d.get(k) != row.get(k):
                bad.append(f"#{oid}: {k} read back as {d.get(k)!r}, expected the library's")
    norm = lambda b: None if b is None else RE_INSTANCE.sub(b"#", b)
    if e.get("resource"):
        rp = d.get("resourcePath")
        if not rp or rp not in res or rp == old.get("resourcePath"):
            bad.append(f"#{oid}: its new state file is missing or not in Resources.plist")
        elif norm(res[rp]) != norm(plugin_lib.state_bytes(e)):
            bad.append(f"#{oid}: the new state file is not the library's")
        if "state" in d or "dictionaryRepresentation" in d:
            bad.append(f"#{oid}: the old inline state was not removed")
    else:
        if "resourcePath" in d:
            bad.append(f"#{oid}: the reference to the old state file was not removed")
        key = "dictionaryRepresentation" if typ == "Effect" else "state"
        dec = lambda x: base64.b64decode(x["_value"]) if isinstance(x, dict) else None
        if norm(dec(d.get(key))) != norm(dec(row.get(key))):
            bad.append(f"#{oid}: the new plugin state is not the library's")


# ------------------------------------------------------------------ 07_create: new objects
# A payload may create whole objects of the types in CREATE_TYPES and edit the reference lists that
# hold them: create = [{type, uid?, json}] (ids from meta.sequence, like every other new object) and
# refs = [{id, key, op, ref:[type, id-or-uid], index?}] with op append | insert | remove | set.
# A ref list is written byte-exactly and fails closed on an unexpected layout; both encodings are
# handled (a plain array, a {"_type":"Set"} wrapper, or a single reference for op "set").
CREATE_TYPES = {"Project", "Object", "Clock", "Sequence", "Scene", "Group", "Layer", "Track",
                "TrackPlaybackSequenceTrack", "TrackPlaybackSequenceTrackSegment", "AudioSegment", "MIDISegment",
                "ButtonWidget", "SliderWidget", "SteppedDialWidget", "ButtonGridWidget", "TextWidget", "TutorialWidget",
                "RotaryEncoderWidget",
                "XYPadWidget", "ClipSlicerWidget", "AudioBus", "MasterOutputChannel", "Effect", "AudioBusSend",
                "HardwareAudioSource", "PluginAudioSource", "AudioBusAudioSource", "GroupAudioSource",
                "KeyboardMIDISource", "CoreMIDISource", "PluginMIDISource", "GroupMIDISource",
                "GroupMIDIDestination", "AudioUnitMIDIDestination", "PluginMIDIDestination"}

VALUE_TYPES = {"Rect", "Color", "Data", "Value", "Set", "TimeRange", "Point", "Size", "URL", "Date", "UUID",
               "Number", "String", "Bool", "Array", "Dictionary", "LPBeatQuantization", "LPBasicBeatQuantization"}


# ------------------------------------------------------------------ 07.4: semantic completeness per type
# The `always` column of **docs/file-format/new-objects.md §2 "Per-type inventory (34 types)"**, mirrored key by key:
# a new row of that type must carry every key listed for it, or the push is refused and the missing keys are
# named. Nothing is written on a refusal (the check runs in make_plan(), before the backup; create_project()
# checks before it touches the disk, and validate() re-checks the written rows before the file is replaced).
#
# Two deliberate readings of §2, both recorded because §2's column is evidence, not proof:
#   * §2's own caveat is honoured - `muted` / `solo` / `balance` are the keys Loopy **omits at their default**
#     (proven on strips), so they are never required, even where §2's cell happens to list them (Layer /
#     AudioSegment / MIDISegment `balance`; PluginAudioSource, KeyboardMIDISource and GroupMIDISource
#     `muted` / `solo`; HardwareAudioSource `muted`). Only named §2 keys are required - none is invented.
#   * Where §2's cell is a disjunction ("state = `dictionaryRepresentation` (31) **or** `resourcePath` (2)"),
#     the group below requires at least one of the two and the refusal names both.
# `Object` (the key/value store) is the one type whose §2 cell names no fixed keys: it describes
# data-dependent keys (`<ActionType>__<target>_<param>_0`, e.g. `Adjust_Effect_Parameter__4879_9_0`) that
# belong to one project's own actions, so requiring them would tie a row to T04's action ids. It requires none.
# `Project`: §2's `always` cell is its nine scalar keys; the refs it holds are a separate §2 column, and
# `currentScene` is legitimately absent in a project that has no page yet (docs/file-format/create-path.md §3).
REQUIRED_KEYS = {
    "Project": ("version", "storedUserDefaults", "activeControlProfileNames", "mixerCollapsedGroups",
                "mixerCollapsedSections", "mixerScrollOffset", "mixerVisibleCollapsedItems",
                "lastConnectedAudioInterface", "auxiliaryOutputBuses"),
    "Object": (),
    "Clock": ("isDerivedFromInitialLoop", "masterLength", "beatsPerBar", "loopRegionEnabled", "tempo"),
    "Sequence": ("enabled", "hasEnabledLoop", "sequenceTracks"),
    "Scene": ("tracks", "widgets", "title", "rows", "columns", "playGroups", "orientation"),
    "Group": ("speed", "volume", "tracks", "sends", "color", "gain", "inputGain", "rate"),
    "Layer": ("volume", "enabled", "segments", "track"),
    "Track": ("volume", "speed", "layers", "frame", "renderedPitch", "gain", "sends", "loop", "renderedSpeed",
              "rate", "pitch"),
    "TrackPlaybackSequenceTrack": ("track", "segments"),
    "TrackPlaybackSequenceTrackSegment": ("start", "duration"),
    "AudioSegment": ("volume", "enabled", "offset", "duration", "resourceId", "resourceSubregion", "rampStart",
                     "rampEnd", "precedingRampDuration", "followingRampDuration", "originalTempo", "layer"),
    "MIDISegment": ("volume", "enabled", "offset", "duration", "originalLength", "originalTempo",
                    "hasExternalResource", "midiData", "resourceSubregion", "layer"),
    "ButtonWidget": ("frame", "title", "state", "color"),
    "SliderWidget": ("frame", "type", "color"),
    "SteppedDialWidget": ("frame", "color", "title", "count"),
    "ButtonGridWidget": ("frame", "titles", "count", "color"),
    "XYPadWidget": ("frame", "title", "color", "xValue", "yValue", "state"),
    "TextWidget": ("weight", "color", "frame", "title", "size", "autoSizeToContent", "anchorPosition"),
    "ClipSlicerWidget": ("frame", "count", "color", "radioStyle"),
    "TutorialWidget": ("color", "frame", "text", "title"),   # 13_widget_types: real row #148 in the base
    "RotaryEncoderWidget": ("color", "frame"),                # 13_widget_types: real row #139 in the base (frame [2,0,0.5,0.5])
    "AudioBus": ("sends", "title", "gain"),
    "MasterOutputChannel": ("preFaderEffects", "tracksGain", "postFaderEffects", "gain"),
    "Effect": ("hidden", "enabled", "windowVisible", "presentationType",
               ("dictionaryRepresentation", "resourcePath")),
    "AudioBusSend": ("bus", "position"),
    "HardwareAudioSource": ("sends", "gain", "hidden"),
    "PluginAudioSource": ("moduleName", "moduleIdentifier", "moduleUID", "audioUnitIdentifier",
                          "audioComponentDescription", "targets", "outputConfigurations", "gain", "sends"),
    "AudioBusAudioSource": ("sends", "bus", "monitor", "targets", "hidden", "gain"),
    "GroupAudioSource": ("group", "targets", "monitor", "gain"),
    "KeyboardMIDISource": ("hidden", "gain", "windowVisible", "presentationType", "mutedBySolo", "keyboardOffset",
                           "destinations"),
    "CoreMIDISource": ("hidden", "gain", "identifier", "type", "name", "destinations"),
    "PluginMIDISource": ("hidden", "gain", "moduleName", "moduleIdentifier", "moduleUID", "audioUnitIdentifier",
                         "audioComponentDescription", "destinations", "resourcePath"),
    "GroupMIDISource": ("group", "gain", "hidden", "mutedBySolo", "destinations"),
    "GroupMIDIDestination": ("group",),
    "AudioUnitMIDIDestination": ("targetIdentifier",),
    "PluginMIDIDestination": ("targetIdentifier",),
}


def _missing_required(typ, js):
    """The §2 `always` keys the row `js` does not carry, as ready-made names ('key' / 'key' or 'key').
    Refuses a type with no inventory rather than letting it through unread (fail closed)."""
    groups = REQUIRED_KEYS.get(typ)
    if groups is None:
        raise HardStop(f"no key inventory for the type {typ!r} (docs/file-format/new-objects.md §2). Nothing written.")
    return sorted(" or ".join("'%s'" % k for k in (g if isinstance(g, (tuple, list)) else (g,)))
                  for g in groups
                  if not any(k in js for k in (g if isinstance(g, (tuple, list)) else (g,))))


def _map_subj(subj, mapping):
    """G1: replace the page's provisional ids (a new object's uid) in an action's target with the real
    ids, so "#new1" does not end up in the file as a dead link. `mapping` = {uid: real id}."""
    if subj is None or not mapping:
        return subj
    return lp_targets.renamed(str(subj), {str(uid): oid for uid, oid in mapping.items()})


def _map_vals(v, mapping):
    """27_copy_widgets: the G1 mapping for every string inside an action's parameters / extra keys (a copied
    button's Track Merge "Source Track": "#new3" names a clip copied in the same paste)."""
    if not mapping:
        return v
    if isinstance(v, str):
        return _map_subj(v, mapping) if "#" in v else v
    if isinstance(v, list):
        return [_map_vals(x, mapping) for x in v]
    if isinstance(v, dict):
        return {k: _map_vals(x, mapping) for k, x in v.items()}
    return v


RE_PAGE_UID = re.compile(r"(?:mx|new|np|pg|col)\d+q?")   # the page's ids of things that have no number yet


def _drop_dead_new(p, payload):
    """Actions and bindings that point at a NEW thing which is not in this payload at all (it was deleted again before the save)
    are treated like those pointing at a deleted existing thing: the target goes, an action with no target left goes, and every
    one of them is named. -> (payload, [a line per action that changed]).
    A uid the whole payload does create (payload["newUids"]) but this plan does not is left alone: that item was skipped, and
    what needs it is skipped with it and stays pending."""
    add = (payload.get("mixer") or {}).get("add") if isinstance(payload.get("mixer"), dict) else None
    known = {str(u) for u in (payload.get("newUids") or [])} | {str(k) for k in (add or {})}
    known |= {str(x.get("uid")) for k in ("create", "added") for x in (payload.get(k) or []) if isinstance(x, dict)}
    dead = lambda t: any(u not in known for u in _uid_tokens(t))
    lines = []

    def fix(a, who):
        if not isinstance(a, dict):
            return a
        if dead([a.get("p"), a.get("x")]):
            lines.append(f"{who}: {a.get('act') or 'action'} removed, it uses something new that was deleted again")
            return None
        sub = a.get("subj")
        if not dead(sub):
            return a
        left = ",".join(piece for piece, _, i, _ in lp_targets.parse(sub) if i and not (RE_PAGE_UID.fullmatch(i) and i not in known))
        lines.append(f"{who}: {a.get('act') or 'action'} " + ("has one target less" if left else "removed")
                     + ", it pointed at something new that was deleted again")
        return dict(a, subj=left) if left else None

    out = dict(payload)
    actions = {}
    for key, entries in (payload.get("actions") or {}).items():
        who = "actions of " + (save_resilient._obj_name(p, key) if str(key).isdigit() else "a new widget")
        if isinstance(entries, list):
            entries = [dict(e, a=[y for y in (fix(a, who) for a in e.get("a") or []) if y is not None]) if isinstance(e, dict) else e
                       for e in entries]
        actions[key] = entries
    if actions:
        out["actions"] = actions
    hw = []
    for e in payload.get("hw") or []:
        if isinstance(e, dict) and isinstance(e.get("actions"), list):
            e = dict(e, actions=[y for y in (fix(a, "controller mapping") for a in e["actions"]) if y is not None])
        elif isinstance(e, dict) and dead(e.get("subj")):
            x = fix({"subj": e.get("subj"), "act": "controller mapping"}, "controller mapping")
            e = dict(e, subj=x["subj"]) if x else dict(e, **{"del": True})
        hw.append(e)
    if hw:
        out["hw"] = hw
    return out, lines


def _uid_tokens(v):
    """Every '#<editor uid>' (new3, np4, pg1, new3q) left inside a value = a new object's uid that was not mapped."""
    if isinstance(v, str):
        return [u for u in lp_targets.uids(v) if RE_PAGE_UID.fullmatch(u)]
    if isinstance(v, list):
        return [t for x in v for t in _uid_tokens(x)]
    if isinstance(v, dict):
        return [t for x in v.values() for t in _uid_tokens(x)]
    return []


def _refs_of(v):
    """The object ids a value points at. Only _type names that are real object types count - a Rect, a
    Color, a Data or a Value carries a numeric _value list and is NOT a reference (research §2 trap 2).
    A {"_type":"Set"} wrapper is recursed into (research §2 trap 1)."""
    out = []
    vals = [v] if isinstance(v, dict) else (v if isinstance(v, list) else [])
    for r in vals:
        if not (isinstance(r, dict) and "_type" in r and "_value" in r):
            continue
        t = str(r["_type"])
        if t == "Set":
            out += _refs_of(r["_value"])
            continue
        if t in VALUE_TYPES:
            continue
        val = r["_value"]
        for x in (val if isinstance(val, list) else [val]):
            if isinstance(x, dict) and "_value" in x and isinstance(x["_value"], int):
                out.append(x["_value"])
            elif isinstance(x, int) and not isinstance(x, bool):
                out.append(x)
    return out


def _apply_op(items, op, ref_text, index=None, key="?"):
    if op == "append":
        return items + [ref_text]
    if op == "insert":
        if not isinstance(index, int) or not 0 <= index <= len(items):
            raise PushError(f"{key}: 'insert' needs an index between 0 and {len(items)}")
        return items[:index] + [ref_text] + items[index:]
    if op == "remove":
        keep = [x for x in items if x != ref_text]
        if keep == items:
            raise PushError(f"{key}: {ref_text} is not in that list")
        return keep
    raise PushError(f"{key}: bad op {op!r} (append | insert | remove | set)")


def _list_edit(raw, key, op, ref_text, index=None):
    """Insert / remove / set one reference in raw's "key": a plain array, a {"_type":"Set","_value":[...]}
    wrapper, or a single reference (op "set", which adds the key when it is missing). Byte-exact."""
    tag = ('"%s":' % key).encode()
    n = raw.count(tag)
    if n == 0 and op == "set":
        return _set_field(raw, key, ref_text)
    if n != 1:
        raise HardStop(f"{key} found {n} times in one object (expected 1)")
    i = raw.index(tag) + len(tag)
    c = raw[i:i + 1]
    if c == b"[":
        j = raw.index(b"]", i)
        body = raw[i + 1:j].decode("utf-8")
        items = RE_REF.findall(body)
        if ",".join(items) != body:
            raise HardStop(f"{key} list has an unexpected layout")
        out = raw[:i + 1] + ",".join(_apply_op(items, op, ref_text, index, key)).encode() + raw[j:]
    elif c == b"{":
        j = _value_end(raw, i)
        body = raw[i:j]
        set_head = b'{"_type":"Set","_value":['
        if body.startswith(set_head):
            k = raw.index(b"]", i + len(set_head))
            inner = raw[i + len(set_head):k].decode("utf-8")
            items = RE_REF.findall(inner)
            if ",".join(items) != inner:
                raise HardStop(f"{key} Set has an unexpected layout")
            out = raw[:i + len(set_head)] + ",".join(_apply_op(items, op, ref_text, index, key)).encode() + raw[k:]
        elif op == "set":
            out = raw[:i] + ref_text.encode() + raw[j:]
        else:
            raise HardStop(f"{key} is a single reference; only op 'set' works on it")
    else:
        raise HardStop(f"{key} is neither a list nor a reference")
    json.loads(out)
    return out


def _ref_pairs(v):
    """The [(type, value), …] of a reference list or Set (None when v is not a list of references)."""
    if isinstance(v, dict) and v.get("_type") == "Set":
        v = v.get("_value")
    if not isinstance(v, list):
        return None
    out = []
    for x in v:
        if isinstance(x, dict) and "_type" in x and "_value" in x:
            out.append((str(x["_type"]), x["_value"]))
        else:
            return None
    return out


def _no_dangling(objs, extra_ok=()):
    """Every reference in every object must point at an object that exists. Returns a list of problems."""
    problems = []
    for oid, (t, d) in objs.items():
        for k, v in d.items():
            for r in _refs_of(v):
                if r not in objs and r not in extra_ok:
                    problems.append(f"#{oid} ({t}).{k} points at #{r}, which does not exist")
    return problems


def _color_json(hexc, alpha="1"):
    m = re.fullmatch(r"#([0-9a-fA-F]{6})", hexc or "")
    if not m:
        raise PushError(f"bad color {hexc!r}")
    h = m.group(1)
    return '{"_type":"Color","_value":[%s,%s]}' % (",".join(lp_core.col_num(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)), alpha)


def _frame_json(f):
    if len(f) != 4 or not all(isinstance(x, (int, float)) for x in f) or f[2] <= 0 or f[3] <= 0:
        raise PushError(f"bad frame {f!r}")
    return '{"_type":"Rect","_value":[%s]}' % ",".join(lp_core.num(x) for x in f)


def _titles_json(opts):
    return "{" + ",".join('"%d":%s' % (i, lp_core.json_str(str(t))) for i, t in enumerate(opts)) + "}"


def _dial_flags_json(d):
    """build 6: the three stepped-dial settings of a NEW dial, as extra keys (whitelist DIAL_FLAGS only)."""
    out = ""
    for k in lp_core.DIAL_FLAGS:
        if isinstance(d, dict) and k in d:
            v = d[k]
            out += ',"%s":%s' % (k, ("true" if v else "false") if isinstance(v, bool) else str(int(v)))
    return out


def new_widget_json(a):
    """Brand-new widget: key sets copied from widgets Loopy itself wrote in the sample."""
    kind = a.get("kind")
    fr, ti, co = _frame_json(a["frame"]), lp_core.json_str(a.get("label") or ""), _color_json(a.get("color") or "#888888")
    if kind == "button":
        s = '{"frame":%s,"title":%s,"state":0,"color":%s}' % (fr, ti, co)
    elif kind == "slider":
        s = '{"frame":%s,"title":%s,"value":0,"type":%d,"color":%s}' % (fr, ti, 0 if a.get("style") == "dial" else 1, co)
    elif kind == "steppeddial":
        opts = a.get("titles") or a.get("options") or []
        cnt = int(a.get("count") or len(opts) or 8)
        s = '{"frame":%s,"title":%s,"count":%d,"selectedIndex":0%s%s,"color":%s}' % (
            fr, ti, cnt, (',"titles":' + _titles_json(opts[:cnt])) if opts else "", _dial_flags_json(a.get("dial")), co)
    elif kind == "buttongrid":
        opts = a.get("options") or ["1", "2", "3", "4"]
        s = '{"frame":%s,"titles":%s,"count":%d,"title":%s,"color":%s}' % (fr, _titles_json(opts), len(opts), ti, co)
    elif kind == "xypad":
        s = '{"xValue":0,"frame":%s,"state":0,"title":%s,"yValue":0,"color":%s}' % (fr, ti, co)
    elif kind == "clipslicer":
        # the real clip slicer row: radioStyle / frame / count / color (no title)
        s = '{"radioStyle":0,"frame":%s,"count":%d,"color":%s}' % (fr, int(a.get("count") or 8), co)
    elif kind == "tutorial":
        # 13_widget_types: the (i) info widget. Real row #148: text / frame / title / color.
        txt = lp_core.json_str(a.get("text") or "Info")
        s = '{"text":%s,"frame":%s,"title":%s,"color":%s}' % (txt, fr, ti, co)
    elif kind == "rotaryencoder":
        # 13_widget_types: real row #139 has exactly color + frame (no title, no value). Written and
        # drawn as a knob by make_page.py / lp_board.py; it carries no on-screen text of its own.
        s = '{"color":%s,"frame":%s}' % (co, fr)
    elif kind == "text":
        s = '{"weight":1,"color":%s,"frame":%s,"title":%s,"size":14,"autoSizeToContent":false,"anchorPosition":0}' % (co, fr, ti)
    else:
        raise PushError(f"cannot create a new widget of kind {kind!r}")
    json.loads(s)
    return s.encode("utf-8")


def _overlap(f, g):
    return f[0] < g[0] + g[2] - 1e-6 and f[0] + f[2] > g[0] + 1e-6 and f[1] < g[1] + g[3] - 1e-6 and f[1] + f[3] > g[1] + 1e-6


# ------------------------------------------------------------------ grid snapping (iPad finding, 2026-11-21)
# Derived from real build-725 files, not guessed (see EDITOR_CORE.md "Grid snapping"):
# frame components are stored in CELL units - 1.0 = one column (x/w) or one row (y/h) of the page's
# rows x columns grid - and Loopy snaps each component to a QUARTER of a cell (a multiple of 0.25).
# Real Loopy frames in the ground-truth base and in the original/iPad-confirmed exports are all on that
# grid; editor-written frames with arbitrary decimals are not, which is what caused the iPad gaps and
# Mute/Solo overlaps. Snapping on write makes our frames match what Loopy itself would store.
SNAP_STEP = 0.25


def snap_frame(frame):
    """Round x, y, w, h to the nearest quarter cell; keep w/h at least one step so the frame stays valid.
    Idempotent: snap_frame(snap_frame(f)) == snap_frame(f), so repeated pushes never drift."""
    out = []
    for i, v in enumerate(frame):
        s = round(math.floor(float(v) / SNAP_STEP + 0.5) * SNAP_STEP, 6)
        if i >= 2 and s <= 0:          # a tiny editor size must not become a zero/negative frame
            s = SNAP_STEP
        out.append(s)
    return out


def _snap_line(what, old, new):
    return f"{what} frame snapped to Loopy grid (quarter cell): {list(old)} → {new}"


# ------------------------------------------------------------------ number types for actions
def _walk_types(v, path, out, act):
    if isinstance(v, dict):
        for k, x in v.items():
            _walk_types(x, path + "/" + k, out, act)
    elif isinstance(v, list):
        for x in v:
            _walk_types(x, path + "[]", out, act)
    else:
        for key in ((act, path), (None, path)):
            out.setdefault(key, type(v))


def type_map(profiles):
    tm = {}
    for pl in profiles:
        for b in pl.get("Bindings", []):
            for a in b.get("Actions", []):
                act = a.get("Identifier")
                for k, v in a.items():
                    if k not in ("Identifier", "Subject", "Timing"):
                        _walk_types(v, k, tm, act)
    return tm


REAL_PATHS = {"Delay", "Range[]", "Value Range[]", "Time Quantum/value"} | {"Parameters/" + k for k in (
    "Play Quantization", "Stop Quantization", "One Shot Quantization", "Quantization", "Quantum", "Value", "Ramp Duration",
    "Phase Quantum", "Phase Quantum Duration/value", "Transition Duration", "Final Speed Or Rate", "Relative Control Speed",
    "Record Count In", "Record Count In Duration/value", "Crossfade")}


def restore(v, refv, path, act, tm):
    """Give a JSON value from the page back its plist type (JSON can't tell 1 from 1.0)."""
    if v is None:
        # JSON cannot carry -Infinity / +Infinity (JSON.stringify turns them into null): a value that is infinite in the saved
        # action this one came from is taken back from there (2026-12-14: duplicating / pasting an action with Constant -Infinity)
        if isinstance(refv, float) and math.isinf(refv):
            return refv
        raise PushError(f"empty value in action {act!r} ({path})")
    if isinstance(v, bool) or isinstance(v, str):
        return v
    if isinstance(v, (int, float)):
        t = type(refv) if isinstance(refv, (int, float)) and not isinstance(refv, bool) else tm.get((act, path)) or tm.get((None, path))
        if t is None and path in REAL_PATHS:      # Loopy stores these as decimal numbers, also when they are whole
            t = float
        if t is float:
            return float(v)
        if t is int and float(v).is_integer():
            return int(v)
        if t is None and path in ("Parameters/Constant", "Parameters/Constant Alternate"):   # no example in this project: Loopy stores a decimal number
            return float(v)
        return int(v) if isinstance(v, int) else float(v)
    if isinstance(v, list):
        out = []
        for i, x in enumerate(v):
            r = refv[i] if isinstance(refv, list) and i < len(refv) else (refv[0] if isinstance(refv, list) and refv else None)
            out.append(restore(x, r, path + "[]", act, tm))
        return out
    if isinstance(v, dict):
        if "(raw)" in v:
            raise PushError(f"action {act!r} has parameters the editor could not read; refusing to write it")
        return {k: restore(x, refv.get(k) if isinstance(refv, dict) else None, path + "/" + k, act, tm) for k, x in v.items()}
    raise PushError(f"unsupported value {v!r} in action {act!r}")


# actions whose value is a volume or gain in dB (action_options_page.js: teValKind)
DB_ACTIONS = ("Master Volume", "Adjust Metronome Volume")
DB_PARAMETER_ACTIONS = ("Track Parameter", "Group Parameter", "Audio Source Parameter", "Audio Bus Parameter")


def _db_action(act, params):
    return act in DB_ACTIONS or (act in DB_PARAMETER_ACTIONS and params.get("Parameter") in (None, "Volume", "Gain", "Input Gain"))


def build_action(a, entry_b, orig, tm):
    act = a.get("act")
    if not act or not isinstance(act, str):
        raise PushError("an action without a type")
    src = None
    cands = []
    if isinstance(a.get("src"), list) and len(a["src"]) == 2:
        cands.append(tuple(a["src"]))
    if entry_b is not None and a.get("n") is not None:
        cands.append((entry_b, a["n"]))
    for b, n in cands:
        try:
            s = orig[int(b)]["Actions"][int(n) - 1]
        except (IndexError, KeyError, TypeError, ValueError):
            continue
        if s.get("Identifier") == act:
            src = s
            break
    d = mx_delete.clean(copy.deepcopy(src)) if src else {}
    d["Identifier"] = act
    params = dict(a.get("p") or {})
    if _db_action(act, params):   # silent: the page has no -Infinity, it sends null
        params.update({k: float("-inf") for k in ("Constant", "Constant Alternate") if k in params and params[k] is None})
    d["Parameters"] = restore(params, (src or {}).get("Parameters"), "Parameters", act, tm)
    if act == "Set Beats Per Bar" and type(d["Parameters"].get("Constant")) is int:   # Loopy stores 3.0
        d["Parameters"]["Constant"] = float(d["Parameters"]["Constant"])
    subj = a.get("subj")
    if subj:
        d["Subject"] = str(subj)
    else:
        d.pop("Subject", None)
    d["Timing"] = a.get("t") or "Sequential"
    if "x" in a:
        for k in [k for k in d if k not in CORE_KEYS]:
            del d[k]
        for k, v in (a.get("x") or {}).items():
            if k in CORE_KEYS:
                continue
            d[k] = restore(v, (src or {}).get(k), k, act, tm)
    return d


# ------------------------------------------------------------------ 15_plugin_browser: plugins, strips, state files
# MOCKUP.md § v08.1 / v08.2 writer items 1-12. Everything here only PLANS (pl.sql_new / pl.sql_changed /
# pl.res_new); the one Push writes it after the backup, and validate() reads it back.
import secrets
import uuid

import plugin_lib

APPLE_EPOCH = 978307200   # 2001-01-01 UTC: Loopy's instance ids start with seconds since then ("816949413-<UUID>")
RES_NAME = re.compile(r"^[0-9a-f]{16}\.moduleState$")
SOURCE_SECTIONS = ("CoreMIDISource", "KeyboardMIDISource", "PluginMIDISource", "GroupMIDISource", "PluginAudioSource")


def _new_instance_id():
    """A fresh AU instance id in Loopy's shape: <seconds since 2001>-<UPPERCASE UUID> (evidence: Editor_Base
    #118-#127; 816949373 s after 2001-01-01 = 2026-11-21, the export date)."""
    return "%d-%s" % (int(datetime.now().timestamp()) - APPLE_EPOCH, str(uuid.uuid4()).upper())


def _new_res_name(p, pl):
    """A fresh Resources/<16 hex>.moduleState name. Loopy's own names are 16 random lowercase hex digits (not a
    hash of the content: checked on the 3 states in Editor_Base), so a copy gets its own random name."""
    taken = {n[len("Resources/"):] for n in p.names if n.startswith("Resources/")} | {n[len("Resources/"):] for n, _ in pl.res_new}
    while True:
        n = secrets.token_hex(8) + ".moduleState"
        if n not in taken:
            return n


def _zip_bytes(p, name):
    with zipfile.ZipFile(p.zip) as z:
        if name not in z.namelist():
            return None
        return z.read(name)


def _row_bytes(row):
    """A library row (a verbatim object dict) -> compact JSON bytes; explicit nulls are refused (crash invariant)."""
    raw = json.dumps(row, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if b":null" in raw:
        raise HardStop("a library row holds an explicit null, which Loopy does not write. Nothing written.")
    json.loads(raw)
    return raw


def _attach_state(p, pl, raw, data, what):
    """Give a new row its OWN copy of an external plugin state: a fresh file name, the exact bytes, and its
    Resources.plist line (writer items 2, 3, 10). Returns the row with resourcePath set."""
    if data is None:
        raise HardStop(f"{what}: its .moduleState bytes cannot be found (library source file missing?). Nothing written.")
    name = _new_res_name(p, pl)
    pl.res_new.append(("Resources/" + name, data))
    return _set_field(raw, "resourcePath", lp_core.json_str(name)), name


# ------------------------------------------------------------------ round 1: new bus / hardware input placeholder / send
# A new object may be made "like" an existing one: {type, uid, like: "auto" | <id>, json: {...overrides}, soft: {...}}.
# The row starts as a copy of a row Loopy wrote (same type, listed in a Project list, complete for its type); `json` keys are
# always set, `soft` keys only when the copied row has that key (so the key set stays the one Loopy writes).
# "auto" = the most common key set among the project's own rows of that type (ties: the lowest id).
# Loopy leaves out what has its default value, so a row is judged together with the values the page sends, never on its own.
# A project without any row of that type: the new row is NEW_ROW + the values the page sends. Both short forms are rows Loopy wrote:
# a bus without outputConfigurations, and an input of nothing but these keys. An empty outputConfigurations is never written (Loopy
# crashes on it); Loopy fills in the audio connections itself.
NEW_ROW = {"AudioBus": {}, "HardwareAudioSource": {"enabled": True}}
MIXER_SECTION_ORDER = lp_names.STRIP_ORDER   # as seen in Project.mixerChannelsOrder of build 725 files


def _project_listed_ids(O):
    out = set()
    for t, d in O.values():
        if t == "Project":
            for v in d.values():
                out.update(x for x in _refs_of(v) if isinstance(x, int))
    return out


def _like_pick(O, typ, like):
    """The id of the existing row a new `typ` row is copied from (see above); None = this project has none, see NEW_ROW."""
    if like != "auto":
        try:
            lid = int(like)
        except (TypeError, ValueError):
            raise PushError(f"create: 'like' must be \"auto\" or an object id; got {like!r}")
        if lid not in O or O[lid][0] != typ:
            raise PushError(f"create: #{like} is not a {typ} in this file, so a new {typ} cannot be made like it")
        return lid
    live = _project_listed_ids(O)
    cands = [i for i, (t, d) in O.items() if t == typ and i in live]
    if not cands:
        if typ not in NEW_ROW:
            raise PushError(f"this project has no {lp_names.kind_word(typ)} yet that a new one can be made from, so it is not written")
        return None
    from collections import Counter
    shapes = Counter(tuple(sorted(O[i][1])) for i in cands)
    best = max(shapes.values())
    top = sorted(i for i in cands if shapes[tuple(sorted(O[i][1]))] == best)
    plain = [i for i in top if isinstance(O[i][1].get("outputConfigurations"), dict) and O[i][1]["outputConfigurations"]
             and all(v == "" for v in O[i][1]["outputConfigurations"].values())]
    return (plain or top)[0]


def pl_like_keys(p, pl, uid):
    lid = getattr(pl, "obj_like", {}).get(str(uid))
    return set(p.objs[lid][1]) if lid in p.objs else set()


def _place_index(pairs, typ):
    """Where a new strip of type `typ` goes in Project.mixerChannelsOrder: after the last strip of its own section or of an
    earlier one (Loopy's section order, MIXER_SECTION_ORDER); a type that is not in the order list goes to the end."""
    if typ not in MIXER_SECTION_ORDER:
        return len(pairs)
    me = MIXER_SECTION_ORDER.index(typ)
    last = -1
    for i, (t, _) in enumerate(pairs):
        if t in MIXER_SECTION_ORDER and MIXER_SECTION_ORDER.index(t) <= me:
            last = i
    return last + 1


def _group_ref_set(ids, O, what):
    out = []
    for g in ids or []:
        try:
            gid = int(g)
        except (TypeError, ValueError):
            raise PushError(f"{what}: bad color id {g!r}")
        if gid not in O or O[gid][0] != "Group":
            raise PushError(f"{what}: #{g} is not a color in this file")
        out.append(_wref("Group", gid))
    return '{"_type":"Set","_value":[' + ",".join(out) + "]}"


# ------------------------------------------------------------------ TE-163: copies of whole mixer strips
# A create entry {type, uid, copy: {from: <id in the file>}, set: {...}, lists: {...}} is the source row byte for byte (every key, also one the
# editor does not know), then: what `set` names (the editor's own names for the values), a plugin strip's own instance id and state file, and -
# once every new object has its id - its effect / send / MIDI destination lists (`lists`, also on the entries of mixer.add).
COPY_STRIPS = ("AudioBus", "HardwareAudioSource", "PluginAudioSource", "PluginMIDISource")
COPY_PARTS = ("AudioBusSend", "GroupMIDIDestination", "AudioUnitMIDIDestination", "PluginMIDIDestination", "CoreMIDIDestination")
SET_NUMBERS = {"gain": ("gain", 1), "balance": ("balance", 0), "inputGain": ("inputGain", None)}
SET_SWITCHES = {"muted": "muted", "solo": "solo", "hidden": "hidden", "monitor": "monitor", "muteAtInput": "mixerMuteControlsInput",
                "mutedAuto": "mutedAutomatically"}
SET_REFS = {"targets": "targets", "monitorThrough": "monitorThroughTargets", "outputs": "outputBusDestinations", "dest": "outputBusDestinations"}
LIST_KEYS = {"pre": "preFaderEffects", "post": "postFaderEffects", "sends": "sends", "dest": "destinations"}


def _set_values(raw, values, O, pl, what):
    """Write the editor's values of one new strip into its row. A value the row does not store and that is Loopy's default is not added."""
    if not isinstance(values, dict):
        raise PushError(f"mixer: {what}: its values are not in the expected shape")
    d = json.loads(raw)
    for k, v in values.items():
        if k == "name":
            if not isinstance(v, str) or not v.strip():
                raise PushError(f"mixer: {what}: a name must be a non-empty string")
            raw = _set_field(raw, "title", lp_core.json_str(v.strip()[:100]))
        elif k in SET_NUMBERS:
            key, default = SET_NUMBERS[k]
            if v is None or (key not in d and v == default):
                continue
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise PushError(f"mixer: {what}: {k} must be a number")
            if d.get(key) != v:
                raw = _set_field(raw, key, lp_core.num(v))
        elif k in SET_SWITCHES:
            key = SET_SWITCHES[k]
            if (key in d or v) and d.get(key) is not bool(v):
                raw = _set_field(raw, key, "true" if v else "false")
        elif k == "inputConf":
            if isinstance(v, dict) and v:
                if d.get("inputConfigurations") != v:
                    raw = _set_field(raw, "inputConfigurations", json.dumps(v, ensure_ascii=False, separators=(",", ":")))
            else:
                raw = _del_field(raw, "inputConfigurations")
        elif k in SET_REFS:
            key, pairs = SET_REFS[k], []
            for x in v or []:
                if str(x) in pl.obj_ids:
                    oid = pl.obj_ids[str(x)]
                else:
                    try:
                        oid = int(x)
                    except (TypeError, ValueError):
                        raise PushError(f"mixer: {what}: {k} names {x!r}, which is not written")
                if oid in pl.sql_new:
                    pairs.append((pl.sql_new[oid][0], oid))
                elif oid in O:
                    pairs.append((O[oid][0], oid))
                else:
                    raise Gone(f"mixer: {what}: a destination is not in this file any more")
            if (key not in d and not pairs) or _ref_pairs(d.get(key)) == pairs:
                continue
            raw = _set_field(raw, key, '{"_type":"Set","_value":[' + ",".join(_wref(t, i) for t, i in pairs) + "]}")
        else:
            raise PushError(f"mixer: {what}: {k!r} is not a value of a new strip")
    return raw


def _copy_row(p, pl, O, c, au_files):
    """The row of one create entry with `copy` (a strip, a send or a MIDI destination). Returns the bytes."""
    typ, spec = c.get("type"), c.get("copy")
    try:
        src = int(spec.get("from"))
    except (AttributeError, TypeError, ValueError):
        raise PushError("create: 'copy' needs the id of the object to copy")
    if typ not in COPY_STRIPS + COPY_PARTS:
        raise PushError(f"create: a {typ!r} object cannot be copied")
    if src not in O or O[src][0] != typ:
        raise Gone(f"create: the {typ} to copy is not in this file any more")
    raw, sd = p.raw[src], O[src][1]
    name = sd.get("title") or sd.get("moduleName") or lp_names.kind_word(typ)
    what = f"copy of {name!r}"
    if typ in COPY_PARTS:
        for k, v in (c.get("json") or {}).items():
            if sd.get(k) != v and not (k not in sd and v == 0):
                raw = _set_field(raw, k, json.dumps(v, ensure_ascii=False, separators=(",", ":")))
        return raw
    for k in ("sends", "preFaderEffects", "postFaderEffects"):   # its own lists are given below; never the original's
        if k in sd:
            raw = _set_field(raw, k, "[]")
    if typ == "PluginMIDISource":
        raw = _set_field(raw, "destinations", "[]")
    if sd.get("outputConfigurations") == {}:
        raw = _del_field(raw, "outputConfigurations")           # (an empty {} crashes Loopy)
    if typ in ("PluginAudioSource", "PluginMIDISource"):
        au = str(c.get("au") or c.get("uid"))
        iid = pl.au_ids.setdefault(au, _new_instance_id())    # an instrument and its MIDI strip stay one plugin
        for k in ("moduleUID", "audioUnitIdentifier"):
            if k in sd:
                raw = _set_field(raw, k, lp_core.json_str(iid))
        swap = spec.get("lib") is not None or spec.get("blobFrom") is not None
        if spec.get("lib") is not None:
            try:
                e = plugin_lib.entry(plugin_lib.load(), str(spec["lib"]))
            except KeyError:
                raise PushError(f"mixer: {spec['lib']!r} is not in the plugin library. Nothing written.")
            if e["row_type"] != typ:
                raise PushError(f"mixer: library entry {e['key']!r} is a {e['row_type']}, not a {typ}. Nothing written.")
            raw = _swap_library(p, pl, raw, typ, {}, e, what)
        elif spec.get("blobFrom") is not None:
            try:
                other = int(spec["blobFrom"])
            except (TypeError, ValueError):
                raise PushError(f"mixer: {what}: blobFrom must be a strip id")
            if other not in O or O[other][0] != typ:
                raise PushError(f"mixer: {what}: #{other} is not a {typ} in this file")
            raw = _swap_strip(p, pl, raw, other, what)
        if not swap and sd.get("resourcePath"):
            key = (iid, sd["resourcePath"])
            if key not in au_files:
                data = _zip_bytes(p, "Resources/" + sd["resourcePath"])
                if data is None:
                    raise HardStop(f"mixer: {what}: its state file is not in this .lpproj. Nothing written.")
                raw, au_files[key] = _attach_state(p, pl, raw, data, what)
            else:
                raw = _set_field(raw, "resourcePath", lp_core.json_str(au_files[key]))
    return raw


def _apply_strip_lists(p, pl, O):
    """The effect, send and MIDI destination lists of the new strips of this save (pl.mx_lists), once every new object has its id."""
    for nid, lists in pl.mx_lists.items():
        typ, raw = pl.sql_new[nid]
        for mk, value in (lists or {}).items():
            key = LIST_KEYS.get(mk)
            if key is None or not isinstance(value, (list, tuple)):
                raise PushError(f"mixer: the lists of a new {typ} are not in the expected shape")
            pairs = []
            for x in value:
                if mk in ("pre", "post") and str(x) in pl.mx_added:
                    oid = pl.mx_added[str(x)]
                elif str(x) in pl.obj_ids:
                    oid = pl.obj_ids[str(x)]
                else:
                    try:
                        oid = int(x)
                    except (TypeError, ValueError):
                        raise PushError(f"mixer: a new {typ} lists {x!r}, which is not written")
                    if mk in ("pre", "post") and oid in pl.mx_deleted:
                        continue          # a delete wins
                    if oid not in O:
                        raise PushError(f"mixer: a new {typ} lists an object that is not in this file")
                t = pl.sql_new[oid][0] if oid in pl.sql_new else O[oid][0]
                ok = t == "Effect" if mk in ("pre", "post") else t == "AudioBusSend" if mk == "sends" else t.endswith("MIDIDestination")
                if not ok:
                    raise PushError(f"mixer: a new {typ} cannot list a {t} under {key}")
                if mk == "sends":
                    bus = json.loads(pl.sql_new[oid][1])["bus"]["_value"] if oid in pl.sql_new else None
                    if bus == nid:
                        raise PushError("mixer: a bus cannot send to itself")
                pairs.append((t, oid))
            if len(set(pairs)) != len(pairs):
                raise PushError(f"mixer: a new {typ} lists one object twice under {key}")
            d = json.loads(raw)
            if (key not in d and not pairs) or _ref_pairs(d.get(key)) == pairs:
                continue
            raw = _set_field(raw, key, "[" + ",".join(_wref(t, i) for t, i in pairs) + "]")
            pl.mx_lines.append(f"#{nid} {typ}: {key} = {[i for _, i in pairs]}")
        pl.sql_new[nid] = (typ, raw)
        d = json.loads(raw)
        pl.mx_list_expect[nid] = {k: _ref_pairs(d.get(k)) for k in LIST_KEYS.values() if k in d}


def _mx_sequence(p, pl, O, sequence):
    """New strips take the place the editor shows them at: right after the strip before them in `sequence` (file ids, uids of
    create entries, provisional ids of mixer.add). Strips that were already in the file are not moved by this."""
    new_ids = set(pl.mx_strips.values()) | {n for n in pl.obj_ids.values() if pl.sql_new[n][0] in COPY_STRIPS}
    if not isinstance(sequence, list) or not new_ids:
        return
    proj_id = next(i for i, (t, _) in O.items() if t == "Project")
    raw = pl.sql_changed.get(proj_id, p.raw[proj_id])
    order = [(r["_type"], r["_value"]) for r in (json.loads(raw).get("mixerChannelsOrder") or []) if isinstance(r, dict)]
    if not order:
        return
    want = []
    for x in sequence:
        if isinstance(x, str):
            n = pl.mx_strips.get(x, pl.obj_ids.get(x))
        else:
            n = x
        if n is not None:
            want.append(n)
    moving = {i: (t, i) for t, i in order if i in new_ids and i in want}
    rest = [(t, i) for t, i in order if i not in moving]
    for n, i in enumerate(want):
        if i not in moving:
            continue
        ids = [j for _, j in rest]
        sec = lp_names.strip_section(moving[i][0])
        before = next((j for j in reversed(want[:n]) if j in ids), None)
        at = ids.index(before) + 1 if before is not None else 0
        # it stays inside its own section, whatever the list the page sent says
        lo = max((k + 1 for k, (t, _) in enumerate(rest) if lp_names.strip_section(t) < sec), default=0)
        hi = next((k for k, (t, _) in enumerate(rest) if lp_names.strip_section(t) > sec), len(rest))
        rest.insert(max(lo, min(at, hi)), moving[i])
    if rest == order:
        return
    raw = _set_field(raw, "mixerChannelsOrder", "[" + ",".join(_wref(t, i) for t, i in rest) + "]")
    pl.sql_changed[proj_id] = raw
    if pl.mx_strip_order is not None:
        pl.mx_strip_order = [i for _, i in rest]
    if (proj_id, "mixerChannelsOrder") in pl.obj_ref_expect:
        op, want_, _ = pl.obj_ref_expect[(proj_id, "mixerChannelsOrder")]
        pl.obj_ref_expect[(proj_id, "mixerChannelsOrder")] = (op, want_, list(rest))


def _mx_add_objects(p, pl, O, add, seq, deleted_widgets):
    lib = None
    strip_uid = {}           # provisional id -> the new instrument's instance id (for a MIDI plugin's destination)
    later = []               # MIDI plugins: their destination may name an instrument added in this same payload
    for prov, a in add.items():
        if not isinstance(a, dict):
            raise PushError(f"mixer: bad new object {prov!r}")
        t = a.get("t")
        if t not in ("Effect", "PluginAudioSource", "PluginMIDISource"):
            raise PushError(f"mixer: a new {t!r} object is not written yet (effects, AUv3 instruments and MIDI "
                            "plugins only). Nothing written.")
        if a.get("lib") is not None:
            if lib is None:
                lib = plugin_lib.load()
            try:
                e = plugin_lib.entry(lib, str(a["lib"]))
            except KeyError:
                raise PushError(f"mixer: {a['lib']!r} is not in the plugin library. Nothing written.")
            if e["row_type"] != t:
                raise PushError(f"mixer: library entry {e['key']!r} is a {e['row_type']}, not a {t}. Nothing written.")
            raw = _row_bytes(e["row"])
            src_txt = f"library {e['name']!r} ({e['key']})"
            state = plugin_lib.state_bytes(e) if e.get("resource") else None
            if e.get("resource") and state is None:
                raise HardStop(f"mixer: {e['name']!r}: its .moduleState file cannot be found in the library "
                                "(plugin_states) or its source export. Nothing written.")
        elif t == "Effect" and a.get("blobFrom") is not None:
            try:
                src = int(a.get("blobFrom"))
            except (TypeError, ValueError):
                raise PushError(f"mixer: new effect {prov}: blobFrom must be an effect id")
            if src not in O or O[src][0] != "Effect":
                raise PushError(f"mixer: #{a.get('blobFrom')} is not an effect in this file (the plugin state to copy from)")
            raw = p.raw[src]
            src_txt = f"a copy of #{src}"
            state = None
            if "dictionaryRepresentation" not in O[src][1]:
                rp = O[src][1].get("resourcePath")
                if not rp:
                    raise HardStop(f"mixer: effect #{src} stores no plugin state, so it cannot be copied. Nothing written.")
                state = _zip_bytes(p, "Resources/" + rp)
                if state is None:
                    raise HardStop(f"mixer: effect #{src}'s state file {rp!r} is not in this .lpproj. Nothing written.")
        elif t != "Effect" and a.get("copyOf") is not None:
            # an instrument / MIDI plugin strip copied from this file (the plugin is not in the library yet)
            try:
                src = int(a.get("copyOf"))
            except (TypeError, ValueError):
                raise PushError(f"mixer: new {t} {prov}: copyOf must be a strip id")
            if src not in O or O[src][0] != t:
                raise PushError(f"mixer: #{a.get('copyOf')} is not a {t} in this file. Nothing written.")
            raw = p.raw[src]
            src_txt = f"a copy of #{src}"
            state = None
            rp = O[src][1].get("resourcePath")
            if rp:
                state = _zip_bytes(p, "Resources/" + rp)
                if state is None:
                    raise HardStop(f"mixer: #{src}'s state file {rp!r} is not in this .lpproj. Nothing written.")
            if t == "PluginMIDISource":
                raw = _set_field(raw, "destinations", "[]")   # its own destination row is made below
        else:
            raise PushError(f"mixer: new {t} {prov}: needs lib (a library key), blobFrom (an effect id) or copyOf "
                            "(a strip id). Nothing written.")

        if t == "Effect":
            if raw.count(b'"enabled":') != 1:
                raise PushError(f"mixer: {src_txt} has no single \"enabled\" field; cannot set on/off")
            if a.get("on") is not None:
                raw = re.sub(rb'"enabled":(?:true|false)', b'"enabled":true' if a.get("on") else b'"enabled":false', raw, count=1)
            # visibility (Samuel, 2026-11-21): a new effect does NOT put a button in Loopy's layout, unless asked
            raw = _set_field(raw, "hidden", "false" if a.get("hidden") is False else "true")
            note = ""
            if state is not None:
                state, _, nid_ = _fresh_state(state, f"new effect {prov}")
                raw, rn = _attach_state(p, pl, raw, state, f"new effect {prov}")
                note = f", own state file {rn}"
            else:
                raw, sw = _fresh_inline(raw, f"new effect {prov}")
                nid_ = sw[1] if sw else None
            if nid_:
                note += f", own instance id {nid_}"
            seq += 1
            pl.sql_new[seq] = ("Effect", raw)
            pl.hidden_expect[seq] = a.get("hidden") is not False
            pl.mx_added[str(prov)] = seq
            pl.mx_lines.append(f"#{seq} Effect added from {src_txt}{note}")
            continue

        # ---- a whole strip: AUv3 instrument (PluginAudioSource) or MIDI plugin (PluginMIDISource)
        js = json.loads(raw)
        what = f"new {'instrument' if t == 'PluginAudioSource' else 'MIDI plugin'} {js.get('moduleName')!r}"
        iid = _new_instance_id()
        for k in ("moduleUID", "audioUnitIdentifier"):
            if k in js:
                raw = _set_field(raw, k, lp_core.json_str(iid))
        if t == "PluginAudioSource":
            oc = js.get("outputConfigurations")
            if "outputConfigurations" in js and (not isinstance(oc, dict) or not oc):   # no output settings stored: the key is left out
                raw = _del_field(raw, "outputConfigurations")                          # (an empty {} crashes Loopy)
            fresh = [pl.obj_ids[str(g)] for g in a.get("targets") or [] if str(g) in pl.obj_ids]     # colours made in this same save
            old = _group_ref_set([g for g in a.get("targets") or [] if str(g) not in pl.obj_ids], O, what)
            if fresh:
                items = RE_REF.findall(old) + [_wref("Group", g) for g in fresh]
                old = '{"_type":"Set","_value":[' + ",".join(items) + "]}"
            raw = _set_field(raw, "targets", old)
            raw = _set_field(raw, "sends", "[]")
            if "monitorThroughTargets" in js:
                raw = _set_field(raw, "monitorThroughTargets", '{"_type":"Set","_value":[]}')
            raw = _del_field(raw, "outputBusDestinations")
            if js.get("muted") is True:      # a new instrument plays (its source strip may be muted)
                raw = _set_field(raw, "muted", "false")
            if js.get("solo") is True:
                raw = _set_field(raw, "solo", "false")
            for k in ("preFaderEffects", "postFaderEffects"):
                if k in js:
                    raw = _set_field(raw, k, "[]")
        # visibility: a new strip is hidden in Loopy's layout unless it was turned on (the copied row's own value is not taken over)
        raw = _set_field(raw, "hidden", "false" if a.get("hidden") is False else "true")
        if isinstance(a.get("name"), str) and a["name"].strip():
            raw = _set_field(raw, "moduleName", lp_core.json_str(a["name"].strip()[:100]))
        note = ""
        if state is not None:
            raw, rn = _attach_state(p, pl, raw, state, what)
            note = f", own state file {rn}"
        if a.get("set"):
            raw = _set_values(raw, a["set"], O, pl, what)
        seq += 1
        nid = seq
        pl.sql_new[nid] = (t, raw)
        if a.get("lists"):
            pl.mx_lists[nid] = a["lists"]
        pl.hidden_expect[nid] = a.get("hidden") is not False
        pl.mx_strips[str(prov)] = nid
        # a strip is a copy of a row Loopy wrote; its required keys are that row's keys (Build 725 instrument
        # rows carry no monitor / inputMuted / monitorThroughTargets, which REQUIRED_KEYS lists)
        pl.mx_strip_keys[nid] = set(js) - {"outputBusDestinations"}
        strip_uid[str(prov)] = iid
        pl.mx_lines.append(f"#{nid} {t} {js.get('moduleName')!r} added from {src_txt}, instance id {iid}{note}")
        if t == "PluginMIDISource":
            later.append((prov, a, nid, what))

    for prov, a, nid, what in later:
        dest = a.get("dest") or {}
        if dest.get("kind") == "plugin":
            tg = str(dest.get("target"))
            if "mx" + tg in pl.obj_ids:       # a copied instrument of this same save
                tid = json.loads(pl.sql_new[pl.obj_ids["mx" + tg]][1]).get("audioUnitIdentifier")
            elif tg in strip_uid:
                tid = strip_uid[tg]
            else:
                try:
                    tgi = int(tg)
                except ValueError:
                    raise HardStop(f"mixer: {what}: bad destination {tg!r}")
                if tgi not in O or O[tgi][0] != "PluginAudioSource":
                    raise HardStop(f"mixer: {what}: #{tg} is not an AUv3 instrument in this file")
                tid = O[tgi][1].get("audioUnitIdentifier")
            drow = {"targetIdentifier": tid}
            if isinstance(dest.get("channel"), int) and 0 <= dest["channel"] <= 16:
                drow["targetChannel"] = dest["channel"]
            dtyp = "PluginMIDIDestination"
        elif dest.get("kind") == "group":
            try:
                gid = pl.obj_ids.get(str(dest.get("target"))) or int(dest.get("target"))
            except (TypeError, ValueError):
                raise HardStop(f"mixer: {what}: bad color id")
            if (pl.sql_new[gid][0] if gid in pl.sql_new else O[gid][0] if gid in O else None) != "Group":
                raise HardStop(f"mixer: {what}: #{dest.get('target')} is not a color in this file")
            drow = {"group": {"_type": "Group", "_value": gid}}
            dtyp = "GroupMIDIDestination"
        else:
            raise HardStop(f"mixer: {what} needs a destination: an instrument or a color. Nothing written.")
        seq += 1
        pl.sql_new[seq] = (dtyp, _row_bytes(drow))
        pl.sql_new[nid] = ("PluginMIDISource", _set_field(pl.sql_new[nid][1], "destinations", "[" + _wref(dtyp, seq) + "]"))
        pl.mx_lines.append(f"#{seq} {dtyp} for #{nid}")
    return seq


def _final_lists(p, pl, O):
    """Every strip's effect lists as they will be after this push (patches + refs + deletes)."""
    out = {}
    for oid, (t, d) in O.items():
        for mk, key in (("pre", "preFaderEffects"), ("post", "postFaderEffects")):
            if isinstance(d.get(key), list) or (oid in pl.mx_patched and mk in pl.mx_patched[oid][1]):
                cur = [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]
                if oid in pl.mx_patched and mk in pl.mx_patched[oid][1]:
                    cur = _id_list(pl.mx_patched[oid][1][mk])
                cur = cur + [n for s, k, n in pl.mx_refs if s == oid and k == key]
                out[(oid, key)] = [x for x in cur if x not in pl.mx_deleted]
    for nid in pl.mx_lists:
        d = json.loads(pl.sql_new[nid][1])
        for key in ("preFaderEffects", "postFaderEffects"):
            out[(nid, key)] = [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]
    return out


def _mx_check_owners(p, pl, O):
    """Writer item 6 + the dead-row rule: a new effect must sit in at least one strip list, and an existing
    effect that a patch takes out of its LAST list must be deleted in the same push (sent in del), so no
    unreachable Effect row is left in Project.effects."""
    # S29: a PushError, not a HardStop (2026-12-14): the save skips the item and writes the rest. Safe: the two halves of a move
    # between strips are one unit in save_resilient, and the file is validated as a whole afterwards.
    lists = _final_lists(p, pl, O)
    held = set()
    for L in lists.values():
        held.update(L)
    for prov, nid in pl.mx_added.items():
        if nid not in held:
            raise PushError(f"mixer: new effect #{nid} ({prov}) is in no strip's effect list - it would be a dead row. Nothing written.")
    for oid, (typ, todo) in pl.mx_patched.items():
        for mk in ("pre", "post"):
            if mk not in todo:
                continue
            before = [r["_value"] for r in (O[oid][1].get(MX_FILE_KEY[mk]) or []) if isinstance(r, dict)]
            for x in before:
                if x not in held and x not in pl.mx_deleted:
                    raise PushError(f"mixer: effect #{x} would be left on no strip (taken out of #{oid}'s last list). "
                                    "Send it in del to delete it. Nothing written.")


def _mx_place_strips(p, pl, O):
    """New strips go into Project.audioSources / midiSources and into Project.mixerChannelsOrder at the end of
    their own section (Loopy's section order: MIDI · MIDI plugins · MIDI colours · AUv3 · inputs · colours ...)."""
    if not pl.mx_strips:
        return
    proj_id = next(i for i, (t, _) in O.items() if t == "Project")
    raw = pl.sql_changed.get(proj_id, p.raw[proj_id])
    proj = json.loads(raw)
    order = [(r["_type"], r["_value"]) for r in (proj.get("mixerChannelsOrder") or []) if isinstance(r, dict)]
    stored = bool(order)     # a project without a stored order gets none that names only the new strip
    for prov, nid in pl.mx_strips.items():
        t = pl.sql_new[nid][0]
        lst = "audioSources" if t == "PluginAudioSource" else "midiSources"
        raw = _list_edit(raw, lst, "append", _wref(t, nid))
        sec = ("PluginAudioSource",) if t == "PluginAudioSource" else ("PluginMIDISource",)
        pos = max((i for i, (ty, _) in enumerate(order) if ty in sec), default=None)
        if pos is None:   # first of its kind: after the sources that come before it in Loopy's order
            before = SOURCE_SECTIONS[:SOURCE_SECTIONS.index(sec[0])] if t == "PluginAudioSource" else ("CoreMIDISource", "KeyboardMIDISource")
            pos = max((i for i, (ty, _) in enumerate(order) if ty in before), default=-1)
        order.insert(pos + 1, (t, nid))
        exp = pl.obj_ref_expect.get((proj_id, lst))       # a new input made in this same save appends to the same list
        if exp:
            pl.obj_ref_expect[(proj_id, lst)] = (exp[0], exp[1], exp[2] + [(t, nid)])
        pl.mx_lines.append(f"#{nid} {t}: added to Project.{lst}" + (f" and to the mixer order at position {pos + 2}" if stored else ""))
    if stored:
        raw = _set_field(raw, "mixerChannelsOrder", "[" + ",".join(_wref(ty, i) for ty, i in order) + "]")
        pl.mx_strip_order = [i for _, i in order]
        exp = pl.obj_ref_expect.get((proj_id, "mixerChannelsOrder"))
        if exp:
            pl.obj_ref_expect[(proj_id, "mixerChannelsOrder")] = (exp[0], exp[1], list(order))
    pl.sql_changed[proj_id] = raw


def _mx_resources(p, pl):
    """New Resources/ entries need their line in Resources.plist (a plain array of bare file names)."""
    if not pl.res_new:
        return
    if "Resources.plist" not in p.names:
        raise HardStop("this .lpproj has no Resources.plist, so a plugin state file cannot be declared. Nothing written.")
    text = _zip_bytes(p, "Resources.plist")
    old = plistlib.loads(text)
    if not isinstance(old, list):
        raise HardStop("Resources.plist is not a list. Nothing written.")
    i = text.rfind(b"</array>")
    if i < 0:
        raise HardStop("Resources.plist has an unexpected layout. Nothing written.")
    add = b"".join(b"\t<string>" + n[len("Resources/"):].encode("ascii") + b"</string>\n" for n, _ in pl.res_new)
    new = text[:i] + add + text[i:]
    if plistlib.loads(new) != old + [n[len("Resources/"):] for n, _ in pl.res_new]:
        raise HardStop("Resources.plist edit did not read back. Nothing written.")
    pl.res_plist = new
    for n, _ in pl.res_new:
        pl.mx_lines.append(f"{n}: new plugin state file + its Resources.plist line")


def _effect_instance(p):
    """Reader of an effect's plugin instance id (inline state, or its file in Resources/) for mx_delete."""
    def read(d):
        rp = d.get("resourcePath")
        return _instance_id_of(d, _zip_bytes(p, "Resources/" + rp) if rp and "Resources/" + rp in p.names else None)
    return read


def _mx_delete_rows(p, pl, O):
    """TE-125: every reference to a deleted mixer object goes, in whatever row holds it (strip order, project lists, sends,
    destinations, routing), as byte-exact edits on top of everything else this save changes. Effects were handled above."""
    md = pl.md
    if not md.dead and not md.slots:
        return
    mapping = {x: None for x in md.dead}
    rows = [(i, pl.sql_changed.get(i, p.raw[i])) for i in O if i not in md.dead and i not in pl.sql_deleted]
    rows += [(i, raw) for i, (_, raw) in pl.sql_new.items()]
    store = next((lp_core.ref(d.get("keyValueStore")) for t, d in O.values() if t == "Project"), None)
    for oid, cur in rows:
        d = json.loads(cur)
        new = cur
        for key, val in d.items():
            if any(x in mapping for x in _refs_of(val)):
                new = _touch_refs(new, key, mapping, strict=True)
        if oid == store:
            drop, rename = mx_delete.store_changes(d, md, pl.sql_deleted)
            for k in drop:
                new = _del_field(new, k)
            temp = []
            for n, (k, k2) in enumerate(rename.items()):
                new = new.replace(('"%s":' % k).encode(), ('"\x00%d":' % n).encode(), 1)
                temp.append(k2)
            for n, k2 in enumerate(temp):
                new = new.replace(('"\x00%d":' % n).encode(), ('"%s":' % k2).encode(), 1)
            if new != cur:
                json.loads(new)
        if new == cur:
            continue
        if oid in pl.sql_new:
            pl.sql_new[oid] = (pl.sql_new[oid][0], new)
        else:
            pl.sql_changed[oid] = new
    for oid in md.dead:
        pl.sql_changed.pop(oid, None)
        pl.hidden_expect.pop(oid, None)
    # what the read-back check expects of lists and orders must not name what is deleted
    dead = lambda x: str(x).isdigit() and int(x) in md.dead
    for key, (op0, want0, expect0) in list(pl.obj_ref_expect.items()):
        if key[0] in md.dead:
            del pl.obj_ref_expect[key]
        elif op0 != "set" and isinstance(expect0, list):
            pl.obj_ref_expect[key] = (op0, want0, [x for x in expect0 if not dead(x[1])])
    if pl.mx_strip_order is not None:
        pl.mx_strip_order = [x for x in pl.mx_strip_order if x not in md.dead]
    if pl.mx_order is not None:
        pl.mx_order = [x for x in pl.mx_order if x not in md.dead]
    for oid in sorted(md.dead):
        t = O[oid][0]
        if t in mx_delete.STRIPS:
            pl.mx_lines.append(f"#{oid} deleted from the mixer (with its sends, its own effects and every link to it)")
    for oid, slots in sorted(md.slots.items()):
        pl.mx_lines.append(f"#{oid}: {len(slots)} send(s) deleted; the later sends moved up")


# ------------------------------------------------------------------ v0.20.008: any widget / clip kind -> any other
def _retype_ids(payload):
    """The object ids of payload["retype"] (their layout edits are applied after the swap, to the new row)."""
    out = set()
    for k in (payload.get("retype") or {}):
        try:
            out.add(int(k))
        except (TypeError, ValueError):
            pass
    return out


def _edit_for_kind(pl, e, old, typ, what):
    """The layout edit of a swapped object, without what the new kind has no key for (those are named in a warning)."""
    e = dict(e)
    drop = []
    if typ in ("RotaryEncoderWidget", "ClipSlicerWidget") and "label" in e:
        drop.append("name")
        del e["label"]
    if typ == "Track" and old != "Track":
        e.pop("color", None)        # used to pick the colour group
    if typ not in ("SteppedDialWidget", "ButtonGridWidget") and "options" in e:
        drop.append("option names")
        del e["options"]
    if typ != "SteppedDialWidget" and "flags" in e:
        drop.append("dial settings")
        del e["flags"]
    if typ not in ("ButtonWidget", "ButtonGridWidget") and "feedback" in e:
        drop.append("feedback switch")
        del e["feedback"]
    if drop:
        pl.warnings.append(f"{what}: the new kind has no {', '.join(drop)}, so that part of the change was not written.")
    return e


def _apply_retype(p, pl, payload, O, seq, gone_ids, gone, name_of):
    """payload["retype"] = {id: spec}. Runs after every other change of the lists, on the bytes as they are by then. The object keeps its
    id, frame, name, colour, page and actions. Returns the new meta.sequence."""
    def cur(i):
        return pl.sql_new[i][1] if i in pl.sql_new else pl.sql_changed.get(i, p.raw.get(i))

    def put(i, raw):
        if i in pl.sql_new:
            pl.sql_new[i] = (pl.sql_new[i][0], raw)
        else:
            pl.sql_changed[i] = raw

    def typ_of(i):
        return pl.sql_new[i][0] if i in pl.sql_new else pl.sql_retype.get(i, O[i][0])

    def live():
        return [i for i in list(O) + list(pl.sql_new) if i not in pl.sql_deleted and i not in pl.mx_deleted]

    def data(i):
        return json.loads(cur(i))

    def drop_ref(owner, key, rid):
        new = _touch_refs(cur(owner), key, {rid: None}, strict=True)
        if new is not None:
            put(owner, new)
        exp = pl.obj_ref_expect.get((owner, key))
        if exp and exp[0] != "set":
            pl.obj_ref_expect[(owner, key)] = (exp[0], exp[1], [x for x in exp[2] if x[1] != rid])

    def add_ref(owner, key, typ, rid):
        if key not in data(owner):
            raise PushError(f"the file has no {key} list to put it in")
        put(owner, _list_edit(cur(owner), key, "append", _wref(typ, rid)))
        exp = pl.obj_ref_expect.get((owner, key))
        if exp and exp[0] != "set":
            pl.obj_ref_expect[(owner, key)] = (exp[0], exp[1], exp[2] + [(typ, rid)])

    def holders(key, rid, typ):
        return [i for i in live() if typ_of(i) == typ and rid in _refs_of(data(i).get(key))]

    def rows_of_clip(tid):
        """(layers + their segments, playback rows, playback segments) of clip #tid."""
        rows = _clip_rows(tid, O) - {tid}
        wraps = {r for r in rows if r in O and O[r][0] == "TrackPlaybackSequenceTrack"}
        wsegs = set()
        for w in wraps:
            wsegs.update(x for x in _refs_of(O[w][1].get("segments")) if x in O)
        inner = {r for r in rows if r in O} - wraps - wsegs
        for r in inner | wraps | wsegs:
            if O[r][0] not in ("Layer", "AudioSegment", "MIDISegment", "TrackPlaybackSequenceTrack", "TrackPlaybackSequenceTrackSegment"):
                raise PushError("the clip's recording holds something the editor does not know")
        return inner, wraps, wsegs

    def delete_rows(rows):
        for r in rows:
            if O[r][0] in ("AudioSegment", "MIDISegment") and isinstance(O[r][1].get("resourceId"), str):
                pl.res_candidates.add(O[r][1]["resourceId"])
            pl.sql_deleted.add(r)
            pl.sql_changed.pop(r, None)

    def widget_blank(kind, spec):
        a = {k: v for k, v in spec.items() if k in ("style", "options", "titles", "count", "dial", "text")}
        a.update(kind=kind, frame=[0, 0, 1, 1], label="", color="#888888")
        return new_widget_json(a)

    def colour_groups():
        proj = next(data(i) for i, (t, _) in O.items() if t == "Project")
        return [g for g in refs(proj.get("groups")) if g not in pl.sql_deleted and (g in O or g in pl.sql_new) and typ_of(g) == "Group"]

    def pick_group(spec, rgb, name):
        want = spec.get("gid")
        if want is not None:
            gid = pl.obj_ids.get(str(want))
            if gid is None and str(want).isdigit():
                gid = int(want)
            if gid not in colour_groups():
                raise PushError(f"{name}: the color it should go into is not in this file any more")
            return gid
        best = None
        for g in colour_groups():
            c = (data(g).get("color") or {}).get("_value") or []
            dist = sum((x - y) ** 2 for x, y in zip(c, rgb)) if len(c) >= 3 else 99
            if best is None or dist < best[0]:
                best = (dist, g)
        if best is None:
            raise PushError(f"{name}: this project has no color to put a clip into")
        return best[1]

    for k, spec in (payload.get("retype") or {}).items():
        try:
            rk = int(k)
        except (TypeError, ValueError):
            raise PushError(f"retype: {k!r} is not an object id")
        if rk in gone_ids or rk in pl.sql_deleted or rk in pl.mx_deleted:
            gone(f"kind swap of {name_of(rk)}", "it is deleted in this same save (a delete wins)")
            continue
        if rk not in O:
            gone(f"kind swap of #{rk}", "it is not in the file any more (deleted by an earlier save)")
            continue
        name = name_of(rk)
        if not isinstance(spec, dict):
            raise PushError(f"retype of {name} is not in the expected shape")
        old, to = O[rk][0], spec.get("to")
        e = pl.retype_edits.get(rk, {})
        before = row = cur(rk)
        typ = old
        kind_types = dict(KIND2TYPE)
        if old == "Track" and to in (None, "track"):
            d = data(rk)
            midi_now, loop_now = d.get("type") == 1, d.get("loop", True) is not False
            midi, loop = spec.get("midi", midi_now), spec.get("loop", loop_now if "midi" in spec else None)
            if not isinstance(midi, bool):
                raise PushError("a clip swap must say audio or MIDI")
            if not isinstance(loop, bool):
                raise PushError("a clip swap must say loop or one-shot")
            if midi == midi_now:
                row = lp_core.retype_clip(row, old, loop)[1]
                if row != before:
                    pl.lines.append(f"{name} becomes a " + ("loop" if loop else "one-shot") + " clip")
            else:
                frame, _, title = lp_core.row_parts(row, "clip")
                inner, wraps, wsegs = rows_of_clip(rk)
                sends = json.dumps(d.get("sends") or [], separators=(",", ":")).encode()
                row = lp_core.empty_clip_row(frame, title or b'"title":""', midi, loop, sends)
                delete_rows(inner | wsegs)
                for w in wraps:
                    if _refs_of(data(w).get("segments")):
                        put(w, _set_field(cur(w), "segments", "[]"))
                pl.lines.append(f"{name} becomes an empty {'MIDI' if midi else 'audio'} {'loop' if loop else 'one-shot'} clip"
                                + (" (its recording is removed)" if d.get("layers") else ""))
        elif old == "Track":
            if to not in kind_types:
                raise PushError(f"a clip cannot be swapped for {to!r}: that is not a kind the editor knows")
            typ = kind_types[to]
            frame, _, title = lp_core.row_parts(row, "clip")
            color = None
            for g in holders("tracks", rk, "Group"):
                found = lp_core.RE_COLOR.findall(cur(g))
                color = found[0] if found else None
            blank = widget_blank(to, spec)
            row = lp_core.put_parts(blank, frame, color, title)
            pages = holders("tracks", rk, "Scene")
            if not pages:
                raise PushError(f"{name} sits on no page, so it cannot become a widget")
            inner, wraps, wsegs = rows_of_clip(rk)
            seqs = [i for i, (t, _) in O.items() if t == "Sequence"]
            for w in wraps:
                for s in seqs:
                    if w in _refs_of(data(s).get("sequenceTracks")):
                        drop_ref(s, "sequenceTracks", w)
            delete_rows(inner | wraps | wsegs)
            for i in live():       # colour group, page, "previously playing" and every other list that names the clip
                for key, val in data(i).items():
                    if i != rk and rk in _refs_of(val) and typ_of(i) in ("Scene", "Group"):
                        drop_ref(i, key, rk)
            for pg in pages:
                add_ref(pg, "widgets", typ, rk)
            pl.retype_cut.add(rk)
            pl.lines.append(f"{name} becomes a {lp_core.KIND_WORDS[typ]}"
                            + (" (its recording is removed)" if O[rk][1].get("layers") else "")
                            + (" (its name is not kept: that kind has none)" if title and lp_core.RE_TITLE.search(row) is None else ""))
        elif old in WIDGET_TYPES and to == "track":
            midi, loop = spec.get("midi"), spec.get("loop")
            if not isinstance(midi, bool):
                raise PushError("a swap to a clip must say audio or MIDI")
            if not isinstance(loop, bool):
                raise PushError("a swap to a clip must say loop or one-shot")
            typ = "Track"
            frame, color, title = lp_core.row_parts(row)
            pages = holders("widgets", rk, "Scene")
            if not pages:
                raise PushError(f"{name} sits on no page, so it cannot become a clip")
            proj = next(data(i) for i, (t, _) in O.items() if t == "Project")
            seqid = ref(proj.get("sequence"))
            if seqid not in O:
                raise PushError("this project has no Sequence row, so no clip can be made")
            rgb = json.loads(b"{" + color + b"}")["color"]["_value"] if color else [0.533, 0.533, 0.533]
            if "color" in e:
                rgb = [int(e["color"][i:i + 2], 16) / 255 for i in (1, 3, 5)]
            gid = pick_group(spec, rgb, name)
            if not title:          # TE-162: a thing without a name stays without one (an empty title, as Loopy stores it)
                title = b'"title":""'
            row = lp_core.empty_clip_row(frame, title, midi, loop)
            for i in live():
                t, d = typ_of(i), data(i)
                if t == "Scene" and rk in _refs_of(d.get("widgets")):
                    drop_ref(i, "widgets", rk)
                elif t == "TextWidget" and i != rk and ref(d.get("anchor")) == rk:
                    put(i, _del_field(cur(i), "anchor"))
                    pl.notes.append(f"The text label \"{d.get('title') or ''}\" was attached to {name}; a clip cannot hold a label, so it is now on its own.")
            # a page that was hidden only listed the widget: the clip goes onto the real pages
            listed = set(refs(proj.get("scenes")))
            for pg in [x for x in pages if x in listed] or pages[:1]:
                add_ref(pg, "tracks", "Track", rk)
            add_ref(gid, "tracks", "Track", rk)
            seq += 1
            pl.sql_new[seq] = ("TrackPlaybackSequenceTrack", ('{"track":%s,"segments":[]}' % _wref("Track", rk)).encode())
            add_ref(seqid, "sequenceTracks", "TrackPlaybackSequenceTrack", seq)
            pl.retype_cut.add(rk)
            pl.lines.append(f"{name} becomes an empty {'MIDI' if midi else 'audio'} {'loop' if loop else 'one-shot'} clip of the color "
                            f"{data(gid).get('name') or ''}".rstrip())
        elif old in WIDGET_TYPES:
            if to not in kind_types:
                raise PushError(f"a widget cannot be swapped for {to!r}: that is not a kind the editor knows")
            typ = kind_types[to]
            if typ == old:
                if typ == "SliderWidget":
                    row = lp_core.retype_slider(row, spec.get("style"))
                    if row != before:
                        pl.lines.append(f"{name} becomes a {spec.get('style')}")
            else:
                if typ == "SliderWidget" and spec.get("style") not in lp_core.RETYPE_STYLE:
                    raise PushError(f"swap to slider: the style must be fader or dial, not {spec.get('style')!r}")
                frame, color, title = lp_core.row_parts(row)
                row = lp_core.put_parts(widget_blank(to, spec), frame, color, title)
                pl.lines.append(f"{name} becomes a {spec.get('style') if typ == 'SliderWidget' else lp_core.KIND_WORDS[typ]}"
                                + (" (its name is not kept: that kind has none)" if title and title != b'"title":""' and lp_core.RE_TITLE.search(row) is None else ""))
        else:
            raise PushError(f"{name} is not a widget or clip, so its kind cannot be swapped")
        if e:
            e = _edit_for_kind(pl, e, old, typ, name)
            if e:
                edited = lp_core.edit_object(row, e, typ)
                if edited != row:
                    pl.lines.append(lp_core.describe(p, rk, e))
                row = edited
                pl.edits[rk] = e
        if row != before:
            put(rk, row)
        if typ != old:
            pl.sql_retype[rk] = typ
            if rk not in pl.sql_changed:
                pl.sql_changed[rk] = row
            rx = re.compile(rb'\{"_type":"%s","_value":%d(?=[,}])' % (old.encode(), rk))
            new_ref = b'{"_type":"%s","_value":%d' % (typ.encode(), rk)
            for i in live():
                raw_ = cur(i)
                new_ = rx.sub(new_ref, raw_)
                if new_ != raw_:
                    put(i, new_)
    return seq


def _drop_recordings(p, pl):
    """The recording files of the clips that lost their recording in a kind swap: removed unless something else still uses them
    (another object of the project, or a save point that stays)."""
    if not pl.res_candidates:
        return
    rows = [pl.sql_changed.get(i, r) for i, r in p.raw.items() if i not in pl.sql_deleted and i not in pl.mx_deleted]
    text = b"\n".join(rows + [r for _, r in pl.sql_new.values()])
    rids = [r for r in pl.res_candidates if len(r) >= 8 and r.encode("utf-8") not in text]
    files = {n[len("Resources/"):] for n in p.names if n.startswith("Resources/")}
    doomed = {f for f in files if any(r in f for r in rids)}
    if not doomed:
        return
    kept = set()
    with zipfile.ZipFile(p.zip) as z:
        for x in save_points.read(list(p.names), z.read):
            if x["id"] in pl.sp_drop_ids:
                continue
            kept |= x["resources"]
            db = f"{save_points.PREFIX}{x['id']}.savepoint"
            if db in p.names:
                kept |= save_points.named_in(files, z.read(db))
        plist = pl.res_plist if pl.res_plist is not None else z.read("Resources.plist") if "Resources.plist" in p.names else None
    if doomed & kept:
        pl.notes.append(f"{len(doomed & kept)} recording / plugin state file(s) stay in the project: a save point still uses them.")
    doomed -= kept
    if not doomed:
        return
    pl.res_gone = doomed
    base = pl.layout if pl.layout is not None else [(n, n) for n in p.names]
    pl.layout = [(n, src) for n, src in base if n not in {"Resources/" + f for f in doomed}]
    if plist is not None:
        old = plistlib.loads(plist)
        new = plist
        for f in doomed:
            new = re.sub(rb"[ \t]*<string>" + re.escape(f.encode("utf-8")) + rb"</string>\r?\n", b"", new)
        if plistlib.loads(new) != [x for x in old if x not in doomed]:
            raise PushError("the recording could not be taken out of Resources.plist")
        if new != plist:
            pl.res_plist = new
    states = len(doomed & pl.res_states)
    if states:
        pl.lines.append(f"{states} old plugin state file(s) removed")
    if len(doomed) > states:
        pl.lines.append(f"{len(doomed) - states} recording file(s) removed")


# ------------------------------------------------------------------ plan (everything computed before any write)
class Plan:
    def __init__(self):
        self.hidden_expect = {}   # new id -> the hidden state it must read back with



def _sp_plan(p, pl, sp):
    """23_save_points: payload["savepoints"] = {"keep": N, "remove": count}. Keeps the newest N save points;
    "remove" must equal how many go (the number the page's confirmation named), else nothing is written."""
    pl.sp_drop_ids, pl.sp_drop, pl.sp_list, pl.sp_res, pl.sp_lines = [], set(), None, set(), []
    if sp is None:
        return
    keep = sp.get("keep") if isinstance(sp, dict) else None
    if not isinstance(keep, int) or isinstance(keep, bool) or keep < 0:
        raise PushError("save points: 'keep' must be a whole number, 0 or more. Nothing written.")
    with zipfile.ZipFile(p.zip) as z:
        sizes = {i.filename: i.file_size for i in z.infolist()}
        if pl.res_new:
            proj_res = save_points.resource_names(pl.res_plist)
        else:
            proj_res = save_points.resource_names(z.read("Resources.plist")) if "Resources.plist" in sizes else set()
        try:
            ids, ents, new_list, res, lines = save_points.plan_trim(sizes, z.read, keep, proj_res)
        except ValueError as ex:
            raise PushError(f"save points: {ex}. Nothing written.")
    if sp.get("remove") != len(ids):
        raise HardStop(f"save points: the file now has {len(ids)} save point(s) to remove, the confirmation named "
                        f"{sp.get('remove')}. Reload and try again. Nothing written.")
    if not ids:
        return
    pl.sp_drop_ids, pl.sp_drop, pl.sp_list, pl.sp_res, pl.sp_lines = ids, ents, new_list, res, lines
    gone = ents | res
    base = pl.layout if pl.layout is not None else [(n, n) for n in p.names]
    pl.layout = [(n, src) for n, src in base if n not in gone]


def _colour_doomed(O, payload, mx_in=None):
    """Rows (clips, their playback wrappers, layers) a colour delete in "delete" mode removes in this save: an edit or an
    action list for one of them is dropped, a delete wins (computed up front, the colour section runs much later)."""
    raw = payload.get("deletedGroups")
    if raw is None and isinstance(mx_in, dict):
        raw = mx_in.get("deletedGroups")
    out = set()
    for e in raw if isinstance(raw, (list, tuple)) else []:
        if isinstance(e, dict) and e.get("mode") == "delete":
            try:
                gid = int(e.get("id"))
            except (TypeError, ValueError):
                continue
            if gid in O and O[gid][0] == "Group":
                for tid in refs(O[gid][1].get("tracks")):
                    if tid in O and O[tid][0] == "Track":
                        out |= _clip_rows(tid, O)
    return out


def make_plan(p, payload):
    """TE_NEW_FX_IN_ACTIONS: an action or controller binding may target a NEW effect of this same save by its
    provisional id ("#<id>"). The real id is only known once the mixer part is planned, so the plan is built once to
    learn it, the targets are rewritten, and the plan is built again."""
    payload, dead_lines = _drop_dead_new(p, payload)
    try:
        pl = _make_plan(p, payload)
    except NothingToWrite as ex:
        if getattr(ex, "pl", None) is not None:
            ex.pl.notes.extend(dead_lines)
        raise
    pl.notes.extend(dead_lines)
    add = (payload.get("mixer") or {}).get("add") or {}
    fx = {k: v for k, v in pl.mx_added.items() if (add.get(k) or {}).get("t") == "Effect"}
    used = {k: v for k, v in (payload.items()) if k in ("actions", "hw")}
    mapped = _map_vals(used, fx)
    if mapped == used:
        return pl
    pl = _make_plan(p, dict(payload, **mapped))
    pl.notes.extend(dead_lines)
    if any(pl.mx_added.get(k) != v for k, v in fx.items()):
        raise WholeStop("mixer: the new effects did not get the same ids twice. Nothing written.")
    return pl


def _make_plan(p, payload):
    O = p.objs
    pl = Plan()
    pl.sql_changed, pl.sql_new, pl.sql_deleted = {}, {}, set()
    pl.lines = []
    pl.group_lines = []   # 2026-11-21: deletedGroups (empty colour tracks) report lines
    pl.skipped = []       # 2026-12-14 save overhaul: [{"what", "why", "kind": "gone"}] things dropped because they are already gone
    pl.warnings = []      # written anyway, but the user should know (overlaps, option fallbacks)
    pl.notes = []         # round 1: plain facts for the result window (counts)
    pl.orphan_removed = None
    pl.orphan_only = False
    pl.sql_retype, pl.retype_edits, pl.retype_cut = {}, {}, set()
    pl.res_candidates, pl.res_gone, pl.res_states, pl.mx_lib = set(), set(), set(), {}

    def gone(what, why):
        pl.skipped.append({"what": what, "why": why, "kind": "gone"})

    def name_of(oid):
        """Plain-English name of an object in the file, for the result lists."""
        if oid in O:
            t, d = O[oid]
            kind = {"ButtonWidget": "button", "SliderWidget": "slider / dial", "SteppedDialWidget": "stepped dial",
                    "ButtonGridWidget": "button grid", "XYPadWidget": "XY pad", "ClipSlicerWidget": "clip slicer",
                    "TextWidget": "text", "TutorialWidget": "info widget", "Track": "clip", "Scene": "page", "Group": "color", "Effect": "effect"}.get(t, t)
            nm = d.get("title") or d.get("name") or ""
            return f'{kind} "{nm}"' if nm else f"{kind} without name"   # v0.19 TE-94: no object number
        return "a deleted object"
    seq = int(p.meta.get("sequence", 0))
    project = next((d for t, d in O.values() if t == "Project"), {})
    scenes = refs(project.get("scenes")) or [i for i, (t, _) in O.items() if t == "Scene"]
    # TE-125: what the mixer deletes (with everything only those things own) is known before anything else is planned
    md = mx_delete.plan(O, payload, _effect_instance(p))
    pl.md = md
    scene_of = {}
    for sid in scenes:
        for w in refs(O[sid][1].get("widgets")):
            scene_of[w] = sid
        for tr in refs(O[sid][1].get("tracks")):
            scene_of.setdefault(tr, sid)
    # round 1, item 5: a Scene row that Project.scenes does not list (an old / hidden page) can still list widgets, also widgets that
    # sit on a live page. Deleting such a widget has to take it out of those lists too (and change nothing else on that page).
    orphan_scenes_of = {}
    for sid, (t_, d_) in O.items():
        if t_ == "Scene" and sid not in scenes:
            for w in refs(d_.get("widgets")):
                orphan_scenes_of.setdefault(w, []).append(sid)

    # --- R9: deleted pages. payload["deletedScenes"] = [page id, ...]. A page is deleted with its widgets (through the
    # widget-delete path below: bindings, labels, profile clean-up), its "Select Scene:<id>" page link, and its entry in
    # Project.scenes. A page that still holds clips is refused: clips are deleted by the colour-delete path, not here.
    # R10: with payload["withClips"] = true the page's clips (Track + TrackPlaybackSequenceTrack wrapper + layers/segments)
    # go too, and payload["orphanClips"] = true also removes clips that sit on no page at all. A clip that another page
    # still lists, or an object outside the allowed lists that still points at a deleted clip, REFUSES the whole push.
    scene_gone, clip_gone, clip_lines = [], set(), []
    scenes_orig = list(scenes)   # page index (as the page sends it) -> page id, BEFORE deleted pages drop out
    ds = payload.get("deletedScenes") or []
    with_clips, orphan_clips = bool(payload.get("withClips")), bool(payload.get("orphanClips"))
    dc_req = payload.get("deletedClips") or []   # 2026-12-09: single clips deleted in the editor
    if ds or orphan_clips or dc_req:
        if not isinstance(ds, list):
            raise PushError("deletedScenes must be a list of page ids")
        payload = dict(payload)
        payload["deleted"] = list(payload.get("deleted") or [])
        payload["hw"] = list(payload.get("hw") or [])
        have = {str(b.get("Trigger", "")).split(":", 1)[1] for b in plistlib.loads(p.profile_bytes).get("Bindings", [])
                if str(b.get("Trigger", "")).startswith("Select Scene:")}
        for k in ds:
            try:
                sid = int(k)
            except (TypeError, ValueError):
                raise PushError(f"deletedScenes: {k!r} is not a page id")
            if sid in scene_gone:
                raise PushError(f"deletedScenes: page #{sid} is listed twice")
            if sid not in O:
                gone(f"delete page #{sid}", "the page is not in the file any more (deleted by an earlier save)")
                continue
            if O.get(sid, ("",))[0] != "Scene":
                raise PushError(f"deletedScenes: #{sid} is not a page in this file. Nothing written.")
            sd = O[sid][1]
            if refs(sd.get("tracks")) and not with_clips:
                raise PushError(f"deletedScenes: page #{sid} {sd.get('title') or ''!r} still holds {len(refs(sd.get('tracks')))} clip(s). "
                                "Give withClips to delete them with the page. Nothing written.")
            for w in refs(sd.get("widgets")):
                if w not in O or O[w][0] not in WIDGET_TYPES:
                    raise PushError(f"deletedScenes: page #{sid} holds #{w}, which is not a widget this step can delete. Nothing written.")
                payload["deleted"].append(w)
            if str(sid) in have and not any(isinstance(e, dict) and e.get("link") and str(e.get("scene")) == str(sid) for e in payload["hw"]):
                payload["hw"].append({"link": True, "scene": str(sid), "prof": None})
            scene_gone.append(sid)
        proj_all = refs(project.get("scenes"))
        if proj_all and not [x for x in proj_all if x not in scene_gone]:
            raise HardStop("deletedScenes: a project needs at least one page. Nothing written.")
        scenes = [x for x in scenes if x not in scene_gone]   # their widgets are removed below, not edited
        # --- clips of the deleted pages (+ clips on no page) -------------------------------------------------
        gone_tracks = set()
        for k in dc_req:
            try:
                t = int(k)
            except (TypeError, ValueError):
                raise PushError(f"deletedClips: {k!r} is not a clip id. Nothing written.")
            if t not in O:
                gone(f"delete clip #{t}", "the clip is not in the file any more (deleted by an earlier save)")
                continue
            if O[t][0] != "Track":
                # round 1 (2026-12-15): only this item is skipped (listed by name, in the "NOT written" list); the object stays as it is
                raise PushError(f"{name_of(t)} is not a clip, so it was not deleted through the clip path. It is untouched.")
            gone_tracks.add(t)
        dc_set = set(gone_tracks)
        for sid in scene_gone:
            gone_tracks |= set(refs(O[sid][1].get("tracks")))
        all_scene_ids = [i for i, (t, _) in O.items() if t == "Scene"]
        listed_elsewhere = set()
        for sid in all_scene_ids:
            if sid not in scene_gone:
                listed_elsewhere |= set(refs(O[sid][1].get("tracks")))
        shared = (gone_tracks & listed_elsewhere) - dc_set
        if shared:
            raise HardStop("deletedScenes: clip(s) " + ", ".join("#%d" % x for x in sorted(shared)[:8]) +
                            " are also listed by a page that stays. Nothing written.")
        if orphan_clips:
            gone_tracks |= {i for i, (t, _) in O.items() if t == "Track"} - listed_elsewhere - gone_tracks
        for t in sorted(gone_tracks):
            if O.get(t, ("",))[0] != "Track":
                raise HardStop(f"deletedScenes: #{t} is not a clip. Nothing written.")
            clip_gone |= _clip_rows(t, O)
        n_clip_rows = len(clip_gone)
        ok_lists = {("Group", "tracks"), ("Group", "previouslyPlayingTracks"), ("Scene", "previouslyPlayingTracks"),
                    ("Sequence", "sequenceTracks"), ("Scene", "tracks")}   # Scene.tracks: a page that stays drops the deleted clip
        doomed_all = set(scene_gone) | clip_gone
        for oid, (ot, od) in O.items():
            if oid in doomed_all or oid in {w for sid in scene_gone for w in refs(O[sid][1].get("widgets"))}:
                continue
            for key, val in od.items():
                hit = [x for x in _refs_of(val) if x in clip_gone]
                if hit and (ot, key) not in ok_lists:
                    raise HardStop(f"deletedScenes: #{oid} {ot} .{key} still points at deleted clip #{hit[0]}. Nothing written.")
        clip_lines.append(f"{len(gone_tracks)} clip(s) deleted ({len(clip_gone)} rows incl. playback wrappers / layers)")
        scenes = [x for x in scenes if x not in scene_gone]   # their widgets are removed below, not edited

    # --- deletes (+ attached text labels)
    deleted = set()
    for k in payload.get("deleted") or []:
        try:
            oid = int(k)
        except (TypeError, ValueError):
            raise PushError(f"delete: {k!r} is not an object id")
        if oid not in O:
            # already gone (e.g. deleted by an earlier save of the same editor session): nothing to do
            gone(f"delete widget #{oid}", "it is not in the file any more (deleted by an earlier save)")
            continue
        if O[oid][0] not in WIDGET_TYPES:
            raise PushError(f"#{k} is not a widget in this file (clips can't be deleted in this step)")
        deleted.add(oid)
    for oid, (t, d) in O.items():
        if t == "TextWidget" and ref(d.get("anchor")) in deleted and oid not in deleted:
            deleted.add(oid)
            pl.lines.append(f"#{oid} text label \"{d.get('title') or ''}\" deleted with the widget it is attached to (#{ref(d.get('anchor'))})")
    pl.deleted = deleted

    # --- layout edits of existing objects
    edits = {}
    doomed_colour_rows = _colour_doomed(O, payload, mx_in=payload.get("mixer"))
    for k, e in (payload.get("edits") or {}).items():
        try:
            ek = int(k)
        except (TypeError, ValueError):
            raise PushError(f"edit: {k!r} is not an object id")
        if ek in deleted or ek in clip_gone or ek in scene_gone or ek in doomed_colour_rows:
            gone(f"change of {name_of(ek)}", "it is deleted in this same save (a delete wins)")
            continue
        if ek not in O:
            gone(f"change of #{ek}", "it is not in the file any more (deleted by an earlier save)")
            continue
        unk = sorted(str(kk) for kk in (e if isinstance(e, dict) else {}) if kk not in ("frame", "label", "color", "options", "flags", "feedback"))
        if unk:
            pl.warnings.append(f"Change of {name_of(ek)}: {', '.join(unk)} is not something the editor writes; it was ignored.")
        edits.update(lp_core.check_edits(p, {k: e}))
    swapped = _retype_ids(payload)
    for oid, e in list(edits.items()):
        if oid in swapped:                 # applied after the swap, to the new row (_apply_retype)
            if "frame" in e:
                e["frame"] = snap_frame(list(e["frame"]))
            pl.retype_edits[oid] = edits.pop(oid)
    for oid, e in edits.items():
        if "frame" in e:
            old_f = list(e["frame"])
            e["frame"] = snap_frame(old_f)
            if e["frame"] != [round(float(x), 6) for x in old_f]:
                pl.lines.append(_snap_line(f"#{oid} {O[oid][0]} \"{O[oid][1].get('title') or ''}\"", old_f, e["frame"]))
        new_raw = lp_core.edit_object(p.raw[oid], e, O[oid][0])
        if new_raw != p.raw[oid]:
            pl.sql_changed[oid] = new_raw
            pl.lines.append(lp_core.describe(p, oid, e))
    pl.edits = edits

    # --- new widgets
    uid2id, new_frames = {}, {}
    scene_add = {}
    widget_targets = []   # 07.3: (type, new id, page target) - resolved after `create`, a page may be new
    # 25_fixes: a duplicate is a byte copy of a row Loopy wrote. Loopy leaves out default keys (Editor_Base:
    # a button grid without "titles", a clip slicer without "radioStyle"), so a duplicate is checked against
    # its source row's keys (like a copied mixer strip), not against the full new-row inventory.
    pl.dup_keys = {}
    for a in payload.get("added") or []:
        kind = a.get("kind")
        if kind not in KIND2TYPE:
            raise PushError(f"new item of kind {kind!r} can't be created in this step (clips are not created/deleted yet)")
        typ = KIND2TYPE[kind]
        said = "info widget" if kind == "tutorial" else kind      # the word the result lists use
        # 07.3: the widget's page is an index into the file's scene list (unchanged) OR the uid of a Scene
        # created in this same payload: "pageUid" (or "page" sent as a uid string). A page that already exists
        # in the file is addressed by its index; a uid only ever names something created in this push.
        page_uid, pg = a.get("pageUid"), a.get("page")
        if isinstance(page_uid, str) and page_uid.strip():
            target = ("uid", page_uid.strip())
        elif isinstance(pg, str) and pg.strip():
            target = ("uid", pg.strip())
        elif isinstance(pg, int) and not isinstance(pg, bool) and 0 <= pg < len(scenes_orig):
            target = ("idx", pg)
        else:
            raise PushError(f"new widget {a.get('uid')}: bad page {pg!r} (an index 0..{len(scenes_orig) - 1}, "
                            "or pageUid = the uid of a page created in this push)")
        seq += 1
        nid = seq
        fr = snap_frame(a["frame"])
        if fr != [round(float(x), 6) for x in a["frame"]]:
            pl.lines.append(_snap_line(f"new {said} {a.get('uid')}", a["frame"], fr))
        src = a.get("from")
        if src is not None and int(src) in O and O[int(src)][0] == typ:
            e = {"frame": fr, "label": a.get("label") or ""}
            if a.get("color"):
                e["color"] = a["color"]
            if kind == "steppeddial" and isinstance(a.get("dial"), dict) and a["dial"]:
                e["flags"] = {k: v for k, v in a["dial"].items() if k in lp_core.DIAL_FLAGS}
            raw = lp_core.edit_object(p.raw[int(src)], e, typ)
            how = f"duplicate of #{src}"
            pl.dup_keys[nid] = set(O[int(src)][1])
        else:
            raw = new_widget_json(dict(a, frame=fr))
            how = "new"
            if src is not None:    # 2026-12-15: a copy whose source is gone (or of another kind) is made as a plain new widget: say so
                pl.warnings.append(f"New {said} \"{a.get('label') or ''}\": the widget it should copy (#{src}) is not in the file or is another kind, "
                                   "so it was made as a plain new widget (no copied options or settings).")
        pl.sql_new[nid] = (typ, raw)
        uid2id[str(a.get("uid"))] = nid
        new_frames[nid] = list(fr)
        widget_targets.append((typ, nid, target))
        where = f"page {target[1] + 1}" if target[0] == "idx" else f"the new page uid {target[1]!r}"
        pl.lines.append(f"#{nid} {typ} \"{a.get('label') or ''}\" created on {where} ({how}) at {fr}")
    pl.seq_old, pl.seq_new = int(p.meta.get("sequence", 0)), seq
    pl.uid2id = uid2id

    # --- 07_create: whole new objects + the reference lists that hold them --------------------------
    # create = [{type, uid?, json}] -> new rows, ids from meta.sequence (the same rule as widgets/effects)
    # refs   = [{id, key, op, ref:[type, id-or-uid], index?}] -> one byte-exact reference edit
    pl.obj_ids, pl.obj_lines, pl.obj_refs = {}, [], []
    pl.obj_like = {}            # round 1: uid -> the id of the row a new object was copied from
    pl.mx_strips, pl.res_new, pl.res_plist, pl.mx_strip_order, pl.mx_strip_keys = {}, [], None, None, {}   # 15_plugin_browser: new strips, new Resources/ entries
    pl.mx_lists, pl.mx_list_expect, pl.au_ids, pl.au_of, au_files, pl.mx_lines = {}, {}, {}, {}, {}, []     # TE-163: copied strips
    pl.obj_ref_expect = {}      # 07.3: (owner, key) -> (op, want, expected list state) for the read-back check
    for c in (payload.get("create") or []):
        if not isinstance(c, dict):
            raise PushError("create: every entry must be {type, uid?, json}")
        typ = c.get("type")
        if typ not in CREATE_TYPES:
            raise PushError(f"create: a {typ!r} object cannot be created yet "
                            f"(allowed: {', '.join(sorted(CREATE_TYPES))}). Nothing written.")
        js = c.get("json")
        if c.get("copy") is not None:     # TE-163: the row of the file, byte for byte, with the editor's values
            raw = _copy_row(p, pl, O, c, au_files)
            if typ in COPY_STRIPS:
                raw = _set_values(raw, c.get("set") or {}, O, pl, f"new {typ}")
                pl.dup_keys[seq + 1] = set(json.loads(p.raw[int(c["copy"]["from"])])) - {"outputBusDestinations", "outputConfigurations", "inputConfigurations", "resourcePath", "state"}
        if c.get("copy") is None and not isinstance(js, dict):
            raise PushError(f"create: the new {typ} needs a json object")
        if c.get("like") is not None:   # round 1: a copy of a row Loopy wrote, with the overrides applied
            lid = _like_pick(O, typ, c["like"])
            base = json.loads(p.raw[lid]) if lid is not None else dict(NEW_ROW[typ])
            if base.get("outputConfigurations") == {}:
                del base["outputConfigurations"]
            soft = c.get("soft") or {}
            if not isinstance(soft, dict):
                raise PushError(f"create: the new {typ}: 'soft' must be an object")
            js = dict(base)
            js.update(c["json"])
            for k, v in soft.items():       # a key the copied row lacks is added only for a value the user set (not Loopy's default)
                if k in base or (k != "outputBusDestinations" and v not in (0, False, None, {"_type": "Set", "_value": []})):
                    js[k] = v
            for k in (c.get("drop") or []):
                js.pop(k, None)
            pl.obj_like[str(c.get("uid"))] = lid
        if c.get("copy") is not None:
            js = json.loads(raw)
        # 07.4: a new row must be semantically complete before anything is written (docs/file-format/new-objects.md §2)
        missing = [] if c.get("copy") is not None else _missing_required(typ, js)
        if missing:
            raise HardStop(f"create: the new {typ!r} row is missing {', '.join(missing)} "
                            f"(see docs/file-format/new-objects.md §2). Nothing written.")
        seq += 1
        nid = seq
        # 2026-11-21: new clips (Track rows from the create payload) carry a frame too - snap it on write
        frj = js.get("frame")
        if isinstance(frj, dict) and isinstance(frj.get("_value"), list) and len(frj["_value"]) == 4:
            old_f = list(frj["_value"])
            frj["_value"] = snap_frame(old_f)
            if frj["_value"] != [round(float(x), 6) for x in old_f]:
                pl.lines.append(_snap_line(f"#{nid} {typ} {c.get('uid') or ''}".strip(), old_f, frj["_value"]))
        if c.get("copy") is None:
            raw = json.dumps(js, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        row = json.loads(raw)
        if typ == "HardwareAudioSource" and row.get("monitor") is True and row.get("monitorWithSpeakerOutput") is not True:
            raw = _set_field(raw, "monitorWithSpeakerOutput", "true")   # without it Loopy shows the monitoring as off
        pl.sql_new[nid] = (typ, raw)
        if typ in COPY_STRIPS + ("Group",) and c.get("lists"):   # "Group": the effects of a new color
            pl.mx_lists[nid] = c["lists"]
        if typ in COPY_STRIPS:
            if typ in ("PluginAudioSource", "PluginMIDISource") and c.get("au"):
                pl.au_of[nid] = str(c["au"])
        if typ in COPY_STRIPS and typ != "AudioBus" and "hidden" in js:
            pl.hidden_expect[nid] = bool(js["hidden"])
        uid = c.get("uid")
        if uid is not None:
            if str(uid) in pl.obj_ids or str(uid) in pl.uid2id:
                raise PushError(f"create: duplicate uid {uid!r}")
            pl.obj_ids[str(uid)] = nid
        pl.obj_lines.append(f"#{nid} {typ} created ({len(raw)} bytes)")
        if c.get("placeholder") is True and typ == "HardwareAudioSource":   # a plain information line (no warning), in the save window before and after the save
            pl.notes.append(f"New hardware input '{js.get('title') or ''}' created. If it is silent, replace it on the iPad: everything that targets it stays connected.")
    pl.seq_new = seq

    def _typ_of(oid):
        return pl.sql_new[oid][0] if oid in pl.sql_new else O[oid][0]

    def _resolve_uid_refs(v, mapping):
        """A ref inside a new object's json may name a uid instead of an id: {"_type":"Track","_value":"t1"}.
        After the ids are assigned, turn those into the real ids (type-checked), so a graph of new objects
        can be created in one push."""
        if isinstance(v, dict):
            if "_type" in v and isinstance(v.get("_value"), str) and v["_value"] in mapping:
                oid = mapping[v["_value"]]
                if str(v["_type"]) == _typ_of(oid):
                    v["_value"] = oid
            else:
                for k in list(v):
                    v[k] = _resolve_uid_refs(v[k], mapping)
            return v
        if isinstance(v, list):
            return [_resolve_uid_refs(x, mapping) for x in v]
        return v

    if pl.obj_ids or pl.uid2id:
        mapping = dict(pl.uid2id, **pl.obj_ids)
        for nid, (typ, raw) in list(pl.sql_new.items()):
            js = _resolve_uid_refs(json.loads(raw), mapping)
            au = str(js.get("targetIdentifier") or "")
            if au in pl.au_ids:               # a MIDI destination that names an instrument copied in this same save
                js["targetIdentifier"] = pl.au_ids[au]
            new_raw = json.dumps(js, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            if js != json.loads(raw):
                pl.sql_new[nid] = (typ, new_raw)

    def _owner(v):
        """A file id, or the uid of a new widget / new object -> the real id."""
        if isinstance(v, int) and not isinstance(v, bool):
            oid = v
        else:
            s = str(v)
            if s in pl.uid2id:
                oid = pl.uid2id[s]
            elif s in pl.obj_ids:
                oid = pl.obj_ids[s]
            else:
                raise PushError(f"refs: {v!r} is neither an object id in this file nor the uid of a new object")
        if oid not in O and oid not in pl.sql_new:
            raise Gone(f"refs: #{oid} is not in this file any more (deleted by an earlier save?)")
        if oid in deleted or oid in clip_gone or oid in scene_gone or oid in doomed_colour_rows or oid in md.dead:
            raise Gone(f"refs: #{oid} is deleted in this same save (a delete wins)")
        return oid

    # --- mixer slice 4: the strip order. It names every strip of the project (lp_names.strip_order), also those the stored list lacks,
    # and never adds or removes one. Written before the reference edits below, so that new strips of the same save land in the new order.
    pl.mx_order = None
    _mx = payload.get("mixer")
    if isinstance(_mx, dict) and _mx.get("order") is not None:
        if not isinstance(_mx["order"], list) or not _mx["order"]:
            raise PushError("mixer: an order must be a non-empty list of strip ids. Nothing written.")
        try:
            want = [int(x) for x in _mx["order"]]
        except (TypeError, ValueError):
            raise PushError("mixer: a strip order must contain object ids")
        if len(set(want)) != len(want):
            raise PushError("mixer: a strip order lists an id twice. Nothing written.")
        proj_id = next((i for i, (t, d) in O.items() if t == "Project"), None)
        if proj_id is None:
            raise PushError("mixer: no Project object in this file")
        full = [i for i in lp_names.strip_order(O[proj_id][1], lambda i: O[i][0] if i in O else None) if i not in md.dead]
        lost = [x for x in want if x not in full and x not in md.dead]
        if lost:   # strips that are gone since the page loaded drop out of the order
            gone("strip order", "strip(s) " + ", ".join("#%d" % x for x in lost) + " are not in the file any more: left out of the order")
        want = [x for x in want if x in full]
        if sorted(want) != sorted(full):
            raise PushError(f"mixer: a strip order must name all {len(full)} strips of the project. Nothing written.")
        want.sort(key=lambda i: lp_names.strip_section(O[i][0]))     # strips move inside their own section only
        dead = [r["_value"] for r in (O[proj_id][1].get("mixerChannelsOrder") or []) if isinstance(r, dict) and r["_value"] in md.dead]
        cur = pl.sql_changed.get(proj_id, p.raw[proj_id])            # (the delete step below takes the deleted ones out)
        new = _set_field(cur, "mixerChannelsOrder", "[" + ",".join(_wref(O[i][0], i) for i in want + dead) + "]")
        if new != cur:
            pl.sql_changed[proj_id] = new
            pl.mx_order = want

    for r in (payload.get("refs") or []):
        if not isinstance(r, dict):
            raise PushError("refs: every entry must be {id, key, op, ref:[type, id]}")
        key, op = r.get("key"), r.get("op")
        if not isinstance(key, str) or not key:
            raise PushError("refs: every entry needs a key")
        owner = _owner(r.get("id"))
        rf = r.get("ref")
        if not (isinstance(rf, (list, tuple)) and len(rf) == 2):
            raise PushError(f"refs: 'ref' must be [type, id-or-uid]; got {rf!r}")
        rid = _owner(rf[1])
        typ = pl.sql_new[rid][0] if rid in pl.sql_new else O[rid][0]
        if str(rf[0]) != typ:
            raise PushError(f"refs: #{rid} is a {typ}, not a {rf[0]}")
        ref_text = _wref(typ, rid)
        cur = pl.sql_new[owner][1] if owner in pl.sql_new else pl.sql_changed.get(owner, p.raw[owner])
        index = r.get("index")
        if op == "place":   # round 1: a strip goes to the end of its own section of Project.mixerChannelsOrder
            if key != "mixerChannelsOrder":
                raise PushError("refs: 'place' only works on mixerChannelsOrder")
            pairs = _ref_pairs(json.loads(cur).get(key)) or []
            if not pairs:     # no stored order: none is made up that names only the new strip
                continue
            op, index = "insert", _place_index(pairs, typ)
        if op != "set" and key not in json.loads(cur):   # round 1: a missing list is a skippable item, not a stop of the whole save
            raise PushError(f"refs: #{owner} ({pl.sql_new[owner][0] if owner in pl.sql_new else O[owner][0]}) has no {key} list, so it cannot hold the new reference. Nothing written.")
        new = _list_edit(cur, key, op, ref_text, index)
        if owner in pl.sql_new:
            pl.sql_new[owner] = (pl.sql_new[owner][0], new)
        else:
            pl.sql_changed[owner] = new
        # 07.3: remember the list state AFTER this edit. `_list_edit` works on the running raw, so N refs
        # that append to one list accumulate; the read-back check compares against this, not "is last".
        val = json.loads(new)[key]
        expect = (str(val.get("_type")), val.get("_value")) if op == "set" else _ref_pairs(val)
        pl.obj_ref_expect[(owner, key)] = (op, (str(typ), rid), expect)
        pl.obj_refs.append((owner, key, op, typ, rid, index))
        pl.obj_lines.append(f"#{owner} {key}: {op} {ref_text}")

    # --- 07.3: resolve each new widget's page (an index, or the uid of a Scene created above) -------------
    for typ, nid, target in widget_targets:
        if target[0] == "idx":
            sid = scenes_orig[target[1]]
            if sid in scene_gone:
                raise Gone(f"new widget #{nid}: its page \"{O[sid][1].get('title') or ''}\" is deleted in this same save")
        else:
            u = target[1]
            if u not in pl.obj_ids:
                raise PushError(f"new widget #{nid}: page uid {u!r} is not a Scene created in this payload "
                                "(a page that already exists in the file is addressed by its index in `page`). Nothing written.")
            sid = pl.obj_ids[u]
            if pl.sql_new[sid][0] != "Scene":
                raise PushError(f"new widget #{nid}: page uid {u!r} is a {pl.sql_new[sid][0]}, not a Scene. Nothing written.")
        scene_add.setdefault(sid, []).append((typ, nid))

    # --- scene widget lists (byte edits), on an existing page or one created in this same push
    touched_scenes = set(scene_add) | {scene_of[d] for d in deleted if d in scene_of} | {o_ for d in deleted for o_ in orphan_scenes_of.get(d, [])}
    for sid in touched_scenes:
        new_scene = sid in pl.sql_new
        raw = pl.sql_new[sid][1] if new_scene else pl.sql_changed.get(sid, p.raw[sid])
        i = raw.find(b'"widgets":[')
        if i < 0 or raw.count(b'"widgets":[') != 1:
            raise HardStop(f"page #{sid}: widget list not found")
        j = raw.index(b"]", i)
        body = raw[i + len(b'"widgets":['):j].decode("utf-8")
        items = [x for x in re.findall(r'\{"_type":"\w+","_value":\d+\}', body)]
        if ",".join(items) != body:
            raise HardStop(f"page #{sid}: widget list has an unexpected layout")
        items = [x for x in items if int(re.search(r"(\d+)\}$", x).group(1)) not in deleted]
        items += [_wref(t, n) for t, n in scene_add.get(sid, [])]
        edited = raw[:i] + b'"widgets":[' + ",".join(items).encode() + raw[j:]
        json.loads(edited)
        if new_scene:
            pl.sql_new[sid] = (pl.sql_new[sid][0], edited)
        else:
            pl.sql_changed[sid] = edited
    for oid in deleted:
        pl.sql_changed.pop(oid, None)
        t, d = O[oid]
        if not (t == "TextWidget" and ref(d.get("anchor")) in deleted):   # attached labels got their own line above
            pl.lines.append(f"#{oid} {t} \"{d.get('title') or ''}\" deleted")
    # 2026-11-22: keep a COPY - colour deletes add rows to pl.sql_deleted, but the widget set
    # (pl.deleted) must stay widget-only so its profile Subject clean-up/validation is unchanged.
    pl.sql_deleted = set(deleted)
    if scene_gone or clip_gone:
        proj_id0 = next(i for i, (t, _) in O.items() if t == "Project")
        rawp = pl.sql_changed.get(proj_id0, p.raw[proj_id0])
        new = _strip_refs(rawp, "scenes", set(scene_gone))
        if new is not None:
            rawp = new
        if ref(project.get("currentScene")) in scene_gone:
            left = [x for x in refs(project.get("scenes")) if x not in scene_gone]
            if left:
                rawp = _set_field(rawp, "currentScene", _wref("Scene", left[0]))
        pl.sql_changed[proj_id0] = rawp
        if clip_gone:
            pl.sql_deleted |= clip_gone
            mapping = {x: None for x in clip_gone}
            for oid, (ot, od) in O.items():
                if oid in pl.sql_deleted:
                    continue
                for key, val in od.items():
                    if any(x in mapping for x in _refs_of(val)):
                        cur = pl.sql_changed.get(oid, p.raw[oid])
                        pl.sql_changed[oid] = _touch_refs(cur, key, mapping, strict=True)
            # 2026-12-09: a list that got a ref appended in this save (new clip) AND lost a deleted clip:
            # the read-back expectation must not still contain the deleted clip
            for ok_key, (op0, want0, expect0) in list(pl.obj_ref_expect.items()):
                if op0 != "set" and isinstance(expect0, list):
                    pl.obj_ref_expect[ok_key] = (op0, want0, [x for x in expect0 if not (str(x[1]).isdigit() and int(x[1]) in clip_gone)])
            pl.lines.extend(clip_lines)
        for sid in scene_gone:
            pl.sql_changed.pop(sid, None)
            pl.sql_deleted.add(sid)
            pl.lines.append(f"#{sid} Scene \"{O[sid][1].get('title') or ''}\" (page) deleted with its {len(refs(O[sid][1].get('widgets')))} widget(s)"
                            + ("" if sid in refs(project.get("scenes")) else " - it was hidden (not in the project's page list)"))

    # --- build 5 (10): page order. payload["pageOrder"] = page ids (a new page: its uid) in the wanted order. Only Project.scenes
    # changes (the order of that list is the order of the page buttons); pages are not renumbered anywhere else. An id that is
    # not (or no longer) a page of this save is skipped.
    if payload.get("pageOrder"):
        want_ids = []
        for v in payload["pageOrder"]:
            try:
                want_ids.append(_owner(v))
            except (Gone, PushError):
                continue
        proj_id1 = next(i for i, (t, _) in O.items() if t == "Project")
        rawp = pl.sql_changed.get(proj_id1, p.raw[proj_id1])
        new = _reorder_refs(rawp, "scenes", want_ids)
        if new is not None:
            pl.sql_changed[proj_id1] = new
            pairs = _ref_pairs(json.loads(new).get("scenes"))
            if (proj_id1, "scenes") in pl.obj_ref_expect:
                op0, want0, _old = pl.obj_ref_expect[(proj_id1, "scenes")]
                pl.obj_ref_expect[(proj_id1, "scenes")] = (op0, want0, pairs)
            names = []
            for x in pairs or []:
                sd = pl.sql_new[x[1]][1] if x[1] in pl.sql_new else None
                names.append((O[x[1]][1].get("title") if x[1] in O else (json.loads(sd).get("title") if sd else None)) or f"#{x[1]}")
            pl.lines.append("Page order: " + " | ".join(str(n) for n in names))

    # --- actions (Internal profile) + clean-up of deleted ids in every profile
    pl.profiles = {}
    names = [lp_core.PROFILE] + sorted(n for n in p.names if n.startswith("Control Profiles/") and n.endswith(".controllerprofile"))
    with zipfile.ZipFile(p.zip) as z:
        raws = {n: z.read(n) for n in names}
    parsed = {n: plistlib.loads(raws[n]) for n in names}
    tm = type_map(parsed.values())
    orig = parsed[lp_core.PROFILE]["Bindings"]
    # R4: profiles are created / renamed / deleted first, so every later edit sees the final set of files
    pl.pops = profile_ops.apply([e for e in (payload.get("hw") or []) if isinstance(e, dict) and e.get("pop")],
                                names, raws, parsed, midi=profile_ops.midi_devices(O))
    with zipfile.ZipFile(p.zip) as z:
        source_entries = z.namelist()
    pl.layout = profile_ops.zip_layout(pl.pops, source_entries) if pl.pops.any else None
    for n in names:      # TE-125: actions read from the file still count the sends as they are in the file
        for b in parsed.get(n, {}).get("Bindings", []):
            mx_delete.mark(b.get("Actions", []), md)
    pl.hw_par = {}
    act_lines = []
    pl.ghost_lines = []
    # TE-123: no save leaves a ghost behind it (the old payload key "ghosts" is accepted and ignored)
    leftover = {b.get("Trigger", "").partition(":")[0] for b in orig}

    def wid_of(key):
        if str(key) in uid2id:
            return uid2id[str(key)]
        # 27_copy_widgets: a clip copied with Ctrl+C / Ctrl+V is a Track created in this push (create uid);
        # its actions are written like any clip's (Trigger "<new id>:<gesture>" in the Internal profile)
        if str(key) in pl.obj_ids and pl.sql_new[pl.obj_ids[str(key)]][0] == "Track":
            return pl.obj_ids[str(key)]
        try:
            oid = int(key)
        except ValueError:
            raise PushError(f"actions for an unknown widget {key!r}")
        if str(oid) in leftover:
            return oid            # already has bindings in the file (incl. leftovers of deleted ids, colours…): edit/remove allowed
        if oid not in O:
            raise Gone(f"actions for #{key}: it is not in the file any more (deleted by an earlier save)")
        if O[oid][0] not in WIDGET_TYPES and O[oid][0] != "Track":
            raise PushError(f"actions for #{key}, which is not a widget or clip in this file")
        return oid

    changes = {}  # widget id -> entries
    for key, entries in (payload.get("actions") or {}).items():
        oid = wid_of(key)
        if oid in deleted or oid in clip_gone or oid in doomed_colour_rows or oid in scene_gone:
            gone(f"actions of {name_of(oid)}", "it is deleted in this same save (a delete wins)")
            continue
        changes[oid] = entries or []
    uid_map = dict(pl.uid2id, **pl.obj_ids)   # G1: a uid inside an action Subject must become the real id

    # 06.4: hardware (APC / nano) bindings. payload["hw"] = [{prof, dev, i, j, subj}] rewrites one action's
    # Subject inside one controller-profile binding. Only an existing binding/action can be edited (never
    # added or removed); the profile is re-serialised by the proven lp_plist writer and every binding that
    # was not the target is copied back as its original text block (the "untouched stays byte-identical" rule).
    pl.hw_edits = []
    pl.hw_dels = []
    pl.hw_sets = []   # [(n, trig, expected actions)] for validate()
    hw_sets = {}      # n -> {trig: [action spec]}
    hw_by_file = {}   # n -> [(i, j, subj, gest)]: rewrites of existing actions; gest = None = 06.4 subject-only
    hw_new = {}       # n -> [{"Trigger": t, "Actions": [{"Identifier": g, "Subject": s}]}]: new bindings ("+ Add binding")
    hw_del = []       # [(n, i, j)]: deletions of an action ("✕" in the MIDI tab)
    hw_retrig = {}    # n -> {i: new trigger}: v0.19 build F, Find & replace "Controller bindings" / "MIDI" (channel, number, message kind of a binding)
    pl.hw_retrig = {}   # (n, i) -> new trigger, for validate()
    # R6: page <-> profile links. {link: true, scene: <page id>, prof: <profile name> | null (= unlink)}
    # Loopy stores them in the Internal profile as trigger "Select Scene:<page id>" -> "Switch Control Profile",
    # Subject = profile name, Parameters Context 1 (seen in JAM_BASE and Lp8x5_Clean; written by Loopy itself).
    links = {}
    prof_names = {profile_ops.split_name(x)[0] for x in names if profile_ops.split_name(x)}
    have_link = {str(b.get("Trigger", "")).split(":", 1)[1] for b in orig if str(b.get("Trigger", "")).startswith("Select Scene:")}
    for e in (payload.get("hw") or []):
        if not (isinstance(e, dict) and e.get("link")):
            continue
        scene, to = str(e.get("scene", "")), e.get("prof")
        if not scene.isdigit():
            raise PushError(f"page link: {scene!r} is not a page id")
        if scene in links:
            raise PushError(f"page link: page {scene} is listed twice")
        if to is None:
            if scene not in have_link:
                raise Gone(f"page link: page {scene} has no link any more (already removed)")
        else:
            if int(scene) not in O or int(scene) in scene_gone:
                raise Gone(f"page link: page #{scene} is not in this file any more (or is deleted in this same save)")
            if O.get(int(scene), ("",))[0] != "Scene":
                raise PushError(f"page link: #{scene} is not a page in this file")
            if not isinstance(to, str) or to not in prof_names:
                raise Gone(f"page link: controller profile {to!r} is not in this file any more (deleted or renamed in this save, or by an earlier one)")
        links[scene] = to
    for e in (payload.get("hw") or []):
        if isinstance(e, dict) and (e.get("pop") or e.get("link")):
            continue                                       # R4 / R6: handled above
        if not isinstance(e, dict):
            raise PushError("hw: every hardware edit must be {prof, dev, i, j, subj} or a v06.7/v06.8 addition (gest / del / new)")
        prof, dev = e.get("prof"), e.get("dev")
        if not isinstance(prof, str) or not isinstance(dev, str):
            raise PushError("hw: an edit needs the profile name and the device file name")
        n = f"Control Profiles/{prof}.lpcontrolprofile/{dev}.controllerprofile"
        if n not in raws:
            raise Gone(f"hw: controller profile {prof!r} / {dev!r} is not in this file any more (deleted or renamed in this save, or by an earlier one)")
        if e.get("set"):                                   # 21_controller_remap R3: the Controllers view
            trig, specs = e.get("trig"), e.get("actions")
            if not isinstance(trig, str) or not trig or not isinstance(specs, list):
                raise PushError("hw: a controller change needs a trigger and a list of actions")
            if trig in hw_sets.setdefault(n, {}):
                raise PushError(f"hw: {prof} / {trig} is listed twice")
            hw_sets[n][trig] = specs
            continue
        if e.get("retrig"):                                # v0.19 build F: a binding's trigger (channel / number / message kind)
            try:
                i = int(e.get("i"))
            except (TypeError, ValueError):
                raise PushError("hw: a trigger change needs an integer binding index i")
            oldb = parsed[n].get("Bindings", [])
            if not (0 <= i < len(oldb)):
                raise PushError(f"hw: {prof} / {dev} has {len(oldb)} binding(s); #{i} does not exist")
            nt = e.get("trig")
            if not isinstance(nt, str) or not RE_RETRIG.match(nt):
                raise PushError(f"hw: {nt!r} is not a valid controller trigger. Nothing written.")
            if i in hw_retrig.setdefault(n, {}):
                raise PushError(f"hw: binding {i} of {prof} / {dev} is changed twice")
            hw_retrig[n][i] = nt
            continue
        if e.get("new") or e.get("gest") is not None:
            # 2026-11-29: these wrote a gesture word ("Press") as the action's Identifier, with no Parameters
            raise PushError("hw: adding a binding or changing a gesture from the MIDI tab is switched off (it wrote "
                            "an action Loopy does not use). Use the Controllers view. Nothing written.")
        try:
            i, j = int(e.get("i")), int(e.get("j"))
        except (TypeError, ValueError):
            raise PushError("hw: a binding edit needs an integer binding index i and action index j")
        oldb = parsed[n].get("Bindings", [])
        if not (0 <= i < len(oldb)):
            raise PushError(f"hw: {prof} / {dev} has {len(oldb)} binding(s); #{i} does not exist")
        acts = oldb[i].get("Actions") or []
        if not (0 <= j < len(acts)):
            raise PushError(f"hw: binding {i} of {prof} / {dev} has {len(acts)} action(s); #{j} does not exist")
        gest = None
        if e.get("del"):                                   # the MIDI tab's ✕: remove the action
            hw_del.append((n, i, j))
            pl.hw_dels.append((n, i, j))
            continue
        subj = e.get("subj")
        if not isinstance(subj, str) or not subj.strip():
            raise PushError("hw: a new Subject must be a non-empty string")
        subj = _map_subj(subj, uid_map)
        for tok in [x.strip() for x in subj.split(",")]:
            if tok.startswith("#") and not re.match(r"^#\d+(?::|$)", tok):
                raise HardStop(f"hw: the new target {tok!r} is not a real target (#<id>[:param]). Nothing written.")
        hw_by_file.setdefault(n, []).append((i, j, subj, None))
        par = e.get("par")           # TE-125: the new target is a send: which "Send N"
        if par is not None:
            if not isinstance(par, str) or (par and not mx_delete.RE_SEND.match(par)):   # "" = the send is emptied
                raise PushError(f"hw: {par!r} is not a send")
            pl.hw_par[(n, i, j)] = par

    for n in names:
        old = parsed[n].get("Bindings", [])
        newb = [b for b in old]          # same objects; replaced by index below
        keep = list(range(len(old)))
        drop = set()
        appended = []
        if n in hw_by_file:                       # 06.4: rewrite a controller binding's Subject, in place;
            for i, j, subj, gest in hw_by_file[n]:  # v06.7/v06.8: the MIDI tab also changes the gesture
                acts = [dict(a) for a in newb[i].get("Actions", [])]
                was = acts[j].get("Subject")
                if gest is not None:
                    acts[j]["Identifier"] = gest
                else:
                    acts[j]["Subject"] = subj
                    ids = lambda s: set(lp_targets.ids(s))
                    if ids(subj) != ids(old[i]["Actions"][j].get("Subject")):
                        acts[j] = mx_delete.clean(acts[j])   # another target chosen: counted as the sends are after the save
                    if (n, i, j) in pl.hw_par:
                        acts[j]["Parameters"] = dict(acts[j].get("Parameters") or {}, Parameter=pl.hw_par[(n, i, j)])
                    acts[j] = mx_delete.own_send(acts[j], md)
                newb[i] = {**old[i], "Actions": acts}
                keep[i] = None
                pl.hw_edits.append((n, i, j, was, subj if gest is None else was, gest))
                if gest is not None:
                    act_lines.append(f"{n.split('/')[-1][:40]}: mapping {old[i].get('Trigger')} action {j} "
                                     f"gesture {was!r} → {gest!r}")
                else:
                    act_lines.append(f"{n.split('/')[-1][:40]}: mapping {old[i].get('Trigger')} action {j} "
                                     f"({acts[j].get('Identifier')}) Subject {was!r} → {subj!r}")
        if n in hw_new and n != lp_core.PROFILE:   # v06.7/v06.8: "+ Add binding" → append to the profile
            for nb in hw_new[n]:
                appended.append(nb)
                act_lines.append(f"{n.split('/')[-1][:40]}: new mapping ({nb['Actions'][0]['Identifier']}) {nb['Actions'][0]['Subject']}")
        dels = {}
        for dn, i, j in hw_del:                   # v06.7/v06.8: the MIDI tab's ✕ → remove the action
            if dn == n and i < len(old) and j < len(old[i].get("Actions", [])):
                dels.setdefault(i, set()).add(j)
        for i, js in sorted(dels.items()):
            cur = [dict(a) for k, a in enumerate(newb[i].get("Actions", [])) if k not in js]
            for j in sorted(js):
                act_lines.append(f"{n.split('/')[-1][:40]}: mapping {old[i].get('Trigger')} action {j} deleted ({old[i]['Actions'][j].get('Subject')!r})")
            if cur:
                newb[i] = {**old[i], "Actions": cur}
                keep[i] = None
            else:
                drop.add(i)
        if n in hw_retrig:                        # v0.19 build F: change the trigger of existing bindings, keep the actions
            fin = {i: (hw_retrig[n].get(i) if i in hw_retrig[n] else b.get("Trigger")) for i, b in enumerate(old) if i not in drop}
            for i, nt in sorted(hw_retrig[n].items()):
                if i in drop:
                    continue
                if nt != old[i].get("Trigger"):
                    clash = [k for k, t in fin.items() if k != i and t == nt]
                    if clash:
                        raise PushError(f"hw: {n.split('/')[-1][:40]}: the trigger {nt} is already used by another binding of that controller. Nothing written.")
                base = newb[i] if keep[i] is None else old[i]
                newb[i] = {**base, "Trigger": nt}
                keep[i] = None
                pl.hw_retrig[(n, i)] = nt
                act_lines.append(f"{n.split('/')[-1][:40]}: mapping {old[i].get('Trigger')} now triggers on {nt}")
        if n in hw_sets:                          # 21_controller_remap R3
            touched = {i for i, _, _, _ in hw_by_file.get(n, [])} | {i for dn, i, _ in hw_del if dn == n} | set(hw_retrig.get(n, {}))
            dev_file = n.split("/")[-1]
            known = {b.get("Trigger") for m in names if m.split("/")[-1] == dev_file for b in parsed[m].get("Bindings", [])}
            done, lines = hw_set.apply(n, hw_sets[n], old, newb, keep, drop, appended, known, O, deleted | set(clip_gone) | doomed_colour_rows | md.dead, touched)
            pl.hw_sets.extend((n, trig, actions) for trig, actions in done)
            act_lines.extend(lines)
        if n == lp_core.PROFILE:
            for oid, entries in changes.items():
                own = [i for i, b in enumerate(old) if b.get("Trigger", "").partition(":")[0] == str(oid)]
                used = set()
                for e in entries:
                    g = e.get("g")
                    if not g or not isinstance(g, str):
                        raise PushError(f"#{oid}: action group without a gesture")
                    acts = []
                    for a in (e.get("a") or []):
                        a = dict(a, subj=_map_subj(a.get("subj"), uid_map))
                        for k in ("p", "x"):            # 27_copy_widgets: parameters can name a copied clip too
                            if k in a:
                                a[k] = _map_vals(a[k], uid_map)
                                left = _uid_tokens(a[k])
                                if left:
                                    raise HardStop(f"#{oid}: an action parameter still names the new object "
                                                    f"{left[0]!r}, which is not in this push. Nothing written.")
                        acts.append(mx_delete.own_send(build_action(a, e.get("b"), orig, tm), md))
                    for a in acts:      # G1 guard: a target must be a real id (#123, #123:param)
                        for tok in [x.strip() for x in str(a.get("Subject") or "").split(",")]:
                            if (tok.startswith("#") and not re.match(r"^#\d+(?::|$)", tok)) or _uid_tokens(tok):
                                raise HardStop(f"#{oid}: the action target {tok!r} is not a real target - a new "
                                                "object's uid has to be mapped to its id first. Nothing written.")
                    b_idx = e.get("b")
                    slot = b_idx if isinstance(b_idx, int) and b_idx in own and b_idx not in used else None
                    if not acts:
                        continue
                    bd = {"Actions": acts, "Trigger": f"{oid}:{g}"}
                    if slot is not None:
                        used.add(slot)
                        was_b = dict(old[slot], Actions=[mx_delete.clean(a) for a in old[slot].get("Actions", [])])
                        if lp_plist.strict_equal(bd, was_b):
                            newb[slot] = bd      # the page's own numbering: nothing to renumber
                        else:
                            newb[slot], keep[slot] = bd, None
                            act_lines.append(f"#{oid} {decode_actions.gesture_word(g)}: {len(acts)} action(s) replaced")
                    else:
                        appended.append(bd)
                        act_lines.append(f"#{oid} {decode_actions.gesture_word(g)}: new gesture, {len(acts)} action(s)")
                for i in own:
                    if i not in used:
                        drop.add(i)
                        act_lines.append(f"#{oid} {old[i]['Trigger'].partition(':')[2]}: removed")
        if n == lp_core.PROFILE and links:
            done = set()
            for i, b in enumerate(old):
                trig = str(b.get("Trigger", ""))
                if not trig.startswith("Select Scene:") or trig.split(":", 1)[1] not in links:
                    continue
                scene = trig.split(":", 1)[1]
                to = links[scene]
                if to is None or scene in done:
                    drop.add(i)
                    act_lines.append(f"page link removed: page {scene}" + (" (duplicate)" if scene in done else ""))
                else:
                    acts = [a for a in b.get("Actions", []) if a.get("Identifier") == "Switch Control Profile"]
                    a0 = dict(acts[0]) if acts else {}
                    bd = {"Actions": [dict(_link_action(to), **{k: v for k, v in a0.items() if k not in ("Subject", "Identifier")})],
                          "Trigger": trig}
                    if a0 and a0.get("Subject") != to:      # a retargeted link is an edited action: Context 1 (project profile), as Loopy writes it
                        bd["Actions"][0]["Parameters"] = dict(a0.get("Parameters") or {}, Context=1)
                    if not lp_plist.strict_equal(bd, b):
                        newb[i], keep[i] = bd, None
                        act_lines.append(f"page link: page {scene} -> {to}")
                done.add(scene)
            for scene, to in links.items():
                if to is not None and scene not in done:
                    appended.append({"Actions": [_link_action(to, prof_names)], "Trigger": "Select Scene:" + scene})
                    act_lines.append(f"page link: page {scene} -> {to} (new)")
        # TE-116: every save removes leftover triggers. Exactly these bindings: a trigger of the
        # on-screen profile whose id is a number that is no object in the file. An id that some object still points at could
        # mean something else, so it stays and is listed. Nothing else is touched.
        if n == lp_core.PROFILE and payload.get("orphanTriggers"):
            refd = set()
            for _t, _d in O.values():
                for _v in _d.values():
                    refd.update(x for x in _refs_of(_v) if isinstance(x, int))
            rm_ids, rm_n, kept_ids = set(), 0, set()
            for i, b in enumerate(old):
                if i in drop:
                    continue
                a0, _, _ = str(b.get("Trigger", "")).partition(":")
                if not a0.isdigit() or int(a0) in O or int(a0) in changes:
                    continue
                if int(a0) in refd:
                    kept_ids.add(int(a0))
                    continue
                drop.add(i)
                rm_ids.add(int(a0))
                rm_n += 1
            pl.orphan_removed = (rm_ids, rm_n)
            if rm_n:
                pl.notes.append(f"Removed {rm_n} leftover trigger(s) of deleted widgets from the on-screen control profile.")
                act_lines.append(f"on-screen profile: {rm_n} leftover trigger(s) of deleted widgets removed")
                if kept_ids:   # only said together with a removal: otherwise every later save would repeat it
                    pl.notes.append(f"{len(kept_ids)} other leftover trigger(s) stay: something in the file still points at them.")
        n_refs = profile_ops.rewrite_refs(pl.pops, old, newb, keep, drop)
        if n_refs:
            act_lines.append(f"{n.split('/')[-1][:40]}: {n_refs} profile-switch action(s) updated")
        if n in pl.pops.empty and not appended:
            continue
        if not drop and not appended and all(k is not None for k in keep):
            continue
        final_b = [newb[i] for i in range(len(old)) if i not in drop] + appended
        final_k = [keep[i] for i in range(len(old)) if i not in drop] + [None] * len(appended)
        if not old:
            # a profile with no bindings yet (a freshly created project): lp_plist.write_profile needs at
            # least one existing binding to split, so serialise the whole profile with its own writer
            text = lp_plist.dumps(dict(parsed[n], Bindings=final_b))
        else:
            text = lp_plist.write_profile(raws[n].decode("utf-8"), parsed[n], final_b, final_k)
        expect = dict(parsed[n])
        expect["Bindings"] = final_b
        pl.profiles[n] = (text.encode("utf-8"), expect, final_k)
        if (n == lp_core.PROFILE and pl.orphan_removed and pl.orphan_removed[1] and len(drop) == pl.orphan_removed[1]
                and not appended and all(k is not None for k in keep)):
            pl.orphan_only = True   # this profile changes only by the leftover triggers (TE-116)
    pl.act_lines = act_lines
    pl.raws = raws

    # --- mixer (06.2): slice 1 deletes an effect, slice 2 adds one, slice 3 patches an object,         -
    #     slice 4 rewrites the strip order ---------------------------------------------------------------
    # payload["mixer"] = {del: {id: true},
    #                     add: {provisionalId: {t, name, comp, builtin, on, blobFrom}},
    #                     refs: [[stripId, "preFaderEffects"|"postFaderEffects", provisionalId], ...],
    #                     p:   {id: {modelKey: value}},    # slice 3, MX_PATCH_TYPES above
    #                     order: [stripId, ...]}           # slice 4, all strips of the project
    # A deleted effect is dropped from every reference list that holds it (each strip's preFaderEffects /
    # postFaderEffects, Project.effects) and its objects row is deleted - deleting creates no ids, so
    # meta.sequence is not touched. A new effect is a byte copy of an existing instance's row (its plugin
    # state is dictionaryRepresentation) with "enabled" set from "on"; it gets id meta.sequence + 1 and
    # meta.sequence is raised. Its ref is appended at the END of the owner's slot list and to Project.effects.
    # A patch rewrites one row byte-exactly: a whitelisted field, a whole effect slot list, or - via
    # blobFrom - the plugin identity copied from another instance (the row keeps its id, so actions survive).
    # The order is written further up, before the reference edits.
    pl.mx_deleted, pl.mx_added, pl.mx_refs, pl.mx_patched = set(md.dead), {}, [], {}
    for oid in md.missing:
        gone(f"delete mixer item #{oid}", "it is not in the file any more (deleted by an earlier save)")
    if md.dead & deleted:
        raise PushError("mixer: an object is in the mixer's delete list and in the deleted-widget list")
    if pl.mx_order is not None:
        pl.mx_lines.append(f"Strip order: Project.mixerChannelsOrder rewritten ({len(pl.mx_order)} strips) → " + ", ".join(str(i) for i in pl.mx_order))
    mx = payload.get("mixer") or {}
    if not isinstance(mx, dict):
        raise PushError("bad mixer payload")
    # adds first: refs and patches are written against the real ids, which only exist here.
    # 15_plugin_browser: an add is a library entry ({lib}), a copy of an instance in this file ({blobFrom}),
    # an AUv3 instrument strip or a MIDI plugin strip - see _mx_add_objects.
    add = mx.get("add") or {}
    if not isinstance(add, dict):
        raise PushError("bad mixer add payload")
    seq = _mx_add_objects(p, pl, O, add, seq, deleted)

    mx_refs = mx.get("refs") or []
    if not isinstance(mx_refs, list):
        raise PushError("bad mixer refs payload")
    per = {}
    for r in mx_refs:
        if not (isinstance(r, (list, tuple)) and len(r) == 3):
            raise PushError(f'mixer: a ref must be [strip, "preFaderEffects"|"postFaderEffects", newId]; got {r!r}')
        try:
            strip = int(r[0])
        except (TypeError, ValueError):
            raise PushError(f"mixer: bad strip id {r[0]!r} in a ref")
        key = r[1]
        if key not in ("preFaderEffects", "postFaderEffects"):
            raise PushError(f"mixer: ref key {key!r} is not an effect slot list")
        if strip not in O:
            raise Gone(f"mixer: strip #{strip} is not in this file any more (deleted by an earlier save)")
        if not isinstance(O[strip][1].get(key), list):
            raise PushError(f"mixer: #{strip} ({O[strip][0]}) has no {key} list")
        if str(r[2]) not in pl.mx_added:
            raise PushError(f"mixer: ref to {r[2]!r}, which is not a new effect in this payload (a ref appends a new "
                            "effect only; to rewrite an existing slot list use a patch). Nothing written.")
        per.setdefault((strip, key), []).append(pl.mx_added[str(r[2])])
        pl.mx_refs.append((strip, key, pl.mx_added[str(r[2])]))

    # patches (slice 3): a whitelist per object type, so an unsupported field is refused, never dropped
    patches = mx.get("p") or {}
    if not isinstance(patches, dict):
        raise PushError("bad mixer patch payload")
    for k, patch in patches.items():
        try:
            oid = int(k)
        except (TypeError, ValueError):
            raise PushError(f"mixer: bad patched object id {k!r}")
        if oid not in O:
            gone(f"mixer change of #{oid}", "it is not in the file any more (deleted by an earlier save)")
            continue
        if oid in pl.mx_deleted:
            gone(f"mixer change of {name_of(oid)}", "it is deleted in this same save (a delete wins)")
            continue
        typ, d = O[oid]
        if not isinstance(patch, dict) or not patch:
            raise PushError(f"mixer: #{k} has an empty patch")
        allowed = MX_PATCH_TYPES.get(typ)
        if not allowed:
            raise PushError(f"mixer: #{k} is a {typ}, and that object type cannot be patched yet. Nothing written.")
        todo = {}
        for mk, value in patch.items():
            if mk == "lib" and mk in allowed:   # Find & replace: the plugin is replaced by a plugin library entry
                if "blobFrom" in patch:
                    raise PushError(f"mixer: #{k}: a plugin swap takes its source from blobFrom or lib, not both. Nothing written.")
                try:
                    e = plugin_lib.entry(plugin_lib.load(), str(value))
                except KeyError:
                    raise PushError(f"mixer: {value!r} is not in the plugin library. Nothing written.")
                if e["row_type"] != typ:
                    raise PushError(f"mixer: library entry {e['key']!r} is a {e['row_type']}, not a {typ}. Nothing written.")
                pl.mx_lib[oid] = e
                todo[mk] = value
                continue
            if mk == "dictionaryRepresentation":
                raise PushError(f"mixer: #{k}: a raw dictionaryRepresentation patch is refused - a plugin swap must "
                                "go through blobFrom so the identity fields move together. Nothing written.")
            if mk not in allowed:
                raise PushError(f"mixer: #{k} ({typ}): {mk!r} is not a writable field here "
                                f"(writable: {', '.join(sorted(allowed))}). Nothing written.")
            if mk == "blobFrom":
                try:
                    src = int(value)
                except (TypeError, ValueError):
                    raise PushError(f"mixer: #{k}: blobFrom must be an effect id")
                if typ != "Effect":
                    if src not in O or O[src][0] != typ:
                        raise PushError(f"mixer: #{k}: blobFrom #{value} is not a {typ} in this file")
                    if src == oid:
                        raise PushError(f"mixer: #{k}: blobFrom points at the same object")
                    if not (isinstance(O[src][1].get("state"), dict) or O[src][1].get("resourcePath")):
                        raise PushError(f"mixer: #{k}: the source #{src} stores no plugin state to copy. Nothing written.")
                    todo[mk] = value
                    continue
                if src not in O or O[src][0] != "Effect":
                    raise PushError(f"mixer: #{k}: blobFrom #{value} is not an effect in this file")
                if "dictionaryRepresentation" not in O[src][1]:
                    rp = O[src][1].get("resourcePath")
                    raise PushError(f"mixer: #{k}: the source effect #{src} stores no inline plugin state"
                                    + (f" - its state is in the resource file {rp!r}, and the editor can only copy "
                                       "inline state. Nothing written." if rp else " to copy. Nothing written."))
                if src == oid:
                    raise PushError(f"mixer: #{k}: blobFrom points at the same object")
                if "resourcePath" in d and patch.get("dropResource") is not True:
                    raise PushError(f"mixer: #{k}: this slot keeps its plugin state in the resource file "
                                    f"{d['resourcePath']!r}, not inline. Replacing the plugin would leave that file "
                                    "unreferenced. Send dropResource:true with the blobFrom patch to say explicitly "
                                    "that the slot's reference to it is removed (the file itself stays in the .zip). "
                                    "Nothing written.")
            if mk == "dropResource":
                if not isinstance(value, bool):
                    raise PushError(f"mixer: #{k}: dropResource must be true or false")
                if "blobFrom" not in patch:
                    raise PushError(f"mixer: #{k}: dropResource only means something together with blobFrom")
                if "resourcePath" not in d:
                    raise PushError(f"mixer: #{k}: dropResource was given, but this slot has no resourcePath")
            if mk in ("pre", "post") and (oid, MX_FILE_KEY[mk]) in per:
                raise PushError(f"mixer: #{k} {mk} is both patched and appended to. Nothing written.")
            if mk in ("pre", "post"):
                # 15_plugin_browser: a slot list may name a NEW effect by its provisional id (insert at any
                # position, "make independent" in place, one new shared instance on several strips)
                if not isinstance(value, (list, tuple)):
                    raise PushError(f"mixer: #{k} {mk}: an effect slot list must be a list of ids")
                value = [pl.mx_added[str(x)] if str(x) in pl.mx_added else x for x in value]
                dropped = [x for x in value if isinstance(x, int) and (x in pl.mx_deleted or (x not in O and x not in pl.sql_new))]
                if dropped:   # a deleted / vanished effect simply is not in the slot list any more (delete wins)
                    value = [x for x in value if x not in dropped]
                    gone(f"slot list of {name_of(oid)}", "effect(s) " + ", ".join("#%d" % x for x in dropped) + " are gone or deleted in this same save: left out of the list")
                if len(set(_id_list(value))) != len(value):
                    raise PushError(f"mixer: #{k} {mk} lists one effect twice. Nothing written.")
            todo[mk] = value
        if "pre" in todo or "post" in todo:
            for mk in ("pre", "post"):
                if mk in todo:
                    for x in _id_list(todo[mk]):
                        if x in pl.sql_new and pl.sql_new[x][0] == "Effect":
                            continue
                        if x not in O or O[x][0] != "Effect":
                            raise PushError(f"mixer: #{k} {mk}: #{x} is not an effect in this file")
                        if x in pl.mx_deleted:
                            raise PushError(f"mixer: #{k} {mk} still lists #{x}, which is deleted in the same payload")
        pl.mx_patched[oid] = (typ, todo)

    # --- apply: refs, then Project.effects, then patches, then deletes
    for (strip, key), nids in per.items():
        pl.sql_changed[strip] = _append_refs(pl.sql_changed.get(strip, p.raw[strip]), key, nids)
    _apply_strip_lists(p, pl, O)
    _mx_check_owners(p, pl, O)
    if pl.mx_added:   # the global effect list, in the order the effects were added
        proj_id = next(i for i, (t, d) in O.items() if t == "Project")
        pl.sql_changed[proj_id] = _append_refs(pl.sql_changed.get(proj_id, p.raw[proj_id]), "effects",
                                               [pl.mx_added[k] for k in pl.mx_added])

    for oid in sorted(pl.mx_patched):
        typ, todo = pl.mx_patched[oid]
        cur = pl.sql_new[oid][1] if oid in pl.sql_new else pl.sql_changed.get(oid, p.raw[oid])
        new, parts = cur, []
        for mk, value in todo.items():
            if mk in ("pre", "post"):
                before = [r["_value"] for r in (O[oid][1].get(MX_FILE_KEY[mk]) or []) if isinstance(r, dict)]
                ids = _id_list(value)
                new = _set_ref_list(new, MX_FILE_KEY[mk], ids)
                parts.append(f"{mk}-fader effects {before} → {ids}")
            elif mk == "lib":
                e = pl.mx_lib[oid]
                new = _swap_library(p, pl, new, typ, O[oid][1], e, f"#{oid}")
                old_name = (_effect_name(O[oid][1]) or "?") if typ == "Effect" else O[oid][1].get("moduleName")
                parts.append(f"plugin {old_name!r} → library {e['name']!r} ({e['key']}); identity and state only")
            elif mk == "blobFrom" and typ != "Effect":
                src = int(value)
                new = _swap_strip(p, pl, new, src, f"#{oid}")
                parts.append(f"plugin {O[oid][1].get('moduleName')!r} → {O[src][1].get('moduleName')!r} "
                             f"(identity and state copied from #{src}; the strip keeps its own instance id and routing)")
            elif mk == "blobFrom":
                src = int(value)
                drop = todo.get("dropResource") is True
                new = _swap_plugin(new, p.raw[src], drop)
                new, _sw = _fresh_inline(new, f"#{oid}")   # its own instance, not a second use of #src
                parts.append(f"plugin {(_effect_name(O[oid][1]) or '?')!r} → {(_effect_name(O[src][1]) or '?')!r} "
                             f"(state copied from #{src})")
                if drop:
                    parts.append(f"its reference to the state file {O[oid][1]['resourcePath']!r} is removed "
                                 "(the file stays in the .zip)")
            elif mk == "dropResource":
                continue          # consumed by blobFrom above
            elif mk == "inputConf" and value is None:
                if '"inputConfigurations":' in new.decode("utf-8"):
                    new = _del_field(new, "inputConfigurations")
                parts.append(f"inputConfigurations {O[oid][1].get('inputConfigurations')!r} → removed "
                             "(default input of the current device)")
            else:
                fk = _file_key(typ, O[oid][1], mk)
                new = _set_field(new, fk, _patch_text(typ, O[oid][1], mk, value, O))
                if mk == "monitor" and value is True and typ == "HardwareAudioSource":   # switched on: Loopy also wants this key
                    new = _set_field(new, "monitorWithSpeakerOutput", "true")
                parts.append(f"{mk} {O[oid][1].get(fk)!r} → {value!r}")
        if new != cur:
            if oid in pl.sql_new:
                pl.sql_new[oid] = (pl.sql_new[oid][0], new)
            else:
                pl.sql_changed[oid] = new
            pl.mx_lines.append(f"#{oid} {typ}: " + "; ".join(parts))

    for oid in sorted(x for x in pl.mx_deleted if O[x][0] == "Effect"):
        owners = []
        for other, (t, d) in O.items():
            for key in ("preFaderEffects", "postFaderEffects", "effects"):
                if isinstance(d.get(key), list) and any(isinstance(r, dict) and r.get("_value") == oid for r in d[key]):
                    owners.append((other, key))
        for other, key in owners:
            new = _strip_refs(pl.sql_changed.get(other, p.raw[other]), key, pl.mx_deleted)
            if new is not None:
                pl.sql_changed[other] = new
        pl.sql_changed.pop(oid, None)
        nm = _effect_name(O[oid][1])
        nm_txt = ('"%s" ' % nm) if nm else ''
        pl.mx_lines.append(f"#{oid} Effect {nm_txt}deleted from the mixer "
                           f"({len(owners)} reference(s) removed, incl. Project.effects)")

    _mx_place_strips(p, pl, O)   # 15_plugin_browser: new instrument / MIDI plugin strips
    _mx_sequence(p, pl, O, mx.get("sequence"))   # TE-163: a new strip sits where the editor shows it
    _mx_resources(p, pl)                   # 15_plugin_browser: new Resources/*.moduleState + Resources.plist


    # --- colour delete with confirmation (2026-11-22) -----------------------------------------------
    # Top-level payload key `deletedGroups` (server allow-list forwards it; the page also sends the
    # same list as `mixer.deletedGroups` because the server forwards only known mixer keys).
    # Entries are either a scalar Group id = the ORIGINAL "empty colour only" path (its refusals are
    # kept unchanged) or {"id", "mode": "delete"|"move", "to": <Group id when mode=move>} from the
    # right-click confirmation. Everything is computed here, before the backup, so a refusal writes
    # nothing. Action Subjects aimed at the deleted clips/colours go with them (_prune_ghosts); SQLite refs must all be clean.
    dg_raw = payload.get("deletedGroups")
    if dg_raw is None:
        dg_raw = mx.get("deletedGroups")
    if dg_raw is None:
        dg_raw = []
    if not isinstance(dg_raw, (list, tuple)):
        raise PushError("deletedGroups must be a list of Group ids or {id, mode, to} objects")
    colour_specs = []          # (gid, mode, to) with mode in empty | delete | move
    for entry in dg_raw:
        if isinstance(entry, dict):
            try:
                gid = int(entry.get("id"))
            except (TypeError, ValueError):
                raise PushError(f"deletedGroups: bad Group id {entry.get('id')!r}")
            mode = entry.get("mode")
            if mode not in ("delete", "move"):
                raise PushError(f"deletedGroups: bad mode {mode!r} for #{gid} (delete | move)")
            to = None
            if mode == "move":
                try:
                    to = int(entry.get("to"))
                except (TypeError, ValueError):
                    raise PushError(f"deletedGroups: #{gid} mode move needs to = the id of the Group to keep its clips")
                if to == gid:
                    raise PushError(f"deletedGroups: #{gid} cannot move its clips to itself")
                if to not in O or O[to][0] != "Group":
                    raise PushError(f"deletedGroups: #{to} is not a Group in this file (the destination color)")
        else:
            try:
                gid = int(entry)
            except (TypeError, ValueError):
                raise PushError(f"deletedGroups: bad Group id {entry!r}")
            mode, to = "empty", None
        if gid not in O:
            gone("delete a color", "it is not in the file any more (deleted by an earlier save)")
            continue
        if O[gid][0] != "Group":
            raise PushError(f"deletedGroups: #{gid} is a {O[gid][0]}, not a Group. Nothing written.")
        if gid in deleted:
            raise PushError(f"deletedGroups: #{gid} is also in the deleted-widget list. Nothing written.")
        if any(s[0] == gid for s in colour_specs):
            raise PushError(f"deletedGroups: Group #{gid} is listed twice. Nothing written.")
        if to is not None and any(s[0] == to for s in colour_specs):
            raise PushError(f"deletedGroups: cannot move clips into Group #{to}, which is deleted in this save")
        colour_specs.append((gid, mode, to))
    pl.colour_specs, pl.colour_clips, pl.colour_deleted_rows = colour_specs, {}, set()
    staged = {}        # oid -> raw bytes; rewrites accumulate across all specs in this one Push

    def _stage(oid, new):
        if oid in pl.sql_new:
            raise PushError(f"color delete: #{oid} is created in this save, so it cannot also be edited here")
        cur = staged.get(oid, pl.sql_changed.get(oid, p.raw[oid]))
        if new != cur:
            staged[oid] = new

    if colour_specs:
        proj_id = next(i for i, (t, d) in O.items() if t == "Project")
        for gid, mode, to in colour_specs:
            g = O[gid][1]
            own_tracks = refs(g.get("tracks"))
            if mode == "empty":
                # ORIGINAL refusal path, kept: any dependent (clip, source target, MIDI destination,
                # effect/send link or action Subject in any profile) blocks the delete, with NAMES.
                deps = []
                if own_tracks:
                    deps.append(f"#{gid} Group.tracks lists clip(s) " + ", ".join("#%d" % t for t in own_tracks[:8])
                                + (f" (+{len(own_tracks) - 8} more)" if len(own_tracks) > 8 else ""))
                for other, (ot, od) in O.items():
                    if other == gid or other in md.dead:
                        continue
                    for key, val in od.items():
                        if other == proj_id and key in ("groups", "mixerChannelsOrder"):
                            continue
                        if gid in _refs_of(val):
                            nm = od.get("name") or od.get("title") or ""
                            deps.append(f"#{other} {ot} {nm!r} .{key}")
                for n, plist in parsed.items():
                    for bi, bd in enumerate(plist.get("Bindings", [])):
                        trig = bd.get("Trigger", "")
                        for ai, act in enumerate(bd.get("Actions", [])):
                            subj = str(act.get("Subject") or "")
                            if gid in lp_targets.ids(subj):
                                deps.append(f"{n.split('/')[-1]} binding {bi} ({trig}) action {ai} "
                                            f"{act.get('Identifier', '')} Subject {subj!r}")
                if deps:   # S61: skipped, not a stop (2026-12-14): the colour stays and is listed; nothing else depends on the skipped delete
                    raise PushError(f"Cannot delete color Group #{gid} {g.get('name') or ''!r}: still "
                                    "referenced by " + ", ".join(deps[:12])
                                    + (f" (+{len(deps) - 12} more)" if len(deps) > 12 else "")
                                    + ". Nothing written.")
            elif mode == "delete":
                doomed = set()
                for tid in own_tracks:
                    doomed |= _clip_rows(tid, O)
                for rid in doomed:
                    if rid not in O:
                        raise PushError(f"color delete: clip row #{rid} is not in this file")
                    if O[rid][0] == "Group" and rid != gid:
                        raise PushError(f"color delete: #{rid} is a Group, not a clip row")
                pl.colour_deleted_rows |= doomed
                pl.sql_deleted |= doomed
            else:    # move: the clips stay and their Group.tracks + source targets are re-pointed
                pl.colour_clips[gid] = list(own_tracks)
                for tid in own_tracks:
                    cur = staged.get(to, pl.sql_changed.get(to, p.raw[to]))
                    _stage(to, _list_edit(cur, "tracks", "append", _wref("Track", tid)))

        # rewrite every surviving object that refers to the deleted Group or to a deleted clip row
        for gid, mode, to in colour_specs:
            if mode == "move":
                mapping, types = {gid: ("Group", to)}, {"Group"}
            else:
                mapping, types = {gid: None}, None
                mapping.update({r: None for r in pl.colour_deleted_rows})
            for oid, (ot, od) in O.items():
                if oid == gid or oid in pl.colour_deleted_rows:
                    continue
                vals = [x for val in od.values() for x in _refs_of(val)]
                if not any(x in mapping for x in vals):
                    continue
                for key, val in od.items():
                    if not any(x in mapping for x in _refs_of(val)):
                        continue
                    cur = staged.get(oid, pl.sql_changed.get(oid, p.raw[oid]))
                    _stage(oid, _touch_refs(cur, key, mapping, types=types, strict=True))

        # finally drop the old Group from Project.groups and mixerChannelsOrder and delete its row
        for gid, mode, to in colour_specs:
            cur = staged.get(proj_id, pl.sql_changed.get(proj_id, p.raw[proj_id]))
            for key in ("groups", "mixerChannelsOrder"):
                if key not in json.loads(cur):     # a project whose mixer was never sorted has no mixerChannelsOrder
                    continue
                new = _touch_refs(cur, key, {gid: None}, types={"Group"}, strict=True)
                if new is not None:
                    cur = new
            staged[proj_id] = cur
            pl.sql_deleted.add(gid)
            nm = O[gid][1].get("name") or ""
            if mode == "delete":
                detail = (f"{len(refs(O[gid][1].get('tracks')))} clip(s) and {len(pl.colour_deleted_rows)} row(s) deleted; "
                          "source targets cleared")
            elif mode == "move":
                detail = (f"{len(pl.colour_clips[gid])} clip(s) moved to Group #{to}; "
                          "Group.tracks and source targets re-pointed")
            else:
                detail = "0 dependents (the original empty-color rule)"
            pl.group_lines.append(f"#{gid} Group {nm!r} deleted ({mode}): {detail}; "
                                  "refs removed from Project.groups + mixerChannelsOrder")

        for oid, raw in staged.items():
            pl.sql_changed[oid] = raw

    pl.deleted_groups = [s[0] for s in colour_specs]
    if pl.mx_order is not None:
        pl.mx_order = [i for i in pl.mx_order if i not in pl.deleted_groups]
    if pl.mx_strip_order is not None:
        pl.mx_strip_order = [i for i in pl.mx_strip_order if i not in pl.deleted_groups]

    # R4: a new profile needs at least one binding somewhere (Loopy was never seen to save an empty one)
    if pl.pops.any:
        unused = {n for n in pl.pops.empty if n not in pl.profiles}
        kept = {profile_ops.split_name(n)[0] for n in names if n not in unused and profile_ops.split_name(n)}
        for n in sorted(unused):
            prof = profile_ops.split_name(n)[0]
            if prof not in kept:   # S63: skipped, not a stop (2026-12-14): the empty profile is left out (with its page links)
                raise PushError(f"profile {prof!r} is empty: assign at least one control to it before saving. "
                                "Nothing written.")
        pl.layout = [(name, source) for name, source in pl.layout if name not in unused]
        proj_id = next(i for i, (t, _) in O.items() if t == "Project")
        row = profile_ops.project_row(pl.pops, pl.sql_changed.get(proj_id, p.raw[proj_id]))
        if row is not None:
            json.loads(row)
            pl.sql_changed[proj_id] = row

    seq = _apply_retype(p, pl, payload, O, seq, deleted | clip_gone | set(scene_gone) | doomed_colour_rows, gone, name_of)
    _mx_delete_rows(p, pl, O)

    # TE-123: everything that exists in the file and is deleted by this save; nothing may keep pointing at it
    pl.gone_ids = {x for x in set(deleted) | set(clip_gone) | set(scene_gone) | set(pl.sql_deleted) | set(pl.mx_deleted) if x in O}
    _prune_ghosts(pl, parsed, raws, names)

    # --- overlaps (2026-12-14 save overhaul): moved / resized / new widgets and clips that overlap another one are WRITTEN and
    # listed as warnings (Loopy opens an overlapped layout fine; the user tidies it on the iPad). They never stop a save.
    # What is deleted in this save (widgets, clips, rows of a deleted colour, pages) never counts: a new widget may sit
    # exactly where a deleted one was. (Before this, a clip deleted in the same save still blocked a move.)
    final = {}
    gone_all = set(deleted) | set(clip_gone) | set(pl.sql_deleted) | set(pl.mx_deleted)
    all_scenes = [x for x in scenes if x not in scene_gone and x in O] + [x for x in pl.sql_new if pl.sql_new[x][0] == "Scene"]
    page_title = {}
    for sid in all_scenes:
        sd = O[sid][1] if sid in O else json.loads(pl.sql_new[sid][1])
        page_title[sid] = sd.get("title") or f"page #{sid}"
        for w in refs(sd.get("widgets")) + refs(sd.get("tracks")):
            if w in gone_all or w not in O or O[w][0] == "TextWidget":
                continue
            fr = edits.get(w, {}).get("frame") or lp_core.ref_rect(O[w][1])
            final[w] = (sid, fr)
        for t, n in scene_add.get(sid, []):
            if t != "TextWidget":
                final[n] = (sid, new_frames[n])
    moved = {o for o, e in edits.items() if "frame" in e} | set(new_frames)

    def ov_name(x):
        if x in O:
            return O[x][1].get("title") or f"#{x}"
        return (json.loads(pl.sql_new[x][1]).get("title") if x in pl.sql_new else "") or "new widget"
    pairs = set()
    for m in sorted(moved):
        if m not in final:
            continue
        sid, f = final[m]
        for o, (s2, g) in final.items():
            if o == m or s2 != sid or not _overlap(f, g) or (o in moved and o < m):
                continue
            if m in O and o in O and _overlap(lp_core.ref_rect(O[m][1]), lp_core.ref_rect(O[o][1])):
                continue          # they already overlapped in the file: not caused by this save
            if (min(m, o), max(m, o)) in pairs:
                continue
            pairs.add((min(m, o), max(m, o)))
            pl.warnings.append(f"Overlap on {page_title[sid]!r}: \"{ov_name(m)}\" and \"{ov_name(o)}\" overlap. Written anyway "
                               "(Loopy opens it fine); move one of them apart when you can.")
    pl.overlaps = len(pairs)

    pl.seq_new = seq   # adds raise meta.sequence; deletes and patches do not touch it
    if pl.res_new:   # 15_plugin_browser: new Resources/ entries go right after the last existing one
        base = pl.layout if pl.layout is not None else [(n, n) for n in p.names]
        last = max((i for i, (n, _) in enumerate(base) if n.startswith("Resources/")), default=len(base) - 1)
        pl.layout = base[:last + 1] + [(n, None) for n, _ in pl.res_new] + base[last + 1:]
    _sp_plan(p, pl, payload.get("savepoints"))
    _drop_recordings(p, pl)
    # TE-116: leftover triggers alone are no change of the project: a save with nothing else leaves the file as it is.
    # (A NEW file - Save as / Save new version - is cleaned anyway: push() sets orphanAlone.)
    profiles = [n for n in pl.profiles if not (n == lp_core.PROFILE and pl.orphan_only and not payload.get("orphanAlone"))]
    if not (pl.sql_changed or pl.sql_new or pl.sql_deleted or pl.mx_deleted or pl.mx_added or pl.mx_patched or profiles or pl.pops.any or pl.res_new or pl.sp_list):
        if pl.orphan_only:
            pl.notes = [x for x in pl.notes if "leftover trigger" not in x]
        ex = NothingToWrite("Nothing to write: the changes equal what is already in the file.")
        ex.pl = pl   # the notes collected so far (things that were already gone) still belong in the result
        raise ex
    return pl


# ------------------------------------------------------------------ preview (Push dialog, nothing written)
def preview(path, payload):
    """What a push would do: change lines + the actions aimed at widgets being deleted (D5). Never writes."""
    p = lp_core.read_project(path)
    pl, skipped = save_resilient.plan(p, payload)
    if pl is None:
        return {"ok": True, "lines": [], "ghost_lines": [], "skipped": skipped, "warnings": [], "nothing": True}
    return {"ok": True, "lines": [x for x in pl.lines if x] + pl.act_lines + pl.mx_lines + pl.group_lines,
            "ghost_lines": pl.ghost_lines, "skipped": skipped, "warnings": list(pl.warnings), "notes": list(pl.notes)}


# ------------------------------------------------------------------ push
def _prune_action(a, gone, uids=()):
    """TE-123: the action without the targets deleted in this save: `a` itself when it has none, None when nothing is left of it.
    What a text names: lp_targets.py ("Press#2" is a cell, not object 2)."""
    sub = str(a.get("Subject") or "")
    params = [v for v in (a.get("Parameters") or {}).values() if isinstance(v, str)]
    hit = lambda t: any(x in gone for x in lp_targets.ids(t))
    plug = lambda t: lp_targets.plugin(t) in uids if uids else False    # TE-125: MIDI into a deleted plugin
    if any(hit(v) or plug(v) for v in params) or plug(sub):
        return None
    if not hit(sub):
        return a
    left = lp_targets.without(sub, gone)
    return {**a, "Subject": left} if left else None


def _fix_actions(acts, pl, own=None):
    """The actions as they have to be in the written file: "Send N" renumbered (file actions only) and nothing that points at
    something this save deletes. An action that needs nothing is the same object."""
    out = []
    # a widget that became a clip (or the other way) counts as deleted for what OTHER objects aim at it; its own actions stay
    gone = pl.gone_ids | (pl.retype_cut - {own})
    for a in acts:
        for b in mx_delete.send_fix(a, pl.md):
            x = _prune_action(b, gone, pl.md.uids)
            if x is not None:
                out.append(x)
    return out


def _prune_ghosts(pl, parsed, raws, names):
    """TE-123, the last safety net: after everything else, no action of the on-screen profile or of a project control
    profile points at something this save deletes. Targets that were already dead in the file are left alone."""
    gone = pl.gone_ids
    if not gone and not pl.md.slots and not pl.retype_cut:
        return
    kept_names = None if pl.layout is None else {src for _, src in pl.layout}
    total = 0
    for n in names:
        if kept_names is not None and n not in kept_names:
            continue
        if n in pl.profiles:
            _, expect, keep = pl.profiles[n]
        else:
            expect, keep = parsed[n], list(range(len(parsed[n].get("Bindings", []))))
        final_b, final_k, changed, lost = [], [], False, 0
        for b, k in zip(expect.get("Bindings", []), keep):
            trig = str(b.get("Trigger", ""))
            head = trig.partition(":")[0]
            if n == lp_core.PROFILE and head.isdigit() and int(head) in gone:   # the deleted thing's own binding
                changed = True
                continue
            acts = []
            for a in b.get("Actions", []):
                xs = _fix_actions([a], pl, int(head) if n == lp_core.PROFILE and head.isdigit() else None)
                if not xs:
                    lost += 1
                    who = "on-screen" if n == lp_core.PROFILE else re.sub(r"^Control Profiles/([^/]+)\.lpcontrolprofile/[^.]+\.MIDI\.(.+)\.controllerprofile$", r"\2 · profile \1", n)
                    pl.ghost_lines.append(f"{who}: {trig} → {a.get('Identifier')} {a.get('Subject')}")
                acts += xs
            if len(acts) == len(b.get("Actions", [])) and all(x is y for x, y in zip(acts, b.get("Actions", []))):
                clean = [mx_delete.clean(a) for a in acts]
                if any(x is not y for x, y in zip(clean, acts)):
                    changed = changed or k is None
                    b = dict(b, Actions=clean)
                final_b.append(b)
                final_k.append(k)
                continue
            changed = True
            if acts:
                final_b.append({**b, "Actions": [mx_delete.clean(a) for a in acts]})
                final_k.append(None)
        if not changed:
            if n in pl.profiles:          # what is expected to read back carries no marks
                pl.profiles[n] = (pl.profiles[n][0], dict(expect, Bindings=final_b), keep)
            continue
        total += lost
        if not lost and any(k is None for k in final_k):
            pl.act_lines.append(f"{n.split('/')[-1][:40]}: send numbers moved up")
        if not parsed[n].get("Bindings", []):
            text = lp_plist.dumps(dict(expect, Bindings=final_b))
        else:
            text = lp_plist.write_profile(raws[n].decode("utf-8"), parsed[n], final_b, final_k)
        pl.profiles[n] = (text.encode("utf-8"), dict(expect, Bindings=final_b), final_k)
        if n == lp_core.PROFILE:
            pl.orphan_only = False
        if lost:
            pl.act_lines.append(f"{n.split('/')[-1][:40]}: {lost} action(s) lost deleted target(s)")
    if total:
        pl.notes.append(f"Removed the deleted target from {total} action(s) that still pointed at something this save deletes"
                        + (" or swaps between widget and clip." if pl.retype_cut else "."))


def _link_action(prof, all_profs=None):
    """R6: the page -> profile action as Loopy writes it (Lp8x5_Clean, Internal profile). v0.18: a NEW link (all_profs given) lists every project
    profile, the target included, sorted by name, in Parameters.List ('Switch off' = the whole set); an existing link keeps what it has."""
    params = {"Context": 1}
    if all_profs:
        params["List"] = sorted(set(all_profs) | {prof})
    return {"Identifier": "Switch Control Profile", "Parameters": params, "Subject": prof,
            "Time Quantum Flags": 2, "Timing": "Sequential"}


def _write_temp(src, tmp_out, work, pl, steps):
    """Build the finished project (every changed row, profile, resource file) into tmp_out from the plan. Nothing but tmp_out and
    the scratch folder `work` is touched; `steps` gets the plain-English lines of what was written."""
    repl = {}
    if pl.sql_changed or pl.sql_new or pl.sql_deleted or pl.mx_deleted or pl.mx_added or pl.mx_patched:
        with zipfile.ZipFile(src) as z:
            (work / "Project.sqlite").write_bytes(z.read("Project.sqlite"))
        con = sqlite3.connect(work / "Project.sqlite")
        for oid, raw in pl.sql_changed.items():
            if oid in getattr(pl, "sql_retype", {}):
                con.execute("update objects set type=?, contents=? where id=?", (pl.sql_retype[oid], raw, oid))
            else:
                con.execute("update objects set contents=? where id=?", (raw, oid))
        for oid, (typ, raw) in pl.sql_new.items():
            con.execute("insert into objects (id, type, contents) values (?,?,?)", (oid, typ, raw))
        for oid in sorted(pl.sql_deleted) + sorted(pl.mx_deleted):
            con.execute("delete from objects where id=?", (oid,))
        if pl.seq_new != pl.seq_old:
            con.execute("update meta set value=? where name='sequence'", (pl.seq_new,))
        con.commit()
        con.close()
        repl["Project.sqlite"] = (work / "Project.sqlite").read_bytes()
        steps.append(f"Write Project.sqlite: {len(pl.sql_changed)} object(s) changed, {len(pl.sql_new)} created, "
                     f"{len(pl.sql_deleted) + len(pl.mx_deleted)} deleted"
                     + (f"; meta.sequence {pl.seq_old} → {pl.seq_new}" if pl.seq_new != pl.seq_old else ""))
        if pl.mx_deleted or pl.mx_added or pl.mx_patched or pl.mx_order is not None or pl.mx_strips:
            steps.append("Write mixer: " + "; ".join(pl.mx_lines)
                         + (f"; meta.sequence {pl.seq_old} → {pl.seq_new}" if pl.seq_new != pl.seq_old else ""))
    for n, (data, _, _) in pl.profiles.items():
        repl[n] = data
    if pl.res_plist is not None:
        repl["Resources.plist"] = pl.res_plist
    if pl.res_new:   # 15_plugin_browser: each new plugin instance with external state gets its own file
        for n, data in pl.res_new:
            repl[n] = data
        steps.append(f"Write plugin state: {len(pl.res_new)} new Resources/*.moduleState file(s) + Resources.plist")
    if pl.profiles:
        steps.append(f"Write mappings: {len(pl.profiles)} profile file(s) rewritten ({len(pl.act_lines)} mapping change(s))")
        if pl.hw_sets:
            steps.append(f"Write controller remap: {len(pl.hw_sets)} control mapping(s) set "
                         "(every other binding kept byte for byte)")
        if getattr(pl, "hw_retrig", None):
            steps.append(f"Write controller mappings: {len(pl.hw_retrig)} mapping(s) now trigger on another channel, number or message kind (their actions stay)")
        if pl.hw_edits:
            steps.append(f"Write controller mappings: {len(pl.hw_edits)} controller mapping(s) rewritten "
                         "(every other binding kept byte for byte)")
    if pl.pops.any:
        steps.append("Controller profiles: " + "; ".join(pl.pops.lines))
    if pl.sp_list is not None:
        repl[save_points.LIST] = pl.sp_list
        steps.append("; ".join(pl.sp_lines))
    lpproj_zip.repack(src, tmp_out, repl, layout=pl.layout)




def push(path, token, payload, log=print, new_file=False, dest=None):
    """Write the staged changes. The project at `path` can be a normal .lpproj zip, a Files-app zip or a package folder
    (2026-12-14: all three are saved in place; see save_flow.commit_over).
    new_file: the file was just made by Save as (a copy of the open project): no archive copy of it (the source keeps that state).
    dest: Save new version - the result is written to this NEW path (a normal .lpproj zip, never overwriting anything) and
    `path` is not touched here; the caller moves the old file into archive\\ afterwards.
    Otherwise the unedited file is copied to archive\\ (any folder) before it is replaced; see save_flow."""
    path = Path(path)
    steps = []
    p = lp_core.read_project(path)
    steps.append(lp_core.may_save(p, new_file=new_file or dest is not None))
    cur = p.token
    if (cur["info_date"], cur["size"], cur["sha256"]) != (token["info_date"], token["size"], token["sha256"]):
        raise PushError("Stale check failed: the .lpproj changed since this editor loaded it (saved date, size or content differ). "
                        "Reload the editor first so no iPad/other edits get lost. Nothing written.")
    steps.append(f"Stale check: file unchanged since the editor loaded it (saved {p.date_s})")
    src = p.zip            # the normal zip every reader and the writer work from (the file itself for a normal .lpproj)
    if dest is not None:
        dest = Path(dest)
        if dest.exists():
            raise PushError(f"{dest.name} already exists; nothing is ever overwritten. Nothing written.")

    if (new_file or dest is not None) and payload.get("orphanTriggers"):
        payload = dict(payload, orphanAlone=True)
    # 2026-12-14: one bad item is skipped and listed, everything else is written. A HardStop (file could be damaged) or a
    # failure outside any one item still stops the whole save with "Nothing written".
    pl, skipped = save_resilient.plan(p, payload)
    if pl is None:
        steps.append("Nothing to write: the changes equal what is already in the file (the project file was not touched)")
        rep = {"ok": True, "nothing": True, "steps": steps, "backup": "", "archive": "", "kind": p.kind, "new_ids": {}, "new_mixer_ids": {},
               "new_object_ids": {}, "lines": [], "skipped": skipped, "warnings": []}
        if dest is not None:       # Save new version without pending edits: the new file is a normal-zip copy of the project
            tmp_copy = dest.with_name(f".te_copy_{datetime.now():%Y%m%d%H%M%S%f}.lpproj")
            try:
                shutil.copy2(src, tmp_copy)
                q = lp_core.read_project(tmp_copy)
                if q.kind != "zip" or set(q.objs) != set(p.objs) or q.build != p.build:
                    raise PushError("The new file does not read back like the source. Nothing written.")
                try:
                    save_flow.rename_noreplace(tmp_copy, dest)
                except OSError as ex:
                    raise PushError(f"{dest.name} could not be created ({ex}). Nothing written.")
            finally:
                save_flow.remove_path(tmp_copy)
            rep["steps"].append(f"New file {dest.name}: a copy of the project (there were no pending edits)")
            rep["dest"] = str(dest)
        return rep
    if getattr(pl, "deleted_groups", None):
        steps.append("Delete colors: " + "; ".join(pl.group_lines))

    if skipped:
        steps.append(f"Skipped {sum(1 for x in skipped if x['kind'] != 'gone')} item(s) that could not be written and ignored "
                     f"{sum(1 for x in skipped if x['kind'] == 'gone')} that are already gone (listed in the result); everything else is written")
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    target = dest if dest is not None else path

    work = Path(tempfile.mkdtemp(prefix="te_push_"))
    tmp_out = target.parent / f".te_push_{stamp}.lpproj"
    archived, arch_notes, new_kind = None, [], "zip"
    try:
        _write_temp(src, tmp_out, work, pl, steps)

        problems = validate(src, tmp_out, p, pl)
        if problems:
            # 2026-12-15: the finished file failed its check. That is no reason to lose the whole save when only ONE item causes it:
            # plan again with the check inside every attempt, so the item that makes the file fail is skipped and listed (the rest
            # is checked as a whole again below). If no surviving set passes, the save stops as before.
            first = "; ".join(problems[:12])

            def check(pl2):
                w2 = Path(tempfile.mkdtemp(prefix="te_chk_"))
                out2 = tmp_out.with_name(tmp_out.name + ".chk")
                try:
                    _write_temp(src, out2, w2, pl2, [])
                    pr = validate(src, out2, p, pl2)
                finally:
                    shutil.rmtree(w2, ignore_errors=True)
                    try:
                        out2.unlink()
                    except OSError:
                        pass
                if pr:
                    raise PushError("the finished file did not pass its check: " + "; ".join(pr[:3]))
            try:
                pl2, skipped2 = save_resilient.plan(p, payload, check=check)
            except PushError:
                pl2 = None
            if pl2 is None or not skipped2 or len(skipped2) <= len(skipped):
                raise PushError("Validation failed, nothing replaced: " + first)
            pl, skipped = pl2, skipped2
            steps = [x for x in steps if not x.startswith(("Write ", "Controller profiles", "Delete colors"))]
            steps.append(f"One item made the finished file fail its check and was left out ({first[:120]}); the rest was checked again as a whole")
            tmp_out.unlink(missing_ok=True)   # else the writer keeps a copy of the failed attempt in _backups beside the project
            _write_temp(src, tmp_out, work, pl, steps)
            problems = validate(src, tmp_out, p, pl)
        if problems:
            raise PushError("Validation failed, nothing replaced: " + "; ".join(problems[:12]))
        steps.append("Validate: zip intact, only the intended entries rewritten, SQLite integrity ok, only the intended objects differ, "
                     "untouched bindings byte-identical, written bindings read back exactly, "
                     + "no actions left that point at something deleted"
                     + (", no references to deleted mixer items left" if pl.mx_deleted else "")
                     + (", patched fields read back exactly" if pl.mx_patched else "")
                     + (", strip order read back exactly" if pl.mx_order is not None else "")
                     + ", overlaps listed as warnings")
        if dest is not None:
            try:
                save_flow.rename_noreplace(tmp_out, dest)
            except FileExistsError:
                raise PushError(f"{dest.name} appeared in the meantime; nothing is ever overwritten. Nothing written.")
            except OSError as ex:
                raise PushError(f"{dest.name} could not be created ({ex}). Nothing written.")
            steps.append(f"Created {dest.name} (the source file is not changed here)")
        else:
            # the one archive copy: of the UNEDITED file, verified by hash, made only now that there is something valid to write
            if new_file:
                steps.append("Archive: none needed (new file made by Save as; the source is unchanged)")
            else:
                archived = save_flow.archive_copy(path, p.token, stamp)
            try:
                new_kind, kind_note = save_flow.commit_over(path, p.kind, tmp_out, stamp)
            except BaseException:
                if archived is not None:
                    save_flow.remove_path(archived)     # nothing was replaced: the copy would only be clutter
                raise
            if kind_note:
                arch_notes.append(kind_note)
            if archived is not None:
                _, pn = save_flow.prune_archive(path, protect=archived)
                arch_notes += pn
                steps.append(f"Archive: {archived}" + (f" ({'; '.join(arch_notes)})" if arch_notes else ""))
            steps.append(f"Replaced {path.name}" + ("" if p.kind == "zip" else
                         {"fileszip": " (a Files-app zip: written back in the same packaging, or as a normal .lpproj when it is named .lpproj)",
                          "folder": " (package folder replaced as a whole)"}[p.kind]))
    finally:
        if tmp_out.exists():
            try:
                tmp_out.unlink()
            except OSError:
                pass
        shutil.rmtree(work, ignore_errors=True)
    if pl.ghost_lines:
        steps.append(f"Actions that still pointed at something deleted: {len(pl.ghost_lines)} removed")
    rep = {"ok": True, "steps": steps, "backup": str(archived) if archived else "", "archive": str(archived) if archived else "",
           "archiveNotes": arch_notes, "kind": new_kind if dest is None else "zip", "new_ids": pl.uid2id,
           "new_mixer_ids": {**pl.mx_added, **pl.mx_strips}, "new_object_ids": pl.obj_ids,
           "lines": [x for x in pl.lines if x] + pl.act_lines + pl.mx_lines + pl.obj_lines + pl.group_lines + pl.sp_lines,
           "skipped": skipped, "warnings": list(pl.warnings), "notes": list(pl.notes)}
    if dest is not None:
        rep["dest"] = str(dest)
    return rep


# ------------------------------------------------------------------ version text of a project (Save new version)
VERSION_IN_TEXT = save_flow.VERSION_IN_TEXT


def version_of(p):
    """The version on the template's Settings page: a TextWidget title like 'v0.3' or 'Version 1.0'
    (loopy-template-build "Version on screen"). Returns '0.3', or None when there is none or two differ."""
    found = set()
    for typ, d in p.objs.values():
        if typ == "TextWidget" and isinstance(d.get("title"), str) and len(d["title"].strip()) <= 32:  # a label, not a note
            for m in re.finditer(r"(?<![\w.])(?:v|version\s*)(\d+)\.(\d+)(?![\w.])", d["title"], re.I):
                found.add(f"{int(m.group(1))}.{int(m.group(2))}")
    return found.pop() if len(found) == 1 else None


def uses_archive(path):
    """Every project is archived before a save (2026-12-14); the old 'RELEASE folder only' rule is gone. Kept for the page data."""
    return True


# ------------------------------------------------------------------ validate
def _sp_validate(a, b, pl):
    """23_save_points: kept save points are complete and byte-identical; every Resources/ file the project or a
    kept save point lists (and that existed before) is still there; removed save points are fully gone."""
    problems = []
    na, nb = set(a.namelist()), set(b.namelist())
    ga = lambda n: a.read(n)
    gb = lambda n: b.read(n)
    drop = set(getattr(pl, "sp_drop_ids", []))
    before = {x["id"]: x for x in save_points.read(list(na), ga)}
    after = {x["id"]: x for x in save_points.read(list(nb), gb)}
    if set(after) != set(before) - drop:
        problems.append("save points: Save Points.plist does not list exactly the kept save points")
    for pid in set(before) - drop:
        ents = before[pid]["entries"]
        if any(n not in nb for n in ents):
            problems.append(f"save point {pid}: an entry is missing")
        elif any(a.getinfo(n).CRC != b.getinfo(n).CRC for n in ents):
            problems.append(f"save point {pid}: an entry changed")
    if getattr(pl, "sp_list", None) is None and save_points.LIST in na and ga(save_points.LIST) != gb(save_points.LIST):
        problems.append("save points: Save Points.plist changed")
    if any(save_points.point_id(n) in drop for n in nb):
        problems.append("save points: a removed save point left entries behind")
    proj = save_points.resource_names(gb("Resources.plist")) if "Resources.plist" in nb else set()
    need = save_points.in_use(list(na), ga, set(before) - drop, proj)   # what the source's project + kept points use
    lost = sorted(r for r in need - pl.res_gone if "Resources/" + r in na and "Resources/" + r not in nb)
    if lost:
        problems.append(f"resources: {len(lost)} file(s) still listed by the project or a save point were dropped: {lost[:3]}")
    return problems


def validate(src, new, p, pl):
    problems = []
    try:
        changed_entries = set(pl.profiles) | ({"Project.sqlite"} if (pl.sql_changed or pl.sql_new or pl.sql_deleted or pl.mx_deleted) else set())
        changed_entries |= {n for n, _ in pl.res_new} | ({"Resources.plist"} if pl.res_plist is not None else set())
        changed_entries |= {save_points.LIST} if getattr(pl, "sp_list", None) is not None else set()
        with zipfile.ZipFile(src) as a, zipfile.ZipFile(new) as b:
            if b.testzip() is not None:
                problems.append("zip has a corrupt entry")
            want = [n for n, _ in pl.layout] if pl.layout is not None else [i.filename for i in a.infolist()]
            if want != [i.filename for i in b.infolist()]:
                problems.append("entry list/order differs")
            if pl.layout is None:
                for x, y in zip(a.infolist(), b.infolist()):
                    if x.filename not in changed_entries and x.CRC != y.CRC:
                        problems.append(f"entry changed: {x.filename}")
            else:
                crc = {}
                for i in a.infolist():
                    crc.setdefault(i.filename, set()).add(i.CRC)
                for (name, source), y in zip(pl.layout, b.infolist()):
                    if name not in changed_entries and y.CRC not in crc.get(source, ()):
                        problems.append(f"entry changed: {name}")
            if plistlib.loads(b.read("Info.plist")).get("Build") != p.info.get("Build"):
                problems.append("Info.plist build changed")
            nb = b.read("Project.sqlite")
            for n, data in pl.res_new:     # 15_plugin_browser: new state files hold exactly the intended bytes
                if b.read(n) != data:
                    problems.append(f"{n} does not hold the intended plugin state")
            if pl.res_plist is not None and b.read("Resources.plist") != pl.res_plist:
                problems.append("Resources.plist is not the intended text")
            res_listed = set(plistlib.loads(b.read("Resources.plist"))) if "Resources.plist" in b.namelist() else set()
            res_in_zip = {n[len("Resources/"):] for n in b.namelist() if n.startswith("Resources/")}
            prof_new = {n: b.read(n) for n in pl.profiles}
            # 23_save_points: only the live profiles; the copies inside Save Points/ are old states and may
            # name widgets / profiles that are gone (they blocked deletes before, e.g. Pass11 on 2026-11-24)
            all_prof = {n: b.read(n) for n in b.namelist() if n.endswith(".controllerprofile")
                        and not save_points.is_save_point_entry(n)}
            problems += _sp_validate(a, b, pl)

        # SQLite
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
        objs, meta, raw = lp_core.load_objects(nb)
        want_ids = (set(p.objs) - pl.sql_deleted - pl.mx_deleted) | set(pl.sql_new)
        if set(objs) != want_ids:
            problems.append("object id list is not what was intended")
        problems += structure_check.kept(p, objs)     # v0.20.007 TE-143: what another Loopy version added is still there
        if int(meta.get("sequence", 0)) != pl.seq_new or max(objs) > pl.seq_new:
            problems.append("meta.sequence wrong")
        for oid, r in raw.items():
            if oid in pl.sql_new:
                if r != pl.sql_new[oid][1] or objs[oid][0] != pl.sql_new[oid][0]:
                    problems.append(f"new #{oid} differs from intended")
            elif oid in pl.sql_changed:
                if r != pl.sql_changed[oid]:
                    problems.append(f"#{oid} differs from intended bytes")
                if oid in getattr(pl, "sql_retype", {}) and objs[oid][0] != pl.sql_retype[oid]:
                    problems.append(f"#{oid} has the wrong type after the swap")
            elif r != p.raw.get(oid):
                problems.append(f"#{oid} changed but was not edited")
        # 07.4: every NEW row must still carry the §2 `always` keys of its type in the written bytes
        for oid in pl.sql_new:
            if oid not in objs:
                continue
            if oid in pl.mx_strip_keys:   # 15_plugin_browser: a copied strip keeps every key of its source row
                miss = sorted(pl.mx_strip_keys[oid] - set(objs[oid][1]))
                if miss:
                    problems.append(f"new strip #{oid} lost the key(s) {', '.join(miss)} of the row it copies")
                continue
            if oid in getattr(pl, "dup_keys", {}):   # 25_fixes: a duplicated widget keeps every key of its source row
                miss = sorted(pl.dup_keys[oid] - set(objs[oid][1]))
                if miss:
                    problems.append(f"new #{oid} lost the key(s) {', '.join(miss)} of the widget it copies")
                continue
            miss = _missing_required(objs[oid][0], objs[oid][1])
            if miss:
                problems.append(f"new #{oid} ({objs[oid][0]}) is missing "
                                + ", ".join(miss) + " (docs/file-format/new-objects.md §2)")
        for oid, e in pl.edits.items():
            if oid not in objs:
                continue
            t, d = objs[oid]
            if "frame" in e and any(abs(x - y) > 1e-5 for x, y in zip(lp_core.ref_rect(d), e["frame"])):
                problems.append(f"#{oid} frame read back wrong")
            if "label" in e and (d.get("title") or "") != e["label"]:
                problems.append(f"#{oid} title read back wrong")
            if "feedback" in e and (d.get("feedbackMode") == 1) != e["feedback"]:
                problems.append(f"#{oid} feedback switch read back wrong")
        # every scene widget ref exists, every widget sits in exactly one scene, deleted ids are gone
        seen = {}
        proj_live = next((d for t, d in objs.values() if t == "Project"), {})
        live_scenes = set(refs(proj_live.get("scenes"))) or {i for i, (t, _) in objs.items() if t == "Scene"}
        seen_any = {}
        for oid, (t, d) in objs.items():
            if t == "Scene":
                for w in refs(d.get("widgets")):
                    if w not in objs:
                        problems.append(f"page #{oid} lists a missing widget #{w}")
                    seen_any[w] = seen_any.get(w, 0) + 1
                    if oid in live_scenes:   # round 1: a hidden (unlisted) page may list a widget again; only the real pages are counted
                        seen[w] = seen.get(w, 0) + 1
            if t == "TextWidget" and ref(d.get("anchor")) is not None and ref(d.get("anchor")) not in objs:
                problems.append(f"text #{oid} anchored to a missing widget")
        for oid, (t, d) in objs.items():
            if t in WIDGET_TYPES and seen.get(oid, 0) != 1 and not (seen.get(oid, 0) == 0 and seen_any.get(oid, 0) >= 1):
                problems.append(f"widget #{oid} is on {seen.get(oid, 0)} pages")
        # profiles
        for n, (data, expect, keep) in pl.profiles.items():
            if prof_new[n] != data:
                problems.append(f"{n}: written bytes differ")
                continue
            got = plistlib.loads(data)
            if not lp_plist.strict_equal(got, expect):
                problems.append(f"{n}: bindings don't read back as intended")
            parts = lp_plist.split_bindings(data.decode("utf-8"))
            old_parts = lp_plist.split_bindings(pl.raws[n].decode("utf-8"))
            if parts and old_parts:
                for blk, k in zip(parts[1], keep):
                    if k is not None and blk != old_parts[1][k]:
                        problems.append(f"{n}: an untouched binding changed")
                        break
        # round 1, item 3: the leftover trigger IDs that were removed are gone from the written profile, and no other binding was lost
        if getattr(pl, "orphan_removed", None) and pl.orphan_removed[1] and lp_core.PROFILE in prof_new:
            nb_ = plistlib.loads(prof_new[lp_core.PROFILE]).get("Bindings", [])
            heads_ = {str(b.get("Trigger", "")).partition(":")[0] for b in nb_}
            for i_ in pl.orphan_removed[0]:
                if str(i_) in heads_:
                    problems.append(f"leftover trigger ID {i_} is still in the on-screen profile")
        # R4: no profile-switch action or active-profile entry still names a renamed or deleted profile
        if pl.pops.any:
            gone = pl.pops.deleted | set(pl.pops.renamed)
            for n, data in all_prof.items():
                for bd in plistlib.loads(data).get("Bindings", []):
                    for a in bd.get("Actions", []):
                        used = [a.get("Subject")] + list((a.get("Parameters") or {}).get("List") or [])
                        if a.get("Identifier") == profile_ops.SWITCH and any(x in gone for x in used):
                            problems.append(f"profile: {n} still switches to a renamed or deleted profile")
            for r in raw.values():
                if gone & set(profile_ops.active_names(r) or []):
                    problems.append("profile: the active-profile list still names a renamed or deleted profile")
        # 21_controller_remap R3: each remapped trigger reads back as exactly the intended actions
        for n, trig, actions in getattr(pl, "hw_sets", []):
            if n not in prof_new:
                problems.append(f"controller: {n} was not rewritten")
                continue
            got = [b for b in plistlib.loads(prof_new[n]).get("Bindings", []) if b.get("Trigger") == trig]
            actions = [mx_delete.clean(a) for a in _fix_actions(actions, pl)]
            if (len(got) != (1 if actions else 0)) or (actions and not lp_plist.strict_equal(got[0]["Actions"], actions)):
                problems.append(f"controller: {trig} in {n} did not read back as intended")
        # v0.19 build F: a re-triggered binding has the new trigger and exactly its old actions
        for (n, i), nt in getattr(pl, "hw_retrig", {}).items():
            if n not in prof_new:
                problems.append(f"hw: {n} was not rewritten")
                continue
            gotb = plistlib.loads(prof_new[n]).get("Bindings", [])
            oldb_ = plistlib.loads(pl.raws[n]).get("Bindings", [])
            if (pl.gone_ids or pl.md.slots or pl.retype_cut) and i < len(oldb_):
                if not any(b.get("Trigger") == nt for b in gotb) and _fix_actions(oldb_[i].get("Actions", []), pl):
                    problems.append(f"hw: binding #{i} of {n} did not read back with its new trigger")
                continue
            if i >= len(gotb) or gotb[i].get("Trigger") != nt:
                problems.append(f"hw: binding #{i} of {n} did not read back with its new trigger")
            elif i < len(oldb_) and not lp_plist.strict_equal(gotb[i].get("Actions"), oldb_[i].get("Actions")) and not any(x[0] == n and x[1] == i for x in getattr(pl, "hw_edits", [])):
                problems.append(f"hw: binding #{i} of {n} lost or changed its actions")
        # 06.4: a rewritten controller binding reads back as intended and changed nothing but its Subject
        for n, i, j, was, subj, gest in getattr(pl, "hw_edits", []):
            if n not in prof_new:
                problems.append(f"hw: {n} was not rewritten")
                continue
            gotb = plistlib.loads(prof_new[n]).get("Bindings", [])
            oldb_ = plistlib.loads(pl.raws[n]).get("Bindings", [])
            want = {**oldb_[i], "Actions": [dict(x) for x in oldb_[i].get("Actions", [])]}
            mx_delete.mark(want["Actions"], pl.md)
            if (n, i) in getattr(pl, "hw_retrig", {}):
                want["Trigger"] = pl.hw_retrig[(n, i)]
            for n2, i2, j2, _was, subj2, gest2 in pl.hw_edits:        # every edit of this same binding
                if (n2, i2) == (n, i):
                    want["Actions"][j2]["Identifier" if gest2 is not None else "Subject"] = subj2
                    if gest2 is None:
                        ids = lambda s: set(lp_targets.ids(s))
                        if ids(subj2) != ids(oldb_[i]["Actions"][j2].get("Subject")):
                            want["Actions"][j2] = mx_delete.clean(want["Actions"][j2])
                        if (n, i, j2) in pl.hw_par:
                            want["Actions"][j2]["Parameters"] = dict(want["Actions"][j2].get("Parameters") or {}, Parameter=pl.hw_par[(n, i, j2)])
                        want["Actions"][j2] = mx_delete.own_send(want["Actions"][j2], pl.md)
            gone_j = {j2 for n2, i2, j2 in pl.hw_dels if (n2, i2) == (n, i)}
            want["Actions"] = [mx_delete.clean(a) for a in _fix_actions([a for k, a in enumerate(want["Actions"]) if k not in gone_j], pl)]
            if not want["Actions"]:
                if any(b.get("Trigger") == want.get("Trigger") for b in gotb):
                    problems.append(f"hw: binding #{i} of {n} should be gone")
            elif not any(lp_plist.strict_equal(b, want) for b in gotb):
                problems.append(f"hw: binding #{i} of {n} did not read back as intended (or changed beyond the intended Subject)")
        # TE-123: nothing points at anything this save deleted (widgets, clips, pages, colours, effects)
        for n, data in all_prof.items():
            for bd in plistlib.loads(data).get("Bindings", []):
                a0 = bd.get("Trigger", "").partition(":")[0]
                if n == lp_core.PROFILE and a0.isdigit() and int(a0) in pl.gone_ids:
                    problems.append(f"binding {bd['Trigger']} of something deleted is left")
                cut = pl.gone_ids | (pl.retype_cut - ({int(a0)} if n == lp_core.PROFILE and a0.isdigit() else set()))
                if any(_prune_action(a, cut, pl.md.uids) is not a for a in bd.get("Actions", [])):
                    problems.append(f"{n}: an action still points at something deleted")
        if pl.retype_cut or pl.res_candidates:
            for x in sorted(set(_no_dangling(objs)) - set(_no_dangling(p.objs))):
                problems.append("a kind swap left a dangling reference: " + x)
        # mixer: what was deleted is gone, no reference to it is left anywhere in Project.sqlite, and nothing new dangles
        if pl.mx_deleted:
            for oid in pl.mx_deleted:
                if oid in objs:
                    problems.append(f"deleted mixer item #{oid} is still an object")
            pat = re.compile(rb'\{"_type":"(?!Set")\w+","_value":(?:%s)[,}]' % b"|".join(b"%d" % d for d in sorted(pl.mx_deleted)))
            for oid, r in raw.items():
                if pat.search(r) or any(x in pl.mx_deleted for v in objs[oid][1].values() for x in _refs_of(v)):
                    problems.append(f"#{oid} still references a deleted mixer item")
            for x in sorted(set(_no_dangling(objs)) - set(_no_dangling(p.objs))):
                problems.append("a delete left a dangling reference: " + x)
            if pl.seq_new == pl.seq_old and meta != p.meta:
                problems.append("meta changed by a mixer delete")
        # mixer (06.2 slice 2): every new effect exists, is last in its owner's slot list and in Project.effects
        if pl.mx_added:
            proj = next((d for t, d in objs.values() if t == "Project"), {})
            proj_old = next((d for t, d in p.objs.values() if t == "Project"), {})
            pe = [r["_value"] for r in (proj.get("effects") or []) if isinstance(r, dict)]
            pe_old = [r["_value"] for r in (proj_old.get("effects") or []) if isinstance(r, dict)]
            order = [pl.mx_added[k] for k in pl.mx_added]
            for prov, nid in pl.mx_added.items():
                if nid not in objs or objs[nid][0] != "Effect":
                    problems.append(f"new effect #{nid} (from {prov}) is missing or not an Effect")
                elif "dictionaryRepresentation" not in objs[nid][1] and not (
                        objs[nid][1].get("resourcePath") in res_in_zip and objs[nid][1].get("resourcePath") in res_listed):
                    problems.append(f"new effect #{nid} has no plugin state (inline, or a listed Resources/ file)")
            with zipfile.ZipFile(new) as zb:
                iid = {}
                for oid, (t, d) in objs.items():
                    if t == "Effect":
                        rp = d.get("resourcePath")
                        x = _instance_id_of(d, zb.read("Resources/" + rp) if rp and "Resources/" + rp in zb.namelist() else None)
                        if x:
                            iid.setdefault(x, []).append(oid)
            for prov, nid in pl.mx_added.items():   # iPad P15: a new instance must not share an instance id
                for x, owners in iid.items():
                    if nid in owners and len(owners) > 1:
                        problems.append(f"new effect #{nid} shares its plugin instance id with #{[o for o in owners if o != nid]}")
            for strip, key, nid in pl.mx_refs:
                L = [r["_value"] for r in (objs[strip][1].get(key) or []) if isinstance(r, dict)]
                if not L or L[-1] != nid:
                    problems.append(f"#{strip}: new effect #{nid} is not last in {key}")
            if pe[-len(order):] != order or len(pe) != len([x for x in pe_old if x not in pl.mx_deleted]) + len(order):
                problems.append("Project.effects does not end with exactly the new effects")
            if pl.seq_new < max(objs):
                problems.append("meta.sequence is below an id in the file")
        # 15_plugin_browser: new instrument / MIDI plugin strips
        if pl.mx_strips or pl.mx_added:
            proj = next((d for t, d in objs.values() if t == "Project"), {})
            mco = [r["_value"] for r in (proj.get("mixerChannelsOrder") or []) if isinstance(r, dict)]
            for prov, nid in pl.mx_strips.items():
                t, d = objs.get(nid, (None, {}))
                lst = "audioSources" if t == "PluginAudioSource" else "midiSources"
                if t not in ("PluginAudioSource", "PluginMIDISource"):
                    problems.append(f"new strip #{nid} ({prov}) is missing")
                    continue
                if [r["_value"] for r in (proj.get(lst) or []) if isinstance(r, dict)].count(nid) != 1:
                    problems.append(f"new strip #{nid} is not once in Project.{lst}")
                if mco.count(nid) != (1 if mco else 0):
                    problems.append(f"new strip #{nid} is not once in Project.mixerChannelsOrder")
                if t == "PluginAudioSource" and "outputConfigurations" in d and not (isinstance(d["outputConfigurations"], dict) and d["outputConfigurations"]):
                    problems.append(f"new instrument #{nid} has an empty outputConfigurations")
                rp = d.get("resourcePath")
                if rp and not (rp in res_in_zip and rp in res_listed):
                    problems.append(f"new strip #{nid}: its state file {rp} is missing or not in Resources.plist")
                if not rp and "state" not in d and t == "PluginAudioSource":
                    problems.append(f"new instrument #{nid} has no plugin state")
                uids = [d.get(k) for k in ("moduleUID", "audioUnitIdentifier") if k in d]
                for oid2, (t2, d2) in objs.items():
                    if oid2 != nid and any(d2.get(k) in uids for k in ("moduleUID", "audioUnitIdentifier")):
                        problems.append(f"new strip #{nid} shares its instance id with #{oid2}")
            if pl.mx_strip_order is not None and mco != pl.mx_strip_order:
                problems.append("mixerChannelsOrder is not the intended order")
            for oid in list(pl.mx_strips.values()) + list(pl.mx_added.values()) + [i for i in pl.sql_new if pl.sql_new[i][0].endswith("MIDIDestination")]:
                if oid in raw and b":null" in raw[oid]:
                    problems.append(f"new #{oid} holds an explicit null")
            for x in _no_dangling(objs):
                problems.append(x)
        # 07_create: every new object reads back as intended, every reference edit landed, and nothing
        # in the whole file points at a missing object. 07.3: the check compares the WHOLE expected list
        # state (tracked per object+key while planning), so N appends into one list in one push all pass -
        # the earlier "an append must be the list's last element" rule refused all but the last of them.
        for (owner, key), (op, want, expect) in pl.obj_ref_expect.items():
            if owner not in objs:
                problems.append(f"refs: #{owner} is missing")
                continue
            got = objs[owner][1].get(key)
            ok = (isinstance(got, dict) and (str(got.get("_type")), got.get("_value")) == expect) if op == "set" \
                else (_ref_pairs(got) == expect)
            if not ok:
                problems.append(f"refs: #{owner} {key} ({op} {want[0]} #{want[1]}) did not land as intended")
        if pl.obj_ids or pl.obj_refs:
            for x in _no_dangling(objs):
                problems.append(x)
        # TE-163: a new strip holds exactly the lists it was given; a copied plugin has its own instance id
        for nid, lists in pl.mx_list_expect.items():
            for k, want in lists.items():
                if _ref_pairs(objs[nid][1].get(k)) != want:
                    problems.append(f"new strip #{nid}: {k} did not land as intended")
        for nid, au in pl.au_of.items():
            mine = [objs[nid][1].get(k) for k in ("moduleUID", "audioUnitIdentifier") if k in objs[nid][1]]
            for oid2, (t2, d2) in objs.items():
                if oid2 != nid and pl.au_of.get(oid2) != au and any(d2.get(k) in mine for k in ("moduleUID", "audioUnitIdentifier")):
                    problems.append(f"new strip #{nid} shares its instance id with #{oid2}")
            rp = objs[nid][1].get("resourcePath")
            if rp and not (rp in res_in_zip and rp in res_listed):
                problems.append(f"new strip #{nid}: its state file {rp} is missing or not in Resources.plist")
        # round 1: a new bus / hardware input placeholder / send is where Loopy keeps such a thing, once, with no empty routing
        if getattr(pl, "obj_ids", None):
            proj_n = next((d for t, d in objs.values() if t == "Project"), {})
            mco_n = [(r["_type"], r["_value"]) for r in (proj_n.get("mixerChannelsOrder") or []) if isinstance(r, dict)]
            sends_owned = {}
            for oid_, (t_, d_) in objs.items():
                for x in _refs_of(d_.get("sends")) if isinstance(d_.get("sends"), list) else []:
                    sends_owned.setdefault(x, []).append(oid_)
            for uid_, nid_ in pl.obj_ids.items():
                if nid_ not in objs:
                    continue
                t_, d_ = objs[nid_]
                if t_ in COPY_STRIPS:
                    lst = "audioBuses" if t_ == "AudioBus" else "midiSources" if t_ == "PluginMIDISource" else "audioSources"
                    if [r["_value"] for r in (proj_n.get(lst) or []) if isinstance(r, dict)].count(nid_) != 1:
                        problems.append(f"new {t_} #{nid_} is not once in Project.{lst}")
                    if not mco_n:
                        pass          # the project has no stored order
                    elif [x for _, x in mco_n].count(nid_) != 1:
                        problems.append(f"new {t_} #{nid_} is not once in Project.mixerChannelsOrder")
                    else:
                        i_ = [x for _, x in mco_n].index(nid_)
                        me_ = MIXER_SECTION_ORDER.index(t_)
                        before_ = [MIXER_SECTION_ORDER.index(tt) for tt, _ in mco_n[:i_] if tt in MIXER_SECTION_ORDER]
                        after_ = [MIXER_SECTION_ORDER.index(tt) for tt, _ in mco_n[i_ + 1:] if tt in MIXER_SECTION_ORDER]
                        if (before_ and max(before_) > me_) or (after_ and min(after_) < me_):
                            problems.append(f"new {t_} #{nid_} sits in the wrong section of Project.mixerChannelsOrder")
                    oc_ = d_.get("outputConfigurations")
                    if "outputConfigurations" in d_ and not (isinstance(oc_, dict) and oc_):
                        problems.append(f"new {t_} #{nid_} has an empty outputConfigurations (Loopy crashes on that)")
                    if t_ == "HardwareAudioSource" and not (isinstance(d_.get("inputConfigurations"), dict) or "inputConfigurations" not in pl_like_keys(p, pl, uid_)):
                        problems.append(f"new HardwareAudioSource #{nid_} has a bad inputConfigurations")
                if t_ == "AudioBusSend":
                    if len(sends_owned.get(nid_, [])) != 1:
                        problems.append(f"new send #{nid_} is in {len(sends_owned.get(nid_, []))} sends lists (must be exactly one)")
                    b_ = ref(d_.get("bus"))
                    if b_ not in objs or objs[b_][0] != "AudioBus":
                        problems.append(f"new send #{nid_} does not point at a bus")
        # visibility: every new hardware input / instrument / MIDI plugin / effect carries the hidden state it was given
        for oid, want in pl.hidden_expect.items():
            if oid not in objs:
                continue
            if objs[oid][1].get("hidden") is not want:
                problems.append(f"new #{oid} ({objs[oid][0]}): hidden read back as {objs[oid][1].get('hidden')!r}, expected {want!r}")
        # mixer (06.2 slice 3): every patched field reads back, the id and the object type are unchanged,
        # and a plugin swap changes nothing but the plugin identity
        for oid, (typ, todo) in pl.mx_patched.items():
            if oid not in objs:
                problems.append(f"patched #{oid} is missing")
                continue
            t, d = objs[oid]
            if t != typ:
                problems.append(f"#{oid}: the object type changed from {typ} to {t}")
            for mk, value in todo.items():
                if mk == "lib":
                    with zipfile.ZipFile(new) as z:
                        listed = set(plistlib.loads(z.read("Resources.plist"))) if "Resources.plist" in z.namelist() else set()
                        res = {n[len("Resources/"):]: z.read(n) for n in z.namelist()
                               if n.startswith("Resources/") and n[len("Resources/"):] == d.get("resourcePath") and n[len("Resources/"):] in listed}
                    _check_library_swap(objs, res, oid, typ, p.objs[oid][1], pl.mx_lib[oid], todo, problems)
                    continue
                if mk in ("pre", "post"):
                    got = [r["_value"] for r in (d.get(MX_FILE_KEY[mk]) or []) if isinstance(r, dict)]
                    if got != _id_list(value):
                        problems.append(f"#{oid} {mk} read back as {got}, expected {_id_list(value)}")
                    continue
                if mk == "blobFrom" and typ != "Effect":
                    src = int(value)
                    for sk in STRIP_PLUGIN_KEYS:
                        if d.get(sk) != p.objs[src][1].get(sk):
                            problems.append(f"#{oid}: {sk} read back as {d.get(sk)!r}, expected the source's")
                    for sk in ("audioUnitIdentifier", "moduleUID"):
                        if d.get(sk) != p.objs[oid][1].get(sk):
                            problems.append(f"#{oid}: {sk} changed in a plugin swap")
                    continue
                if mk == "blobFrom":
                    src = int(value)
                    sa, sb = d.get("dictionaryRepresentation"), p.objs[src][1].get("dictionaryRepresentation")
                    if not (isinstance(sa, dict) and isinstance(sb, dict)) or                             RE_INSTANCE.sub(b"#", base64.b64decode(sa["_value"])) != RE_INSTANCE.sub(b"#", base64.b64decode(sb["_value"])):
                        problems.append(f"#{oid}: the swapped plugin state is not the source's")
                    elif _instance_id_of(d) and _instance_id_of(d) == _instance_id_of(p.objs[src][1]):
                        problems.append(f"#{oid}: the swapped plugin kept the source's instance id (it would be shared)")
                    if todo.get("dropResource") is True:
                        if "resourcePath" in d:
                            problems.append(f"#{oid}: the reference to the state file was not removed")
                    elif d.get("resourcePath") != p.objs[oid][1].get("resourcePath"):
                        problems.append(f"#{oid}: resourcePath changed without dropResource")
                    for lk in ("preFaderEffects", "postFaderEffects"):
                        a = [r["_value"] for r in (p.objs[oid][1].get(lk) or []) if isinstance(r, dict)]
                        b = [r["_value"] for r in (d.get(lk) or []) if isinstance(r, dict)]
                        if a != b:
                            problems.append(f"#{oid}: the plugin swap changed {lk}")
                    continue
                if mk == "dropResource":
                    continue      # consumed by blobFrom
                fk = _file_key(typ, p.objs[oid][1], mk)
                got = d.get(fk)
                if mk in MX_GAINS + ("balance", "amount"):
                    ok = isinstance(got, (int, float)) and not isinstance(got, bool) and abs(float(got) - float(value)) < 1e-6
                elif mk in ("muted", "solo", "on", "hidden"):
                    ok = got is bool(value)
                elif mk == "pos":
                    ok = isinstance(got, int) and not isinstance(got, bool) and got == int(value)
                elif mk == "bus":
                    ok = isinstance(got, dict) and got.get("_value") == int(value)
                elif mk == "name":
                    ok = (got or "") == str(value).strip()
                elif mk == "color":
                    h = str(value)[1:7]
                    want = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
                    gv = got.get("_value") if isinstance(got, dict) else None
                    ok = isinstance(gv, list) and len(gv) == 4 and all(abs(a - b) < 1e-6 for a, b in zip(gv[:3], want))
                else:
                    ok = got == value
                if not ok:
                    problems.append(f"#{oid} {mk} ({fk}) read back as {got!r}, expected {value!r}")
        # mixer (06.2 slice 4): mixerChannelsOrder is exactly the intended order and names every strip of the saved project, once
        if pl.mx_order is not None:
            proj_new = next((d for t, d in objs.values() if t == "Project"), {})
            got_o = [r["_value"] for r in (proj_new.get("mixerChannelsOrder") or []) if isinstance(r, dict)]
            if [i for i in got_o if i in p.objs] != pl.mx_order:
                problems.append(f"mixerChannelsOrder read back as {got_o}, expected {pl.mx_order}")
            if got_o != lp_names.strip_order(proj_new, lambda i: objs[i][0] if i in objs else None):
                problems.append("mixerChannelsOrder does not name every strip once")
            if pl.seq_new == pl.seq_old and meta != p.meta:
                problems.append("meta changed by a mixer reorder")
        # deletedGroups (colour delete): row gone, no Project list still holds it, and the whole
        # object graph must be free of dangling references after the delete.
        if getattr(pl, "deleted_groups", None):
            for gid in pl.deleted_groups:
                if gid in objs:
                    problems.append(f"deleted color Group #{gid} is still an object")
            for rid in sorted(getattr(pl, "colour_deleted_rows", ())):
                if rid in objs:
                    problems.append(f"deleted clip/playback row #{rid} is still an object")
            proj_new = next((d for t, d in objs.values() if t == "Project"), {})
            for key in ("groups", "mixerChannelsOrder"):
                left = [r["_value"] for r in (proj_new.get(key) or []) if isinstance(r, dict)]
                for gid in pl.deleted_groups:
                    if gid in left:
                        problems.append(f"deleted color #{gid} is still in Project.{key}")
            for x in _no_dangling(objs):
                problems.append("deleted color left a dangling reference: " + x)
    except Exception as ex:
        problems.append(f"validation error: {ex}")
    return problems


# ------------------------------------------------------------------ 07_create: a new .lpproj
# A 1x1 JPEG, so a synthesised project has a thumbnail of its own instead of borrowing one.
THUMB_JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAx"
    "NDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAI"
    "AQQAAD8AKp//2Q==")


def create_project(path, spec, log=print):
    """Write a NEW .lpproj from nothing (07_create). The wrapper is synthesised here - Info.plist
    ({Build: "725", Date, Version: 0}), an empty Resources.plist, a thumbnail, a Loopy-style Internal
    control profile (lp_plist.dumps) and a Project.sqlite whose schema is copied from a real project.

    Same pipeline shape as push(): everything is computed first, written into a temp file, validated
    (zip, SQLite integrity, every intended object byte for byte, the id rule, no dangling reference, the
    profile reads back) and only then put in place. The only difference: there is no source file to be
    stale against, so the stale check is replaced by a create-only guard, and an existing file at `path`
    is backed up first (which makes a build script re-runnable).

    spec = {"objects": [{"type", "id", "json"}], "sequence": int,
            "bindings": [binding dicts] (optional), "date": datetime (optional),
            "thumbnail": bytes | None, "resources": [str] (optional)}

    Content is normally created afterwards by push() on this skeleton (one write path for objects).
    """
    path = Path(path)
    steps = []
    objs = spec.get("objects") or []
    if not objs:
        raise PushError("create_project: no objects given")
    seen = set()
    for o in objs:
        oid, typ, js = o.get("id"), o.get("type"), o.get("json")
        if not isinstance(oid, int) or isinstance(oid, bool) or oid <= 0:
            raise PushError(f"create_project: bad id {oid!r}")
        if oid in seen:
            raise PushError(f"create_project: duplicate id #{oid}")
        seen.add(oid)
        if typ not in CREATE_TYPES:
            raise PushError(f"create_project: a {typ!r} object is not in CREATE_TYPES")
        if not isinstance(js, dict):
            raise PushError(f"create_project: #{oid} ({typ}) needs a json object")
        # 07.4: a skeleton row is validated like any other new row (docs/file-format/new-objects.md §2)
        missing = _missing_required(typ, js)
        if missing:
            raise PushError(f"create_project: the #{oid} {typ!r} row is missing {', '.join(missing)} "
                            f"(see docs/file-format/new-objects.md §2). Nothing written.")
    seq = int(spec.get("sequence") or 0)
    if seq < max(seen):
        raise PushError(f"create_project: sequence {seq} is below the highest id {max(seen)}")
    build = str(spec.get("build") or lp_core.SUPPORTED_BUILD)
    if build != lp_core.SUPPORTED_BUILD:
        raise PushError(f"create_project: only build {lp_core.SUPPORTED_BUILD} is supported, not {build}")
    steps.append(f"Build check: writing build {build} (the only supported one)")

    want = {o["id"]: (o["type"], json.dumps(o["json"], ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
            for o in objs}
    for oid, (typ, raw) in want.items():
        json.loads(raw)
    bad = _no_dangling({i: (t, json.loads(r)) for i, (t, r) in want.items()})
    if bad:
        raise PushError("create_project: the object set points at itself badly - " + "; ".join(bad[:6]))

    bindings = spec.get("bindings") or []
    profile = lp_plist.dumps({"Bindings": bindings, "Device": "Internal", "Device Name": "Internal", "Type": "Internal"})
    date = spec.get("date") or datetime.now()
    info = plistlib.dumps({"Build": build, "Date": date, "Version": 0}, fmt=plistlib.FMT_XML)
    resources = plistlib.dumps(list(spec.get("resources") or []), fmt=plistlib.FMT_XML)
    thumb = spec.get("thumbnail", THUMB_JPEG)

    work = Path(tempfile.mkdtemp(prefix="te_new_"))
    tmp_out = path.parent / (".te_new_" + path.name)
    try:
        db = work / "Project.sqlite"
        con = sqlite3.connect(db)
        con.execute("CREATE TABLE objects (id INTEGER PRIMARY KEY, type TEXT, contents BLOB)")
        con.execute("CREATE TABLE meta (name TEXT UNIQUE, value BLOB)")
        con.execute("CREATE INDEX types ON objects (type)")
        for oid, (typ, raw) in sorted(want.items()):
            con.execute("insert into objects (id, type, contents) values (?,?,?)", (oid, typ, raw))
        con.execute("insert into meta (name, value) values ('sequence', ?)", (seq,))
        con.commit()
        con.close()
        steps.append(f"Write Project.sqlite: {len(want)} object(s), meta.sequence {seq}")

        arch_made = None
        if path.exists():   # same rule as the Push (2026-12-14): the unedited file is copied to archive\ first, any folder
            stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
            arch_made = save_flow.archive_copy(path, lp_core.file_token(path), stamp)
            steps.append(f"Archive of the existing file: {arch_made}")

        entries = [("Project.sqlite", db.read_bytes()),
                   (lp_core.PROFILE, profile.encode("utf-8")),
                   ("Info.plist", info),
                   ("Resources.plist", resources)]
        if thumb:
            entries.append(("Thumbnail.jpg", thumb))
        with zipfile.ZipFile(tmp_out, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in entries:
                zi = zipfile.ZipInfo(name, date_time=date.timetuple()[:6])
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o644 << 16
                z.writestr(zi, data)
        steps.append(f"Write the .lpproj: {len(entries)} entries ({', '.join(n for n, _ in entries)})")

        problems = []
        with zipfile.ZipFile(tmp_out) as z:
            if z.testzip() is not None:
                problems.append("zip has a corrupt entry")
            names = z.namelist()
            for n in ("Project.sqlite", "Info.plist", lp_core.PROFILE):
                if n not in names:
                    problems.append(f"entry missing: {n}")
            info_back = plistlib.loads(z.read("Info.plist"))
            if str(info_back.get("Build")) != build:
                problems.append("Info.plist build wrong")
            if plistlib.loads(z.read(lp_core.PROFILE)).get("Bindings") != bindings:
                problems.append("the control profile does not read back as intended")
            sqlb = z.read("Project.sqlite")
        fd, tmpdb = tempfile.mkstemp(suffix=".sqlite")
        with os.fdopen(fd, "wb") as f:
            f.write(sqlb)
        try:
            con = sqlite3.connect("file:" + tmpdb + "?mode=ro", uri=True)
            if con.execute("pragma integrity_check").fetchone()[0] != "ok":
                problems.append("SQLite integrity check failed")
            con.close()
        finally:
            os.remove(tmpdb)
        got, meta, raw = lp_core.load_objects(sqlb)
        if set(got) != set(want):
            problems.append(f"object id list wrong: {sorted(set(got) ^ set(want))[:8]}")
        for oid, (typ, r) in want.items():
            if got.get(oid, (None,))[0] != typ:
                problems.append(f"#{oid}: type {got.get(oid, (None,))[0]!r} != {typ!r}")
            elif raw.get(oid) != r:
                problems.append(f"#{oid}: contents differ from what was intended")
        if str(meta.get("sequence")) != str(seq):
            problems.append("meta.sequence wrong")
        problems += _no_dangling(got)
        if problems:
            raise PushError("create_project: validation failed, nothing written: " + "; ".join(problems[:10]))
        steps.append("Validate: zip intact, SQLite integrity ok, every object reads back byte for byte, "
                     "meta.sequence correct, no reference points at a missing object, the profile parses")
        try:
            os.replace(tmp_out, path)
        except OSError:
            if arch_made is not None:
                save_flow.remove_path(arch_made)
            raise
        if arch_made is not None:
            save_flow.prune_archive(path, protect=arch_made)
        steps.append(f"Wrote {path.name}")
    finally:
        if tmp_out.exists():
            try:
                tmp_out.unlink()
            except OSError:
                pass
        shutil.rmtree(work, ignore_errors=True)
    for s in steps:
        log(" * " + s)
    return {"ok": True, "steps": steps, "objects": sorted(want), "sequence": seq,
            "lines": [f"#{i} {t} ({len(r)} bytes)" for i, (t, r) in sorted(want.items())]}
