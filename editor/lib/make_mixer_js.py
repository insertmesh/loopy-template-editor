"""Build the mixer data for the editor mockup (v04+). Read-only on all inputs.

Input:  01_planning/samples/LP8x5_v0.5_export.lpproj -> Project.sqlite (read from the ZIP in memory, never written)
Output: 03_mockup/build/mixer_data.js  (one line: <script>window.LP_MIXER = {...};</script>); assemble.js embeds it at <!--MIXER-->

Run:  py -3.15 -I make_mixer_js.py
Field meanings + what is known/unknown: 03_mockup/mixer/MIXER_REFERENCE.md
"""
import base64, collections, json, os, plistlib, sqlite3, struct, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lp_names  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
TE = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
LPPROJ = os.path.join(TE, "01_planning", "samples", "LP8x5_v0.5_export.lpproj")
OUT = os.path.join(HERE, "mixer_data.js")

# Fixed order, left to right (Samuel 2026-11-17): MIDI, MIDI Plugins, MIDI Colors, AUv3 Instruments, Hardware Inputs, Colors, Buses, Master.
SECTIONS = [("midi", "MIDI"), ("midiplug", "MIDI Plugins"), ("midicol", "MIDI Colors"), ("auv3", "AUv3 Instruments"),
            ("inputs", "Hardware Inputs"), ("colors", "Colors"), ("buses", "Buses"), ("outputs", "Master")]
SEC_OF = {"HardwareAudioSource": "inputs", "PluginAudioSource": "auv3", "KeyboardMIDISource": "midi",
          "CoreMIDISource": "midi", "PluginMIDISource": "midiplug", "GroupMIDISource": "midicol",
          "Group": "colors", "AudioBus": "buses", "MasterOutputChannel": "outputs"}
# Loopy's built-in effects (manual §5.4). File names: only ParametricEq, LowPass, Reverb are seen in the sample; others [U].
BUILTIN = [{"name": "ParametricEq", "label": "Equalizer (parametric)", "seen": True},
           {"name": "LowPass", "label": "Filter: low-pass", "seen": True},
           {"name": "HighPass", "label": "Filter: high-pass", "seen": False},
           {"name": "BandPass", "label": "Filter: band-pass", "seen": False},
           {"name": "LowShelf", "label": "Filter: low shelf", "seen": False},
           {"name": "HighShelf", "label": "Filter: high shelf", "seen": False},
           {"name": "Reverb", "label": "Reverb (Apple AUReverb2)", "seen": True},
           {"name": "Dynamics", "label": "Dynamics (Apple AUDynamicsProcessor)", "seen": False}]


def ref(v):
    """Object id from {'_type','_value'} or None."""
    return str(v["_value"]) if isinstance(v, dict) and isinstance(v.get("_value"), int) else None


def refs(v):
    if isinstance(v, dict) and isinstance(v.get("_value"), list):
        v = v["_value"]
    return [r for r in (ref(x) for x in (v or [])) if r]


def hexcol(c):
    try:
        r, g, b = c["_value"][:3]
        return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))
    except Exception:
        return "#888888"


def load():
    """(objects, sequence, resources). `resources` maps an object's `resourcePath` to the bytes of its
    `Resources/<file>` entry, or None when that entry is NOT in the zip (a real dead link)."""
    with zipfile.ZipFile(LPPROJ) as z:
        names = set(z.namelist())
        data = z.read("Project.sqlite")
        fd, tmp = tempfile.mkstemp(suffix=".sqlite")
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        try:
            con = sqlite3.connect("file:" + tmp + "?mode=ro", uri=True)
            R = {str(i): (t, json.loads(c)) for i, t, c in con.execute("select id, type, contents from objects")}
            seq = dict(con.execute("select name, value from meta")).get("sequence")
            con.close()
        finally:
            os.remove(tmp)
        res = {}
        for oid, (t, d) in R.items():
            rp = d.get("resourcePath")
            if not rp:
                continue
            entry = "Resources/" + str(rp)
            res[str(rp)] = z.read(entry) if entry in names else None
        return R, seq, res


