r"""v0.20.007 (TE-143): is a project saved by another Loopy Pro version built the way the editor expects?

The format is known from build 725 (Loopy Pro 2.0.5). A file of any other build is compared with what the editor reads and
writes; there is no list of builds.
    run(zip)          -> {"ok", "failures": [text], "unknown": [text]}
        failures = something the editor relies on is missing or has another form: the project is view-only
        unknown  = extra object types, fields, actions, values, files: no error, they stay in the file as they are
    view_copy(...)    a readable stand-in for a project that failed (only what could be read), for looking at it
    kept(p, objs)     after a write: every unknown part is still there, and nothing unknown points at something deleted
No text here names an object number. Standard library only; nothing here changes a project.
"""
import json
import os
import plistlib
import re
import sqlite3
import tempfile
import zipfile
from pathlib import Path

import lp_plist

INTERNAL = "Control Profile.lpcontrolprofile/Internal.Internal.controllerprofile"
NEEDED_FILES = ("Info.plist", "Project.sqlite", INTERNAL)
KNOWN_FILES = {"Info.plist", "Project.sqlite", "Resources.plist", "Thumbnail.jpg", "Save Points.plist"}
KNOWN_FOLDERS = ("Resources/", "Save Points/", "Control Profile.lpcontrolprofile/", "Control Profiles/")
RE_HW = re.compile(r"Control Profiles/([^/]+)\.lpcontrolprofile/(.+)\.controllerprofile$")

# ------------------------------------------------------------------ what the editor relies on, per object type
# field[!][:kind]   "!" = must be there.  No kind = the field is known but the editor does not use its value.
# kinds: num bool str dict list strs(list of texts) strset data rect color
#        ref>A|B   one reference      refs>A|B   a plain list of references      set>A|B   a Set of references
#        a "+" at the end: a type the editor does not know is fine there too (it is listed as unknown)
_WIDGET = "frame!:rect color!:color title:str feedbackMode:num titleVerticalAlignment "
_STRIP = ("gain:num muted:bool solo:bool mutedBySolo:bool hidden:bool balance:num preFaderEffects:refs>Effect "
          "postFaderEffects:refs>Effect outputConfigurations:dict ")
_SOURCE = (_STRIP + "sends:refs>AudioBusSend targets:set>Group monitorThroughTargets:set>Group monitor:bool inputGain:num inputMuted:bool "
           "outputBusDestinations:set>MasterOutputChannel mixerMuteControlsInput:bool mutedAutomatically monitorWithSpeakerOutput enabled ")
_PLUGIN = ("audioUnitIdentifier!:str moduleIdentifier:str moduleName!:str moduleUID:str audioComponentDescription:str resourcePath:str "
           "state:data moduleButtonAccessoryShown title:str ")
_MIDI = "gain:num muted:bool solo:bool mutedBySolo:bool hidden:bool destinations!:refs>GroupMIDIDestination|AudioUnitMIDIDestination|PluginMIDIDestination|CoreMIDIDestination+ "
_DEST = "channel:num targetChannel:num enabled:bool transposeAmount monitorThrough "
_SEGMENT = ("volume balance enabled offset duration:num resourceId:str resourceSubregion originalTempo layer:ref>Layer wrapRegion rampStart rampEnd "
            "precedingRampDuration followingRampDuration scaledPitch scaledSpeed pitchOffset originalLength hasExternalResource midiData ")
_CLIP = ("midiRecordingQuantization beatQuantization overdubFeedback stopQuantization playQuantization oneShotQuantization loopCrossfadeDuration "
         "recordCountIn recordCountOut recordAutoCountOut overdubCountIn overdubCountOut overdubAutoCountOut audioThresholdRecording playToggleOnTap ")
