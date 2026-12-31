r"""2026-12-14 save overhaul: one bad item no longer stops a save.

Design
------
make_plan(p, payload) (lp_push05) is a pure function: it reads the project, builds the whole write plan in memory and
touches no file. That makes the most robust way to survive a bad item also the simplest one:

  1. split the payload into ITEMS (one edit, one new widget, one delete, one action list, one mixer patch field, one
     reference edit, one controller-profile operation ...), grouped into UNITS (items that must live or die together,
     e.g. a new clip's Track row + its playback row + the reference edits that wire it in);
  2. plan everything; if that works, done (the normal case: exactly one plan, as before);
  3. otherwise find the failing units by bisection (O(k log n) plans for k bad units) and drop them: each plan is built
     from scratch from the surviving units, so a skipped item leaves NO half-written piece anywhere;
  4. a unit that needs another unit which was skipped (an action on a new widget that was skipped, a reference to a new
     colour that was skipped) is skipped too, with that reason;
  5. a HardStop (writing that item could damage the row it touches) is skipped like any other bad item: the plan is built
     again without it, so the row stays as it is. Only a lp_core.WholeStop (the file as a whole) stops the whole save.

The caller (lp_push05.push / preview) gets the final Plan of the surviving units plus the list of everything that was
left out, each as {"what": plain-English item, "why": plain-English reason, "kind": "error" | "dependent" | "gone",
"items": which parts of the payload that was (item_ref), so that the page can keep exactly those pending}.
Nothing is ever dropped silently.
"""
import copy
import json
import re

import lp_core
from lp_core import PushError, WholeStop, Gone, NothingToWrite

# kinds whose items are wired together by uid and must be written or skipped as one (a new row without the references
# that hold it is a dead row; a reference to a row that was skipped would dangle)
STRONG = {"create", "refs", "mx_add", "mx_refs", "mx_p"}
OPTION_KEYS = ("ghosts", "version", "withClips", "pageOrder", "orphanAlone")


class Item:
    __slots__ = ("idx", "kind", "key", "value", "label", "defines", "uses", "unit")

    def __init__(self, idx, kind, key, value, label, defines=()):
        self.idx, self.kind, self.key, self.value, self.label = idx, kind, key, value, label
        self.defines = set(defines)
        self.uses = set()
        self.unit = None


# ------------------------------------------------------------------ naming (plain English)
def _obj_name(p, oid):
    try:
        oid = int(oid)
    except (TypeError, ValueError):
        return str(oid)
    if oid not in p.objs:
        return "a deleted object (not in the file)"
    t, d = p.objs[oid]
    kind = {"ButtonWidget": "button", "SliderWidget": "slider / dial", "SteppedDialWidget": "stepped dial",
            "ButtonGridWidget": "button grid", "XYPadWidget": "XY pad", "ClipSlicerWidget": "clip slicer",
            "TextWidget": "text", "Track": "clip", "Scene": "page", "Group": "colour", "Effect": "effect",
            "TutorialWidget": "info widget", "RotaryEncoderWidget": "rotary encoder"}.get(t, t)
    nm = d.get("title") or d.get("name") or ""
    return f'{kind} "{nm}"' if nm else f"{kind} without name"   # v0.19 TE-94: no object number


def _page_of(p, oid):
    try:
        oid = int(oid)
    except (TypeError, ValueError):
        return ""
    for sid, (t, d) in p.objs.items():
        if t == "Scene" and (oid in lp_core.refs(d.get("widgets")) or oid in lp_core.refs(d.get("tracks"))):
            return f' on page "{d.get("title") or sid}"'
    return ""


def _edit_words(e):
    bits = []
    if isinstance(e, dict):
        if "frame" in e:
            bits.append("move / resize")
        if "label" in e:
            bits.append("rename")
        if "color" in e:
            bits.append("colour")
        if "options" in e:
            bits.append("option names")
        if "flags" in e:
            bits.append("dial settings")
    return " + ".join(bits) or "change"


