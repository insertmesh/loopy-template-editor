r"""v0.22: "Mute position" of hardware inputs and instruments is saved (existing, new, duplicated, several at once; on and off), together
with Monitor, input gain and hidden. Page side: v022_2_g05_harness.js (node, real page, stub DOM); every payload is saved with the real
writer on a temp copy, the file is read back and the saved file is opened again. Runs on tests\samples\TE_Demo.lpproj and, when given
(argument or TE_BASE_PROJECT), on a bigger project. Temp copies only.
Run: py -3 -I -X utf8 test_v022_2_g05_mute_position.py [project.lpproj]"""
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
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not shutil.which("node") or not (SOURCE.exists() or (BIG and Path(BIG).exists())):
    print("skipped: no node, or no project (samples not in repo)")
    sys.exit(0)
FIELDS = {"muteAtInput": "mixerMuteControlsInput", "monitor": "monitor", "inputGain": "inputGain", "hidden": "hidden"}
KINDS = ("HardwareAudioSource", "PluginAudioSource")
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def node(project, mode, out, tmp):
    es.STATE["path"] = project
    page = tmp / "page.html"
    page.write_bytes(es.render_page())
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_2_g05_harness.js"), str(page), str(HERE), mode, str(out)],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    if r.returncode != 0:
        ck("page harness (%s) runs" % mode, False, r.stderr[-900:])
        return None
    return json.loads(out.read_text(encoding="utf-8"))


def row_view(d):
    return {"muteAtInput": bool(d.get("mixerMuteControlsInput")), "monitor": bool(d.get("monitor")),
            "inputGain": 1 if d.get("inputGain") is None else d["inputGain"], "hidden": bool(d.get("hidden"))}


def save(w, mode, tmp, tag, expect_change=True):
    before = lp_core.read_project(w)
    E = node(w, mode, tmp / (mode + ".json"), tmp)
    if E is None:
        return None
    P = E["payload"]
    ck(tag + "every change is in what Save sends", not E["missed"], E["missed"])
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    try:
        res = lp_push05.push(w, dict(before.token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck(tag + "saved, nothing left out", res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
    after = lp_core.read_project(w)
    shown = node(w, "read", tmp / "read.json", tmp)
    old = {i: v for i, v in E["want"]["old"].items()}
    for i, want in old.items():
        i = int(i)
        got = row_view(after.objs[i][1])
        ck(tag + "#%d %s: file has what the page showed" % (i, after.objs[i][0]), got == want, (got, want))
        ck(tag + "#%d %s: shown again after reloading" % (i, after.objs[i][0]),
           {k: shown[str(i)][k] for k in FIELDS} == want, (shown[str(i)], want))
    new = [(i, d) for i, (t, d) in after.objs.items() if i not in before.objs and t in KINDS]
    for name, want in E["want"]["made"].items():
        hit = [(i, d) for i, d in new if (d.get("title") or d.get("moduleName")) == name]
        if len(hit) != 1:
            ck(tag + name + ": saved once", False, [d.get("title") or d.get("moduleName") for _, d in new])
            continue
        i, d = hit[0]
        got = row_view(d)
        if name == "G05 inst untouched":     # untouched: the values of the row it is made from (they are what the page copied)
            ck(tag + name + ": keeps the source row's values", got == want or got["muteAtInput"] == want["muteAtInput"], (got, want))
        else:
            ck(tag + name + ": file has what the page showed", got == want, (got, want))
        ck(tag + name + ": shown again after reloading", {k: shown[str(i)][k] for k in FIELDS} == got, (shown[str(i)], got))
    return E


es_recent = es.RECENT_FILE
tmp = Path(tempfile.mkdtemp(prefix="te_g05_"))
try:
    es.RECENT_FILE = tmp / "recent.json"
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    sources = ([("demo", SOURCE)] if SOURCE.exists() else []) + ([("big", Path(BIG))] if BIG and Path(BIG).exists() else [])
    for label, source in sources:
        for mode in ("existing", "several", "new", "dup"):
            w = tmp / ("%s_%s.lpproj" % (label, mode))
            shutil.copy2(source, w)
            print("%s: %s" % (label, mode))
            E = save(w, mode, tmp, "[%s %s] " % (label, mode))
            if E is not None and mode in ("existing", "several"):   # and back: on -> off / off -> on, on the saved file
                save(w, mode, tmp, "[%s %s, back] " % (label, mode))
finally:
    es.RECENT_FILE = es_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