_SPEC = {
    "Project": "scenes!:refs>Scene groups!:refs>Group audioBuses!:refs>AudioBus effects!:refs>Effect "
               "audioSources!:refs>HardwareAudioSource|PluginAudioSource|AudioBusAudioSource|GroupAudioSource+ "
               "midiSources!:refs>CoreMIDISource|KeyboardMIDISource|PluginMIDISource|GroupMIDISource+ "
               "mixerChannelsOrder:refs>CoreMIDISource|KeyboardMIDISource|PluginMIDISource|GroupMIDISource|PluginAudioSource|HardwareAudioSource|"
               "Group|AudioBus|MasterOutputChannel|AudioBusAudioSource|GroupAudioSource+ "
               "masterOutputChannel!:ref>MasterOutputChannel sequence!:ref>Sequence currentScene:ref>Scene clock:ref>Clock "
               "activeControlProfileNames:strset keyValueStore version storedUserDefaults lastConnectedAudioInterface auxiliaryOutputBuses "
               "mixerCollapsedGroups mixerCollapsedSections mixerVisibleCollapsedItems mixerScrollOffset",
    "Scene": "tracks!:refs>Track widgets!:refs>@widget+ rows!:num columns!:num title:str playGroups orientation previouslyPlayingTracks",
    "Group": "tracks!:set>Track color!:color name:str speed volume rate pitch inputGain previouslyPlayingTracks sends!:refs>AudioBusSend " + _STRIP + _CLIP +
             "synchronizeLoops timeStretchLoops timeFitOneShots timeFitType recordTracksIfEmpty holdToPlayOneShots fadeInDuration fadeOutDuration "
             "fadeInUnit fadeOutUnit oneShotAudioThresholdRecording recordEndAction retrospectiveLength",
    "Track": "frame!:rect layers!:refs>Layer title:str type:num loop:bool duration:num sends:refs>AudioBusSend speed volume playing tempoIsStandIn "
             "renderedPitch renderedSpeed gain tempo rate pitch adaptedToClockTempo reverse playOnce wasImported retrospectiveRecording balance "
             "preSetDuration phaseLocked clearTitleOnClear recordIfEmpty " + _CLIP,
    "Sequence": "sequenceTracks!:refs>TrackPlaybackSequenceTrack enabled sort hasEnabledLoop",
    "TrackPlaybackSequenceTrack": "track!:ref>Track segments:refs>TrackPlaybackSequenceTrackSegment+",
    "TrackPlaybackSequenceTrackSegment": "start duration",
    "Layer": "segments!:refs>AudioSegment|MIDISegment+ track:ref>Track volume enabled balance layerGroupIdentifier",
    "AudioSegment": _SEGMENT, "MIDISegment": _SEGMENT,
    "Clock": "masterLength beatsPerBar loopRegionEnabled tempo isDerivedFromInitialLoop",
    "Object": None,                      # the key / value store: its keys belong to the project's own actions
    "ButtonWidget": _WIDGET + "state:num",
    "SliderWidget": _WIDGET + "type!:num value:num",
    "RotaryEncoderWidget": _WIDGET,
    "XYPadWidget": _WIDGET + "xValue:num yValue:num state:num showHold",
    "ClipSlicerWidget": _WIDGET + "count!:num radioStyle",
    "ButtonGridWidget": _WIDGET + "count!:num titles:dict radioStyle",
    "SteppedDialWidget": _WIDGET + "count!:num titles:dict selectedIndex:num applyOnRelease:bool performActionsOnChange:bool titleSize:num",
    "TextWidget": _WIDGET + "weight size:num autoSizeToContent anchorPosition anchor:ref>@widget+",
    "TutorialWidget": _WIDGET + "text:str",
    "MasterOutputChannel": _STRIP + "tracksGain",
    "AudioBus": _STRIP + "title:str sends!:refs>AudioBusSend",
    "AudioBusSend": "bus!:ref>AudioBus position!:num amount:num",
    "Effect": "enabled:bool hidden:bool dictionaryRepresentation:data resourcePath:str presentationType windowVisible windowFrame "
              "moduleButtonAccessoryShown panelSize enableIdleMode",
    "HardwareAudioSource": _SOURCE + "title:str inputConfigurations:dict",
    "PluginAudioSource": _SOURCE + _PLUGIN,
    "AudioBusAudioSource": _SOURCE + "bus!:ref>AudioBus",
    "GroupAudioSource": _SOURCE + "group!:ref>Group",
    "CoreMIDISource": _MIDI + "title:str name:str identifier:str type:num",
    "KeyboardMIDISource": _MIDI + "keyboardLock keyboardSize keyboardOffset windowFrame windowVisible presentationType",
    "PluginMIDISource": _MIDI + _PLUGIN,
    "GroupMIDISource": _MIDI + "group!:ref>Group",
    "GroupMIDIDestination": _DEST + "group:ref>Group",
    "AudioUnitMIDIDestination": _DEST + "targetIdentifier!:str",
    "PluginMIDIDestination": _DEST + "targetIdentifier!:str",
    "CoreMIDIDestination": _DEST + "title identifier type",
}
WIDGETS = {t for t in _SPEC if t.endswith("Widget")}


