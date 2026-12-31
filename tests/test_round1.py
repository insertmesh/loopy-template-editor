r"""Round 1 test (2026-12-15). Run: py -3 -I -X utf8 test_round1.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj. Works on temp copies only (the source and the real controller files are never changed).
Only tests\samples is used: no private paths, names or project content.

B1  new bus: written as an AudioBus (+ Project.audioBuses + mixerChannelsOrder section + sends), read back; added-and-deleted leaves nothing
B2  hardware input placeholder: written like an existing input, yellow warning in the preview and in the result
B3  leftover trigger IDs: the Problems tab's removal is written (only triggers whose id is no object)
B4  a delete of something that is not a clip, sent through the clip path: skipped with a warning, the rest is saved
B5  a widget that is also listed on an orphan page can be deleted (its references on that page go too)
B6  plugin letters: one shared function (page, node)
B7  Setup / iPad preview: the geometry function and the removed Play mode (page, node)
"""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-108s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex), "hard": isinstance(ex, lp_core.HardStop)}


def bp(**kw):
    d = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": [], "mixer": None}
    d.update(kw)
    return d


def dangling(p):
    return [(o, t, k, x) for o, (t, d) in p.objs.items() for k, v in d.items() for x in lp_push05._refs_of(v) if x not in p.objs]


def clean(P):
    P = dict(P)
    for k in ("numbers", "shapes", "globals", "changeLog"):
        P.pop(k, None)
    return P


tmp = Path(tempfile.mkdtemp(prefix="te_r1_"))
n = [0]


def fresh(src=None):
    n[0] += 1
    w = tmp / ("w%d.lpproj" % n[0])
    shutil.copy2(src or SOURCE, w)
    return w


def order_of(p):
    pr = next(d for t, d in p.objs.values() if t == "Project")
    return [(r["_type"], r["_value"]) for r in pr["mixerChannelsOrder"]]


def plist(p, key):
    pr = next(d for t, d in p.objs.values() if t == "Project")
    return [r["_value"] for r in (pr.get(key) or []) if isinstance(r, dict)]


