r"""v0.20: the rebuilt Problems tab. TE-118 three kinds, dot boxes, Fix all; TE-117 only on this page; TE-116 leftover triggers.
Run: py -3 -I -X utf8 test_v020_problems.py
Page side: v020_problems_harness.js (node, real page, stub DOM). Save side: real saves of temp copies of samples/TE_Demo.lpproj,
in which the actions of two existing objects are pointed at deleted ones (= ghosts). The sample has leftover triggers already."""
import plistlib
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
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_plist  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else extra))
    if not cond:
        fails.append(label)


def bindings(p):
    return plistlib.loads(p.profile_bytes)["Bindings"]


def widget_of(b):
    head = str(b["Trigger"]).partition(":")[0]
    return int(head) if head.isdigit() else None


def leftovers(p):
    return [b for b in bindings(p) if widget_of(b) is not None and widget_of(b) not in p.objs]


def dead(p):
    """Every object number an action of an existing widget points at that is no object of the file."""
    out = []
    for b in bindings(p):
        if widget_of(b) is not None and widget_of(b) not in p.objs:
            continue
        for a in b["Actions"]:
            for t in str(a.get("Subject", "")).split(","):
                head = t.strip().lstrip("Group ").lstrip("#").partition(":")[0]
                if "#" in t and head.isdigit() and int(head) not in p.objs:
                    out.append(int(head))
    return out


def make_ghosts(dst):
    p = lp_core.read_project(SOURCE)
    prof = plistlib.loads(p.profile_bytes)
    repl = {}
    for want, fake in (("Adjust Effect Parameter", 99999999), ("Audio Source Parameter", 99999998)):
        s = next(str(a["Subject"]) for b in prof["Bindings"] if widget_of(b) in p.objs for a in b["Actions"] if a["Identifier"] == want)
        repl[s.partition(":")[0]] = "#%d" % fake
    for b in prof["Bindings"]:
        if widget_of(b) not in p.objs:
            continue
        for a in b["Actions"]:
            head, sep, tail = str(a.get("Subject", "")).partition(":")
            if head in repl:
                a["Subject"] = repl[head] + sep + tail
    data = lp_plist.dumps(prof)
    data = data.encode("utf-8") if isinstance(data, str) else data
    zin = zipfile.ZipFile(SOURCE)
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
        for it in zin.infolist():
            zo.writestr(it, data if it.filename == lp_core.PROFILE else zin.read(it.filename))


def save(src, name, payload, tmp):
    w = tmp / (name + ".lpproj")
    shutil.copy2(src, w)
    p = lp_core.read_project(w)
    try:
        r = lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        r = {"ok": False, "error": str(ex)}
    return r, w


tmp = Path(tempfile.mkdtemp(prefix="te_v020_"))
real_recent = es.RECENT_FILE
node = shutil.which("node")
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    ck("node is installed", bool(node))
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "ghosts.lpproj"
    make_ghosts(proj)
    es.STATE["path"] = proj
    page = tmp / "page.html"
    page.write_bytes(es.render_page())
    print("page side (node)")
    run = subprocess.run([node, str(HERE / "v020_problems_harness.js"), str(page), str(HERE), str(tmp)], capture_output=True, text=True, encoding="utf-8", timeout=400)
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck(line[5:], line.startswith("PASS "), line)
            n += 1
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and n >= 30, (run.stderr or run.stdout)[-800:])

    print("real saves")
    import json
    p0 = lp_core.read_project(proj)
    left, gh = leftovers(p0), dead(p0)
    ck("the test project has leftover triggers and ghosts", len(left) > 0 and len(gh) > 0, (len(left), len(gh)))
    token_only = {"orphanTriggers": True}
    r, w = save(proj, "nothing", token_only, tmp)
    ck("leftover triggers alone are no change: a save with nothing else leaves the file untouched", r.get("nothing") is True and w.read_bytes() == proj.read_bytes(), str(r)[:200])
    oid = next(i for i, (t, d) in p0.objs.items() if t == "ButtonWidget")
    r, w = save(proj, "edit", {"orphanTriggers": True, "edits": {str(oid): {"label": "V020"}}}, tmp)
    ck("a save with one edit succeeds (its own check of the written file passed)", r.get("ok") is True and not r.get("skipped"), str(r.get("skipped") or r.get("error"))[:300])
    if r.get("ok"):
        p1 = lp_core.read_project(w)
        ck("... no leftover trigger is left", leftovers(p1) == [], len(leftovers(p1)))
        ck("... the ghosts are all still there", sorted(dead(p1)) == sorted(gh), (len(dead(p1)), len(gh)))
        ck("... and exactly the leftover bindings are gone", bindings(p1) == [b for b in bindings(p0) if b not in left])
    for name in ("remove", "replace"):
        f = tmp / (name + ".json")
        if not f.exists():
            ck("the page wrote a payload for " + name, False)
            continue
        r, w = save(proj, name, json.loads(f.read_text(encoding="utf-8")), tmp)
        ck("Fix all (%s): the save succeeds" % name, r.get("ok") is True and not r.get("skipped"), str(r.get("skipped") or r.get("error"))[:300])
        if r.get("ok"):
            p1 = lp_core.read_project(w)
            d1 = dead(p1)
            ck("... read back: %s, no leftover trigger" % ("no ghost left" if name == "remove" else "fewer ghosts"),
               leftovers(p1) == [] and (not d1 if name == "remove" else len(d1) < len(gh)), (len(d1), len(gh), len(leftovers(p1))))
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