def _clean_reason(ex):
    msg = str(ex).strip()
    msg = re.sub(r"\s*Nothing written\.?\s*$", "", msg, flags=re.I).strip()
    msg = re.sub(r"\s*Nothing was written\.?\s*$", "", msg, flags=re.I).strip()
    return msg or type(ex).__name__


# ------------------------------------------------------------------ split the payload into items
def split(p, payload):
    """-> (options, items). options = the payload keys that are settings, not changes."""
    payload = payload or {}
    options = {k: payload[k] for k in OPTION_KEYS if payload.get(k) is not None}
    items = []
    added_label = {}

    def add(kind, key, value, label, defines=()):
        it = Item(len(items), kind, key, copy.deepcopy(value), label, defines)
        items.append(it)
        return it

    for a in payload.get("added") or []:
        if isinstance(a, dict) and a.get("uid") is not None:
            added_label[str(a["uid"])] = f'new {a.get("kind", "widget")} "{a.get("label") or ""}"'
    for c in payload.get("create") or []:
        if isinstance(c, dict) and c.get("uid") is not None and isinstance(c.get("json"), dict):
            j = c["json"]
            nm = j.get("title") or j.get("name") or ""
            added_label[str(c["uid"])] = f'new {c.get("type", "object")}' + (f' "{nm}"' if nm else "")

    def label_of_key(k):
        k = str(k)
        return added_label.get(k) or _obj_name(p, k)

    # kind swaps come first: a change of a swapped object is only right together with its new kind (the bisection keeps this order)
    for k, spec in (payload.get("retype") or {}).items():
        what = "swap the clip kind of" if str(k).isdigit() and p.objs.get(int(k), ("",))[0] == "Track" else "swap the widget kind of"
        add("retype", str(k), spec, f"{what} {_obj_name(p, k)}{_page_of(p, k)}")
    for k, e in (payload.get("edits") or {}).items():
        add("edits", str(k), e, f"{_edit_words(e)} of {label_of_key(k)}{_page_of(p, k)}")
    for k, entries in (payload.get("actions") or {}).items():
        add("actions", str(k), entries, f"actions of {label_of_key(k)}{_page_of(p, k)}")
    for a in payload.get("added") or []:
        uid = a.get("uid") if isinstance(a, dict) else None
        pg = a.get("page") if isinstance(a, dict) else None
        where = f" on page {pg + 1}" if isinstance(pg, int) and not isinstance(pg, bool) else ""
        add("added", str(uid), a, f'new {a.get("kind", "widget") if isinstance(a, dict) else "widget"} '
            f'"{(a.get("label") if isinstance(a, dict) else "") or ""}"{where}', [str(uid)] if uid is not None else [])
    for k in payload.get("deleted") or []:
        add("deleted", str(k), k, f"delete {_obj_name(p, k)}{_page_of(p, k)}")
    for k in payload.get("deletedScenes") or []:
        add("deletedScenes", str(k), k, f"delete {_obj_name(p, k)}")
    for k in payload.get("deletedClips") or []:
        add("deletedClips", str(k), k, f"delete {_obj_name(p, k)}")
    if payload.get("orphanClips"):
        add("orphanClips", "orphanClips", True, "remove clips that sit on no page")
    if payload.get("orphanTriggers"):
        add("orphanTriggers", "orphanTriggers", True, "remove leftover triggers of deleted widgets")
    mx = payload.get("mixer")
    dg = payload.get("deletedGroups")
    if dg is None and isinstance(mx, dict):
        dg = mx.get("deletedGroups")
    for g in dg or []:
        gid = g.get("id") if isinstance(g, dict) else g
        how = (g.get("mode") if isinstance(g, dict) else "empty colour") or ""
        add("deletedGroups", str(gid), g, f"delete {_obj_name(p, gid)} ({how})")
    for c in payload.get("create") or []:
        if not isinstance(c, dict):
            add("create", "?", c, "a malformed new object")
            continue
        uid = c.get("uid")
        add("create", str(uid), c, label_of_key(uid) if uid is not None else f'new {c.get("type", "object")}',
            [str(uid)] if uid is not None else [])
    for r in payload.get("refs") or []:
        if isinstance(r, dict):
            own = r.get("id")
            lab = (f'link: {r.get("op")} {r.get("ref", ["", ""])[-1] if isinstance(r.get("ref"), (list, tuple)) else r.get("ref")} '
                   f'in {r.get("key")} of {label_of_key(own)}')
        else:
            lab = "a malformed reference edit"
        add("refs", "?", r, lab)
    for e in payload.get("hw") or []:
        if not isinstance(e, dict):
            add("hw", "?", e, "a malformed controller edit")
        elif e.get("pop"):
            add("hw", "?", e, f'controller profile: {e.get("pop")} "{e.get("prof") or e.get("name") or ""}"')
        elif e.get("link"):
            add("hw", "?", e, f'page link: page {e.get("scene")} -> {e.get("prof") or "no profile"}')
        elif e.get("set"):
            add("hw", "?", e, f'controller {e.get("dev") or ""} ({e.get("prof") or ""}): {e.get("trig") or "?"}')
        else:
            add("hw", "?", e, f'hardware binding edit in {e.get("prof") or "?"} / {e.get("dev") or "?"}')
    if isinstance(mx, dict):
        for k in (mx.get("del") or {}):
            add("mx_del", str(k), (k, (mx["del"] or {}).get(k)), f"delete {_obj_name(p, k)} from the mixer")
        for prov, spec in (mx.get("add") or {}).items():
            nm = spec.get("name") if isinstance(spec, dict) else ""
            add("mx_add", str(prov), (prov, spec), f'new mixer item "{nm or prov}"', [str(prov)])
        for r in mx.get("refs") or []:
            add("mx_refs", "?", r, f"put a new effect into the slot list of {_obj_name(p, r[0]) if isinstance(r, (list, tuple)) and r else '?'}")
        for k, patch in (mx.get("p") or {}).items():
            if not isinstance(patch, dict) or not patch:
                add("mx_p", str(k), (k, None, patch), f"mixer change of {_obj_name(p, k)}")
                continue
            group = {kk: vv for kk, vv in patch.items() if kk in ("blobFrom", "dropResource", "lib")}
            if group:
                add("mx_p", str(k), (k, None, group), f"swap the plugin of {_obj_name(p, k)}")
            for kk, vv in patch.items():
                if kk not in ("blobFrom", "dropResource", "lib"):
                    add("mx_p", str(k), (k, kk, vv), f"mixer {kk} of {_obj_name(p, k)}")
        if mx.get("order") is not None:
            add("mx_order", "order", mx["order"], "strip order in the mixer")
    if mx is not None and not isinstance(mx, dict):
        add("mixer_bad", "mixer", mx, "the mixer changes (not in the expected shape)")
    if isinstance(mx, dict):
        extra = {k: v for k, v in mx.items() if k not in ("del", "add", "refs", "p", "order", "deletedGroups")}
        if extra:
            options["_mixer_extra"] = extra
    if payload.get("savepoints") is not None:
        add("savepoints", "savepoints", payload["savepoints"], "trim the save points")
    return options, items


