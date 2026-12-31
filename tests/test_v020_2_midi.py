r"""TE-115: Find & replace, type MIDI, lists and replaces every MIDI destination and source a project has.
Run: py -3 -I -X utf8 test_v020_2_midi.py [more projects]. Page side: v020_2_midi_harness.js (node, real page, stub DOM).
Projects: the demo sample, the instrument project (env TE_BASE_PROJECT, else TEMPLATES/Base/Editor_Base.lpproj) and any given as argument or
in env TE_MIDI_PROJECT. For each: the files are counted here, the page must list and count the same; then replaced destinations are saved
through the real writer on a temp copy, read back from the controller profile, and the file is opened again. Temp copies only."""
import json
import os
import plistlib
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BASE = os.environ.get("TE_BASE_PROJECT") or str(HERE.parent.parent / "TEMPLATES" / "Base" / "Editor_Base.lpproj")
EXTRA = sys.argv[1:] + [x for x in [os.environ.get("TE_MIDI_PROJECT")] if x]
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def profiles(path):
    """[(file name, dict)] of the live controller profiles (save points left out)."""
    with zipfile.ZipFile(path) as z:
        return [(n.split("/")[-1], plistlib.loads(z.read(n))) for n in z.namelist()
                if n.endswith(".controllerprofile") and "Save Points/" not in n]


def count(path, tmp):
    """What the page has to show, read straight from the files."""
    with zipfile.ZipFile(path) as z:
        db = next(n for n in z.namelist() if n.endswith("Project.sqlite"))
        (tmp / "count.sqlite").write_bytes(z.read(db))
    c = sqlite3.connect(tmp / "count.sqlite")
    O = {str(i): (t, json.loads(s)) for i, t, s in c.execute("select id, type, contents from objects")}
    c.close()
    of = lambda *types: [d for t, d in O.values() if t in types]
    sends, recv = Counter(), Counter()
    for name, d in profiles(path):
        for b in d.get("Bindings", []):
            for a in b.get("Actions", []):
                if a.get("Identifier") == "Send MIDI" and a.get("Subject"):
                    sends[a["Subject"]] += 1
            if not name.startswith("Internal.") and str(b.get("Trigger", "")).split(":")[-1][:1] in "89bc":
                recv[d.get("Device Name")] += 1
    colours = {str(d["group"]["_value"]) for d in of("GroupMIDISource", "GroupMIDIDestination") if d.get("group")}
    return {"sends": sends, "recv": recv, "colours": sorted(k for k in colours if O.get(k, ("",))[0] == "Group"),
            "plugins": sorted({d["audioUnitIdentifier"] for d in of("PluginAudioSource", "PluginMIDISource") if d.get("audioUnitIdentifier")}),
            "ports": sorted("Endpoint:%s::%s" % (d["identifier"], d.get("title", "")) for d in of("CoreMIDIDestination")),
            "inputs": sorted(d.get("name", "") for d in of("CoreMIDISource"))}


def harness(pagef, mode, data, out, label):
    run = subprocess.run([node, str(HERE / "v020_2_midi_harness.js"), str(pagef), str(HERE), mode, str(data), str(out)],
                         capture_output=True, text=True, encoding="utf-8", timeout=280)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(label + ": " + line[5:], line.startswith("PASS "), line)
            n += 1
    ck(label + " " + mode + ": page harness finished", run.returncode == 0 and n >= 3, (run.stderr or run.stdout)[-800:])


def page_of(project, name):
    es.STATE["path"] = project
    f = tmp / (name + ".html")
    f.write_bytes(es.render_page())
    return f


tmp = Path(tempfile.mkdtemp(prefix="te_v020midi_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    todo = [("demo", SOURCE), ("base", Path(BASE))] + [("extra%d" % i, Path(p)) for i, p in enumerate(EXTRA)]
    for label, src in todo:
        if not src.exists():
            print("  skipped: " + src.name + " is not here")
            continue
        print(label + ": " + src.name)
        out = tmp / label
        out.mkdir()
        proj = out / "p.lpproj"
        shutil.copy2(src, proj)
        data = out / "data.json"
        data.write_text(json.dumps(count(proj, out)), encoding="utf-8")
        harness(page_of(proj, "page_" + label), "list", data, out, label)
        pay = json.loads((out / "payload.json").read_text(encoding="utf-8"))
        done = json.loads((out / "done.json").read_text(encoding="utf-8"))
        p = lp_core.read_project(proj)
        full = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
        full.update({k: v for k, v in pay.items() if k in es.PAYLOAD_KEYS and v is not None})
        res = lp_push05.push(proj, dict(p.token), full, log=lambda *_: None)
        ck(label + ": the writer accepts the new destinations", not res.get("nothing") and not res.get("skipped"), str(res)[:500])
        stored = Counter(a.get("Subject") for _, d in profiles(proj) for b in d.get("Bindings", []) for a in b.get("Actions", [])
                         if a.get("Identifier") == "Send MIDI")
        ck(label + ": the saved profile holds each new destination in that form", all(stored[d["subj"]] >= 1 for d in done),
           str((done, stored)))
        data2 = out / "data2.json"
        data2.write_text(json.dumps(count(proj, out)), encoding="utf-8")
        harness(page_of(proj, "page_re_" + label), "reopen", data2, out, label)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