def _parse(spec):
    out = {}
    for tok in spec.split():
        name, _, kind = tok.partition(":")
        need = name.endswith("!")
        types, more = None, False
        if ">" in kind:
            kind, _, tt = kind.partition(">")
            more = tt.endswith("+")
            types = set()
            for t in tt.rstrip("+").split("|"):
                types |= WIDGETS if t == "@widget" else {t}
        out[name.rstrip("!")] = (need, kind, types, more)
    return out


FIELDS = {t: (None if s is None else _parse(s)) for t, s in _SPEC.items()}
VALUES = {("SliderWidget", "type"): {0, 1}, ("Track", "type"): {0, 1}}        # other numbers are listed as unknown

# parameters seen in real projects, with the kind of their value (n = number, b = on / off, s = text, d = dictionary, l = list)
_PARAMS = {
    "Adjust Effect Parameter": "Action=n Constant=n Ramp_Duration=n Ramp_Unit=n Invert=b",
    "Adjust Audio Unit Audio Source Parameter": "Action=n Constant=n Ramp_Duration=n Ramp_Unit=n Invert=b",
    "Track Play/Stop": "Type=n Record_Configuration=d Play_Once=b Retrigger_On_Play=b Start_Clock=b Record_If_Empty=b One_Shot_Quantization=n "
                       "Play_Quantization=n Stop_Quantization=n Continue_Playback_From_Subsample=b Duration=n Offset=n Subsample=b Time_Unit=n "
                       "Time_Unit_Subdivisions=n Preempt_Other_Actions_For_Record=b",
    "Scene Activate": "Quantization=n",
    "Toggle Metronome": "Flash=b Sound=b",
    "Audio Source Parameter": "Action=n Constant=n Parameter=s Ramp_Duration=n Ramp_Unit=n",
    "Audio Bus Parameter": "Action=n Constant=n Parameter=s Ramp_Duration=n Ramp_Unit=n",
    "Group Parameter": "Action=n Constant=n Parameter=s Ramp_Duration=n Ramp_Unit=n",
    "Track Parameter": "Action=n Constant=n Constant_Alternate=n Parameter=s Ramp_Duration=n Ramp_Unit=n",
    "Audio Bus Mute": "Invert=b Ramp_Duration=n Ramp_Unit=n Type=n",
    "Audio Source Mute": "Type=n Mute_At_Input=b Ramp_Duration=n Ramp_Unit=n Invert=b",
    "Audio Source Solo": "All_Channels=b Type=n",
    "Group Mute": "Type=n", "Group Mixer Solo": "All_Channels=b", "Enable/Disable Effect": "Type=n",
    "Group Solo": "One_Shot_Quantization=n Play_Quantization=n Stop_Quantization=n Record_If_Empty=b Solo=b",
    "Track Solo": "Record_If_Empty=b Solo=b", "Mute": "Ramp_Duration=n Ramp_Unit=n",
    "Track Record/Stop": "Immediate_If_Count_In_Progress=b Non_Empty_Track_Action=n Type=n Retrospective=b",
    "Set Master Length": "Mode=n Value=n", "Clear Track": "Preserve_Clock=b",
    "Assign Clip Settings": "Record_Auto_Count_Out=b Midi_Recording_Quantization=d Beat_Quantization=d Retrospective_Recording=b Audio_Threshold_Recording=b",
    "Send MIDI": "Message=s Message_Is_Custom=b Scale=n",
    "Select Effect Preset": "List=l Type=n", "Select Audio Unit Audio Source Preset": "List=l Type=n",
    "Track Merge": "Mode=n Options=n Source_Track=s",
    "Switch Control Profile": "Action=n Context=n List=l",
    "Trigger Widget": "Action=n Constant=n Ramp_Duration=n Ramp_Unit=n Widget_Action=s Wrap_Around=b Pick_Up=b",
}
PARAMS = {a: {x.split("=")[0].replace("_", " "): x.split("=")[1] for x in s.split()} for a, s in _PARAMS.items()}
ACTION_KEYS = {"Identifier": str, "Subject": str, "Parameters": dict, "Timing": str}
ACTION_MORE = {"Time Quantum Flags", "Value Range", "Range", "Delay", "Delay Unit"}
TIMINGS = {"Sequential", "Simultaneous", "Next Trigger"}
RE_SCREEN_TRIGGER = re.compile(r"(?:\d+|AllTracks|Select Scene)(?::.*)?", re.S)
RE_CTRL_TRIGGER = re.compile(r"(?:[a-z]:)?(?:[0-9a-f]{2}){2,3}(?:#[0-9a-f]+)?", re.I)