# ------------------------------------------------------------------ rebuild a payload from a set of items
def build(options, items):
    out = {k: v for k, v in options.items() if not k.startswith("_")}
    out.update(edits={}, actions={}, retype={}, added=[], deleted=[], deletedScenes=[], deletedClips=[], deletedGroups=[],
               create=[], refs=[], hw=[])
    mixer = {"del": {}, "add": {}, "refs": [], "p": {}}
    mixer.update(options.get("_mixer_extra") or {})
    for it in sorted(items, key=lambda i: i.idx):
        k, v = it.kind, copy.deepcopy(it.value)
        if k == "edits":
            out["edits"][it.key] = v
        elif k == "actions":
            out["actions"][it.key] = v
        elif k == "retype":
            out["retype"][it.key] = v
        elif k in ("added", "create", "refs", "hw"):
            out[k].append(v)
        elif k in ("deleted", "deletedScenes", "deletedClips"):
            out[k].append(v)
        elif k == "orphanClips":
            out["orphanClips"] = True
        elif k == "orphanTriggers":
            out["orphanTriggers"] = True
        elif k == "deletedGroups":
            out["deletedGroups"].append(v)
        elif k == "mx_del":
            mixer["del"][v[0]] = v[1]
        elif k == "mx_add":
            mixer["add"][v[0]] = v[1]
        elif k == "mx_refs":
            mixer["refs"].append(v)
        elif k == "mx_p":
            oid, mk, val = v
            if mk is None and isinstance(val, dict):
                mixer["p"].setdefault(oid, {}).update(val)
            elif mk is None:
                mixer["p"][oid] = val
            else:
                mixer["p"].setdefault(oid, {})[mk] = val
        elif k == "mx_order":
            mixer["order"] = v
        elif k == "savepoints":
            out["savepoints"] = v
        elif k == "mixer_bad":
            raise PushError("the mixer changes are not in the expected shape")
    out["mixer"] = mixer if any(mixer.get(x) for x in ("del", "add", "refs", "p", "order")) or len(mixer) > 4 else None
    return out