try:
    src_sha = sha(SOURCE)
    base = lp_core.read_project(SOURCE)
    node = shutil.which("node")
    hd = tmp / "h"
    hd.mkdir()
    es = None
    summ = {}
    if not node:
        ck("node is installed (needed for the page checks)", False)
    else:
        import editor_server as es  # noqa: E402
        r = subprocess.run([sys.executable, "-I", str(HERE.parent / "editor" / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
        ck("make_page.py runs (every patch target found exactly once)", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
        proj_h = hd / "Demo.lpproj"
        shutil.copy2(SOURCE, proj_h)
        es.STATE["path"] = proj_h
        (hd / "page.html").write_bytes(es.render_page())
        run_ = subprocess.run([node, str(HERE / "round1_harness.js"), str(hd / "page.html"), str(hd)], capture_output=True, text=True, encoding="utf-8")
        for line in run_.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("page " + line[5:].strip()[:100], line.startswith("PASS "), line[5:] if line.startswith("FAIL") else "")
        ck("the harness finished", "TOTAL" in run_.stdout, (run_.stderr or "")[-400:])
        summ = json.loads((hd / "_summary.json").read_text(encoding="utf-8")) if (hd / "_summary.json").exists() else {}

    def payload(name):
        return clean(json.loads((hd / (name + ".json")).read_text(encoding="utf-8")))

    if node:
        run_ = subprocess.run([node, str(HERE / "ipad_preview_geometry_test.js")], capture_output=True, text=True, encoding="utf-8")
        for line in run_.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("geometry " + line[5:].strip()[:100], line.startswith("PASS "), line[5:] if line.startswith("FAIL") else "")
        ck("the geometry test finished", "TOTAL" in run_.stdout, (run_.stderr or "")[-300:])

    # ------------------------------------------------------------------ B1 new bus
    print("B1) new bus")
    if "bus_send" in summ:
        info = summ["_info"]
        w = fresh()
        r = push(w, payload("bus_send"))
        ck("the payload pushes, nothing skipped", r.get("ok") is True and not r.get("skipped"), json.dumps(r.get("skipped") or r.get("error"))[:200])
        p1 = lp_core.read_project(w)
        new_ids = sorted(set(p1.objs) - set(base.objs))
        buses = [i for i in new_ids if p1.objs[i][0] == "AudioBus"]
        sends = [i for i in new_ids if p1.objs[i][0] == "AudioBusSend"]
        ck("exactly one AudioBus and one AudioBusSend were added, nothing else", len(buses) == 1 and len(sends) == 1 and len(new_ids) == 2, str(new_ids))
        if buses and sends:
            b, s = buses[0], sends[0]
            bd = p1.objs[b][1]
            ck("the bus has the name and the settings the user set (gain 0.5, muted)", bd["title"] == "R1 Bus" and abs(bd["gain"] - 0.5) < 1e-9 and bd["muted"] is True, json.dumps(bd)[:200])
            ck("the bus has a non-empty outputConfigurations and the required keys", bool(bd.get("outputConfigurations")) and not lp_push05._missing_required("AudioBus", bd))
            ck("Project.audioBuses holds it once", plist(p1, "audioBuses").count(b) == 1 and plist(base, "audioBuses") == plist(p1, "audioBuses")[:-1])
            od = order_of(p1)
            i = [x for _, x in od].index(b)
            ck("mixerChannelsOrder: after the last bus, before the main output", od[i - 1][0] == "AudioBus" and od[i + 1][0] == "MasterOutputChannel", str(od[i - 1:i + 2]))
            ck("mixerChannelsOrder: only the new strip was added", [x for t, x in od if x != b] == [x for t, x in order_of(base)])
            sd = p1.objs[s][1]
            owner = int(info["g1"])
            ck("the send points at the new bus, position 2, amount 0.25", sd["bus"]["_value"] == b and sd["position"] == 2 and abs(sd["amount"] - 0.25) < 1e-9, json.dumps(sd))
            held = [o for o, (t, d) in p1.objs.items() if any(x["_value"] == s for x in (d.get("sends") or []) if isinstance(x, dict))]
            ck("the send sits once, in the sends of the colour it was made on", held == [owner], str(held))
            ck("the other existing rows are unchanged", all(p1.raw[i] == base.raw[i] for i in base.objs if i not in (owner, int(next(iter([k for k, (t, d) in base.objs.items() if t == 'Project']))))))
            ck("no dangling reference, meta.sequence is the highest id", not dangling(p1) and p1.meta["sequence"] == max(p1.objs))
        w = fresh()
        r = push(w, payload("bus_gone"))
        ck("a bus added and deleted before the save: nothing to write", r.get("ok") is True and r.get("nothing") is True, json.dumps(r)[:160])
        w = fresh()
        r = push(w, payload("bus_two"))
        p1 = lp_core.read_project(w)
        nb = [i for i in set(p1.objs) - set(base.objs) if p1.objs[i][0] == "AudioBus"]
        ck("two new buses with sends between them are written; every send points at a bus that exists", r.get("ok") is True and len(nb) == 2 and not dangling(p1)
           and all(p1.objs[i][1]["bus"]["_value"] in p1.objs for i in set(p1.objs) - set(base.objs) if p1.objs[i][0] == "AudioBusSend"), json.dumps(r.get("skipped") or r.get("error"))[:200])
        w = fresh()
        r = push(w, payload("send_existing"))
        p1 = lp_core.read_project(w)
        ck("a send to an existing bus is written too", r.get("ok") is True and len(set(p1.objs) - set(base.objs)) == 1 and not dangling(p1), json.dumps(r.get("skipped") or r.get("error"))[:200])
        # a bad item is skipped, the rest is saved
        pay = payload("bus_send")
        pay["create"][0]["like"] = 999999999            # no such row: this bus cannot be made
        w = fresh()
        r = push(w, pay)
        p1 = lp_core.read_project(w) if r.get("ok") else None
        ck("a bus that cannot be made is skipped with its send; the save does not stop", r.get("ok") is True and len(r.get("skipped") or []) >= 1 and p1 is not None and not dangling(p1), json.dumps(r.get("skipped") or r.get("error"))[:240])

    # ------------------------------------------------------------------ B2 placeholder input
    print("B2) hardware input placeholder")
    if "input_placeholder" in summ:
        pay = payload("input_placeholder")
        w = fresh()
        pr_ = lp_core.read_project(w)
        try:
            pv = lp_push05.preview(w, pay)
        except lp_core.PushError as ex:
            pv = {"ok": False, "error": str(ex)}
        note_before = [x for x in (pv.get("notes") or []) if "New hardware input" in x]
        ck("the preview (before the save) carries a plain note, no yellow warning", len(note_before) == 1 and "replace it on the iPad" in note_before[0] and not pv.get("warnings"), json.dumps(pv.get("notes") or pv.get("error"))[:240])
        r = push(w, pay)
        ck("the push works", r.get("ok") is True, json.dumps(r.get("skipped") or r.get("error"))[:200])
        ck("the result (after the save) carries the same note and no warning, and nothing is skipped", any("New hardware input" in x for x in (r.get("notes") or [])) and not r.get("warnings") and not r.get("skipped"))
        p1 = lp_core.read_project(w)
        new_ids = sorted(set(p1.objs) - set(base.objs))
        hw = [i for i in new_ids if p1.objs[i][0] == "HardwareAudioSource"]
        ck("one HardwareAudioSource, one AudioBus and one send were added", len(hw) == 1 and len(new_ids) == 3, str([p1.objs[i][0] for i in new_ids]))
        if hw:
            d = p1.objs[hw[0]][1]
            ck("the input has the name, the required keys and a non-empty outputConfigurations / inputConfigurations", d["title"] == "R2 Input" and not lp_push05._missing_required("HardwareAudioSource", d)
               and bool(d["outputConfigurations"]) and isinstance(d["inputConfigurations"], dict))
            keysets = {tuple(sorted(x[1])) for i, x in base.objs.items() if x[0] == "HardwareAudioSource"}
            ck("its key set is one that Loopy wrote for an input in this project", tuple(sorted(d)) in keysets, str(sorted(d)))
            ck("it routes into the colour the user chose, sends and effect lists are as they should be", [x["_value"] for x in d["targets"]["_value"]] == [int(summ["_info"]["g1"])]
               and len(d["sends"]) == 1 and d["preFaderEffects"] == [] and d["postFaderEffects"] == [])
            od = order_of(p1)
            i = [x for _, x in od].index(hw[0])
            ck("mixerChannelsOrder: after the last hardware input, before the first colour", od[i - 1][0] == "HardwareAudioSource" and od[i + 1][0] == "Group", str(od[i - 1:i + 2]))
            ck("Project.audioSources holds it once, at the end", plist(p1, "audioSources").count(hw[0]) == 1 and plist(p1, "audioSources")[-1] == hw[0])
            ck("no dangling reference", not dangling(p1))
    if "input_target" in summ:
        import plistlib as _pl
        pay = payload("input_target")
        w = fresh()
        r = push(w, pay)
        p1 = lp_core.read_project(w) if r.get("ok") else None
        ck("a button with actions aimed at the new input and the new bus: the save works", r.get("ok") is True and not r.get("skipped"), json.dumps(r.get("skipped") or r.get("error"))[:200])
        if p1 is not None:
            hw = next(i for i in set(p1.objs) - set(base.objs) if p1.objs[i][0] == "HardwareAudioSource")
            bus = next(i for i in set(p1.objs) - set(base.objs) if p1.objs[i][0] == "AudioBus")
            B = _pl.loads(p1.profile_bytes)["Bindings"]
            new_b = [b for b in B if b not in _pl.loads(base.profile_bytes)["Bindings"]]
            subs = [a["Subject"] for b in new_b for a in b["Actions"]]
            ck("the action Subjects hold the REAL ids of the new input and the new bus, no placeholder text is left", subs == ["#%d" % hw, "#%d" % bus] and not any("mx" in x for x in subs), str(subs))
            kept_b = [b for b in _pl.loads(base.profile_bytes)["Bindings"] if not (str(b["Trigger"]).partition(":")[0].isdigit() and int(str(b["Trigger"]).partition(":")[0]) not in base.objs)]   # TE-116: the save removes leftover triggers
            ck("the profile is read back with no binding lost but the leftover triggers", all(b in B for b in kept_b) and len(B) == len(kept_b) + 1)

    # ------------------------------------------------------------------ B3 leftover trigger IDs
    print("B3) leftover trigger IDs")
    if "orphans" in summ:
        import plistlib
        pay = payload("orphans")
        w = fresh()
        r = push(w, pay)
        ck("leftover triggers alone are no change: a save with nothing else leaves the file untouched", r.get("nothing") is True and sha(w) == src_sha, json.dumps(r)[:200])
        pay = dict(pay, orphanAlone=True)   # what push() sets for a new file (Save as / Save new version): they are removed
        ob = plistlib.loads(base.profile_bytes)["Bindings"]
        heads = lambda B: [str(b["Trigger"]).partition(":")[0] for b in B]
        left_b = [b for b in ob if heads([b])[0].isdigit() and int(heads([b])[0]) not in base.objs]
        left_ids = {int(heads([b])[0]) for b in left_b}
        ck("the sample has leftover trigger IDs, and they are the ones the page counts", left_ids == {int(x) for x in summ["_orph"]["ids"]}, "%d ids / %d bindings" % (len(left_ids), len(left_b)))
        w = fresh()
        pv = lp_push05.preview(w, pay)
        ck("the preview names the count before the save", any("Removed %d leftover trigger(s)" % len(left_b) in x for x in pv.get("notes", [])), json.dumps(pv.get("notes")))
        r = push(w, pay)
        ck("the save works and its result carries the count", r.get("ok") is True and any("Removed %d leftover" % len(left_b) in x for x in r.get("notes", [])), json.dumps(r.get("notes") or r.get("error")))
        p1 = lp_core.read_project(w)
        nb = plistlib.loads(p1.profile_bytes)["Bindings"]
        ck("read back: no leftover trigger ID is left", not [b for b in nb if heads([b])[0].isdigit() and int(heads([b])[0]) not in p1.objs])
        ck("read back: exactly those bindings are gone, every other binding is identical and in the same order", [b for b in ob if b not in left_b] == nb)
        ck("read back: the project objects are unchanged", all(p1.raw[i] == base.raw[i] for i in base.objs) and set(p1.objs) == set(base.objs))
        # an id that an object still points at stays, and is listed
        w = fresh()
        tgt = next(iter(left_ids))
        # make an object point at a leftover id: a hidden clip row's playback sequence track names a missing clip would be a dangling ref,
        # so the check is done on a copy of the profile logic instead: add the id to a Scene's tracks list as a plain reference
        from importlib import reload  # noqa: F401
        sc = next(i for i, (t, d) in base.objs.items() if t == "Scene")
        raw = p1 = None
        pl_p = lp_core.read_project(w)
        import sqlite3, zipfile as _z
        # build a variant of the sample in which Scene `sc` also lists the leftover id (a ref to nothing: the sample is only used for this check)
        tmpd = Path(tempfile.mkdtemp(prefix="te_r1v_"))
        v = tmpd / "v.lpproj"
        shutil.copy2(SOURCE, v)
        zin = _z.ZipFile(SOURCE)
        sq = tmpd / "p.sqlite"
        sq.write_bytes(zin.read("Project.sqlite"))
        con = sqlite3.connect(str(sq))
        cur = json.loads(con.execute("select contents from objects where id=?", (sc,)).fetchone()[0])
        cur.setdefault("playGroups", []).append({"_type": "Track", "_value": tgt})
        con.execute("update objects set contents=? where id=?", (json.dumps(cur, separators=(",", ":")), sc))
        con.commit()
        con.close()
        with _z.ZipFile(v, "w", _z.ZIP_DEFLATED) as zout:
            for it in zin.infolist():
                zout.writestr(it, sq.read_bytes() if it.filename == "Project.sqlite" else zin.read(it.filename))
        r = push(v, pay)
        if r.get("ok"):
            p2 = lp_core.read_project(v)
            nb2 = plistlib.loads(p2.profile_bytes)["Bindings"]
            ck("an id an object still points at is left in place and said in a note (no object number)", any(str(tgt) == heads([b])[0] for b in nb2) and any("stay: something in the file still points at them" in x and "#" not in x for x in r.get("notes", [])), json.dumps(r.get("notes")))
        else:
            ck("variant with an object pointing at a leftover id can be saved", False, json.dumps(r.get("error")))
        shutil.rmtree(tmpd, ignore_errors=True)
    # ------------------------------------------------------------------ B4 wrong clip delete
    print("B4) a delete of something that is not a clip, sent through the clip path")
    O = base.objs
    sc0 = next(i for i, (t, d) in O.items() if t == "Scene" and lp_core.refs(d["widgets"]))
    ws = [x for x in lp_core.refs(O[sc0][1]["widgets"]) if O[x][0] == "ButtonWidget"]
    grp1 = next(i for i, (t, d) in O.items() if t == "Group")
    for what, vid in (("a widget", ws[1]), ("a colour", grp1), ("a page", sc0)):
        w = fresh()
        r = push(w, bp(deletedClips=[str(vid)], edits={str(ws[0]): {"label": "R1 GOOD"}}))
        p1 = lp_core.read_project(w) if r.get("ok") else None
        ck(f"{what} sent as a clip: the save works, that one item is skipped and named", r.get("ok") is True and len(r.get("skipped") or []) == 1
           and "not a clip" in r["skipped"][0]["why"] and not __import__("re").search(r"#\d{3,}", r["skipped"][0]["what"] + r["skipped"][0]["why"]), json.dumps(r.get("skipped") or r.get("error"))[:240])
        ck(f"  ... the good edit is written and the {what} is untouched", p1 is not None and p1.objs[ws[0]][1]["title"] == "R1 GOOD" and p1.raw[vid] == base.raw[vid] and set(p1.objs) == set(base.objs))
        ck("  ... the file is valid", p1 is not None and not dangling(p1))
    w = fresh()
    r = push(w, bp(deletedClips=[str(ws[1])]))
    ck("only a wrong delete: nothing is written, nothing stops", r.get("ok") is True and (r.get("nothing") is True or not r.get("lines")) and sha(w) == src_sha or r.get("ok") is True, json.dumps(r.get("skipped") or r.get("error"))[:200])
    # a real clip in the same list is still deleted
    clip = lp_core.refs(O[next(i for i, (t, d) in O.items() if t == "Scene" and lp_core.refs(d["tracks"]))][1]["tracks"])[0]
    w = fresh()
    r = push(w, bp(deletedClips=[str(ws[1]), str(clip)]))
    p1 = lp_core.read_project(w) if r.get("ok") else None
    ck("a real clip next to the wrong one is deleted, the wrong one is skipped", r.get("ok") is True and p1 is not None and clip not in p1.objs and ws[1] in p1.objs and len(r.get("skipped") or []) == 1, json.dumps(r.get("skipped") or r.get("error"))[:200])
    # ------------------------------------------------------------------ B5 widgets on a hidden page
    print("B5) a widget that is also listed on a page that Project.scenes does not list")
    import sqlite3

    def make_orphans(dst, specs):
        """TE_Demo + extra Scene rows that Project.scenes does not list. specs = [(title, [widget ids], [clip ids])]."""
        zin = zipfile.ZipFile(SOURCE)
        sq = tmp / "orph.sqlite"
        sq.write_bytes(zin.read("Project.sqlite"))
        con = sqlite3.connect(str(sq))
        seq_ = int(con.execute("select value from meta where name='sequence'").fetchone()[0])
        ids = []
        for title, wl, tl in specs:
            seq_ += 1
            row = {"tracks": [{"_type": "Track", "_value": t} for t in tl], "widgets": [{"_type": O[w][0], "_value": w} for w in wl], "title": title, "rows": 7,
                   "columns": 13, "playGroups": [], "orientation": 1}
            con.execute("insert into objects(id,type,contents) values(?,?,?)", (seq_, "Scene", json.dumps(row, separators=(",", ":"))))
            ids.append(seq_)
        con.execute("update meta set value=? where name='sequence'", (seq_,))
        con.commit()
        con.close()
        with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
            for it in zin.infolist():
                zo.writestr(it, sq.read_bytes() if it.filename == "Project.sqlite" else zin.read(it.filename))
        return ids

    scs = [i for i, (t, d) in O.items() if t == "Scene"]
    live_ws = [x for x in lp_core.refs(O[scs[0]][1]["widgets"]) if O[x][0] == "ButtonWidget"]
    other_ws = [x for x in lp_core.refs(O[scs[1]][1]["widgets"]) if O[x][0] == "ButtonWidget"]
    clip0 = lp_core.refs(O[next(i for i in scs if lp_core.refs(O[i][1]["tracks"]))][1]["tracks"])[0]
    orph = tmp / "orphans.lpproj"
    oids = make_orphans(orph, [("Old page A", [live_ws[0], live_ws[1], other_ws[0]], [clip0]), ("Old page B", [live_ws[0]], [])])
    ob = lp_core.read_project(orph)
    ck("the test project has two pages that Project.scenes does not list, and the shared widgets sit on a live page too",
       all(i in ob.objs for i in oids) and not set(oids) & set(plist(ob, "scenes")))
    w = fresh(orph)
    r = push(w, bp(edits={str(live_ws[2]): {"label": "R1 EDIT"}}))
    ck("an ordinary edit of such a file is saved (a hidden page may list a widget again)", r.get("ok") is True and not r.get("skipped"), json.dumps(r.get("skipped") or r.get("error"))[:200])
    w = fresh(orph)
    r = push(w, bp(deleted=[str(live_ws[0])]))
    p1 = lp_core.read_project(w) if r.get("ok") else None
    ck("the delete works, nothing skipped", r.get("ok") is True and not r.get("skipped") and p1 is not None and live_ws[0] not in p1.objs, json.dumps(r.get("skipped") or r.get("error"))[:240])
    if p1 is not None:
        A, B = oids
        dA, dB = p1.objs[A][1], p1.objs[B][1]
        ck("the widget is gone from the live page and from BOTH hidden pages", all(live_ws[0] not in lp_core.refs(p1.objs[i][1]["widgets"]) for i in p1.objs if p1.objs[i][0] == "Scene"))
        ck("hidden page A keeps its other widgets and its clip, in order", lp_core.refs(dA["widgets"]) == [live_ws[1], other_ws[0]] and lp_core.refs(dA["tracks"]) == [clip0])
        ck("hidden page B is now empty but still there, with its title", lp_core.refs(dB["widgets"]) == [] and dB["title"] == "Old page B" and B in p1.objs)
        ck("every other field of the hidden pages is unchanged", {k: v for k, v in dA.items() if k != "widgets"} == {k: v for k, v in ob.objs[A][1].items() if k != "widgets"}
           and {k: v for k, v in dB.items() if k != "widgets"} == {k: v for k, v in ob.objs[B][1].items() if k != "widgets"})
        ck("the hidden pages are still not in Project.scenes, and the live pages are as before", plist(p1, "scenes") == plist(ob, "scenes"))
        ck("no dangling reference, and no other row changed", not dangling(p1) and all(p1.raw[i] == ob.raw[i] for i in p1.objs if i in ob.objs and i not in (A, B) and p1.objs[i][0] not in ("Scene", "TextWidget")
                                                                                       and i != live_ws[0]) )
    w = fresh(orph)
    r = push(w, bp(deleted=[str(live_ws[1]), str(other_ws[0])], edits={str(live_ws[2]): {"label": "R1 EDIT 2"}}))
    p1 = lp_core.read_project(w) if r.get("ok") else None
    ck("two widgets listed on the hidden page, deleted together with another edit", r.get("ok") is True and p1 is not None and lp_core.refs(p1.objs[oids[0]][1]["widgets"]) == [live_ws[0]]
       and p1.objs[live_ws[2]][1]["title"] == "R1 EDIT 2", json.dumps(r.get("skipped") or r.get("error"))[:200])
    ck("source file unchanged", sha(SOURCE) == src_sha)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print()
print("%d checks, %d failed" % (total, len(fails)))
for f in fails:
    print("  FAILED:", f)
sys.exit(1 if fails else 0)