_catalog = None


def catalog():
    """(names of all known actions, the catalog's text: a parameter named anywhere in it is known)."""
    global _catalog
    if _catalog is None:
        text = (Path(__file__).parent / "actions_catalog.json").read_text(encoding="utf-8")
        names = {a.get(k) for a in json.loads(text)["actions"] for k in ("identifier_in_file", "identifier_guess", "name")}
        _catalog = (names - {None} | set(PARAMS), text)
    return _catalog


catalog()   # read when the program starts, never a newer file than the running code


# ------------------------------------------------------------------ values
def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _switch(v):
    return isinstance(v, bool) or (isinstance(v, int) and v in (0, 1))


def _typed(v, name, inner):
    return isinstance(v, dict) and v.get("_type") == name and inner(v.get("_value"))


def _numbers(n):
    return lambda x: isinstance(x, list) and len(x) == n and all(_num(y) for y in x)


def _texts(v):
    return isinstance(v, list) and all(isinstance(x, str) for x in v)


def is_ref(v):
    return isinstance(v, dict) and isinstance(v.get("_type"), str) and isinstance(v.get("_value"), int) and not isinstance(v["_value"], bool)


_KIND = {
    "num": _num, "bool": _switch, "str": lambda v: isinstance(v, str), "dict": lambda v: isinstance(v, dict) and "_type" not in v,
    "data": lambda v: _typed(v, "Data", lambda x: isinstance(x, str)),
    "rect": lambda v: _typed(v, "Rect", _numbers(4)), "color": lambda v: _typed(v, "Color", _numbers(4)),
    "strset": lambda v: _typed(v, "Set", _texts),
    "ref": is_ref, "refs": lambda v: isinstance(v, list) and all(is_ref(x) for x in v),
    "set": lambda v: _typed(v, "Set", lambda x: isinstance(x, list) and all(is_ref(y) for y in x)),
}
_ONE_REF = rb'\{"_type":"\w+","_value":\d+\}'
_LIST = rb"(?:" + _ONE_REF + rb"(?:," + _ONE_REF + rb")*)?\]"
RE_RAW_FRAME = re.compile(rb'"frame":\{"_type":"Rect","_value":\[[^\]]*\]\}')
RE_RAW_COLOR = re.compile(rb'"color":\{"_type":"Color","_value":\[[^\]]*\]\}')


def _written_as_expected(raw, name, kind):
    """The writer changes positions, colors and lists directly in the stored text: they must be there in the known spelling, a list only
    once. (A second frame or color inside an unknown field is fine: see hold_unknown.)"""
    if kind == "rect" and name == "frame":
        return RE_RAW_FRAME.search(raw) is not None
    if kind == "color" and name == "color":
        return RE_RAW_COLOR.search(raw) is not None
    if kind in ("refs", "set"):
        head = b'"%s":[' % name.encode() if kind == "refs" else b'"%s":{"_type":"Set","_value":[' % name.encode()
        return raw.count(b'"%s":' % name.encode()) == 1 and re.search(re.escape(head) + _LIST, raw) is not None
    return True


def _ref_list(v):
    if is_ref(v):
        return [v]
    v = v.get("_value") if isinstance(v, dict) else v
    return [x for x in v if is_ref(x)] if isinstance(v, list) else []


def _kindword(kind):
    return {"num": "a number", "bool": "on / off", "str": "a text", "dict": "a dictionary", "data": "data", "rect": "a position", "color": "a color",
            "strset": "a set of names", "ref": "a reference", "refs": "a list of references", "set": "a set of references"}[kind]


