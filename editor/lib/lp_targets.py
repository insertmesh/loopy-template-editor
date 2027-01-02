"""The one rule for object numbers in the texts of an action (Subject and parameter values). The page has the same rule: teTargets()
in page/editor_v06_1.template.html.

A text names objects only when the WHOLE text is a target, or a comma list of targets, as Loopy writes them:
    #12    #12:Dry/Wet Mix    Group #12    Group #12:AUDIO    #12,#13,#14    Next Empty Track In Group Group #12
Everything else that holds a "#" is something else and names no object:
    Press#2 (cell 2 of a grid or dial) · Play Group #1 · Plugin:#<plugin id>,0,0 · Endpoint:... · 90247f#0001 (a controller message)
A comma inside a parameter name belongs to that name ("#12:Attack, fast,#13" = #12 and #13).
"""
import re

_SPLIT = re.compile(r",(?=\s*(?:Group )?#|\s*$)")
_ONE = re.compile(r"\s*((?:Next Empty Track In Group )?(?:Group )?#)(\w+)((?::.*)?)\s*", re.S)
RE_PLUGIN = re.compile(r"Plugin:#([^,]+)(?:,.*)?", re.S)


def parse(text):
    """The targets of a text: [(piece as written, "#" or "Group #", id, "" or ":parameter")]; [] when it is no target.
    An empty piece (Loopy ends some lists with a comma) is (piece, "", "", "")."""
    if not isinstance(text, str) or "#" not in text:
        return []
    out = []
    for piece in _SPLIT.split(text):
        m = _ONE.fullmatch(piece)
        if m:
            out.append((piece, m.group(1), m.group(2), m.group(3)))
        elif not piece.strip():
            out.append((piece, "", "", ""))
        else:
            return []
    return out


def ids(text):
    """The object numbers a text names, in its order."""
    return [int(i) for _, _, i, _ in parse(text) if i.isdigit()]


def uids(text):
    """Like ids(), as texts, with the page's own ids of things that have no number yet (new3, np4)."""
    return [i for _, _, i, _ in parse(text) if i]


def without(text, gone):
    """The text without the targets whose number is in `gone` ("" when nothing is left)."""
    left = [piece for piece, _, i, _ in parse(text) if not (i.isdigit() and int(i) in gone)]
    return ",".join(left) if any(x.strip() for x in left) else ""


def renamed(text, mapping):
    """The text with every id that is in `mapping` (keys are texts) replaced."""
    parts = parse(text)
    if not any(i in mapping for _, _, i, _ in parts):
        return text
    return ",".join(f"{pre}{mapping[i]}{par}" if i in mapping else piece for piece, pre, i, par in parts)


def plugin(text):
    """The plugin id of "Plugin:#<id>,<cable>,<channel>" (MIDI into a plugin), else ""."""
    m = RE_PLUGIN.fullmatch(text) if isinstance(text, str) else None
    return m.group(1) if m else ""