# ------------------------------------------------------------------ units (items that live or die together)
def _link(items, p=None):
    """Fill item.uses and return (strong union-find parent, directed deps item -> set of defining items)."""
    definers = {}
    for it in items:
        for u in it.defines:
            definers[u] = it
    texts = {it.idx: (it.key if it.kind == "actions" else "") + " " + json.dumps(it.value, ensure_ascii=False, default=str) for it in items}
    toks = {u: re.compile(r'(?<![\w])' + re.escape(u) + r'(?![\w])') for u in definers if not u.lstrip("-").isdigit()}
    # new effects have plain numbers as ids (no real object has them): an action / binding that targets "#<that number>" needs it
    for it in items:
        if it.kind == "mx_add":
            toks.update({u: re.compile("#" + re.escape(u) + r"(?![\w])") for u in it.defines if u.isdigit()})
    deps = {it.idx: set() for it in items}
    for it in items:
        for u, rx in toks.items():
            d = definers[u]
            if d is not it and rx.search(texts[it.idx]):
                it.uses.add(u)
                deps[it.idx].add(d.idx)
    parent = list(range(len(items)))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for it in items:
        for d in deps[it.idx]:
            di = items[d]
            if it.kind in STRONG and di.kind in STRONG:
                parent[find(it.idx)] = find(d)

    def union(a, b):
        parent[find(a)] = find(b)

    # TE-163: a new effect and the new strip / slot list that holds it are one unit (the ids of mixer.add are plain numbers, which
    # the word search above does not look for)
    new_fx = {it.value[0]: it.idx for it in items if it.kind == "mx_add" and isinstance(it.value[1], dict) and it.value[1].get("t") == "Effect"}
    for it in items:
        if it.kind in ("create", "mx_add"):
            spec = it.value[1] if it.kind == "mx_add" else it.value
            lists = spec.get("lists") if isinstance(spec, dict) else None
        elif it.kind == "mx_p" and it.value[1] in ("pre", "post"):
            lists = {it.value[1]: it.value[2]}
        else:
            continue
        for mk in ("pre", "post"):
            for x in (lists or {}).get(mk) or []:
                if str(x) in new_fx:
                    parent[find(it.idx)] = find(new_fx[str(x)])

    # TE-125: an AUv3 instrument and the MIDI strip of the same plugin instance are deleted together or not at all
    if p is not None:
        plugins = {}
        for it in items:
            if it.kind != "mx_del":
                continue
            try:
                uid = p.objs[int(it.value[0])][1].get("audioUnitIdentifier")
            except (TypeError, ValueError, KeyError):
                continue
            if uid:
                plugins.setdefault(uid, []).append(it.idx)
        for ids in plugins.values():
            for i in ids[1:]:
                union(i, ids[0])

    # An effect moved between strips (or between the pre and post list of one strip) is TWO list patches: one takes it out,
    # the other puts it in. Written alone, the first leaves it on no strip (stop S29, now a skip) and the second leaves it on
    # two. So the two halves are ONE unit: both written or both skipped.
    if p is not None:
        gone, came = {}, {}
        for it in items:
            if it.kind != "mx_p" or not isinstance(it.value, tuple) or len(it.value) != 3:
                continue
            oid, mk, val = it.value
            if mk not in ("pre", "post") or not isinstance(val, (list, tuple)):
                continue
            try:
                new = [int(x) if str(x).lstrip('-').isdigit() else str(x) for x in val if not isinstance(x, bool)]   # a new effect is a text id
                before = [r["_value"] for r in (p.objs[int(oid)][1].get("preFaderEffects" if mk == "pre" else "postFaderEffects") or [])
                          if isinstance(r, dict)]
            except (TypeError, ValueError, KeyError):
                continue
            for x in set(before) - set(new):
                gone.setdefault(x, []).append(it.idx)
            for x in set(new) - set(before):
                came.setdefault(x, []).append(it.idx)
        for x, outs in gone.items():
            for a in outs:
                for b in came.get(x, []):
                    union(a, b)
    # A NEW controller profile is only written if it gets a binding (stop S63, now a skip). Its bindings travel with it: the
    # profile and every binding written into it are one unit (an empty profile is judged on all of them). A page link to it
    # needs it: if the profile is skipped, the link is skipped as dependent.
    newprof = {}
    for it in items:
        if it.kind == "hw" and isinstance(it.value, dict) and it.value.get("pop") == "new" and it.value.get("prof"):
            newprof[it.value["prof"]] = it
    for it in items:
        e = it.value
        if it.kind != "hw" or not isinstance(e, dict) or e.get("pop") or e.get("prof") not in newprof:
            continue
        if e.get("set"):
            union(it.idx, newprof[e["prof"]].idx)
        elif e.get("link"):
            deps[it.idx].add(newprof[e["prof"]].idx)
    return find, deps