# ------------------------------------------------------------------ the report
class _Report:
    """Equal findings are counted, not repeated."""

    def __init__(self):
        self.f, self.u = {}, {}

    def fail(self, text, n=1):
        self.f[text] = self.f.get(text, 0) + n

    def unknown(self, text, n=1):
        self.u[text] = self.u.get(text, 0) + n

    def result(self):
        say = lambda d: [t if n == 1 else f"{t} ({n}×)" for t, n in d.items()]
        return {"ok": not self.f, "failures": say(self.f), "unknown": say(self.u)}


def _open_db(data):
    fd, tmp = tempfile.mkstemp(suffix=".sqlite")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    return sqlite3.connect("file:" + tmp + "?mode=ro", uri=True), tmp


def _rows(data, R):
    """[(id, type, contents bytes or None)], {meta name: value} from whatever the database still offers."""
    rows, meta = [], {}
    con, tmp = None, None
    try:
        con, tmp = _open_db(data)
        tables = {n: s for n, s in con.execute("select name, sql from sqlite_master where type='table' and name not like 'sqlite_%'")}
        for t in sorted(set(tables) - {"objects", "meta"}):
            R.unknown(f"database table “{t}”")
        for t, want in (("objects", ("id", "type", "contents")), ("meta", ("name", "value"))):
            if t not in tables:
                R.fail(f"database: the table “{t}” is missing")
                continue
            cols = {c[1]: c for c in con.execute(f"pragma table_info({t})")}
            for c in want:
                if c not in cols:
                    R.fail(f"database: the column “{c}” of “{t}” is missing")
            for c, info in cols.items():
                if c not in want:
                    R.unknown(f"database column “{c}” of “{t}”")
                    if info[3] and info[4] is None:
                        R.fail(f"database: “{t}” needs a value in the unknown column “{c}”")
            if t == "objects" and "contents" in cols:
                q = "select %s, %s, contents from objects" % ("id" if "id" in cols else "rowid", "type" if "type" in cols else "''")
                for i, typ, c in con.execute(q):
                    rows.append((i, typ, c if isinstance(c, bytes) else None if c is None else str(c).encode("utf-8")))
            if t == "meta" and {"name", "value"} <= set(cols):
                meta = dict(con.execute("select name, value from meta"))
        if con.execute("pragma integrity_check").fetchone()[0] != "ok":
            R.fail("database: it is damaged")
    except (sqlite3.Error, UnicodeDecodeError) as ex:
        R.fail(f"database: it cannot be read ({ex})")
    finally:
        if con is not None:
            con.close()
        if tmp:
            os.remove(tmp)
    return rows, meta


def _parse_row(raw):
    try:
        d = json.loads(raw) if raw is not None else None
    except ValueError:
        d = None
    return d if isinstance(d, dict) else None


def _check_objects(rows, meta, R):
    objs = {}
    for i, typ, raw in rows:
        if not isinstance(i, int) or not isinstance(typ, str):
            R.fail("database: an object has no usable number or type")
            continue
        d = _parse_row(raw)
        if typ in FIELDS and d is None:
            R.fail(f"{typ}: its contents cannot be read")
        objs[i] = (typ, d or {}, raw or b"")
    seq = meta.get("sequence")
    if not isinstance(seq, int) or (objs and seq < max(objs)):
        R.fail("database: the counter “sequence” is missing or too low")
    count = {}
    for t, _, _ in objs.values():
        count[t] = count.get(t, 0) + 1
    for t in ("Project", "Sequence"):
        if count.get(t, 0) != 1:
            R.fail(f"{t}: expected once, found {count.get(t, 0)}×")
    if not count.get("Scene"):
        R.fail("Scene: the project has no page")
    for t in sorted(count):
        if t not in FIELDS:
            R.unknown(f"object type “{t}”", count[t])
    for t, d, raw in objs.values():
        spec = FIELDS.get(t)
        if spec is None:
            continue
        for k in d:
            if k not in spec:
                R.unknown(f"{t}: field “{k}”")
        if t == "Effect" and "dictionaryRepresentation" not in d and "resourcePath" not in d:
            R.fail("Effect: it has no plugin state")
        for k, (need, kind, types, more) in spec.items():
            v = d.get(k)
            if v is None and (k not in d or kind not in ("refs", "set")):
                if need:
                    R.fail(f"{t}: “{k}” is missing")
                continue
            if not kind:
                continue
            if not _KIND[kind](v):
                R.fail(f"{t}: “{k}” is not {_kindword(kind)}")
                continue
            if not _written_as_expected(raw, k, kind):
                R.fail(f"{t}: “{k}” is written in another form")
            if v not in VALUES.get((t, k), (v,)):
                R.unknown(f"{t}: value {v} of “{k}”")
            for x in _ref_list(v) if types else ():
                hit = objs.get(x["_value"])
                if hit is None:
                    R.fail(f"{t}: “{k}” points at something that does not exist")
                elif hit[0] not in types and not (more and hit[0] not in FIELDS):
                    R.fail(f"{t}: “{k}” points at a {hit[0]}")
    return objs


