"""21_controller_remap R3: "this trigger now does exactly these actions" for one controller device file.

payload["hw"] entry:  {"set": true, "prof": .., "dev": .., "trig": .., "actions": [spec, ..]}
  spec = {"keep": j, "subj"?: new target, "wa"?: widget action}   an existing action (types preserved)
       {"keep": j, "from": trig, ...}   build 6: the action j of ANOTHER trigger of the same file (the mapping moved to this trigger)
       | {"make": "trigger", "subj": "#id", "wa": ..}             on-screen widget
       | {"make": "clip_play" | "clip_record" | "clip_clear", "subj": "#id"}
       any spec may also carry  "range": [lo, hi] (0..1, lo < hi) or null   -> action key "Value Range"
                               "speed": number 0.1..10 or null              -> Parameters "Relative Control Speed"
       (R9: both read from Samuel's probe Lp8x5_Test_R8_edit.lpproj; speed only on a relative `r:` trigger,
        range only where the action is a slider "Value" / "Y-Value" or already holds a Value Range)
  An empty list removes the binding.

Every shape made here was seen in Samuel's own Loopy-written controller profiles; nothing else is invented.
"""
import re

import re

import lp_targets
import mx_delete
from lp_core import PushError, Gone, WIDGET_TYPES

CLIP_MAKE = {"clip_play": ("Track Play/Stop", {"Type": 0}),
             "clip_record": ("Track Record/Stop", {}),
             "clip_clear": ("Clear Track", {})}
# widget type -> widget actions a controller may send to it
# R6: "Toggle" added - 14 Button mappings in Lp8x5_Clean use it (Loopy wrote them itself)
WIDGET_ACTIONS = {"ButtonWidget": {"Press", "Release", "Long Press", "Hold", "Double-Tap", "Toggle"},
                  "ButtonGridWidget": "cell", "ClipSlicerWidget": "cell",
                  "SliderWidget": {"Value"}, "XYPadWidget": {"Y-Value"}}
CLIP_ACTIONS = {"Track Play/Stop", "Track Record/Stop", "Clear Track", "Track Parameter", "Show Track Editor"}
# a trigger the file has never held may only take one of these seen forms:
# 90nn7f press · 90nn · h:90nn hold · d:90nn double-tap · b0nn7f cc press · b0nn cc turn
# R7 (read from a real export 2026-12-04): 90nn7f#0001 = pad / button pressed while Shift is held;
#   [r:]b0nn#0002 / #0004 / #0006 / #0008 = knob turned while encoder bank 1..4 (VOL/SEND/PAN/DEVICE) is on
RE_NEW_TRIGGER = re.compile(r"^(?:9[0-9a-f][0-7][0-9a-f]7f(?:#0001)?|(?:[hd]:)?9[0-9a-f][0-7][0-9a-f]|b[0-9a-f][0-7][0-9a-f](?:7f)?|(?:r:)?b[0-9a-f][0-7][0-9a-f]#000[2468])$")


def _target(subject, objs, deleted):
    """'#12' or '#12:param' -> (12, type), or a refusal."""
    m = re.match(r"^#(\d+)(?::[^,]*)?$", str(subject or ""))
    if not m:
        raise PushError(f"controller: the target {subject!r} is not one real target (#<id>)")
    oid = int(m.group(1))
    if oid not in objs or oid in deleted:
        raise Gone(f"controller: the target #{oid} is not in this file any more (or is deleted in this same save)")
    return oid, objs[oid][0]


def _check_widget_action(oid, typ, wa):
    allowed = WIDGET_ACTIONS.get(typ)
    ok = bool(re.match(r"^Press#\d+$", str(wa))) if allowed == "cell" else bool(allowed) and wa in allowed
    if not ok:
        raise PushError(f"controller: widget action {wa!r} is not one a controller sends to a {typ} (#{oid})")


def _num(v, what, lo, hi):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        raise PushError(f"controller: {what} must be a number from {lo} to {hi}")
    return round(float(v), 6)


def _range_speed(s, a, trig):
    """R9: write / clear 'Value Range' and 'Relative Control Speed' on action dict a (a copy)."""
    if "range" in s:
        r = s["range"]
        if r is None:
            a.pop("Value Range", None)
        else:
            if not isinstance(r, (list, tuple)) or len(r) != 2:
                raise PushError("controller: range must be [min, max]")
            lo, hi = _num(r[0], "range min", 0, 1), _num(r[1], "range max", 0, 1)
            if lo >= hi:
                raise PushError("controller: range min must be below max")
            wa = (a.get("Parameters") or {}).get("Widget Action")
            if "Value Range" not in a and not (a.get("Identifier") == "Trigger Widget" and wa in ("Value", "Y-Value")):
                raise PushError(f"controller: {a.get('Identifier')!r} has no value range (only slider values)")
            a["Value Range"] = [lo, hi]
    if "speed" in s:
        v = s["speed"]
        pr = dict(a.get("Parameters") or {})
        if v is None:
            pr.pop("Relative Control Speed", None)
        else:
            if not str(trig or "").startswith("r:") and "Relative Control Speed" not in pr:
                raise PushError("controller: speed only applies to a relative knob (trigger starts with r:)")
            pr["Relative Control Speed"] = _num(v, "speed", 0.1, 10)
        a["Parameters"] = pr
    return a