def units_of(items, p=None):
    """-> list of units (each a list of items), ordered so that every unit comes after the units it needs;
    plus {unit index: set of unit indexes it needs}."""
    find, deps = _link(items, p)
    groups = {}
    for it in items:
        groups.setdefault(find(it.idx), []).append(it)
    # deletes go first: when a delete and another change contradict each other, the delete is kept and the OTHER change is the
    # one that is skipped (a delete wins), whatever order the page listed them in
    DEL = {"deleted", "deletedScenes", "deletedClips", "deletedGroups", "mx_del", "orphanClips"}
    units = sorted(groups.values(), key=lambda g: (0 if all(i.kind in DEL for i in g) else 1, g[0].idx))
    uidx = {}
    for n, g in enumerate(units):
        for it in g:
            uidx[it.idx] = n
    need = {n: set() for n in range(len(units))}
    for n, g in enumerate(units):
        for it in g:
            for d in deps[it.idx]:
                if uidx[d] != n:
                    need[n].add(uidx[d])
    # stable topological order (dependencies first)
    order, seen = [], set()

    def visit(n, stack=()):
        if n in seen or n in stack:
            return
        for d in sorted(need[n]):
            visit(d, stack + (n,))
        seen.add(n)
        order.append(n)
    for n in range(len(units)):
        visit(n)
    pos = {n: i for i, n in enumerate(order)}
    units = [units[n] for n in order]
    need = {pos[n]: {pos[d] for d in ds} for n, ds in need.items()}
    return units, need


