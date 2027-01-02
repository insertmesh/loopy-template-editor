"""Build the action data for the editor mockup (v02+). Read-only on all inputs.

Inputs:
  02_prototype/actions_LP8x5_v0.5_export.csv   -> every on-screen action (1439 rows), one per row
  01_planning/samples/LP8x5_v0.5_export.lpproj  -> Project.sqlite (object types + titles), read from the ZIP in memory
Output:
  03_mockup/build/actions_data.js   (one line: window.LP_ACTIONS = {...}); assemble.js embeds it

Run:  py -3.15 -I make_actions_js.py
"""
import collections, csv, io, json, os, re, sqlite3, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lp_names  # noqa: E402  (v0.19 TE-94: names, never object numbers)

HERE = os.path.dirname(os.path.abspath(__file__))
TE = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
CSV = os.path.join(TE, "02_prototype", "actions_LP8x5_v0.5_export.csv")
LPPROJ = os.path.join(TE, "01_planning", "samples", "LP8x5_v0.5_export.lpproj")
OUT = os.path.join(HERE, "actions_data.js")

KIND = {"ButtonWidget": "button", "SliderWidget": "slider", "SteppedDialWidget": "steppeddial",
        "ButtonGridWidget": "buttongrid", "XYPadWidget": "xypad", "ClipSlicerWidget": "clipslicer",
        "Track": "track", "TextWidget": "text"}


RESEARCH = os.path.join(TE, "03_mockup", "research", "actions_catalog.json")
RAW = {}        # id -> (type, contents dict); filled by objects()
PROFILES = []   # control profiles stored in the project file
LABELS = {}     # id -> text for a color, bus, input ... without a name
KNOWN = os.path.join(HERE, "loopy_known.json")   # what Loopy files are known to hold (make_known.py)


def eff_title(d):
    """Readable effect name: AUv3 'Title' or Loopy's own effect name, from dictionaryRepresentation."""
    import base64, plistlib
    try:
        p = plistlib.loads(base64.b64decode(d["dictionaryRepresentation"]["_value"]))
        c = (p.get("Components") or [{}])[0]
        return c.get("Title") or c.get("Name") or "Effect"
    except Exception:
        return d.get("moduleName") or "Effect"


def objects():
    """id -> (type, title) from Project.sqlite inside the .lpproj (never written)."""
    with zipfile.ZipFile(LPPROJ) as z:
        data = z.read("Project.sqlite")
        for n in z.namelist():
            m = re.match(r"Control Profiles/([^/]+)\.lpcontrolprofile/", n)
            if m and m.group(1) not in PROFILES:
                PROFILES.append(m.group(1))
    fd, tmp = tempfile.mkstemp(suffix=".sqlite")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    try:
        con = sqlite3.connect("file:" + tmp + "?mode=ro", uri=True)
        out = {}
        for oid, typ, contents in con.execute("select id, type, contents from objects"):
            try:
                d = json.loads(contents)
            except Exception:
                d = {}
            RAW[str(oid)] = (typ, d)
            title = d.get("title") or d.get("name") or d.get("moduleName") or ""
            if typ == "Effect":
                title = eff_title(d)
            out[str(oid)] = (typ, title if isinstance(title, str) else "")
        con.close()
        LABELS.update(lp_names.no_name_labels(RAW))
        for oid, text in LABELS.items():
            out[oid] = (out[oid][0], text)
        return out
    finally:
        os.remove(tmp)


def refids(v):
    """All object ids referenced in a value ({'_type','_value'} dicts, lists, sets)."""
    out = []
    if isinstance(v, dict):
        if "_value" in v and isinstance(v["_value"], int):
            out.append(str(v["_value"]))
        else:
            for x in v.values():
                out += refids(x)
    elif isinstance(v, list):
        for x in v:
            out += refids(x)
    return out


def hexcol(c):
    try:
        r, g, b = c["_value"][:3]
        return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))
    except Exception:
        return "#888888"