def au_state_ids(b):
    """Parameter ids in an "AU State" data block: repeated [uint32 length, UTF-16LE id, float32 value]."""
    o, out = 0, []
    while o + 12 <= len(b):
        k = struct.unpack("<I", b[o:o + 4])[0]
        if 1 <= k <= 120 and o + 4 + 2 * k + 4 <= len(b):
            s = b[o + 4:o + 4 + 2 * k]
            if all(32 <= s[i] < 127 and s[i + 1] == 0 for i in range(0, 2 * k, 2)):
                out.append(s.decode("utf-16le"))
                o += 8 + 2 * k
                continue
        o += 1
    return out


def state_ids(st):
    """All parameter ids a saved Audio Unit state holds; [] when the plugin keeps them in a form of its own."""
    st = (st or {}).get("AU State", st) or {}
    data = st.get("data")
    ids = au_state_ids(data) if isinstance(data, bytes) else []
    if not ids and "appStatePreset" in st:
        ids = [str(x["identifier"]) for x in st["appStatePreset"]["parameterValues"]]
    return ids


def param_ids(t, d, res):
    """(plugin, [every parameter id]) of an effect or AUv3 instrument row; the plugin is the "comp" of its mixer object."""
    try:
        raw = (d.get("dictionaryRepresentation") if t == "Effect" else d.get("state")) or None
        raw = base64.b64decode(raw["_value"]) if raw else (res or {}).get(str(d.get("resourcePath")))
        if not raw:
            return "", []
        pl = plistlib.loads(raw)
        if t != "Effect":
            return d.get("audioComponentDescription", ""), state_ids(pl)
        c = (pl.get("Components") or [{}])[0]
        par = c.get("Parameters")
        return c.get("Name") or "", [str(k) for k in par] if isinstance(par, dict) else state_ids(c.get("State"))
    except Exception:      # a state that cannot be read: no list, the page keeps its number box
        return "", []


def effect(d, res=None):
    """A Loopy object stores its plugin state in one of two ways: inline (`dictionaryRepresentation`, a
    base64 plist) or externally (`resourcePath` -> a `Resources/<file>` entry whose plist has
    `Name` + `Components:[{Identifier, Name, State, Title}]`). Both are read here. `external` = the state
    lives in a resource file; `missing` = that file is not in the zip (the real dead link); `unreadable` =
    the file is there but holds no plugin identity. `noinfo` is only set when no name could be read at all."""
    out = {"on": bool(d.get("enabled")), "name": "", "comp": "", "params": {},
           "external": False, "missing": False, "unreadable": False, "resourcePath": str(d.get("resourcePath") or "")}

    def from_plist(pl):
        c = (pl.get("Components") or [{}])[0]
        out["comp"] = c.get("Name") or out["comp"]
        out["name"] = c.get("Title") or c.get("Name") or out["name"]
        par = c.get("Parameters")
        if isinstance(par, dict):
            out["params"] = {str(k): round(v, 4) if isinstance(v, float) else v for k, v in list(par.items())[:40]
                             if isinstance(v, (int, float, str))}

    dr = d.get("dictionaryRepresentation")
    if dr:
        try:
            from_plist(plistlib.loads(base64.b64decode(dr["_value"])))
        except Exception:
            pass
    if not out["name"] and d.get("resourcePath"):
        out["external"] = True
        raw = (res or {}).get(str(d["resourcePath"]))
        if raw is None:
            out["missing"] = True          # resourcePath set, but Resources/<file> is not in the zip
        else:
            try:
                pl = plistlib.loads(raw)
                from_plist(pl)
                if not out["name"]:
                    out["unreadable"] = True   # the file is there but holds no Components/Name/Title
            except Exception:
                out["unreadable"] = True
    if not out["name"]:
        out["name"] = "AUv3 effect (name not stored)"
        out["noinfo"] = True
    out["builtin"] = not out["comp"].startswith("AudioUnit.") and not out.get("noinfo")
    return out


def full_order(P, O):
    """The strips of the project, left to right (lp_names.strip_order). Only for showing: the saved order in the file is
    `orderFile` and changes only when the user moves or adds a strip."""
    return [str(i) for i in lp_names.strip_order(P, lambda i: (O.get(str(i)) or {}).get("t"))]


