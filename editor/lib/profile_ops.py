"""21_controller_remap R4: create, copy, rename and delete controller profiles.

A profile is a folder in the .lpproj: Control Profiles/<name>.lpcontrolprofile/<device file>.controllerprofile.
In the files seen so far its name is referenced in two places only: 'Switch Control Profile' actions
(Subject, Parameters.List) and Project.activeControlProfileNames.

Entries in payload["hw"]:
  {"pop": "new",    "prof": name, "from": existing name | null, "devices": [device file without extension, ..]}
  {"pop": "rename", "prof": existing name, "to": new name}
  {"pop": "delete", "prof": existing name}
Order inside one push: delete, rename, create. "from" always means the profile as saved in the file.
"""
import json
import re

import lp_plist
from lp_core import PushError, HardStop, Gone, json_str

PREFIX, FOLDER, EXT = "Control Profiles/", ".lpcontrolprofile/", ".controllerprofile"
HEADER_KEYS = ("Device", "Device Name", "Type")
# ASCII on purpose: it becomes a folder name inside the zip, whose entries carry no UTF-8 flag
RE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.()+&,-]{0,59}$")
RE_ACTIVE = re.compile(rb'("activeControlProfileNames":\{"_type":"Set","_value":)(\[(?:"(?:[^"\\]|\\.)*",?)*\])')
SWITCH = "Switch Control Profile"


def split_name(entry):
    """'Control Profiles/X.lpcontrolprofile/dev.controllerprofile' -> ('X', 'dev.controllerprofile') or None."""
    if not (entry.startswith(PREFIX) and entry.endswith(EXT) and FOLDER in entry):
        return None
    profile, _, dev = entry[len(PREFIX):].partition(FOLDER)
    return profile, dev


def entry_name(profile, dev_file):
    return f"{PREFIX}{profile}{FOLDER}{dev_file}"


class Ops:
    def __init__(self):
        self.deleted = set()      # old profile names
        self.renamed = {}         # old -> new
        self.moves = {}           # new entry -> source entry (renamed or copied: bytes come from the source)
        self.removed = set()      # source entries that disappear
        self.empty = set()        # new entries with no source: they must receive a binding in this push
        self.added = []           # new entries, in order
        self.lines = []

    @property
    def any(self):
        return bool(self.deleted or self.renamed or self.added)


def _check_name(name, taken):
    if not isinstance(name, str) or not RE_NAME.match(name) or name != name.rstrip(" ."):
        raise PushError(f"profile name {name!r}: use 1-60 letters, digits, spaces or _ . ( ) + & , - "
                        "(not ending in a space or dot)")
    if name.lower() in taken or name.lower() in ("internal", "global"):
        raise PushError(f"profile name {name!r} is already used in this file (or is reserved)")


# 25_fixes: a MIDI device the project knows from a CoreMIDISource row (Loopy writes one per connected port) can get
# a profile even when no profile file names it yet (a project's FIRST profile). Loopy names the device file
# "<identifier>.MIDI.<name with / as %2F>" and writes the header {Device: identifier, Device Name: name, Type: MIDI}
# (seen in every file so far, e.g. 6f481131 = "APC Key 25 mk2 Control", 97a805a7 = "nanoKONTROL2 SLIDER/KNOB").
# Names with other special characters are left out: how Loopy escapes them is not known.
RE_DEVICE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.()+&,'#/-]{0,80}$")


def midi_devices(objs):
    """{device file name without extension: header dict} for the project's CoreMIDISource rows."""
    out = {}
    for _, (typ, d) in sorted(objs.items()):
        if typ != "CoreMIDISource":
            continue
        ident, name = d.get("identifier"), d.get("name")
        if not (isinstance(ident, str) and re.match(r"^[0-9a-f]{1,16}$", ident) and isinstance(name, str)
                and RE_DEVICE_NAME.match(name)):
            continue
        out[f"{ident}.MIDI.{name.replace('/', '%2F')}"] = {"Device": ident, "Device Name": name, "Type": "MIDI"}
    return out