def targets(objs):
    """Lists the target pickers offer: what exists in this project, with readable names."""
    T = {"pages": [], "clips": [], "colors": [], "effects": [], "sources": [], "midiSources": [],
         "buses": [], "widgets": [], "profiles": PROFILES, "playGroups": [], "midiOut": [], "midiPorts": [],
         "beatsPerBar": next((d.get("beatsPerBar") for t, d in RAW.values() if t == "Clock" and d.get("beatsPerBar")), 4)}
    group_of = {}
    for oid, (typ, d) in RAW.items():
        if typ == "Group":
            for t in refids(d.get("tracks")):
                group_of[t] = oid
            has_midi = any(t2 == "GroupMIDISource" and refids(d2.get("group")) == [oid] for t2, d2 in RAW.values())
            T["colors"].append({"id": oid, "name": d.get("name") or LABELS.get(oid, "Color"), "color": hexcol(d.get("color")), "midi": has_midi})
    scenes = [(oid, d) for oid, (typ, d) in RAW.items() if typ == "Scene"]
    order = refids(RAW.get(next((k for k, (t, _) in RAW.items() if t == "Project"), ""), ("", {}))[1].get("scenes"))
    scenes.sort(key=lambda s: order.index(s[0]) if s[0] in order else 999)
    for pi, (sid, d) in enumerate(scenes):
        T["pages"].append({"id": sid, "name": d.get("title") or f"Page {pi+1}"})
        for t in refids(d.get("tracks")):
            if t in RAW:
                g = group_of.get(t)
                T["clips"].append({"id": t, "name": RAW[t][1].get("title") or "(clip)", "page": pi,
                                   "color": objs.get(g, ("", ""))[1] if g else "",
                                   "midi": bool(RAW[t][1].get("type") == 1)})
        for w in refids(d.get("widgets")):
            if w in RAW:
                T["widgets"].append({"id": w, "name": RAW[w][1].get("title") or "(no label)", "type": RAW[w][0].replace("Widget", ""), "page": pi})
    owner = {}
    for oid, (typ, d) in RAW.items():
        for key in ("preFaderEffects", "postFaderEffects", "effects"):
            for e in refids(d.get(key)):
                if typ == "Project":
                    owner.setdefault(e, "Project")
                else:
                    nm = d.get("name") or d.get("title") or d.get("moduleName") or LABELS.get(oid, "")
                    owner[e] = {"Group": "Color", "AudioBus": "Bus", "MasterOutputChannel": "Main output",
                                "HardwareAudioSource": "Input", "PluginAudioSource": "AUv3"}.get(typ, typ) + (f": {nm}" if nm else "")
    for oid, (typ, d) in RAW.items():
        if typ == "Effect":
            T["effects"].append({"id": oid, "name": objs[oid][1], "on": bool(d.get("enabled")), "owner": owner.get(oid, "?")})
        elif typ == "AudioBus":
            T["buses"].append({"id": oid, "name": objs[oid][1] or "Bus without name"})
        elif typ in ("PluginAudioSource", "HardwareAudioSource"):
            T["sources"].append({"id": oid, "name": d.get("moduleName") or d.get("title") or ("AUv3 instrument without name" if typ == "PluginAudioSource" else LABELS.get(oid, "Input")),
                                 "kind": "AUv3 instrument" if typ == "PluginAudioSource" else "Hardware input",
                                 "au": d.get("audioUnitIdentifier", "")})
        elif typ == "CoreMIDIDestination" and d.get("identifier"):     # an output port; a Send MIDI action stores it like this
            T["midiPorts"].append({"subj": f"Endpoint:{d['identifier']}::{d.get('title', '')}", "name": d.get("title") or "MIDI port"})
        elif typ in ("CoreMIDISource", "PluginMIDISource", "KeyboardMIDISource", "GroupMIDISource"):
            nm = d.get("name") or d.get("moduleName") or LABELS.get(oid, "")
            if typ == "GroupMIDISource":
                nm = "MIDI color: " + objs.get((refids(d.get("group")) or [""])[0], ("", "?"))[1]
            T["midiSources"].append({"id": oid, "name": nm or lp_names.kind_word(typ), "kind": typ.replace("MIDISource", "")})
    for e in T["effects"]:
        e["owner"] = e["owner"] if isinstance(e["owner"], str) else "?"
    return T


