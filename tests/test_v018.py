r"""v0.18 test. Run: py -3 -I -X utf8 test_v018.py
TE-91  Deleting a page warns about GLOBAL controller profiles (they name pages by position): page harness v018_harness.js on the real generated page.
TE-92  A NEW Switch Control Profile action lists every project profile in Parameters.List: card (page harness) and a NEW page link written by lp_push05;
       an existing page link stays byte for byte; a retargeted existing link keeps its old behaviour.
Temp copies of tests\samples\TE_Demo.lpproj only."""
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
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import editor_server as es  # noqa: E402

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


tmp = Path(tempfile.mkdtemp(prefix="te_v018_"))
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    ck("make_page.py runs", r.returncode == 0 and r.stdout.startswith("ok"), (r.stderr or "")[-300:])
    node = shutil.which("node")
    es.RECENT_FILE = tmp / "recent.json"
    proj = tmp / "page_copy.lpproj"
    shutil.copy2(SOURCE, proj)
    es.STATE["path"] = proj
    pagef = tmp / "page.html"
    pagef.write_bytes(es.render_page())
    # ---- page side
    print("page side (node)")
    for js in ("page_order.js", "page_delete.js", "action_options_page.js"):
        rr = subprocess.run([node, "--check", str(LIB / js)], capture_output=True, text=True)
        ck("node --check " + js, rr.returncode == 0, rr.stderr[-200:])
    run = subprocess.run([node, str(HERE / "v018_harness.js"), str(pagef), str(HERE)], capture_output=True, text=True, encoding="utf-8")
    n = 0
    for line in run.stdout.splitlines():
        if line.startswith(("PASS ", "FAIL ")):
            ck("page: " + line[5:], line.startswith("PASS "), line)
            n += line.startswith("PASS ")
    ck("page harness finished and ran a real number of checks", run.returncode == 0 and "harness crashed" not in run.stdout and n >= 18, (run.stderr or run.stdout)[-600:])

    # ---- TE-92 page links written by lp_push05
    print("page links")

    def bindings(path):
        with zipfile.ZipFile(path) as z:
            return plistlib.loads(z.read(lp_core.PROFILE))["Bindings"]

    def push(w, hw):
        p = lp_core.read_project(w)
        try:
            return lp_push05.push(w, dict(p.token), {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": hw}, log=lambda *_: None)
        except lp_core.PushError as ex:
            return {"ok": False, "error": str(ex)}

    w = tmp / "links.lpproj"
    shutil.copy2(SOURCE, w)
    b0 = bindings(w)
    P = lp_core.read_project(w)
    profs = sorted({k[0] for k in P.hw})
    have = {str(b["Trigger"]).split(":", 1)[1] for b in b0 if str(b["Trigger"]).startswith("Select Scene:")}
    scenes = [str(i) for i, (t, d) in P.objs.items() if t == "Scene"]
    free = [s for s in scenes if s not in have]
    ck("the sample has a page without a link and >= 3 profiles", bool(free) and len(profs) >= 3, str(profs))
    first = next(b for b in b0 if str(b["Trigger"]).startswith("Select Scene:"))
    keep_scene = first["Trigger"].split(":", 1)[1]
    new_to = profs[1]
    r = push(w, [{"link": True, "scene": keep_scene, "prof": first["Actions"][0]["Subject"]}, {"link": True, "scene": free[0], "prof": new_to}])
    ck("the push is accepted", r.get("ok") is not False, str(r.get("error", ""))[:200])
    b1 = bindings(w)
    nb = next((b for b in b1 if b["Trigger"] == "Select Scene:" + free[0]), None)
    ck("a NEW page link is written", nb is not None)
    a = nb["Actions"][0] if nb else {}
    ck("... its List holds every project profile, target included, sorted by name", (a.get("Parameters") or {}).get("List") == profs, str(a))
    ck("... Context 1, Subject = the target, the other keys as before", a.get("Parameters", {}).get("Context") == 1 and a.get("Subject") == new_to
       and a.get("Identifier") == "Switch Control Profile" and a.get("Timing") == "Sequential" and a.get("Time Quantum Flags") == 2, str(a))
    ck("an existing page link (same profile) is byte for byte as it was, no List added", next(b for b in b1 if b["Trigger"] == first["Trigger"]) == first)
    ck("every other binding is untouched", [b for b in b1 if b["Trigger"] != "Select Scene:" + free[0]] == b0)
    # a second save of the same links changes nothing (the new link's List is kept as it is)
    r2 = push(w, [{"link": True, "scene": free[0], "prof": new_to}])
    ck("saving the same new link again has nothing to write", bool(r2.get("nothing")) or bindings(w) == b1, str(r2)[:200])
    # an existing link whose target changes: old behaviour (Context 1, no List added)
    r3 = push(w, [{"link": True, "scene": keep_scene, "prof": profs[-1] if profs[-1] != first["Actions"][0]["Subject"] else profs[0]}])
    ck("retargeting an existing link without a List does not add a List", r3.get("ok") is not False and "List" not in next(b for b in bindings(w) if b["Trigger"] == first["Trigger"])["Actions"][0]["Parameters"], str(r3)[:200])
    # retargeting the NEW link keeps the List it has
    r4 = push(w, [{"link": True, "scene": free[0], "prof": profs[2]}])
    a4 = next(b for b in bindings(w) if b["Trigger"] == "Select Scene:" + free[0])["Actions"][0]
    ck("retargeting the new link keeps its List and takes the new target", r4.get("ok") is not False and a4["Subject"] == profs[2] and a4["Parameters"].get("List") == profs, str(a4))
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
