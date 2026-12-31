r"""Find & replace: every replace of every Type, previewed, applied, undone, saved to a copy through the real writer, opened again and compared.
Run: py -3 -I -X utf8 test_v020_5_find.py [project]. Page side: v020_5_find_harness.js (node, real page, stub DOM).
The project is the argument, env TE_FIND_PROJECT, or tests/samples/TE_Demo.lpproj; only temp copies of it are written. Test actions are put into the
first copy and saved; every replace then starts from that saved file."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

cands = [sys.argv[1] if len(sys.argv) > 1 else None, os.environ.get("TE_FIND_PROJECT"), HERE / "samples" / "TE_Demo.lpproj"]
SOURCE = next((Path(c) for c in cands if c and Path(c).exists()), None)
if SOURCE is None:
    print("skipped: samples not in repo (TE_Demo.lpproj)")
    sys.exit(0)
SCENARIOS = ("action", "actiontoggle", "option", "widgetkind", "widgetname", "plugin", "target", "send", "parameter", "change", "move",
             "bndchannel", "bndnumber", "bndkind", "bndtarget", "midichannel", "midinumber", "mididest")
bad = total = 0


def ck(label, cond, extra=""):
    global bad, total
    total += 1
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label + ("" if cond else "   " + str(extra)[:600]))


tmp = Path(tempfile.mkdtemp(prefix="te_v020_5_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")


def render(project):
    es.STATE["path"] = project
    page = tmp / (project.stem + ".html")
    page.write_bytes(es.render_page())
    return page


def harness(page, mode):
    return subprocess.run([node, str(HERE / "v020_5_find_harness.js"), str(page), str(HERE), mode, str(tmp)], capture_output=True, text=True, encoding="utf-8", timeout=280)


def report(mode, run):
    global bad, total
    lines = [x for x in run.stdout.splitlines() if x.startswith(("PASS ", "FAIL ", "INFO "))]
    print("\n".join(lines))
    total += sum(not x.startswith("INFO ") for x in lines)
    bad += sum(x.startswith("FAIL ") for x in lines)
    if run.returncode not in (0, 1) or (run.returncode == 1 and not any(x.startswith("FAIL ") for x in lines)):
        ck(mode + ": the page harness finished", False, (run.stderr or run.stdout)[-800:])


def save(project, payload):
    p = lp_core.read_project(project)
    pay = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}
    pay.update({k: v for k, v in payload.items() if k in es.PAYLOAD_KEYS and v is not None})
    return lp_push05.push(project, dict(p.token), pay, log=lambda *_: None)


def dump_of(project):
    run = harness(render(project), "dump")
    line = next((x for x in run.stdout.splitlines() if x.startswith("DUMP ")), None)
    return json.loads(line[5:]) if line else {"errs": [(run.stderr or run.stdout)[-600:]], "d": None, "ghosts": -1}


def saved_as_previewed(name, start, ghosts):
    f = tmp / (name + ".json")
    if not f.exists():
        return
    s = json.loads(f.read_text(encoding="utf-8"))
    work = tmp / (name + ".lpproj")
    shutil.copy2(start, work)
    r = save(work, s["payload"])
    ck(name + ": saved to a copy, nothing skipped", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
    ck(name + ": no dangling references", not lp_push05._no_dangling(lp_core.read_project(work).objs))
    got = dump_of(work)
    diff = [(k, x, s["after"][k].get(x), (got["d"] or {}).get(k, {}).get(x)) for k in s["after"] for x in set(s["after"][k]) | set((got["d"] or {}).get(k, {}))
            if s["after"][k].get(x) != (got["d"] or {}).get(k, {}).get(x)]
    ck(name + ": opened again it is what the page showed, no new ghosts", not got["errs"] and not diff and got["ghosts"] == ghosts, [got["errs"], got["ghosts"], diff[:3]])


try:
    es.RECENT_FILE = tmp / "recent.json"
    first = tmp / "first.lpproj"
    shutil.copy2(SOURCE, first)
    report("prepare", harness(render(first), "prepare"))
    f = tmp / "prepare.json"
    if f.exists():
        base = tmp / "base.lpproj"
        shutil.copy2(first, base)
        prep = json.loads(f.read_text(encoding="utf-8"))
        r = save(base, prep["payload"])
        ck("prepare: the test actions are saved", r.get("ok") and not r.get("skipped"), r.get("error") or r.get("skipped"))
        page = render(base)
        ghosts = dump_of(base)["ghosts"]
        page = render(base)
        with ThreadPoolExecutor(3) as pool:
            runs = dict(zip(SCENARIOS + ("screen",), pool.map(lambda m: harness(page, m), SCENARIOS + ("screen",))))
        for name in SCENARIOS + ("screen",):
            report(name, runs[name])
        for name in SCENARIOS:          # one after the other: the server's page state is shared
            saved_as_previewed(name, base, ghosts)
    elif bad == 0:
        print("skipped: the project can't hold the test actions")
    print("\n%d checks, %d failed" % (total, bad))
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
sys.exit(1 if bad else 0)