def main():
    objs = objects()
    rows = list(csv.DictReader(open(CSV, encoding="utf-8-sig")))
    by_obj = collections.OrderedDict()
    page_actions = []
    cat = collections.defaultdict(lambda: {"count": 0, "gestures": collections.Counter(), "kinds": collections.Counter(),
                                           "params": collections.defaultdict(collections.Counter), "subjects": collections.Counter()})
    gest_by_kind = collections.defaultdict(collections.Counter)
    names = {}
    NAMER = lp_names.Namer(RAW)

    pgs = []        # play groups: Loopy's number is internal, so each gets a text of its own

    def play_group(tok):
        if tok not in pgs:
            pgs.append(tok)
        i = tok[len("Play Group #"):].split(":")[0]
        nm = objs[i][1] if i in objs else ""
        n = pgs.index(tok) + 1
        return f"Play group {nm}" if nm else "Play group without name" + (f" ({lp_names._ords(n)})" if n > 1 else "")

    def subject_name(s):
        """Readable name for a subject; '⚠ deleted #id' for IDs not in the project."""
        parts = []
        for tok in [t for t in s.split(",") if t]:
            m = re.fullmatch(r"#(\d+)", tok.strip())
            g = re.fullmatch(r"Group #(\d+)(:AUDIO)?", tok.strip())
            if m:
                o = objs.get(m.group(1))
                if o:
                    parts.append(NAMER.name(m.group(1)))
                else:
                    parts.append("⚠ deleted object")
            elif g and g.group(1) in RAW:
                nm = RAW[g.group(1)][1].get("name")
                parts.append(("Color " + nm if nm else "Color " + LABELS.get(g.group(1), "")) + (" (audio part)" if g.group(2) else ""))
            elif g:
                parts.append("⚠ deleted color")
            elif tok.startswith("Play Group #"):
                parts.append(play_group(tok))
            elif re.fullmatch(r"#\d+:.*", tok.strip()):          # one parameter of an effect / instrument
                i, par = tok.strip()[1:].split(":", 1)
                parts.append((NAMER.name(i) if i in objs else "⚠ deleted object") + " · " + par)
            elif tok.startswith("Endpoint:"):
                parts.append("MIDI out: " + tok.split("::")[-1])
            elif tok.startswith("Plugin:"):
                parts.append("AUv3 plugin " + tok[7:30] + "…")
            else:
                parts.append(tok)
        return ", ".join(parts)

    for r in rows:
        try:
            params = json.loads(r["parameters"]) if r["parameters"] else {}
        except Exception:
            params = {"(raw)": r["parameters"]}
        try:
            extra = json.loads(r["extra"]) if r["extra"] else None
        except Exception:
            extra = r["extra"]
        subj = r["subject"]
        if subj and subj not in names:
            names[subj] = subject_name(subj)
        a = {"n": int(r["action_no"]), "act": r["action"], "subj": subj, "t": r["timing"], "p": params}
        if r["midi_type"]:
            a["midi"] = [r["midi_type"], r["midi_ch"], r["midi_num"], r["midi_val"]]
        if extra:
            a["x"] = extra
        otype = r["object_type"]
        key = r["object_id"]
        if otype in ("(global)", "Scene select"):
            page_actions.append({"b": int(r["binding_no"]), "trigger": (r["object_id"] or "All tracks") + ":" + r["gesture"],
                                 "type": otype, "a": a})
            continue
        lst = by_obj.setdefault(key, [])
        if not lst or lst[-1]["b"] != int(r["binding_no"]):
            lst.append({"b": int(r["binding_no"]), "g": r["gesture"], "a": []})
        lst[-1]["a"].append(a)
        # catalog of what exists in real files (the editor's dropdowns offer these first)
        c = cat[r["action"]]
        c["count"] += 1
        base_g = r["gesture"].split("#")[0]
        c["gestures"][base_g] += 1
        kind = KIND.get(otype, otype)
        c["kinds"][kind] += 1
        for k, v in params.items():
            c["params"][k][json.dumps(v, ensure_ascii=False)] += 1
        if subj:
            c["subjects"][subj] += 1
        if otype in KIND:
            gest_by_kind[kind][base_g] += 1

    catalog = {}
    for act, c in sorted(cat.items(), key=lambda kv: -kv[1]["count"]):
        catalog[act] = {"count": c["count"],
                        "gestures": dict(c["gestures"].most_common()),
                        "kinds": dict(c["kinds"].most_common()),
                        "params": {k: [json.loads(v) for v, _ in vals.most_common(8)] for k, vals in c["params"].items()},
                        "subjects": [s for s, _ in c["subjects"].most_common(15)]}
    T = targets(objs)
    # targets only seen in actions (play groups, MIDI outs)
    for s in {r["subject"] for r in rows}:
        if s.startswith("Play Group #") and s not in T["playGroups"]:
            T["playGroups"].append(s)
        if (s.startswith("Endpoint:") or s.startswith("Plugin:")) and s not in [m["subj"] for m in T["midiOut"]]:
            T["midiOut"].append({"subj": s, "name": subject_name(s)})
    for s in T["sources"]:  # AUv3 instruments can also receive MIDI
        if s["au"]:
            subj = f"Plugin:#{s['au']},0,0"
            if subj not in [m["subj"] for m in T["midiOut"]]:
                T["midiOut"].append({"subj": subj, "name": "AUv3: " + s["name"]})
    for m in T["midiOut"]:
        if m["subj"].startswith("Plugin:"):
            au = m["subj"][8:].split(",")[0]
            hit = next((x for x in T["sources"] if x["au"] == au), None) or \
                  next(({"name": d.get("moduleName")} for t, d in RAW.values() if d.get("audioUnitIdentifier") == au and d.get("moduleName")), None)
            if hit:
                m["name"] = "AUv3: " + hit["name"]
                names[m["subj"]] = m["name"]
    research = globals().get("RESEARCH_DATA") or (json.load(open(RESEARCH, encoding="utf-8")) if os.path.exists(RESEARCH) else None)
    data = {"source": "02_prototype/actions_LP8x5_v0.5_export.csv + Project.sqlite of LP8x5_v0.5_export.lpproj (read-only)",
            "targets": T, "research": research,
            "byObj": by_obj, "page": page_actions, "catalog": catalog,
            "gesturesByKind": {k: dict(v.most_common()) for k, v in gest_by_kind.items()},
            "timings": ["Sequential", "Simultaneous", "Next Trigger"],
            "names": names, "known": (globals().get("KNOWN_DATA") or json.load(open(KNOWN, encoding="utf-8"))),
            "notInProject": sorted({k for k in by_obj if k not in objs and k.isdigit()}, key=int)}
    line = "<script>window.LP_ACTIONS = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";</script>"
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(line + "\n")
    print(f"ok: {OUT}  rows={len(rows)} objects={len(by_obj)} page-level={len(page_actions)} "
          f"action types={len(catalog)} ghost trigger IDs={len(data['notInProject'])} bytes={len(line)}")


if __name__ == "__main__":
    main()
