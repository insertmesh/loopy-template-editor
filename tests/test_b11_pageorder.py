r"""Build 5, point 10: page order. Run: python -I -X utf8 tests\test_b11_pageorder.py
The editor sends payload["pageOrder"] (page ids, a new page by its uid); the writer reorders only Project.scenes.
Works on temp copies of tests\samples\TE_Demo.lpproj."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-90s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def proj_of(p):
    return next((i, d) for i, (t, d) in p.objs.items() if t == "Project")


def scenes(p):
    return lp_core.refs(proj_of(p)[1]["scenes"])


def title(p, sid):
    return p.objs[sid][1].get("title")


tmp = Path(tempfile.mkdtemp(prefix="te_b11_po_"))
try:
    w = tmp / "a.lpproj"
    shutil.copy2(SOURCE, w)
    p0 = lp_core.read_project(w)
    pid = proj_of(p0)[0]
    s0 = scenes(p0)
    base = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "deletedGroups": [], "mixer": None, "hw": []}
    ck("the demo project has at least 2 pages", len(s0) >= 2, str(len(s0)))

    # 1. existing pages: swap the first two
    order = [s0[1], s0[0]] + s0[2:]
    r = push(w, dict(base, pageOrder=order))
    ck("move an existing page: saved", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(w)
    ck("Project.scenes has the new order, same pages", scenes(p1) == order and sorted(scenes(p1)) == sorted(s0))
    ck("no other object changed except the project row", [i for i in p1.raw if i in p0.raw and p1.raw[i] != p0.raw[i]] == [pid])

    # 2. a new page created in the same save, put first; one existing page renamed and one more moved
    w2 = tmp / "b.lpproj"
    shutil.copy2(SOURCE, w2)
    pl = dict(base, create=[{"type": "Scene", "uid": "pg1", "json": {"tracks": [], "widgets": [], "playGroups": [], "title": "Moved New", "rows": 3, "columns": 5, "orientation": 1}}],
              refs=[{"id": pid, "key": "scenes", "op": "append", "ref": ["Scene", "pg1"]}],
              edits={str(s0[0]): {"label": "Renamed"}}, pageOrder=["pg1"] + [s0[-1]] + s0[:-1])
    r = push(w2, pl)
    ck("new page + rename + move in one save: saved", r.get("ok"), r.get("error", ""))
    p2 = lp_core.read_project(w2)
    sc2 = scenes(p2)
    ck("the new page is first, then the old last page, then the rest in order", len(sc2) == len(s0) + 1 and title(p2, sc2[0]) == "Moved New" and sc2[1] == s0[-1] and sc2[2:] == s0[:-1])
    ck("the rename landed on the right page", title(p2, s0[0]) == "Renamed")

    # 3. a page deleted in a later save together with a move; an id that is not a page is skipped and the rest still moves
    w3 = tmp / "c.lpproj"
    shutil.copy2(SOURCE, w3)
    r = push(w3, dict(base, create=[{"type": "Scene", "uid": "pgx", "json": {"tracks": [], "widgets": [], "playGroups": [], "title": "Spare", "rows": 3, "columns": 5, "orientation": 1}}],
                      refs=[{"id": pid, "key": "scenes", "op": "append", "ref": ["Scene", "pgx"]}]))
    p3a = lp_core.read_project(w3)
    spare = scenes(p3a)[-1]
    ck("a spare page for the delete test was made", r.get("ok") and title(p3a, spare) == "Spare", r.get("error", ""))
    r = push(w3, dict(base, deletedScenes=[spare], pageOrder=[s0[1], spare, s0[0]] + s0[2:] + [999999]))
    ck("delete + move in one save: saved", r.get("ok"), r.get("error", ""))
    p3 = lp_core.read_project(w3)
    ck("the deleted page is gone, the others follow the new order", scenes(p3) == [s0[1], s0[0]] + s0[2:])
    # 4. the same order again writes nothing new
    r = push(w, dict(base, pageOrder=order))
    ck("an order the file already has writes nothing", (not r.get("ok")) or r.get("nothing") or not r.get("changed", True), str({k: r.get(k) for k in ("ok", "nothing", "error")}))
    # 5. the server keeps and the resilient saver passes the key
    import editor_server  # noqa: E402
    import save_resilient  # noqa: E402
    ck("the server forwards pageOrder", "pageOrder" in editor_server.PAYLOAD_KEYS)
    ck("the resilient saver keeps pageOrder as an option", save_resilient.build(*save_resilient.split(p0, dict(base, pageOrder=order)))["pageOrder"] == order)
finally:
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
