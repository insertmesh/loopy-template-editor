r"""2026-12-16 'Switch Control Profile' test. Run: py -3 -I -X utf8 test_switch_profile.py [project.lpproj]
Default source: tests\samples\TE_Demo.lpproj (a made-up Switch action is put on one widget); an optional project path (a real one with Switch actions on widgets)
is checked the same way, on every Switch action it has. Temp copies only; the sources are never changed.

1  Page side (node, stubbed page, made-up names): "Switch to" = Subject, "Switch off" = Parameters.List = ticked + target sorted by name; changing one never
   changes the other; no List until something is ticked; other parameters stay; Select all / none; names not in the project; the card html.
2  Save + reload: set target and list on a widget action, save, read the plist: only that action changed (Context, Action, timing byte for byte), the List is
   sorted with the target in it, a second save of the same state has nothing to write.
3  Rename and delete of a profile still update Subject and List (profile_ops.rewrite_refs).
4  Mixer "Monitor on" of hardware and plugin inputs is on the page's whitelist and is saved."""
import copy
import json
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import types
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "editor" / "lib"
sys.path.insert(0, str(LIB))
sys.path.insert(0, str(HERE.parent / "editor"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import lp_plist  # noqa: E402
import data_build  # noqa: E402
import profile_ops  # noqa: E402

_gen = subprocess.run([sys.executable, "-I", str(LIB / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
PAGE = HERE.parent / "editor" / "page" / "editor_core.template.html"
if _gen.returncode != 0 or not PAGE.exists():
    print("make_page.py failed: " + (_gen.stderr or _gen.stdout)[-300:])
    sys.exit(1)
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"
if not SOURCE.exists():
    print("skipped: samples not in repo (" + SOURCE.name + ")")
    sys.exit(0)
fails, total = [], 0
SW = "Switch Control Profile"
BASE = {"edits": {}, "actions": {}, "added": [], "deleted": [], "create": [], "refs": [], "hw": []}


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-118s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def prof(path):
    with zipfile.ZipFile(path) as z:
        return plistlib.loads(z.read(lp_core.PROFILE))["Bindings"]


def push(w, payload):
    p = lp_core.read_project(w)
    try:
        return lp_push05.push(w, dict(p.token), payload, log=lambda *_: None)
    except lp_core.PushError as ex:
        return {"ok": False, "error": str(ex)}


def eq(a, b):
    return lp_plist.strict_equal(a, b)


def actions_of(path):
    p, layout, actions, mixer, hw = data_build.build_all(path)
    t = actions.replace("<script>", "").replace("</script>", "")
    s = t[t.index("=", t.index("window.LP_ACTIONS")) + 1:].strip().rstrip(";")
    return json.loads(s.replace("-Infinity", "null"))["byObj"]


def profiles_of(path):
    return sorted(set(re.findall(r"Control Profiles/([^/]+)\.lpcontrolprofile", " ".join(lp_core.read_project(path).names))))


# 1 page side
node = shutil.which("node")
run = subprocess.run([node, str(HERE / "switch_profile_harness.js"), str(LIB), str(PAGE)], capture_output=True, text=True, encoding="utf-8")
for ln in run.stdout.splitlines():
    if ln.startswith(("PASS", "FAIL")):
        ck("[page] " + ln[5:], ln.startswith("PASS"))
ck("[page] node harness exit code 0", run.returncode == 0, (run.stderr or "")[-300:])

# 2 save + reload
tmp = Path(tempfile.mkdtemp(prefix="te_switch_"))
try:
    byobj = actions_of(SOURCE)
    profs = profiles_of(SOURCE)
    ck("the project has at least 3 profiles to work with", len(profs) >= 3, str(profs))
    real = [(u, b) for u, v in byobj.items() for b in v if any(a["act"] == SW for a in b["a"])]
    if real:     # a project with Switch actions on widgets (the real one): the same round trip on each
        cases = [(u, b, next(i for i, a in enumerate(b["a"]) if a["act"] == SW)) for u, b in real]
    else:        # the public sample: put a made-up Switch action (with a Context) on the first widget gesture
        u, b = next((u, b) for u, v in byobj.items() for b in v if b["a"] and u.isdigit())
        b = copy.deepcopy(b)
        b["a"].append({"n": len(b["a"]) + 1, "act": SW, "subj": profs[0], "t": "Sequential", "p": {"Context": 1}})
        cases = [(u, b, len(b["a"]) - 1)]
        w0 = tmp / "seed.lpproj"
        shutil.copy(SOURCE, w0)
        r = push(w0, dict(copy.deepcopy(BASE), actions={u: [b]}))
        ck("a made-up Switch action on a widget is saved", r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
        SOURCE2 = w0
        byobj = actions_of(w0)
    src = SOURCE if real else SOURCE2
    for n, (uid, bnd, idx) in enumerate(cases[:12]):
        cur = next(b for b in byobj[uid] if b["b"] == bnd["b"])
        whole = lambda x: [x if y["b"] == cur["b"] else y for y in copy.deepcopy(byobj[uid])]   # the widget's whole binding list, this one replaced
        new = copy.deepcopy(cur)
        a = new["a"][idx]
        had_list = "List" in a["p"]
        oldp = copy.deepcopy(a["p"])
        target = profs[-1] if a["subj"] != profs[-1] else profs[0]
        ticked = [x for x in profs if x not in (a["subj"], target)][:1]
        a["subj"] = target
        a["p"]["List"] = sorted(set(ticked + [target]))
        w = tmp / ("rt_%d.lpproj" % n)
        shutil.copy(src, w)
        before = prof(w)
        r = push(w, dict(copy.deepcopy(BASE), actions={uid: whole(new)}))
        ck("[#%d] set target and list: the save is accepted" % n, r.get("ok") is not False and not r.get("nothing"), str(r.get("error", ""))[:200])
        after = prof(w)
        ck("[#%d] still the same number of bindings" % n, len(before) == len(after))
        diff = [i for i in range(len(before)) if not eq(before[i], after[i])]
        ck("[#%d] only the edited widget's binding changed" % n, len(diff) == 1 and after[diff[0]]["Trigger"].startswith(uid + ":"), str(diff))
        acts_b = before[diff[0]]["Actions"] if diff else []
        acts_a = after[diff[0]]["Actions"] if diff else []
        ck("[#%d] ... and in it only this action (the others are byte for byte the same)" % n,
           len(acts_a) == len(acts_b) and all(eq(acts_a[i], acts_b[i]) for i in range(len(acts_a)) if i != idx), "")
        got = acts_a[idx] if len(acts_a) > idx else {}
        ck("[#%d] Subject = the target, List = ticked + target sorted by name" % n, got.get("Subject") == target and got["Parameters"]["List"] == sorted(set(ticked + [target])), str(got.get("Parameters")))
        rest = {k: v for k, v in got.get("Parameters", {}).items() if k != "List"}
        ck("[#%d] Context and the other parameters stay as they were" % n, all(eq(rest.get(k), v) for k, v in oldp.items() if k != "List") and set(rest) == set(k for k in oldp if k != "List"), str(rest))
        ck("[#%d] reloaded: the project reads back, and a second save of the same state has nothing to write" % n,
           lp_core.read_project(w) is not None and push(w, dict(copy.deepcopy(BASE), actions={uid: whole(new)})).get("nothing") is True)
        if not had_list:   # an action with no List keeps none when only the target changes
            only = copy.deepcopy(cur)
            only["a"][idx]["subj"] = target
            w2 = tmp / ("nolist_%d.lpproj" % n)
            shutil.copy(src, w2)
            push(w2, dict(copy.deepcopy(BASE), actions={uid: whole(only)}))
            g2 = prof(w2)
            ga = next(b for b in g2 if b.get("Trigger") == "%s:%s" % (uid, cur["g"]))["Actions"][idx]
            ck("[#%d] only the target changed: still no List in the file" % n, ga["Subject"] == target and "List" not in ga["Parameters"], str(ga["Parameters"]))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

# 3 rename / delete still follow
newb = [{"Trigger": "x:Press", "Actions": [{"Identifier": SW, "Subject": "A", "Parameters": {"List": ["A", "B"], "Context": 1}, "Timing": "Sequential"}]}]
ops = types.SimpleNamespace(renamed={"A": "A2"}, deleted=set())
n_ch = profile_ops.rewrite_refs(ops, copy.deepcopy(newb), newb, [None], set())
a0 = newb[0]["Actions"][0]
ck("rename: Subject and List follow, Context stays", n_ch == 1 and a0["Subject"] == "A2" and a0["Parameters"]["List"] == ["A2", "B"] and a0["Parameters"]["Context"] == 1, str(a0))
newb = [{"Trigger": "x:Press", "Actions": [{"Identifier": SW, "Subject": "A", "Parameters": {"List": ["A", "B"]}, "Timing": "Sequential"}]}]
ops = types.SimpleNamespace(renamed={}, deleted={"A"})
profile_ops.rewrite_refs(ops, copy.deepcopy(newb), newb, [None], set())
a0 = newb[0]["Actions"][0]
ck("delete: the deleted profile leaves Subject and List", a0["Subject"] == "B" and a0["Parameters"]["List"] == ["B"], str(a0))

# 4 monitor
page = PAGE.read_text(encoding="utf-8")
for t in ("HardwareAudioSource", "PluginAudioSource"):
    m = re.search(t + r":\[([^\]]*)\]", page[page.index("const MX_PATCH_TYPES"):])
    ck("page whitelist: %s accepts monitor" % t, bool(m) and '"monitor"' in m.group(1))
    ck("page whitelist: %s lists no key the writer refuses" % t, bool(m) and all(k.strip('"') in lp_push05.MX_PATCH_TYPES[t] for k in m.group(1).split(",")))
tmp = Path(tempfile.mkdtemp(prefix="te_mon_"))
try:
    p = lp_core.read_project(SOURCE)
    mixer = data_build.build_all(SOURCE)[3]
    ids = {t: re.findall(r'"(\d+)":\{[^{}]*?"t":"%s"[^{}]*?"monitor":false' % t, mixer) for t in ("HardwareAudioSource", "PluginAudioSource")}
    for t, L in ids.items():
        if not L:
            print("  (no %s in this project: its monitor save is not run)" % t)
            continue
        oid = L[0]
        w = tmp / (t + ".lpproj")
        shutil.copy(SOURCE, w)
        r = push(w, dict(copy.deepcopy(BASE), mixer={"p": {oid: {"monitor": True}}}))
        ck("[%s] Monitor on is saved" % t, r.get("ok") is not False and any("monitor False" in x for x in r.get("steps", [])), str(r.get("error", ""))[:200])
        ck("[%s] ... and reads back as on" % t, re.search(r'"%s":\{[^{}]*?"monitor":true' % oid, data_build.build_all(w)[3]) is not None)
        r2 = push(w, dict(copy.deepcopy(BASE), mixer={"p": {oid: {"monitor": True}}}))
        ck("[%s] ... and the same save again changes no object" % t, any("0 object(s) changed" in x for x in r2.get("steps", [])), str(r2.get("steps"))[:200])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
for f in fails:
    print("FAILED: " + f)
sys.exit(1 if fails else 0)
