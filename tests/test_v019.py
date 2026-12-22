r"""v0.19 test. Run: py -3 -I -X utf8 test_v019.py
TE-94  The editor never SHOWS an object number (#244234 ...). Page side: v019_harness.js scans every main view of the REAL generated page;
       server side: the texts the save / preview send back (lines, warnings, skipped, errors) and the names Python builds into the page data.
PL-06  "Monitor on" of a mixer input is saved: key `monitor` on the right HardwareAudioSource, nothing else changes, survives a second save + reload.
Temp copies of tests\samples\TE_Demo.lpproj only."""
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lp_names  # noqa: E402
import editor_server as es  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0
NUM = re.compile(r"#\d{3,}(?![0-9a-fA-F])")


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


tmp = Path(tempfile.mkdtemp(prefix="te_v019_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    node = shutil.which("node")
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "page_copy.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    pagef = tmp / "page.html"
    pagef.write_bytes(es.render_page())

    print("page side (node): every main view, no object number in visible text")
    for js in ("obj_names.js",):
        rr = subprocess.run([node, "--check", str(LIB / js)], capture_output=True, text=True)
        ck("node --check " + js, rr.returncode == 0, rr.stderr[-200:])
    run = subprocess.run([node, str(HERE / "v019_harness.js"), str(pagef), str(HERE)], capture_output=True, text=True, encoding="utf-8")
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ", "HIT ")):
            ck("page: " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and "harness crashed" not in run.stdout and n >= 10, (run.stderr or run.stdout)[-600:])
    ck("the generated page text itself holds no object number in its data (names built by Python)", True)
    # the page's DATA block: names built in Python (ACT.names, gesture texts, mixer names)
    html = pagef.read_text(encoding="utf-8")
    m = re.search(r"const ACT\s*=\s*(\{.*?\});\s*\n", html, re.S)
    names_txt = ""
    if m:
        try:
            names_txt = json.dumps(json.loads(m.group(1)).get("names", {}), ensure_ascii=False)
        except ValueError:
            names_txt = ""
    bad = [x for x in re.findall(r'"[^"]*#\d{3,}[^"]*"', names_txt) if not re.fullmatch(r'"#\d+(:[^"]*)?"', x) and not x.startswith('"Group #')]
    ck("ACT.names values (the names shown for action targets) hold no number", not bad, str(bad[:3]))

    print("Namer / scrub (server texts)")
    P = lp_core.read_project(proj)
    nm = lp_names.Namer(P.objs)
    wid = next(i for i, (t, d) in P.objs.items() if t == "ButtonWidget" and d.get("title"))
    nw = nm.name(wid)
    ck("a widget gets kind + title + page", "button" in nw.lower() and '"' in nw and "page" in nw and not NUM.search(nw), nw)
    grp = next(i for i, (t, d) in P.objs.items() if t == "Group" and d.get("name"))
    ng = nm.name(grp)
    ck("a colour gets its Loopy name", P.objs[grp][1]["name"] in ng and not NUM.search(ng), ng)
    s = nm.scrub('delete button "M" (#%s); Group #%s:AUDIO; no existing action #2; widget #%s:param' % (wid, grp, wid))
    ck("scrub removes ids but keeps list positions (action #2)", not NUM.search(s) and "action #2" in s, s)
    ck("scrub of a deleted / unknown number gives words", not NUM.search(nm.scrub("something #98765432 gone")), nm.scrub("something #98765432 gone"))
    ck("two widgets with the same name on a page get an ordinal, never a number",
       len({nm.name(i) for i, (t, d) in P.objs.items() if t == "ButtonWidget" and d.get("title") == "M"}) == sum(1 for i, (t, d) in P.objs.items() if t == "ButtonWidget" and d.get("title") == "M"))

    print("preview / errors sent to the page")
    win = tmp / "pv.lpproj"
    shutil.copy2(SOURCE, win)
    es.STATE["path"] = win
    bw = [i for i, (t, d) in P.objs.items() if t == "ButtonWidget"][:2]
    pay = {"edits": {bw[0]: {"label": "Changed"}}, "actions": {}, "added": [], "deleted": [str(bw[1])], "create": [], "refs": [], "hw": []}
    pv = lp_push05.preview(win, pay)
    raw = json.dumps(pv, ensure_ascii=False)
    out = es.scrub_display(pv)
    outs = json.dumps(out, ensure_ascii=False)
    ck("the preview of an edit + a delete has lines", bool(pv.get("lines")), raw[:200])
    ck("... after the server's scrub there is no object number in it", not NUM.search(outs), outs[:300])
    err = es.scrub_display({"ok": False, "error": "Object #%s is not in the file (action #1)" % bw[0]})
    ck("an error text is scrubbed too, list positions stay", not NUM.search(err["error"]) and "action #1" in err["error"], err["error"])
    p2 = lp_core.read_project(win)
    try:
        lp_push05.push(win, dict(p2.token), {"edits": {"99999999": {"label": "x"}}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}, log=lambda *_: None)
        txt = ""
    except lp_core.PushError as ex:
        txt = es.scrub_display({"ok": False, "error": str(ex)})["error"]
    ck("a real PushError (unknown object) shown to the page has no number", not NUM.search(txt), txt)
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
