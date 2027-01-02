"""TE-125: what Save deletes when mixer objects are deleted (payload["mixer"]["del"]), and what follows from it.

Pure planning, nothing is written here. lp_push05 uses the result:
  dead      every row that goes: the deleted strips and sends, what only they own (sends, effects no surviving strip uses, MIDI
            destinations, a bus's own source row), sends to a deleted bus and destinations that play a deleted plugin
  uids      instance ids of deleted plugins ("Plugin:#<uid>,…" targets and destinations name a plugin this way)
  slots     {surviving strip: [send slots (1-based) that go]}: the later sends move up, so "Send N" has to be renumbered
A kind or case with no proof that Loopy opens the project without it is refused with a short reason (why_blocked).
The page says the same reasons (teDelWhy in mixer_new_page.js): keep both lists alike.
"""
import re

import lp_core
import lp_targets
from lp_core import PushError

STRIPS = ("AudioBus", "HardwareAudioSource", "PluginAudioSource", "PluginMIDISource", "GroupMIDISource", "CoreMIDISource",
          "KeyboardMIDISource")
# every sample project Loopy wrote has at least one of each of these; none is known to open without it
REQUIRED = {"AudioBus": "bus", "HardwareAudioSource": "input", "GroupMIDISource": "MIDI color", "CoreMIDISource": "MIDI device",
            "KeyboardMIDISource": "on-screen keyboard"}
PLUGIN_STRIPS = ("PluginAudioSource", "PluginMIDISource")
COLOUR_PARTS = ("GroupMIDISource", "GroupAudioSource", "GroupMIDIDestination")     # rows that belong to one color ("group")
PROJECT_LISTS = ("audioBuses", "audioSources", "midiSources", "mixerChannelsOrder", "masterOutputChannel")
MARK = "_te_file"   # on an action read from the file: its "Send N" still counts the sends as they are in the file
# a send in an action: "Send N" (N = the slot), or "Send N#<id of the send>" as Loopy writes it (TE-192)
RE_SEND = re.compile(r"^send (\d+)(#\d+)?$", re.I)
RE_STORE_ID = re.compile(r"__(\d+)_")
RE_STORE_SEND = re.compile(r"^(.*__(\d+)_Send_)(\d+)((?:#\d+)?_.*)$")


class Result:
    def __init__(self):
        self.asked, self.dead, self.uids, self.missing = set(), set(), set(), []
        self.slots, self.counts = {}, {}
        self.holders = {}      # id of a send in the file -> the strips that hold it


def _listed(O):
    """The strips Loopy shows: the ids the Project's mixer lists name."""
    out = set()
    for t, d in O.values():
        if t == "Project":
            for k in PROJECT_LISTS:
                v = d.get(k)
                r = lp_core.ref(v)
                out.update([r] if r is not None else lp_core.refs(v))
    return out


def _nm(d):
    return d.get("title") or d.get("name") or d.get("moduleName") or ""


def why_blocked(O, oid, asked, added_types, listed):
    t, d = O[oid]
    if t == "MasterOutputChannel":
        return "the main output cannot be deleted"
    if t not in STRIPS and t not in ("AudioBusSend", "Effect"):
        return "this kind of mixer item cannot be deleted on its own"
    if t in REQUIRED and oid in listed:
        left = [i for i in listed if i in O and O[i][0] == t and i not in asked]
        if not left and t not in added_types:
            return f"it is the last {REQUIRED[t]} in the project"
    if t in PLUGIN_STRIPS and d.get("audioUnitIdentifier"):
        for i in sorted(listed):
            if i != oid and i in O and i not in asked and O[i][0] in PLUGIN_STRIPS \
                    and O[i][1].get("audioUnitIdentifier") == d["audioUnitIdentifier"]:
                other = "MIDI strip" if O[i][0] == "PluginMIDISource" else "instrument"
                return f'it is one plugin with the {other} "{_nm(O[i][1])}": delete both'
    return ""


def _colours(O, payload, mx):
    """The colors this save deletes: {id: the color its clips move to, or None}."""
    dg = payload.get("deletedGroups")
    if dg is None:
        dg = mx.get("deletedGroups")
    out = {}
    for e in dg if isinstance(dg, (list, tuple)) else []:
        try:
            move = isinstance(e, dict) and e.get("mode") == "move"
            out[int(e.get("id") if isinstance(e, dict) else e)] = int(e.get("to")) if move else None
        except (TypeError, ValueError):
            pass
    return {g: to for g, to in out.items() if g in O and O[g][0] == "Group"}