def apply(entries, names, raws, parsed, midi=None):
    """Adjust the writer's list of profile files (names / raws / parsed, all keyed by zip entry) in place.
    midi = midi_devices(objects): devices a new profile may use although no profile file names them yet."""
    ops = Ops()
    if not entries:
        return ops
    files = {}
    for n in names:
        s = split_name(n)
        if s:
            files.setdefault(s[0], {})[s[1]] = n
    original = {p: dict(v) for p, v in files.items()}
    orig_raw, orig_parsed = dict(raws), dict(parsed)
    taken = {p.lower() for p in original}      # a name freed in this push cannot be reused in it
    by_kind = {"delete": [], "rename": [], "new": []}
    for e in entries:
        if e.get("pop") not in by_kind:
            raise PushError(f"profile: unknown operation {e.get('pop')!r}")
        by_kind[e["pop"]].append(e)

    def existing(name):
        if name not in original:
            raise Gone(f"profile {name!r} is not in this file any more (deleted by an earlier save?)")
        return original[name]

    def drop(n):
        names.remove(n)
        raws.pop(n)
        parsed.pop(n)
        ops.removed.add(n)

    touched = set()
    for e in by_kind["delete"] + by_kind["rename"]:
        name = e.get("prof")
        existing(name)
        if name in touched:
            raise PushError(f"profile: {name!r} is renamed or deleted twice")
        touched.add(name)
    for e in by_kind["delete"]:
        name = e["prof"]
        for n in original[name].values():
            drop(n)
        ops.deleted.add(name)
        ops.lines.append(f"profile {name!r} deleted")
    for e in by_kind["rename"]:
        old, new = e["prof"], e.get("to")
        _check_name(new, taken)
        taken.add(new.lower())
        for dev, n in original[old].items():
            target = entry_name(new, dev)
            names[names.index(n)] = target
            raws[target], parsed[target] = raws.pop(n), parsed.pop(n)
            ops.moves[target] = n
        ops.renamed[old] = new
        ops.lines.append(f"profile {old!r} renamed to {new!r}")
    for e in by_kind["new"]:
        name, source, devices = e.get("prof"), e.get("from"), e.get("devices")
        _check_name(name, taken)
        taken.add(name.lower())
        if source is not None:
            for dev, n in existing(source).items():
                target = entry_name(name, dev)
                names.append(target)
                raws[target], parsed[target] = orig_raw[n], orig_parsed[n]
                ops.moves[target] = n
                ops.added.append(target)
            ops.lines.append(f"profile {name!r} created as a duplicate of {source!r}")
            continue
        if not isinstance(devices, list) or not devices:
            raise PushError(f"profile {name!r}: choose at least one device, or duplicate an existing profile")
        for device in devices:          # device file name without the extension, as everywhere in payload["hw"]
            dev = f"{device}{EXT}"
            like = next((v[dev] for v in original.values() if dev in v), None)
            if like is None and device not in (midi or {}):
                raise PushError(f"profile {name!r}: this file has no device {device!r}. A new controller needs one "
                                "binding made in Loopy first, so its device id is real.")
            target = entry_name(name, dev)
            if like is not None:
                body = {k: orig_parsed[like][k] for k in HEADER_KEYS if k in orig_parsed[like]}
            else:               # 25_fixes: first profile for this device: header from its CoreMIDISource row
                body = dict(midi[device])
            body["Bindings"] = []
            names.append(target)
            parsed[target] = body
            raws[target] = lp_plist.dumps(body).encode("utf-8")
            ops.empty.add(target)
            ops.added.append(target)
        ops.lines.append(f"profile {name!r} created")
    return ops


def rewrite_refs(ops, old, newb, keep, drop):
    """'Switch Control Profile' actions follow a rename and forget a deleted profile. Returns the change count."""
    if not (ops.renamed or ops.deleted):
        return 0
    count = 0
    for i in range(len(old)):
        if i in drop:
            continue
        actions, changed = [], False
        for a in newb[i].get("Actions", []):
            if a.get("Identifier") != SWITCH:
                actions.append(a)
                continue
            b = dict(a)
            params = dict(b.get("Parameters") or {})
            if isinstance(params.get("List"), list):
                params["List"] = [ops.renamed.get(x, x) for x in params["List"] if x not in ops.deleted]
                if params["List"] != a["Parameters"]["List"]:
                    b["Parameters"] = params
            subject = b.get("Subject")
            if subject in ops.renamed:
                b["Subject"] = ops.renamed[subject]
            elif subject in ops.deleted:
                if not params.get("List"):
                    changed = True          # the action only pointed at the deleted profile: remove it
                    count += 1
                    continue
                b["Subject"] = params["List"][0]
            if b != a:
                changed = True
                count += 1
            actions.append(b)
        if not changed:
            continue
        if actions:
            newb[i], keep[i] = {**newb[i], "Actions": actions}, None
        else:
            drop.add(i)
    return count


def active_names(raw):
    m = RE_ACTIVE.search(raw)
    return json.loads(m.group(2)) if m else None


def project_row(ops, raw):
    """The Project row with activeControlProfileNames following the rename / delete, or None if unchanged."""
    current = active_names(raw)
    if current is None:
        return None
    wanted = [ops.renamed.get(x, x) for x in current if x not in ops.deleted]
    if wanted == current:
        return None
    if len(RE_ACTIVE.findall(raw)) != 1:
        raise HardStop("profile: Project.activeControlProfileNames not found exactly once. Nothing written.")
    text = "[" + ",".join(json_str(x) for x in wanted) + "]"
    return RE_ACTIVE.sub(lambda m: m.group(1) + text.encode("utf-8"), raw, count=1)


def zip_layout(ops, source_entries):
    """The output zip as [(entry name, source entry or None)]: renames stay in place, removed entries go,
    new entries follow the last controller profile."""
    renamed = {src: new for new, src in ops.moves.items() if new not in ops.added}
    out = [(renamed.get(n, n), n) for n in source_entries if n not in ops.removed]
    last = max((i for i, (name, _) in enumerate(out) if split_name(name)), default=len(out) - 1)
    return out[:last + 1] + [(t, ops.moves.get(t)) for t in ops.added] + out[last + 1:]
