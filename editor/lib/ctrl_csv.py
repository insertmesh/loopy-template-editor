"""Export the controller mappings of a project as ONE CSV file next to the project file (Controllers page: "Export mappings (CSV)").

What is exported is what is in the FILES (the project's profiles and the global profiles on disk); pending changes of the page are not
in it. Every binding of every chosen profile is written, also those of MIDI devices that have no photo on the Controllers page.
Separator, cell escaping and the BOM are the ones of the history CSV (save_flow). A file is never overwritten: a taken name gets -2, -3 ...
"""
import csv
import io
import os
from datetime import datetime
from pathlib import Path

import ctrl_view
import decode_actions
import global_profiles
import lp_core
import save_flow

COLUMNS = ["Profile", "Project / global", "Controller", "Control", "MIDI type", "MIDI channel", "MIDI number",
           "Gesture", "Action", "Target", "Page"]
GESTURE = {"press": "Press", "hold": "Long Press", "double-tap": "Double Tap", "turn / range": "Turn"}
MIDI_TYPE = {"note": "Note", "cc": "CC", "pc": "Program change"}


def _control_label(pics, device, msg):
    pic = pics.get(device)
    if not pic or not msg:
        return ""
    for c in pic["controls"]:
        if c["kind"] == msg["type"] and c["num"] == msg["num"] and (c["ch"] is None or c["ch"] == msg["ch"]):
            return c["label"]
    return ""


def _gesture(msg, trig):
    if not msg:
        return "(unknown trigger " + str(trig) + ")"
    g = GESTURE.get(msg["gesture"], str(msg["gesture"]))
    return g + (" (suffix #" + msg["q"] + ")" if msg.get("q") else "")


def _action_words(a):
    w = decode_actions.mute_word(a.get("id"), a.get("params"))
    return (a.get("id") or "") + (" · " + decode_actions.gesture_word(a["wa"]) if a.get("wa") else "") + (" · " + w if w else "")


def _midi(msg):
    return (MIDI_TYPE.get(msg["type"], msg["type"]), msg["ch"], msg["num"]) if msg else ("", "", "")


def _project_rows(binds, pages, pics, prof):
    page_of = {p["id"]: p for p in pages}
    rows = []
    for b in binds:
        t, ch, num = _midi(b["msg"])
        for a in b["actions"]:
            names, where = [], []
            for x in a["targets"]:
                if x.get("gone"):
                    names.append("deleted object")
                    where.append("")
                elif x.get("id") is None:
                    names.append(x.get("name") or "")
                    where.append("")
                else:
                    names.append(((x.get("type") or "Object") + (" “" + x["name"] + "”" if x.get("name") else " without name")))
                    pg = page_of.get(x.get("page"))
                    where.append(("page %s %s" % (pg["n"], pg["title"]) if pg and pg["listed"] else
                                  "removed page " + pg["title"] if pg else "not on a page"))
            if not names:
                names, where = [a.get("subj") or "the whole project (no widget)"], [""]
            rows.append([prof, "project", b["device"], _control_label(pics, b["device"], b["msg"]), t, ch, num,
                         _gesture(b["msg"], b["trig"]), _action_words(a), "; ".join(names), "; ".join(w for w in where if w)])
    return rows


def _global_rows(g, project, pics):
    out = []
    for r in global_profiles.describe(g, project):
        msg = ctrl_view.parse_trigger(r["trig"])
        t, ch, num = _midi(msg)
        for a in r["actions"]:
            tg = a.get("target")
            if tg:
                name = ("Clip" if tg["pos"][0] == "Track" else tg["pos"][0].replace("Widget", "")) + (" “" + tg["title"] + "”" if tg.get("title") else
                       " number %d on page %d" % (tg["pos"][2] + 1, tg["pos"][1] + 1))
                where = ("page %d %s" % (tg["pos"][1] + 1, tg["page_title"])).strip() if tg.get("page_title") else "page %d" % (tg["pos"][1] + 1)
            else:
                name, where = a.get("subj") or "the whole project (no widget)", ""
            out.append([g["name"], "global", g["device"], _control_label(pics, g["device"], msg), t, ch, num,
                        _gesture(msg, r["trig"]), _action_words(a), name, where])
    return out


def choices(project_path, global_paths):
    """[{id, name, kind, controller, count}]: every project profile and every readable global profile."""
    p = lp_core.read_project(project_path)
    d = ctrl_view.build(p)
    out, by = [], {}
    for f in d["files"]:
        by.setdefault(f["prof"], set()).add(f["device"])
    for b in d["bindings"]:
        by.setdefault(b["prof"], set()).add(b["device"])
    cnt = {}
    for b in d["bindings"]:
        cnt[b["prof"]] = cnt.get(b["prof"], 0) + len(b["actions"])
    for prof in sorted(by, key=str.lower):
        out.append({"id": "p:" + prof, "name": prof, "kind": "project", "controller": ", ".join(sorted(by[prof])), "count": cnt.get(prof, 0)})
    for path in global_paths:
        try:
            g = global_profiles.load(path)
            n = sum(len(b.get("Actions", [])) for b in g["plist"]["Bindings"])
            out.append({"id": "g:" + str(path), "name": g["name"], "kind": "global", "controller": g["device"], "count": n})
        except Exception:  # noqa: BLE001 - an unreadable profile is simply not offered
            continue
    return out


def rows_for(project_path, ids, global_paths):
    """The CSV rows (without header) for the chosen ids ("p:<profile>" / "g:<path>"). Global ids must be among global_paths."""
    p = lp_core.read_project(project_path)
    d = ctrl_view.build(p)
    pics = ctrl_view.load_pictures(sorted({b["device"] for b in d["bindings"]}))
    allowed = {os.path.normcase(os.path.abspath(str(x))): x for x in global_paths}
    rows, pics_g = [], dict(pics)
    for i in ids:
        if i.startswith("p:"):
            prof = i[2:]
            rows += _project_rows([b for b in d["bindings"] if b["prof"] == prof], d["pages"], pics, prof)
        elif i.startswith("g:"):
            path = allowed.get(os.path.normcase(os.path.abspath(i[2:])))
            if path is None:
                raise lp_core.PushError("That global profile is not one of the profiles next to the project.")
            g = global_profiles.load(path)
            pics_g.update(ctrl_view.load_pictures([g["device"]]))
            rows += _global_rows(g, p, pics_g)
        else:
            raise lp_core.PushError("Unknown profile in the list.")
    return rows


def write(project_path, rows, now=None, columns=None, tag="controllers"):
    """Write the CSV next to the project: <project key>_controllers_<date>_<time>.csv (-2, -3 ... when taken). -> path."""
    project_path = Path(project_path)
    now = now or datetime.now()
    sep = save_flow.windows_list_separator()
    buf = io.StringIO(newline="")
    w = csv.writer(buf, delimiter=sep, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    for r in [columns or COLUMNS] + rows:
        w.writerow([save_flow.csv_cell(c) for c in r])
    data = b"\xef\xbb\xbf" + buf.getvalue().encode("utf-8")
    base = "%s_%s_%s" % (save_flow.project_key(project_path.stem), tag, now.strftime("%Y-%m-%d_%H%M%S"))
    n = 1
    while True:
        path = project_path.parent / (base + ("" if n == 1 else "-%d" % n) + ".csv")
        try:
            with open(path, "xb") as f:               # "x": never overwrites
                f.write(data)
            return path
        except FileExistsError:
            n += 1
        except OSError as ex:
            raise lp_core.PushError("The CSV file could not be written next to the project (%s)." % ex)