def plan(O, payload, instance_id):
    """-> Result. `instance_id(effect dict)` reads an effect's plugin instance id (None when it has none).
    Raises PushError for an id that cannot be deleted."""
    R = Result()
    mx = payload.get("mixer") or {}
    mx = mx if isinstance(mx, dict) else {}
    dels = mx.get("del")
    colours = _colours(O, payload, mx)
    for i, (_, d) in O.items():
        if isinstance(d.get("sends"), list):
            for s in lp_core.refs(d["sends"]):
                R.holders.setdefault(s, set()).add(i)
    if not dels and not colours:
        return R
    listed = _listed(O)
    for k in dels or {}:
        try:
            oid = int(k)
        except (TypeError, ValueError):
            raise PushError(f"mixer: bad deleted object id {k!r}")
        if oid not in O:
            R.missing.append(oid)
        else:
            R.asked.add(oid)
    added = {c.get("type") for c in (payload.get("create") or []) if isinstance(c, dict)}
    for oid in sorted(R.asked):
        why = why_blocked(O, oid, R.asked, added, listed)
        if why:
            raise PushError(f"Save can't delete \"{_nm(O[oid][1]) or 'this mixer item'}\": {why}. Nothing written.")

    dead = set(R.asked)
    # a color's own MIDI part and its "recorded into other colors" row mean nothing without it: they go with it. When its clips move
    # to a color that has none of its own, the row moves along (the color delete points it at the new color).
    for i, (t, d) in O.items():
        g = lp_core.ref(d.get("group")) if t in COLOUR_PARTS else None
        if g not in colours:
            continue
        to = colours[g]
        if to is None or t != "GroupMIDIDestination" and any(O[j][0] == t and lp_core.ref(O[j][1].get("group")) == to for j in O):
            dead.add(i)
    buses = {i for i in dead if O[i][0] == "AudioBus"}
    for i, (t, d) in O.items():
        if t == "AudioBusAudioSource" and lp_core.ref(d.get("bus")) in buses:
            dead.add(i)
    gone_holders = owners = {i for i in dead if O[i][0] in STRIPS or O[i][0] in ("AudioBusAudioSource", "GroupAudioSource")} | set(colours)
    # a surviving strip is one Loopy shows (rows no list names are old leftovers and keep nothing alive), a clip or a source row
    keepers = [i for i, (t, _) in O.items() if i not in gone_holders
               and (i in listed or t in ("Track", "AudioBusAudioSource", "GroupAudioSource"))]

    # sends: every send to a deleted bus, and the sends only deleted strips hold
    held = {s for i in keepers for s in lp_core.refs(O[i][1].get("sends"))}
    for i in owners:
        dead.update(s for s in lp_core.refs(O[i][1].get("sends")) if s not in held and s in O)
    dead.update(i for i, (t, d) in O.items() if t == "AudioBusSend" and lp_core.ref(d.get("bus")) in buses)

    # effects: the ones on a deleted strip that no surviving strip will still hold after this save's slot changes
    patches = mx.get("p") if isinstance(mx.get("p"), dict) else {}
    held = set()
    for i in keepers:
        p = patches.get(str(i), patches.get(i))
        for mk, key in (("pre", "preFaderEffects"), ("post", "postFaderEffects")):
            v = p.get(mk) if isinstance(p, dict) else None
            if isinstance(v, (list, tuple)):
                held.update(int(x) for x in v if not isinstance(x, bool) and str(x).isdigit())
            else:
                held.update(lp_core.refs(O[i][1].get(key)))
    for i in owners:
        for key in ("preFaderEffects", "postFaderEffects"):
            dead.update(e for e in lp_core.refs(O[i][1].get(key)) if e not in held and e in O)

    # plugin instances that go (and that nothing surviving still is)
    def uid_of(i):
        t, d = O[i]
        return d.get("audioUnitIdentifier") if t in PLUGIN_STRIPS else instance_id(d) if t == "Effect" else None

    gone = {uid_of(i) for i in dead} - {None, ""}
    if gone:
        gone -= {O[i][1].get("audioUnitIdentifier") for i in listed if i in O and i not in dead and O[i][0] in PLUGIN_STRIPS}
        if any(O[i][0] == "Effect" for i in dead):
            gone -= {instance_id(d) for i, (t, d) in O.items() if t == "Effect" and i not in dead}
    R.uids = gone

    # MIDI destinations: those of deleted sources (when no surviving source shares them) and those that play a deleted plugin
    held = {x for i, (t, d) in O.items() if i not in dead for x in lp_core.refs(d.get("destinations"))}
    for i in [x for x in dead if x in O]:
        dead.update(x for x in lp_core.refs(O[i][1].get("destinations")) if x not in held and x in O)
    dead.update(i for i, (t, d) in O.items() if t.endswith("MIDIDestination") and d.get("targetIdentifier") in gone)
    R.dead = dead

    for i, (t, d) in O.items():
        if i in dead or i in colours:
            continue
        sends = lp_core.refs(d.get("sends")) if isinstance(d.get("sends"), list) else []
        slots = [n + 1 for n, s in enumerate(sends) if s in dead]
        if slots:
            R.slots[i], R.counts[i] = slots, len(sends)
    return R


