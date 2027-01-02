r"""Step 5: decode the on-screen action bindings of a .lpproj into a readable CSV.

Usage: py -3.15 -I decode_actions.py <project.lpproj> <output.csv>

One row per action. Read-only: the .lpproj is never written.
Columns:
  binding_no   position of the binding in the Bindings list (0-based; the key to write back)
  action_no    position of the action inside that binding (1-based)
  object_id    the number before ":" in the trigger (usually a widget)
  page         scene title(s) the widget sits on
  object_type, object_title
  gesture      the part after ":" (Press, Release, Select#4 ...)
  action       Loopy's action identifier (e.g. "Track Record/Stop")
  subject      target as stored ("#8", "All Tracks", "Gesture Target", "Endpoint:...", ...)
  subject_name readable target: type + title of the object for "#<id>" subjects
  timing
  midi_*       for Send MIDI: message type, channel (1-16), number, value, decoded from hex
  parameters   the Parameters dict as compact JSON
  extra        any other keys of the action (e.g. Time Quantum Flags), as JSON
The file is UTF-8 with BOM so Excel/Sheets show emoji page names correctly.
"""
import csv
import json
import plistlib
import re
import sqlite3
import sys
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

import lp_targets

PROFILE = "Control Profile.lpcontrolprofile/Internal.Internal.controllerprofile"
MIDI_TYPES = {0x80: "Note Off", 0x90: "Note On", 0xA0: "Poly Pressure", 0xB0: "CC",
              0xC0: "Program Change", 0xD0: "Channel Pressure", 0xE0: "Pitch Bend"}


def gesture_word(g):
    """The shown word for a stored gesture name; the file keeps "Hold" and "Double-Tap"."""
    if str(g) == "Double-Tap" or str(g).startswith("Double-Tap#"):
        return "Double Tap" + g[10:]
    return "Press/Release" + g[4:] if g == "Hold" or str(g).startswith("Hold#") else g


def load_objects(zf):
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / "Project.sqlite"
        p.write_bytes(zf.read("Project.sqlite"))
        con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
        rows = con.execute("select id, type, contents from objects").fetchall()
        con.close()
    objs = {}
    for oid, typ, contents in rows:
        try:
            data = json.loads(contents)
        except (ValueError, TypeError):
            data = {}
        objs[oid] = (typ, data if isinstance(data, dict) else {})
    return objs


def page_map(objs):
    pages = {}
    for oid, (typ, d) in objs.items():
        if typ != "Scene":
            continue
        for w in d.get("widgets", []):
            wid = w.get("_value") if isinstance(w, dict) else w
            pages.setdefault(wid, []).append(d.get("title", f"Scene {oid}"))
    return pages


def decode_midi(hexmsg):
    try:
        b = bytes.fromhex(hexmsg)
    except (ValueError, TypeError):
        return "", "", "", ""
    if not b:
        return "", "", "", ""
    status = b[0]
    kind = MIDI_TYPES.get(status & 0xF0, f"0x{status:02x}")
    ch = (status & 0x0F) + 1 if status < 0xF0 else ""
    num = b[1] if len(b) > 1 else ""
    val = b[2] if len(b) > 2 else ""
    if kind == "Pitch Bend" and len(b) > 2:
        num, val = "", b[1] | (b[2] << 7)
    return kind, ch, num, val


def subject_name(subject, objs):
    if not isinstance(subject, str):
        return ""
    ids = lp_targets.ids(subject)
    if ids and ids[0] in objs:
        typ, d = objs[ids[0]]
        return f"{typ}: {d.get('title', '')}".strip(": ")
    return ""


# Words the user sees for stored values (the stored values themselves never change).
TIMING_WORDS = {"Simultaneous": "With last", "Sequential": "After last", "Next Trigger": "Next trigger"}
# Mute actions: "Type" measured on the iPad: 0 = toggle, 1 = UNMUTE, 2 = MUTE, 3 = follows the button.
# Buses and audio sources store it the other way round: 1 = MUTE, 2 = UNMUTE.
MUTE_IDS = ("Mute", "Group Mute", "Audio Source Mute", "MIDI Source Mute", "Audio Bus Mute")
MUTE_WORDS = ("Toggle mute", "Unmute", "Mute", "Mute on/off")
MUTE_SWAPPED = ("Audio Source Mute", "Audio Bus Mute")


def timing_word(t):
    return TIMING_WORDS.get(t, t or "")


def mute_word(ident, params):
    """'Unmute' / 'Mute' / 'Toggle mute' / 'Mute on/off' for a mute action, '' for any other action or a code that is not known."""
    if ident not in MUTE_IDS:
        return ""
    p = params or {}
    code = p.get("Type", p.get("Action", 0))
    if isinstance(code, bool) or not isinstance(code, int):
        return ""
    if ident in MUTE_SWAPPED:
        code = {1: 2, 2: 1}.get(code, code)
    return MUTE_WORDS[code] if 0 <= code < len(MUTE_WORDS) else ""


def jdump(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"), default=str) if x else ""


def main(src, out):
    with zipfile.ZipFile(src) as zf:
        info = plistlib.loads(zf.read("Info.plist"))
        objs = load_objects(zf)
        profile = plistlib.loads(zf.read(PROFILE))
    pages = page_map(objs)
    cols = ["binding_no", "action_no", "object_id", "page", "object_type", "object_title",
            "gesture", "action", "subject", "subject_name", "timing",
            "midi_type", "midi_ch", "midi_num", "midi_val", "parameters", "extra"]
    rows, counts = [], Counter()
    for bno, b in enumerate(profile["Bindings"]):
        trig = b.get("Trigger", "")
        oid_s, _, gesture = trig.partition(":")
        oid = int(oid_s) if oid_s.isdigit() else None
        if oid is not None:
            # 122 trigger IDs in the sample are not in Project.sqlite (deleted widgets? see PROTOTYPE.md)
            typ, d = objs.get(oid, ("(not in project)", {}))
        elif oid_s == "Select Scene" and gesture.isdigit():  # trigger = a page being selected
            typ, d = "Scene select", {"title": objs.get(int(gesture), ("", {}))[1].get("title", "")}
        else:  # e.g. "AllTracks:Swipe Left" = gesture on any track
            typ, d = "(global)", {}
        for ano, a in enumerate(b.get("Actions", []), 1):
            params = a.get("Parameters", {}) or {}
            ident = a.get("Identifier", "")
            counts[ident] += 1
            midi = decode_midi(params.get("Message")) if ident == "Send MIDI" else ("", "", "", "")
            extra = {k: v for k, v in a.items() if k not in ("Identifier", "Parameters", "Subject", "Timing")}
            rows.append([bno, ano, oid_s, " | ".join(pages.get(oid, [])), typ, d.get("title", ""),
                         gesture, ident, a.get("Subject", ""), subject_name(a.get("Subject"), objs),
                         a.get("Timing", ""), *midi, jdump(params), jdump(extra)])
    with open(out, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(cols)
        w.writerows(rows)
    print(f"Build {info.get('Build')}, saved {info.get('Date')}")
    print(f"{len(profile['Bindings'])} bindings, {len(rows)} actions -> {out}")
    print("Top actions:", ", ".join(f"{n} {k}" for k, n in counts.most_common(10)))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
