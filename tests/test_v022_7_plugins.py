r"""v0.22.007: the Plugins window (New Plugin, parameter names, "New", several at once). Library files: a temporary plugins folder;
the project: a temporary copy. Page side: v022_7_plugins_harness.js.
Run: py -3 -I -X utf8 test_v022_7_plugins.py   (project: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import make_mixer_js  # noqa: E402
import plugin_lib  # noqa: E402

BIG = os.environ.get("TE_BASE_PROJECT", "")
SOURCE = Path(BIG) if BIG and Path(BIG).exists() else HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


if not SOURCE.exists():
    print("skipped: no project (samples not in repo)")
    sys.exit(0)
tmp = Path(tempfile.mkdtemp(prefix="te_v022_7_"))
real_recent, old_env = es.RECENT_FILE, os.environ.get("TE_PLUGIN_DIR")
try:
    lib = tmp / "plugins"
    shutil.copytree(HERE.parent / "plugins", lib)
    os.environ["TE_PLUGIN_DIR"] = str(lib)
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "Test.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    mf = lib / "library_meta.json"
    meta = json.loads(mf.read_text(encoding="utf-8"))
    for k in ("params", "start", "new"):
        meta.pop(k, None)
    mf.write_text(json.dumps(meta), encoding="utf-8")
    pd = plugin_lib.page_data(proj)
    ck("an old meta file without the new keys loads", pd["entries"] and pd["params"] == {} and pd["start"] == {} and pd["new"] == [])
    fixed = (lib / "PLUGIN_LIBRARY.json").read_bytes()

    # a plugin of the project with a parameter list, taken out of the library: "unknown"
    objs, res = plugin_lib.read_file(proj)
    info = plugin_lib.identify(objs, res)
    oid = next(i for i in sorted(info) if info[i]["ok"] and info[i]["type"] == "fx" and len(make_mixer_js.param_ids(*objs[i], res)[1]) > 1)
    pid = plugin_lib._plugin_id(info[oid])
    for e in plugin_lib.load()["entries"]:
        if plugin_lib._plugin_id(e) == pid:
            plugin_lib.remove_entry(e["key"])
    before = {f.name: f.read_bytes() for f in lib.glob("*.json")}
    r = es.plugins_api("capture", {"source": "open", "list": True})
    u = [x for x in r["unknown"] if x["id"] == oid or plugin_lib._plugin_id(info[x["id"]]) == pid]
    ck("New Plugin lists the unknown plugin once and writes nothing", len(u) == 1 and before == {f.name: f.read_bytes() for f in lib.glob("*.json")}, r)
    r = es.plugins_api("capture", {"source": "open", "take": u[0]["id"]})
    key = r["added"][0]["key"]
    ck("picking one adds only that one, marked New", len(r["added"]) == 1 and r["plugins"]["new"] == [key], r["added"])
    e = next(x for x in r["plugins"]["entries"] if x["key"] == key)
    ck("... the page data knows the project contains it and its parameters", e["inProject"] and len(e["filePars"]) > 1)

    if shutil.which("node"):
        m = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
        ck("make_page.py runs", m.returncode == 0, (m.stderr or "")[-300:])
        page = tmp / "page.html"
        page.write_bytes(es.render_page())
        h = subprocess.run([shutil.which("node"), str(HERE / "v022_7_plugins_harness.js"), str(page), str(HERE), key, str(oid)],
                           capture_output=True, text=True, encoding="utf-8", timeout=560)
        body, n = None, 0
        for line in h.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck(line[5:], line.startswith("PASS "))
                n += 1
            elif line.startswith("BODY "):
                body = json.loads(line[5:])
            else:
                print(line)
        ck("the page harness ran to its end", h.returncode == 0 and n >= 20, (n, h.stderr[-1500:]))
    else:
        body = {"key": key, "name": "My Plugin", "start": 1, "params": [{"file": e["filePars"][0], "name": "Typed Name"}]}

    r = es.plugins_api("save", body)
    disk = json.loads(mf.read_text(encoding="utf-8"))
    ck("Save to library: name, names and first position stored, New gone", r["ok"] and disk["names"][key] == "My Plugin" and disk["params"][pid][0]["name"] == "Typed Name"
       and disk["start"][pid] == 1 and disk["new"] == [], r.get("error"))
    r = es.plugins_api("save", dict(body, start=0))
    again = plugin_lib.page_data(proj)   # what a restarted server hands to the page
    ck("start 0 is kept, and everything survives a reload", r["ok"] and again["start"][pid] == 0 and again["params"][pid][0]["name"] == "Typed Name" and key not in again["new"])
    ck("an empty name is refused", not es.plugins_api("save", dict(body, name=" "))["ok"])

    def order():
        return [x["key"] for x in plugin_lib.load()["entries"]]
    was = order()
    capk = [x["key"] for x in plugin_lib.load()["entries"] if x["captured"]]
    picks = [was[0], capk[0], capk[len(capk) // 2], capk[-1]]
    picks = list(dict.fromkeys(picks))
    r = es.plugins_api("remove", {"keys": picks})
    ck("several are removed at once", r["ok"] and len(r["tokens"]) == len(picks) and not set(picks) & set(order()), r.get("error"))
    r = es.plugins_api("restore", {"tokens": r["tokens"]})
    ck("one Undo puts all of them back in the old order", r["ok"] and order() == was, (was, order()))
    kept = set((lib / "_removed").glob("*"))
    es.plugins_api("remove", {"key": key, "discard": True})
    ck("Cancel on a just added plugin removes it, no copy kept", key not in order() and set((lib / "_removed").glob("*")) <= kept)
    ck("PLUGIN_LIBRARY.json is never rewritten", fixed == (lib / "PLUGIN_LIBRARY.json").read_bytes())
finally:
    es.RECENT_FILE = real_recent
    os.environ.pop("TE_PLUGIN_DIR", None) if old_env is None else os.environ.__setitem__("TE_PLUGIN_DIR", old_env)
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