# ------------------------------------------------------------------ "Send N" in actions
def _new_number(R, strip, m):
    """The number send slot m of `strip` has after the save: None = that send is deleted."""
    slots = R.slots.get(strip)
    if not slots or m < 1 or m > R.counts.get(strip, 0):
        return m
    if m in slots:
        return None
    return m - sum(1 for s in slots if s < m)


def mark(actions, R):
    """Flag (in place) the file's actions that address a send of a strip that loses one."""
    if not R.slots:
        return
    for a in actions:
        hit = [par[1:] for _, _, i, par in lp_targets.parse(a.get("Subject")) if i.isdigit() and int(i) in R.slots]
        if not hit:
            continue
        p = (a.get("Parameters") or {}).get("Parameter")
        if (isinstance(p, str) and RE_SEND.match(p)) or any(RE_SEND.match(x) for x in hit):
            a[MARK] = True


def clean(a):
    return {k: v for k, v in a.items() if k != MARK} if MARK in a else a


def send_fix(a, R):
    """The action(s) a marked action becomes: [] when only deleted sends are left, two or more when its targets now need
    different numbers. An action that needs no change is returned as it is (still marked)."""
    if MARK not in a:
        return [a]
    par = (a.get("Parameters") or {}).get("Parameter")
    par_m = RE_SEND.match(par) if isinstance(par, str) else None
    groups = {}            # new parameter text (None = unchanged) -> target tokens
    changed = False
    for tok, pre, i, tail in lp_targets.parse(a.get("Subject")):
        tok, key = tok.strip(), None
        if not tok:
            continue
        if i.isdigit():
            strip, suffix = int(i), RE_SEND.match(tail[1:])
            if suffix:
                n = _new_number(R, strip, int(suffix.group(1)))
                if n is None:
                    changed = True
                    continue
                if n != int(suffix.group(1)):
                    tok, changed = f"{pre}{i}:Send {n}{suffix.group(2) or ''}", True
            elif par_m:
                n = _new_number(R, strip, int(par_m.group(1)))
                if n is None:
                    changed = True
                    continue
                if n != int(par_m.group(1)):
                    key, changed = f"Send {n}{par_m.group(2) or ''}", True
        groups.setdefault(key, []).append(tok)
    if not changed:
        return [a]
    out = []
    for key, toks in groups.items():
        b = dict(clean(a), Subject=",".join(toks))
        if key is not None:
            b["Parameters"] = dict(b.get("Parameters") or {}, Parameter=key)
        out.append(b)
    return out


def own_send(a, R):
    """"Send N#id" names one send row. An action that now points at another strip keeps only "Send N"; an id that no strip
    holds is left as it is."""
    par = (a.get("Parameters") or {}).get("Parameter")
    m = RE_SEND.match(par) if isinstance(par, str) else None
    if not m or not m.group(2):
        return a
    held = R.holders.get(int(m.group(2)[1:]))
    if not held or held & set(lp_targets.ids(a.get("Subject"))):
        return a
    return dict(a, Parameters=dict(a["Parameters"], Parameter=par[:par.index("#")]))


# ------------------------------------------------------------------ Loopy's per-action value store (Project.keyValueStore)
def store_changes(d, R, also=()):
    """-> (keys to remove, {old key: new key}) for the store row `d`. `also` = other rows this save deletes (colours, clips)."""
    drop, rename = [], {}
    gone = R.dead | set(also)
    for k in d:
        ids = {int(x) for x in RE_STORE_ID.findall(k)}
        if ids & gone or any(u in k for u in R.uids):
            drop.append(k)
            continue
        m = RE_STORE_SEND.match(k)
        if m:
            strip, n = int(m.group(2)), int(m.group(3))
            new = _new_number(R, strip, n)
            if new is None:
                drop.append(k)
            elif new != n:
                rename[k] = f"{m.group(1)}{new}{m.group(4)}"
    return drop, rename