def _check_params(name, params, R):
    names, text = catalog()
    have = PARAMS.get(name)
    is_kind = {"n": _num, "b": _switch, "s": lambda v: isinstance(v, str), "d": lambda v: isinstance(v, dict), "l": lambda v: isinstance(v, list)}
    for k, v in params.items():
        if have and k in have:
            if not is_kind[have[k]](v):
                R.fail(f"action “{name}”: “{k}” has another kind of value")
        elif not re.search(r"\b" + re.escape(k) + r"\b", text):
            R.unknown(f"action “{name}”: option “{k}”")


def _check_profile(what, data, trigger, R):
    try:
        pl = plistlib.loads(data)
    except Exception:  # noqa: BLE001 - any parser error
        return R.fail(f"{what}: it cannot be read")
    if not isinstance(pl, dict) or not isinstance(pl.get("Bindings"), list):
        return R.fail(f"{what}: the list of bindings is missing")
    if not isinstance(pl.get("Device"), str) or not isinstance(pl.get("Device Name", ""), str):
        R.fail(f"{what}: the device is missing")
    for k in pl:
        if k not in ("Bindings", "Device", "Device Name", "Type"):
            R.unknown(f"{what}: field “{k}”")
    odd = 0
    for b in pl["Bindings"]:
        if not isinstance(b, dict) or not isinstance(b.get("Trigger"), str) or not isinstance(b.get("Actions"), list):
            R.fail(f"{what}: a binding has another form")
            continue
        for k in b:
            if k not in ("Trigger", "Actions"):
                R.unknown(f"{what}: field “{k}” of a binding")
        if not trigger.fullmatch(b["Trigger"]):
            odd += 1
        for a in b["Actions"]:
            if not isinstance(a, dict) or not isinstance(a.get("Identifier"), str) or any(k in a and not isinstance(a[k], t) for k, t in ACTION_KEYS.items()):
                R.fail(f"{what}: an action has another form")
                continue
            name = a["Identifier"]
            for k in a:
                if k not in ACTION_KEYS and k not in ACTION_MORE:
                    R.unknown(f"action “{name}”: field “{k}”")
            if a.get("Timing", "Sequential") not in TIMINGS:
                R.unknown(f"action timing “{a['Timing']}”")
            if name not in catalog()[0]:
                R.unknown(f"action “{name}”")
            else:
                _check_params(name, a.get("Parameters") or {}, R)
    n = len(pl["Bindings"])
    if odd and odd * 2 >= n:         # a few new ones are news; most of them = the triggers are written in another way
        R.fail(f"{what}: the triggers are written in another form")
    elif odd:
        R.unknown(f"{what}: unknown trigger", odd)
    if n:
        try:
            parts = lp_plist.split_bindings(data.decode("utf-8"))
        except UnicodeDecodeError:
            parts = None
        if parts is None or len(parts[1]) != n:
            R.fail(f"{what}: the bindings are written in another form")


def _check_files(names, get, info, R):
    for n in NEEDED_FILES:
        if n not in names:
            R.fail(f"file “{n}” is missing")
    for n in names:
        if n not in KNOWN_FILES and not n.endswith("/") and (not n.startswith(KNOWN_FOLDERS) or (n.startswith("Control Profiles/") and not RE_HW.fullmatch(n))):
            R.unknown(f"file “{n}”")
    for k, v in info.items():
        if k not in ("Build", "Date", "Version"):
            R.unknown(f"Info.plist: field “{k}”")
    if info.get("Version", 0) != 0:
        R.unknown(f"Info.plist: Version {info['Version']}")
    for n in ("Resources.plist", "Save Points.plist"):
        if n in names:
            try:
                ok = isinstance(plistlib.loads(get(n)), list)
            except Exception:  # noqa: BLE001
                ok = False
            if not ok:
                R.fail(f"file “{n}” has another form")


