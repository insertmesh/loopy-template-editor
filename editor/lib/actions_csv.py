"""Export the actions of the open project as ONE CSV file next to the project file (top bar: "Export actions (CSV)...").

One row per action of every on-screen binding (widget, page-select and global gesture triggers): page, widget, kind, gesture, action,
target in words, timing. What is exported is what is in the project FILE; edits of the page that are not saved yet are not in it
(the same rule as the Controllers page's CSV). File name, separator, BOM, cell escaping and "never overwrite" are those of ctrl_csv.
"""
import plistlib
import zipfile

import ctrl_csv
import decode_actions
import lp_core
import lp_targets
import plugin_lib
import re

COLUMNS = ["Page", "Widget", "Kind", "Gesture", "Action", "Target", "Timing"]


def _action_words(ident, params):
    if ident == "Send MIDI":
        kind, ch, num, val = decode_actions.decode_midi((params or {}).get("Message"))
        bits = [str(x) for x in (kind, ("ch %s" % ch) if ch != "" else "", ("number %s" % num) if num != "" else "", ("value %s" % val) if val != "" else "") if x != ""]
        if bits:
            return ident + " · " + " · ".join(bits)
    w = decode_actions.mute_word(ident, params)
    return ident + (" · " + w if w else "")


def _plugin_names(project_path):
    """{object id: friendly plugin name} for every plugin object of the file: the library name when the server knows the plugin,
    else the name stored in the file. Empty when the library cannot be read (the CSV then falls back to the stored names)."""
    try:
        objs, res = plugin_lib.read_file(project_path)
        lib = plugin_lib.load()
        out = {}
        for oid, x in plugin_lib.identify(objs, res).items():
            key, _ = plugin_lib.match(lib, x)
            e = plugin_lib.entry(lib, key) if key else None
            fr = (e or {}).get("name")
            if not fr:
                same = [q for q in lib["entries"] if q["type"] == x["type"] and q["identifier"] == x["identifier"] and x["identifier"]]
                fr = same[0].get("name") if same else ""
            out[oid] = fr or x.get("title") or ""
        return out
    except Exception:
        return {}


def target_name(subj, objs, plug=None):
    """Readable target of one action. Plugins by their plugin name, a group without a name by its colour (hex), several ids joined by ', '.
    Anything else is what decode_actions.subject_name says (that function is shared and unchanged)."""
    if not isinstance(subj, str):
        return ""
    ids = lp_targets.ids(subj)
    if not ids or any(i not in objs for i in ids):
        return decode_actions.subject_name(subj, objs)
    names = []
    for i in ids:
        typ, d = objs[i]
        nm = (plug or {}).get(i) if typ in ("Effect", "PluginAudioSource", "PluginMIDISource") else ""
        nm = nm or d.get("title") or d.get("name") or d.get("moduleName") or ""
        if not nm and typ == "Group":
            nm = lp_core.hexcol(d.get("color")) or ""
        names.append(("%s: %s" % (typ, nm)) if nm else typ)
    if len(names) == 1:
        return names[0]
    # several of one kind: "Track: A, B"
    t0 = names[0].split(":")[0]
    if all(n.split(":")[0] == t0 for n in names):
        return t0 + ": " + ", ".join(n.partition(": ")[2] or "?" for n in names)
    return ", ".join(names)


def rows_for(project_path):
    p = lp_core.read_project(project_path)
    with zipfile.ZipFile(p.zip) as zf:
        objs = decode_actions.load_objects(zf)
        profile = plistlib.loads(zf.read(decode_actions.PROFILE))
    pages = decode_actions.page_map(objs)
    plug = _plugin_names(project_path)
    rows = []
    for b in profile.get("Bindings", []):
        trig = b.get("Trigger", "")
        oid_s, _, gesture = trig.partition(":")
        oid = int(oid_s) if oid_s.isdigit() else None
        if oid is not None:
            typ, d = objs.get(oid, ("", {}))
            page, widget, kind = " | ".join(pages.get(oid, [])), d.get("title", "") or ("deleted object" if oid not in objs else ""), typ
        elif oid_s == "Select Scene" and gesture.isdigit():
            page = objs.get(int(gesture), ("", {}))[1].get("title", "")
            widget, kind, gesture = "", "Page", "Select page"
        else:
            page, widget, kind = "", "", "Any " + oid_s if oid_s else ""
        for a in b.get("Actions", []):
            subj = a.get("Subject", "")
            name = target_name(subj, objs, plug)
            rows.append([page, widget, kind, decode_actions.gesture_word(gesture), _action_words(a.get("Identifier", ""), a.get("Parameters")),
                         name or (subj if isinstance(subj, str) else ""), decode_actions.timing_word(a.get("Timing", ""))])
    return rows


def write(project_path, rows, now=None):
    return ctrl_csv.write(project_path, rows, now=now, columns=COLUMNS, tag="actions")
