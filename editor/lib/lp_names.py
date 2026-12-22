r"""v0.19 TE-94: names, never object numbers (Python side; the page side is lib\obj_names.js).
Loopy's object numbers (#10815 ...) stay internal. Every text the editor shows a person goes through here when it comes from the server:

    Namer(objs).name(oid)     one thing as Loopy shows it: button "M" on page "04-synths", colour "Pads", bus "A", input "Mic",
                              effect "ParametricEq C" on colour "Pads", page "04-synths" ... Two things with the same name get
                              their place in words (2nd button "M" on page "04-synths"), never the number.
    Namer(objs).scrub(text)   every "#123" left in a message becomes that name ("#123 ButtonWidget "M": frame ..." -> button "M" on page "x": frame ...").
                              A number that is in no object: "a new object" (made in this save) or "a deleted object".
objs = {id: (type, contents dict)} as lp_core.read_project gives it (int or str ids). Pure functions, never write anything.
"""
import base64
import plistlib
import re

KIND = {"ButtonWidget": "button", "SliderWidget": "slider", "SteppedDialWidget": "stepped dial", "ButtonGridWidget": "button grid",
        "XYPadWidget": "XY pad", "ClipSlicerWidget": "clip slicer", "TextWidget": "text", "RotaryEncoderWidget": "rotary encoder",
        "TutorialWidget": "info widget", "Track": "clip", "TrackPlaybackSequenceTrack": "clip row", "Scene": "page", "Group": "colour",
        "AudioBus": "bus", "Effect": "effect", "HardwareAudioSource": "input", "PluginAudioSource": "AUv3 instrument",
        "MasterOutputChannel": "main output", "AudioBusSend": "send", "KeyboardMIDISource": "on-screen keyboard",
        "CoreMIDISource": "MIDI device", "PluginMIDISource": "AUv3 MIDI plugin", "GroupMIDISource": "MIDI colour",
        "GroupMIDIDestination": "MIDI to colour", "CoreMIDIDestination": "MIDI out", "GroupAudioSource": "colour to colour (resample)",
        "AudioBusAudioSource": "bus source", "Project": "project", "Clock": "clock", "Sequence": "sequence"}
_WIDGETS = {"ButtonWidget", "SliderWidget", "SteppedDialWidget", "ButtonGridWidget", "XYPadWidget", "ClipSlicerWidget", "TextWidget",
            "RotaryEncoderWidget", "TutorialWidget", "Track"}
_EFFECT_KEYS = ("preFaderEffects", "postFaderEffects", "effects")


