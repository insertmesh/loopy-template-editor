r"""TE-148: the Archive of the plugin library. Archive and put back (saved, read back), capture from a file, an older meta file,
and on the page (v022_6_archive_harness.js) what is still offered, with the exception for what the project uses.
Works on a copy of the plugins folder; no project file is written.
Run: py -3 -I -X utf8 test_v022_6_archive.py [project]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
sys.path.insert(0, str(EDITOR / "lib"))
sys.path.insert(0, str(EDITOR))
import editor_server as es  # noqa: E402
import plugin_lib  # noqa: E402

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not SOURCE.exists():
    print("skipped: no project")
    sys.exit(0)
total = fails = 0


def check(name, ok, info=""):
    global total, fails
    total += 1
    fails += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  " + str(info)))


def archived(ident):
    return [e["archived"] for e in plugin_lib.load()["entries"] if e["identifier"] == ident]


real_recent = es.RECENT_FILE
with tempfile.TemporaryDirectory(prefix="te_v022_6a_") as tmp:
    tmp = Path(tmp)
    try:
        lib = tmp / "plugins"
        shutil.copytree(HERE.parent / "plugins", lib)
        os.environ["TE_PLUGIN_DIR"] = str(lib)
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / ("Arch" + SOURCE.suffix)
        shutil.copy2(SOURCE, w)
        es.STATE["path"] = w
        meta_file = lib / "library_meta.json"
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
        meta.pop("archived", None)
        meta_file.write_text(json.dumps(meta), encoding="utf-8")
        before = plugin_lib.load()["entries"]
        check("a meta file without the list loads, nothing is archived", before and not any(e["archived"] for e in before))
        pump = "AudioUnit.AuDa:aufx:Pump"
        picks = [pump, "AudioUnit.Bvlp:aufx:TwSh", "ParametricEq", "AudioUnit.AudG:aumu:Prim"]
        keys = [next((e["key"] for e in before if e["identifier"] == i), None) for i in picks]
        if None in keys:
            print("skipped: the library has no " + picks[keys.index(None)])
            sys.exit(0)
        r = es.plugins_api("archive", {"keys": keys[:1], "on": True})
        check("archive answers ok with the page data", r["ok"] and any(e["archived"] for e in r["plugins"]["entries"]), r.get("error"))
        check("every saved state of the plugin moves together", len(archived(pump)) > 1 and all(archived(pump)), archived(pump))
        check("no other plugin is archived", all(e["identifier"] == pump for e in plugin_lib.load()["entries"] if e["archived"]))
        check("no entry is gone", len(plugin_lib.load()["entries"]) == len(before))
        saved = json.loads(meta_file.read_text(encoding="utf-8"))
        check("saved as a new list, the other meta data kept", saved["archived"] == ["fx|" + pump.lower()]
              and all(saved.get(k) == v for k, v in meta.items()), saved.get("archived"))
        cap = plugin_lib.capture(w)
        check("Capture from this file does not bring it back", cap["ok"] and all(archived(pump)), archived(pump))
        es.plugins_api("meta", {"kind": "names", "key": keys[0], "value": "My Pump"})
        check("saving a name keeps the list", all(archived(pump)))
        es.plugins_api("archive", {"keys": keys[:1], "on": False})
        check("put back: active again", not any(archived(pump)), archived(pump))
        r = es.plugins_api("archive", {"keys": ["no_such_key"], "on": True})
        check("an unknown key is refused", not r["ok"])
        es.plugins_api("archive", {"keys": keys, "on": True})
        check("several at once, and read again from the files", all(all(archived(i)) for i in picks))
        if shutil.which("node"):
            html = es.render_page().decode("utf-8")   # a fresh page = what a restarted server serves
            gate = 'if (!root.classList.contains("on")) return;\n    root.querySelectorAll("[data-v]")'
            html = html.replace("\r\n", "\n")
            check("the test can draw the Plugins page", gate in html)
            page = tmp / "page.html"
            page.write_text(html.replace(gate, 'root.querySelectorAll("[data-v]")'), encoding="utf-8")
            r = subprocess.run([shutil.which("node"), str(HERE / "v022_6_archive_harness.js"), str(page), str(HERE)],
                               capture_output=True, text=True, encoding="utf-8", timeout=600)
            print(r.stdout)
            n = sum(x.startswith(("PASS ", "FAIL ")) for x in r.stdout.splitlines())
            total += n
            fails += sum(x.startswith("FAIL ") for x in r.stdout.splitlines())
            check("the page harness ran to its end", n > 0 and r.returncode == 0, r.stderr[-2000:])
    finally:
        es.RECENT_FILE = real_recent
        os.environ.pop("TE_PLUGIN_DIR", None)
print("\n%d checks, %d failed" % (total, fails))
sys.exit(1 if fails else 0)