def main():
    R, seq, res = load()
    labels = lp_names.no_name_labels(R)   # what has no name in the file
    P = next(d for t, d in R.values() if t == "Project")
    O = {}  # id -> compact mixer object

    def common(d):
        return {"gain": d.get("gain", 1), "balance": d.get("balance", 0), "muted": bool(d.get("muted")),
                "solo": bool(d.get("solo")), "pre": refs(d.get("preFaderEffects")), "post": refs(d.get("postFaderEffects")),
                "sends": refs(d.get("sends"))}

    track_ids = collections.defaultdict(list)
    for oid, (t, d) in R.items():
        if t == "Group":
            o = {"t": "Group", "name": d.get("name") or labels.get(oid, "Color"), "color": hexcol(d.get("color")), **common(d),
                 "volume": d.get("volume"), "inputGain": d.get("inputGain"), "tracks": refs(d.get("tracks")),
                 "outCfg": d.get("outputConfigurations") or {}}
            # colour settings overrides (Clip Settings per colour, manual §18.1) — shown read-only
            skip = {"name", "color", "gain", "balance", "muted", "solo", "preFaderEffects", "postFaderEffects", "sends", "tracks",
                    "volume", "inputGain", "outputConfigurations", "previouslyPlayingTracks", "mutedBySolo"}
            o["settings"] = {k: v for k, v in d.items() if k not in skip and not isinstance(v, (dict, list))}
            if oid in labels:
                o["noName"] = True      # the page keeps the text right when the color value changes (obj_names.js)
            O[oid] = o
        elif t == "AudioBus":
            O[oid] = {"t": "AudioBus", "name": d.get("title") or labels.get(oid, "Bus without name"), **common(d), "outCfg": d.get("outputConfigurations") or {},
                      "dest": refs(d.get("outputBusDestinations"))}
        elif t == "MasterOutputChannel":
            O[oid] = {"t": "MasterOutputChannel", "name": "Master", **common(d), "tracksGain": d.get("tracksGain", 1)}
        elif t in ("HardwareAudioSource", "PluginAudioSource"):
            O[oid] = {"t": t, "name": d.get("title") or d.get("moduleName") or labels.get(oid, "Input" if t == "HardwareAudioSource" else "AUv3"),
                      **common(d), "inputGain": d.get("inputGain"), "monitor": bool(d.get("monitor")),
                      "monitorThrough": refs(d.get("monitorThroughTargets")), "targets": refs(d.get("targets")),
                      "outputs": refs(d.get("outputBusDestinations")), "inCfg": d.get("inputConfigurations") or {},
                      "muteAtInput": bool(d.get("mixerMuteControlsInput")), "hidden": bool(d.get("hidden")),
                      "au": d.get("audioUnitIdentifier", ""), "module": d.get("moduleName", ""),
                      "comp": d.get("audioComponentDescription", "")}
        elif t in ("KeyboardMIDISource", "CoreMIDISource", "PluginMIDISource", "GroupMIDISource"):
            nm = (d.get("title") if t == "PluginMIDISource" else None) or d.get("name") or d.get("moduleName") or labels.get(oid, "")
            o = {"t": t, "name": nm, "gain": d.get("gain", 1), "muted": bool(d.get("muted")), "solo": bool(d.get("solo")),
                 "dest": refs(d.get("destinations")), "hidden": bool(d.get("hidden")), "au": d.get("audioUnitIdentifier", "")}
            if t == "PluginMIDISource":
                o["comp"] = d.get("audioComponentDescription", "")      # the plugin: strips of one plugin are lettered together
            if t == "GroupMIDISource":
                o["group"] = ref(d.get("group"))
            O[oid] = o
        elif t in ("GroupMIDIDestination", "AudioUnitMIDIDestination", "PluginMIDIDestination"):
            O[oid] = {"t": t, "group": ref(d.get("group")), "target": d.get("targetIdentifier", ""),
                      "ch": d.get("channel"), "tch": d.get("targetChannel"), "enabled": d.get("enabled", True)}
        elif t == "CoreMIDIDestination":      # an output port of a MIDI device
            O[oid] = {"t": t, "name": d.get("title") or "MIDI device without name", "target": "",
                      "ch": d.get("channel"), "tch": d.get("targetChannel"), "enabled": d.get("enabled", True)}
        elif t == "AudioBusSend":
            O[oid] = {"t": t, "bus": ref(d.get("bus")), "pos": d.get("position"), "amount": d.get("amount", 0)}
        elif t == "Effect":
            O[oid] = {"t": t, **effect(d, res)}
        elif t in ("GroupAudioSource", "AudioBusAudioSource"):
            O[oid] = {"t": t, "group": ref(d.get("group")), "bus": ref(d.get("bus")), "targets": refs(d.get("targets")),
                      "monitor": bool(d.get("monitor")), "gain": d.get("gain", 1)}
        elif t == "Track":
            pass
    # names for MIDI colour strips + AUv3 MIDI targets
    au_name = {o["au"]: o["name"] for o in O.values() if o.get("au") and o["t"] == "PluginAudioSource"}
    for o in O.values():
        if o["t"] == "GroupMIDISource":
            o["name"] = O.get(o["group"], {}).get("name", "?")
            if O.get(o["group"], {}).get("noName"):
                o["noName"] = True
        if o["t"] in ("AudioUnitMIDIDestination", "PluginMIDIDestination"):
            o["targetName"] = au_name.get(o["target"]) or next((x["name"] for x in O.values() if x.get("au") == o["target"]), "") \
                or "AUv3 not in project (" + o["target"][:9] + "…)"
    order = full_order(P, O)
    # effect owners (an Effect id can sit in several strips = shared instance)
    owners = collections.defaultdict(list)
    for oid, o in O.items():
        for k in ("pre", "post"):
            for e in o.get(k, []):
                owners[e].append([oid, k])
    for e, L in owners.items():
        if e in O:
            O[e]["owners"] = L
    # every parameter of the project's effects and instruments, per plugin (the objects keep only the first 40 with values)
    plugin_pars = {}
    for t, d in R.values():
        if t in ("Effect", "PluginAudioSource"):
            comp, ids = param_ids(t, d, res)
            if comp and ids:
                L = plugin_pars.setdefault(comp, {})
                L.update(dict.fromkeys(ids))
    # AUv3 effects seen in the project (for "add new effect" menu)
    auv3 = {}
    for o in O.values():
        if o["t"] == "Effect" and not o["builtin"] and not o.get("noinfo"):
            auv3.setdefault(o["comp"], o["name"])
    data = {"source": "Project.sqlite of 01_planning/samples/LP8x5_v0.5_export.lpproj (read-only)",
            "sequence": seq, "order": order, "orderFile": refs(P["mixerChannelsOrder"]) if "mixerChannelsOrder" in P else None, "sections": SECTIONS, "secOf": SEC_OF, "objects": O,
            "pluginPars": {k: list(v) for k, v in plugin_pars.items()},
            "projectEffects": refs(P.get("effects")), "builtinEffects": BUILTIN,
            "auv3Effects": [{"comp": k, "name": v} for k, v in sorted(auv3.items(), key=lambda kv: kv[1].lower())],
            "auv3Instruments": sorted({(o["comp"], o["module"]) for o in O.values() if o["t"] == "PluginAudioSource"}),
            "midiDevices": sorted({o["name"] for o in O.values() if o["t"] == "CoreMIDISource"}),
            "collapsed": {"groups": P.get("mixerCollapsedGroups"), "sections": P.get("mixerCollapsedSections"),
                          "visibleCollapsed": P.get("mixerVisibleCollapsedItems")}}
    line = "<script>window.LP_MIXER = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";</script>"
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(line + "\n")
    cnt = collections.Counter(o["t"] for o in O.values())
    ext = [i for i, o in O.items() if o["t"] == "Effect" and o.get("external")]
    dead = [i for i, o in O.items() if o["t"] == "Effect" and (o.get("missing") or o.get("unreadable"))]
    print(f"ok: {OUT} strips={len(order)} objects={len(O)} {dict(cnt)} sequence={seq} bytes={len(line)}")
    print(f"    effects: {len([1 for o in O.values() if o['t'] == 'Effect'])} · state in a resource file: {len(ext)} {ext}"
          f" · state file missing/unreadable: {len(dead)} {dead}")


if __name__ == "__main__":
    main()