def _ords(n):
    return "%d%s" % (n, "th" if 11 <= n % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"))


def _refids(v):
    out = []
    if isinstance(v, dict):
        if "_value" in v and isinstance(v["_value"], int) and not isinstance(v["_value"], bool):
            out.append(str(v["_value"]))
        else:
            for x in v.values():
                out += _refids(x)
    elif isinstance(v, list):
        for x in v:
            out += _refids(x)
    return out


def kind_word(typ):
    if typ in KIND:
        return KIND[typ]
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", str(typ or "object")).lower()


def effect_title(d):
    try:
        p = plistlib.loads(base64.b64decode(d["dictionaryRepresentation"]["_value"]))
        c = (p.get("Components") or [{}])[0]
        return c.get("Title") or c.get("Name") or d.get("moduleName") or "effect"
    except Exception:  # noqa: BLE001
        return d.get("moduleName") or d.get("name") or d.get("title") or "effect"


class Namer:
    def __init__(self, objs, new_from=None):
        self.objs = {str(k): v for k, v in (objs or {}).items()}
        ids = [int(k) for k in self.objs if str(k).isdigit()]
        self.new_from = new_from if new_from is not None else (max(ids) + 1 if ids else 1)   # an id above every id in the file is "new"
        self._page = None
        self._owner = None
        self._cache = {}

    # ---- lookups built once
    def _build(self):
        if self._page is not None:
            return
        self._page, self._owner = {}, {}
        for oid, (t, d) in self.objs.items():
            if t == "Scene" and isinstance(d, dict):
                for w in _refids(d.get("widgets")) + _refids(d.get("tracks")):
                    self._page.setdefault(w, oid)
            if isinstance(d, dict):
                for key in _EFFECT_KEYS:
                    for e in _refids(d.get(key)):
                        self._owner.setdefault(e, oid)

    def _label(self, oid):
        t, d = self.objs[oid]
        d = d if isinstance(d, dict) else {}
        if t == "Effect":
            return str(effect_title(d))
        v = d.get("title") or d.get("name") or d.get("moduleName") or ""
        return str(v).strip() if isinstance(v, str) else ""

    def _page_title(self, sid):
        t, d = self.objs.get(sid, ("", {}))
        return (d.get("title") if isinstance(d, dict) else "") or ""

    # ---- one name
    def name(self, oid, fallback=None):
        key = str(oid).lstrip("#")
        if key in self._cache:
            return self._cache[key]
        r = self._name(key, fallback)
        self._cache[key] = r
        return r

    def _name(self, key, fallback):
        if key not in self.objs:
            if fallback is not None:
                return fallback
            return "a new object" if key.isdigit() and int(key) >= self.new_from else "a deleted object"
        self._build()
        t, d = self.objs[key]
        lab = self._label(key)
        kind = kind_word(t)
        if t == "MasterOutputChannel":
            return "main output"
        if t in _WIDGETS:
            base = f'{kind} "{lab}"' if lab else f"{kind} without name"
            sid = self._page.get(key)
            if sid is not None:
                base += f' on page "{self._page_title(sid)}"'
                same = [w for w in _refids(self.objs[sid][1].get("widgets")) + _refids(self.objs[sid][1].get("tracks"))
                        if w in self.objs and self.objs[w][0] == t and self._label(w) == lab]
                if len(same) > 1 and key in same:
                    base = _ords(same.index(key) + 1) + " " + base
            return base
        if t == "Scene":
            return f'page "{lab}"' if lab else "page without name"
        if t == "Effect":
            base = f'effect "{lab}"'
            ow = self._owner.get(key)
            if ow is not None and ow in self.objs:
                ot = self.objs[ow][0]
                base += " on " + ("main output" if ot == "MasterOutputChannel" else f'{kind_word(ot)} "{self._label(ow)}"')
            return base
        if lab:
            return f'{kind} "{lab}"'
        if t == "Group":
            return "colour without name"
        return kind

    # ---- a whole message
    _TOKEN = re.compile(r"(?:Play )?Group #(\d+)(:AUDIO)?|#(\d+)(?:(:[^\s,;)\]\"']+)|(?:\s+([A-Z][A-Za-z]+)(?:\s+(?:\"[^\"]*\"|'[^']*'))?)?)?")

    def scrub(self, text):
        if not isinstance(text, str) or "#" not in text:
            return text
        s = re.sub(r"\s*\((?:new )?#\d+\)", "", text)                      # "button "M" (#123)" -> button "M"

        def one(m):
            gid, aud, nid, par, word = m.group(1), m.group(2), m.group(3), m.group(4), m.group(5)
            oid = gid or nid
            if oid is None:
                return m.group(0)
            if re.search(r"(?:binding|action|control|line|row)s? $", m.string[max(0, m.start() - 16):m.start()]):
                return m.group(0)                                          # "binding #2" / "action #1": a list position, not an object
            if gid is None and len(oid) < 3 and oid not in self.objs:
                return m.group(0)                                          # "#7" style short tokens that are no object stay
            if oid in self.objs:
                nm = self.name(oid)
                if word and word != self.objs[oid][0]:
                    return nm + " " + word                                  # "#123 is a ..." never swallowed
                tail = ""
            else:
                nm = self.name(oid)
                if word and nm in ("a new object", "a deleted object"):
                    t = re.search(r"\"[^\"]*\"|'[^']*'", m.group(0))
                    return kind_word(word) + (" " + t.group(0).replace("'", '"') if t else "")
                tail = ""
            if aud:
                tail += " (audio part)"
            if par and not re.fullmatch(r":\d+", par):
                tail += " (" + par[1:] + ")"
            return nm + tail
        return self._TOKEN.sub(one, s)

    def scrub_all(self, v):
        """strings in a list / dict of display texts"""
        if isinstance(v, str):
            return self.scrub(v)
        if isinstance(v, list):
            return [self.scrub_all(x) for x in v]
        if isinstance(v, dict):
            return {k: self.scrub_all(x) for k, x in v.items()}
        return v


def has_number(text):
    """True when a text still shows an object number (#123 or longer)."""
    return bool(re.search(r"#\d{3,}", str(text or "")))