def build_actions(specs, old_actions, objs, deleted, trig=None, src=None):
    out = []
    for s in specs:
        if not isinstance(s, dict):
            raise PushError("controller: every action must be an object")
        if "keep" in s:
            j = s["keep"]
            pool = old_actions
            if s.get("from") not in (None, trig):                 # build 6: a mapping moved here from another trigger
                pool = src(s["from"]) if src else []
            if not isinstance(j, int) or not 0 <= j < len(pool):
                raise PushError(f"controller: there is no existing action #{j} on this control")
            a = dict(pool[j])
            if "par" in s:           # TE-125: the new target is a send: which "Send N"
                if s["par"] != "" and not mx_delete.RE_SEND.match(str(s["par"])):   # "" = the send is emptied
                    raise PushError(f"controller: {s['par']!r} is not a send")
                a = mx_delete.clean(a)
                a["Parameters"] = dict(a.get("Parameters") or {}, Parameter=str(s["par"]))
            if "subj" not in s and "wa" not in s:
                out.append(_range_speed(s, a, trig))
                continue
            ident = a.get("Identifier")
            if "subj" in s:
                oid, typ = _target(s["subj"], objs, deleted)
                old = re.match(r"^#(\d+)", str(a.get("Subject", "")))
                old_type = objs[int(old.group(1))][0] if old and int(old.group(1)) in objs else None
                if ident == "Trigger Widget":
                    if typ not in WIDGET_TYPES:
                        raise PushError(f"controller: 'Trigger Widget' needs a widget, #{oid} is a {typ}")
                elif ident in CLIP_ACTIONS:
                    if typ != "Track":
                        raise PushError(f"controller: {ident!r} needs a clip, #{oid} is a {typ}")
                elif old_type != typ:
                    raise PushError(f"controller: {ident!r} can only move to the same kind of object "
                                    f"({old_type or 'unknown'}), #{oid} is a {typ}")
                if set(lp_targets.ids(s["subj"])) != set(lp_targets.ids(a.get("Subject"))):
                    a = mx_delete.clean(a)       # another target chosen: counted as the sends are after the save
                a["Subject"] = s["subj"]
                # a new widget type must understand the widget action that is already there
                if ident == "Trigger Widget" and typ != old_type and "wa" not in s:
                    _check_widget_action(oid, typ, (a.get("Parameters") or {}).get("Widget Action"))
            if "wa" in s:
                if ident != "Trigger Widget":
                    raise PushError(f"controller: {ident!r} has no widget action")
                oid, typ = _target(a.get("Subject"), objs, deleted)
                _check_widget_action(oid, typ, s["wa"])
                a["Parameters"] = dict(a.get("Parameters") or {}, **{"Widget Action": s["wa"]})
            out.append(_range_speed(s, a, trig))
            continue
        make = s.get("make")
        oid, typ = _target(s.get("subj"), objs, deleted)
        if make == "trigger":
            _check_widget_action(oid, typ, s.get("wa"))
            ident, params = "Trigger Widget", {"Widget Action": s["wa"]}
        elif make in CLIP_MAKE:
            if typ != "Track":
                raise PushError(f"controller: a clip action needs a clip, #{oid} is a {typ}")
            ident, params = CLIP_MAKE[make][0], dict(CLIP_MAKE[make][1])
        else:
            raise PushError(f"controller: unknown action kind {make!r}")
        out.append(_range_speed(s, {"Identifier": ident, "Parameters": params, "Subject": f"#{oid}", "Timing": "Sequential"}, trig))
    return out


def apply(n, sets, old, newb, keep, drop, appended, known_triggers, objs, deleted, touched):
    """Apply {trig: specs} to one device file. Returns [(trig, expected actions)] and log lines.
    old/newb/keep/drop/appended are the writer's own lists for this file."""
    done, lines = [], []
    name = n.split("/")[-2].replace(".lpcontrolprofile", "") + " · " + n.split("/")[-1].split(".MIDI.")[-1][:-len(".controllerprofile")]
    for trig, specs in sets.items():
        idxs = [i for i, b in enumerate(old) if b.get("Trigger") == trig]
        if any(i in touched for i in idxs):
            raise PushError(f"controller: {name} {trig} is changed in two different ways; apply one of them only")
        if not idxs and not specs:
            continue
        if not idxs and not (RE_NEW_TRIGGER.match(trig) or trig in known_triggers):
            raise PushError(f"controller: {trig!r} is not a trigger form this editor may create")
        old_actions = [a for i in idxs for a in old[i].get("Actions", [])]
        actions = build_actions(specs, old_actions, objs, deleted, trig,
                                lambda t: [a for b in old if b.get("Trigger") == t for a in b.get("Actions", [])])
        done.append((trig, actions))
        if actions == old_actions and len(idxs) == 1:
            done.pop()
            continue
        if not actions:
            drop.update(idxs)
            lines.append(f"{name}: mapping {trig} removed")
            continue
        if idxs:
            first = idxs[0]
            newb[first], keep[first] = {**old[first], "Actions": actions}, None
            drop.update(idxs[1:])
            lines.append(f"{name}: mapping {trig} changed ({len(actions)} action(s))")
        else:
            appended.append({"Actions": actions, "Trigger": trig})
            lines.append(f"{name}: new mapping {trig} ({len(actions)} action(s))")
    return done, lines