_CACHE = {}


def run(path, key=None):
    """The check of a normal .lpproj zip (`key` = its content hash: the same content is checked once)."""
    if key in _CACHE:
        return _CACHE[key]
    R = _Report()
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        info = plistlib.loads(z.read("Info.plist"))
        _check_files(names, z.read, info if isinstance(info, dict) else {}, R)
        if "Project.sqlite" in names:
            rows, meta = _rows(z.read("Project.sqlite"), R)
            _check_objects(rows, meta, R)
        for n in names:
            m = RE_HW.fullmatch(n)
            if n == INTERNAL:
                _check_profile("on-screen actions", z.read(n), RE_SCREEN_TRIGGER, R)
            elif m:
                _check_profile(f"controller profile “{m.group(1)}”", z.read(n), RE_CTRL_TRIGGER, R)
    out = R.result()
    if key is not None:
        if len(_CACHE) > 50:
            _CACHE.clear()
        _CACHE[key] = out
    return out


# ------------------------------------------------------------------ for the writer
_HOLD = '"te held value %d"'


def hold_unknown(raw, typ):
    """(row bytes with every unknown group of values replaced by a short stand-in, [the real texts]). An unknown field can hold its own
    "title" or "color" (an icon, say); the writer looks for those words in the text and must only find the widget's own."""
    spec = FIELDS.get(typ)
    if spec is None or not unknown_fields(typ, _parse_row(raw) or {}):
        return raw, []
    s, out, held, at, i = raw.decode("utf-8"), [], [], 0, 0
    dec, space = json.JSONDecoder(), re.compile(r"\s*")
    i = space.match(s, s.index("{") + 1).end()
    while s[i] != "}":
        name, i = dec.raw_decode(s, i)
        i = space.match(s, s.index(":", i) + 1).end()
        value, j = dec.raw_decode(s, i)
        if name not in spec and isinstance(value, (dict, list)):
            out += [s[at:i], _HOLD % len(held)]
            held.append(s[i:j])
            at = j
        i = space.match(s, j).end()
        if s[i] == ",":
            i = space.match(s, i + 1).end()
    return ("".join(out) + s[at:]).encode("utf-8"), held


def give_back(raw, held):
    for n, text in enumerate(held):
        raw = raw.replace((_HOLD % n).encode(), text.encode("utf-8"), 1)
    return raw


# ------------------------------------------------------------------ after a write
def unknown_fields(typ, d):
    spec = FIELDS.get(typ, {})
    return {} if spec is None else {k: v for k, v in d.items() if k not in spec}


def _pointed_at(v, out):
    if is_ref(v):
        out.add(v["_value"])
    elif isinstance(v, dict):
        for x in v.values():
            _pointed_at(x, out)
    elif isinstance(v, list):
        for x in v:
            _pointed_at(x, out)
    return out


def kept(p, objs):
    """Problems (empty = fine): project `p` before the write, `objs` = the objects after it. Only for files of another build."""
    if getattr(p, "check", None) is None:
        return []
    problems, gone = set(), set(p.objs) - set(objs)
    for i, (t, d) in p.objs.items():
        if i in gone:
            continue
        mine = unknown_fields(t, d)
        now = objs[i][1]
        for k, v in mine.items():
            if k not in now or json.dumps(now[k]) != json.dumps(v):
                problems.add(f"{t}: “{k}” would be lost (this Loopy version stores it, the editor does not know it)")
            elif _pointed_at(v, set()) & gone:
                problems.add(f"{t}: “{k}” still uses something that would be deleted")
    return sorted(problems)