def item_ref(it):
    """[kind, key, ...] of one item, as the page builds it from its own payload (teLeftKeys in save_overhaul_page.js)."""
    k, v = it.kind, it.value
    if k in ("edits", "actions", "retype", "added", "create", "deleted", "deletedScenes", "deletedClips", "deletedGroups", "mx_del", "mx_add"):
        return [k, str(it.key)]
    if k == "mx_p":
        return [k, str(v[0]), v[1] or "lib"]
    if k == "refs":
        r = v.get("ref") if isinstance(v, dict) else None
        return [k, str(r[1]) if isinstance(r, list) and len(r) == 2 else ""]
    if k in ("hw", "mx_refs"):
        return [k, v]
    return [k]


def _unit_label(u):
    first = next((i for i in u if i.kind in ("added", "create", "mx_add")), u[0])
    extra = len(u) - 1
    return first.label + (f" (with {extra} linked change(s))" if extra else "")


# ------------------------------------------------------------------ plan with skips
def plan(p, payload, make_plan=None, check=None):
    """-> (Plan or None, skipped). Plan None = nothing to write (everything matched, or everything was skipped).
    skipped = [{"what", "why", "kind": "error" | "dependent" | "gone"}]. check(plan) (optional) is called on every successful plan and may
    raise PushError (e.g. "the finished file fails its check"): that attempt then counts as failed, so the unit that makes the finished
    file fail is skipped like any other bad unit. Raises HardStop (or any PushError raised outside
    an item) when the whole save must stop."""
    if make_plan is None:
        import lp_push05
        make_plan = lp_push05.make_plan
    options, items = split(p, payload)
    options["newUids"] = sorted({u for i in items for u in i.defines})   # what the whole payload would create
    units, need = units_of(items, p)
    skipped, bad = [], {}
    accepted = []
    ok_plans = {}   # tuple of accepted unit numbers -> its Plan (the normal case plans exactly once)

    def attempt(us):
        try:
            pay = build(options, [i for u in us for i in u])
            pl = make_plan(p, pay)
            if check is not None and pl is not None:
                check(pl)
            return pl, None
        except NothingToWrite as ex:
            empty = getattr(ex, "pl", None)
            if empty is not None:
                empty.empty = True
            return empty, None
        except WholeStop:
            raise
        except PushError as ex:
            return None, ex
        except (KeyError, TypeError, ValueError, IndexError, AttributeError, AssertionError, json.JSONDecodeError) as ex:
            return None, PushError(f"the editor could not process it ({type(ex).__name__}: {ex})")

    def skip(n, ex):
        u = units[n]
        bad[n] = ex
        skipped.append({"what": _unit_label(u), "why": _clean_reason(ex),
                        "kind": "gone" if isinstance(ex, Gone) else "error", "items": [item_ref(i) for i in u]})

    def blocked(n):
        return next((d for d in sorted(need[n]) if d in bad), None)

    def solve(chunk):
        live = []
        for n in chunk:
            d = blocked(n)
            if d is None:
                live.append(n)
            else:
                bad[n] = None
                skipped.append({"what": _unit_label(units[n]), "kind": "dependent", "items": [item_ref(i) for i in units[n]],
                                "why": f"it needs {_unit_label(units[d])}, which was not written"})
        if not live:
            return
        pl, ex = attempt([units[x] for x in accepted + live])
        if ex is None:
            accepted.extend(live)
            ok_plans[tuple(accepted)] = pl
            return
        if len(live) == 1:
            skip(live[0], ex)
            return
        mid = len(live) // 2
        solve(live[:mid])
        solve(live[mid:])

    solve(list(range(len(units))))
    if tuple(accepted) in ok_plans:
        final, ex = ok_plans[tuple(accepted)], None
    else:
        final, ex = attempt([units[x] for x in accepted])
    if ex is not None:   # the surviving units were each fine in turn; a failure here is a whole-save problem
        raise ex
    notes = list(getattr(final, "skipped", [])) if final is not None else []
    if final is not None and getattr(final, "empty", False):
        final = None   # everything matched the file already (or everything was skipped): nothing to write
    seen, out = set(), []
    for s in skipped + notes:
        key = (s["what"], s["why"])
        if key not in seen:
            seen.add(key)
            out.append(s)
    return final, out