# ------------------------------------------------------------------ looking at a project that failed
def _clean(typ, d, types):
    """One row reduced to what the readers can take: a field of another form is left out, a list keeps its good references."""
    spec = FIELDS.get(typ)
    if spec is None:
        return d
    out = {}
    for k, v in d.items():
        need, kind, want, more = spec.get(k, (False, "", None, False))
        if not kind:
            out[k] = v
        elif want:
            good = [x for x in _ref_list(v) if types.get(x["_value"]) in want or (more and x["_value"] in types and types[x["_value"]] not in FIELDS)]
            if kind != "ref":
                out[k] = good if kind == "refs" else {"_type": "Set", "_value": good}
            elif good:
                out[k] = good[0]
        elif _KIND[kind](v):
            out[k] = v
    for k, (need, kind, want, more) in spec.items():
        if need and k not in out and kind in ("refs", "set"):
            out[k] = [] if kind == "refs" else {"_type": "Set", "_value": []}
    return out


def _clean_profile(data):
    try:
        pl = plistlib.loads(data)
    except Exception:  # noqa: BLE001
        pl = {}
    pl = pl if isinstance(pl, dict) else {}
    good = []
    for b in pl.get("Bindings") if isinstance(pl.get("Bindings"), list) else []:
        if not isinstance(b, dict) or not isinstance(b.get("Trigger"), str) or not isinstance(b.get("Actions"), list):
            continue
        acts = [a for a in b["Actions"] if isinstance(a, dict) and isinstance(a.get("Identifier"), str)
                and not any(k in a and not isinstance(a[k], t) for k, t in ACTION_KEYS.items())]
        good.append({"Trigger": b["Trigger"], "Actions": acts})
    text = lambda k, other: pl[k] if isinstance(pl.get(k), str) else other
    return plistlib.dumps({"Bindings": good, "Device": text("Device", "Internal"), "Device Name": text("Device Name", "Internal"), "Type": text("Type", "Internal")})


def view_copy(path, out):
    """Write a normal .lpproj zip with everything of `path` that can be read, in the known form. It only feeds the page:
    a project that failed the check is never saved, so this copy never becomes a project."""
    out = Path(out)
    if out.is_file():
        return out
    tmp = out.with_name(out.name + f".{os.getpid()}.tmp")
    db = tmp.with_name(tmp.name + ".sqlite")
    try:
        with zipfile.ZipFile(path) as z, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as o:
            names = set(z.namelist())
            rows, _ = _rows(z.read("Project.sqlite"), _Report()) if "Project.sqlite" in names else ([], {})
            objs = {i: (t, _parse_row(raw) or {}) for i, t, raw in rows if isinstance(i, int) and isinstance(t, str)}
            types = {i: t for i, (t, _) in objs.items()}
            objs = {i: (t, _clean(t, d, types)) for i, (t, d) in objs.items()}
            top = max(objs, default=0)
            if "Scene" not in types.values():
                top += 1
                objs[top] = ("Scene", {"tracks": [], "widgets": [], "title": "", "rows": 7, "columns": 13, "playGroups": [], "orientation": 0})
            for t in ("Sequence", "MasterOutputChannel", "Project"):
                if t not in types.values():
                    top += 1
                    objs[top] = (t, _clean(t, {}, types))
            scenes = [i for i, (t, _) in sorted(objs.items()) if t == "Scene"]
            proj = next(d for t, d in objs.values() if t == "Project")
            if not proj.get("scenes"):
                proj["scenes"] = [{"_type": "Scene", "_value": i} for i in scenes]
            con = sqlite3.connect(db)
            con.execute("CREATE TABLE objects (id INTEGER PRIMARY KEY, type TEXT, contents BLOB)")
            con.execute("CREATE TABLE meta (name TEXT UNIQUE, value BLOB)")
            con.executemany("insert into objects values (?,?,?)",
                            [(i, t, json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "replace")) for i, (t, d) in objs.items()])
            con.execute("insert into meta values ('sequence', ?)", (top,))
            con.commit()
            con.close()
            o.writestr("Info.plist", z.read("Info.plist"))
            o.writestr("Project.sqlite", db.read_bytes())
            o.writestr(INTERNAL, _clean_profile(z.read(INTERNAL) if INTERNAL in names else b""))
            for n in sorted(names - {"Info.plist", "Project.sqlite", INTERNAL}):
                if not n.endswith("/"):
                    o.writestr(n, _clean_profile(z.read(n)) if RE_HW.fullmatch(n) else z.read(n))
        os.replace(tmp, out)
    finally:
        for f in (tmp, db):
            try:
                f.unlink()
            except OSError:
                pass
    return out
