r"""v0.22: stored values survive a save. Every action that was not edited keeps every value, sends stored as "Send N#<id>" included; an edited
action changes in the edited keys only; when a send moves, its actions follow it (new slot, the id of that slot).
Run: py -3 -I -X utf8 test_v022_3_save.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import plistlib
import re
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
import lp_core  # noqa: E402
import lp_plist  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not shutil.which("node") or not SOURCE.exists():
    print("skipped: no node, or no project")
    sys.exit(0)
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-115s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:900]))
    if not cond:
        fails.append(label)


def bindings(p):
    """{(profile, trigger, number): [actions]} of every controller profile of the project."""
    out = {}
    for name, data in [("main", p.profile_bytes)] + sorted(("/".join(k), v) for k, v in p.hw.items()):
        try:
            d = plistlib.loads(data)
        except Exception:
            d = lp_plist.loads(data.decode("utf-8"))
        seen = {}
        for b in d.get("Bindings", []):
            t = b.get("Trigger", "")
            seen[t] = seen.get(t, 0) + 1
            out[(name, t, seen[t])] = b.get("Actions", [])
    return out


def run(mode, w, tmp):
    es.STATE["path"] = w
    page = tmp / "page.html"
    page.write_bytes(es.render_page())
    out = tmp / (mode + ".json")
    r = subprocess.run([shutil.which("node"), str(HERE / "v022_3_save_harness.js"), str(page), str(HERE), mode, str(out)],
                       capture_output=True, text=True, encoding="utf-8", timeout=560)
    if r.returncode:
        ck("page harness (%s) runs" % mode, False, r.stderr[-900:])
        return None
    return json.loads(out.read_text(encoding="utf-8"))


def push(w, before, E):
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    try:
        res = lp_push05.push(w, dict(before.token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    ck("saved, nothing left out", res.get("ok") is True and not res.get("skipped"), res.get("skipped") or res)
    return lp_core.read_project(w)


def with_send_action(w, tmp):
    """The project as read; one without an action that names a send with its id gets two in this temporary copy first."""
    before = lp_core.read_project(w)
    E = run("mk", w, tmp)
    return push(w, before, E) if E and E["made"] else before


real_recent = es.RECENT_FILE
with tempfile.TemporaryDirectory(prefix="te_v022_3s_") as tmp:
    tmp = Path(tmp)
    try:
        es.RECENT_FILE = tmp / "recent.json"
        w = tmp / "Delay.lpproj"
        shutil.copy2(SOURCE, w)
        before = lp_core.read_project(w)
        E = run("delay", w, tmp)
        if E:
            ck("reading the option fields of every action changes nothing", not E["touched"], E["touched"][:5])
            after = push(w, before, E)
            a, b = bindings(before), bindings(after)
            edited, bad = 0, []
            for key, acts in a.items():
                new = b.get(key)
                if new is None or len(new) != len(acts):
                    bad.append((key, "binding or action count"))
                    continue
                for old, got in zip(acts, new):
                    if lp_plist.strict_equal(old, got):
                        continue
                    strip = lambda d: {k: v for k, v in d.items() if k not in ("Delay", "Delay Unit", "Time Quantum", "Time Quantum Flags")}
                    if got.get("Delay") == 3 and lp_plist.strict_equal(strip(old), strip(got)):
                        edited += 1
                    else:
                        bad.append((key, old, got))
            ck("every action keeps every value it was not asked to change", not bad, bad[:3])
            ck("the delay was written where it was set", edited > 0 or not E["edited"], (edited, len(E["edited"])))

        w = tmp / "Send.lpproj"
        shutil.copy2(SOURCE, w)
        before = with_send_action(w, tmp)
        E = run("send", w, tmp)
        if E and not E["moved"]:
            print("skipped: no action of this project names a send with its id")
        elif E:
            after = push(w, before, E)
            strip, n, to = E["moved"]["strip"], E["moved"]["from"], E["moved"]["to"]
            rows = [str(x) for x in lp_core.refs(before.objs[int(strip)][1]["sends"])]
            follow, wrong = 0, []
            a, b = bindings(before), bindings(after)
            for key, acts in a.items():
                for old, got in zip(acts, b.get(key, [])):
                    par = (old.get("Parameters") or {}).get("Parameter")
                    m = re.match(r"^Send (\d+)#(\d+)$", str(par))
                    if not m or not re.search(r"#%s\b" % strip, str(old.get("Subject"))) or int(m.group(1)) not in (n, to):
                        continue
                    new_n = to if int(m.group(1)) == n else n
                    want = "Send %d#%s" % (new_n, rows[new_n - 1])
                    follow += 1
                    if got["Parameters"]["Parameter"] != want:
                        wrong.append((key, par, got["Parameters"]["Parameter"], want))
            ck("the actions of a moved send follow it, with the id of its new slot", follow and not wrong, (follow, wrong[:4]))

        w = tmp / "Del.lpproj"
        shutil.copy2(SOURCE, w)
        before = with_send_action(w, tmp)
        E = run("del", w, tmp)
        if E and not E["removed"]:
            print("skipped: no action of this project names a send with its id")
        elif E:
            after = push(w, before, E)
            strip = E["removed"]["strip"]
            rows = [str(x) for x in lp_core.refs(before.objs[int(strip)][1]["sends"])]
            now = [str(x) for x in lp_core.refs(after.objs[int(strip)][1]["sends"])]
            pars = [str((x.get("Parameters") or {}).get("Parameter")) for acts in bindings(after).values() for x in acts
                    if re.search(r"#%s\b" % strip, str(x.get("Subject")))]
            gone = [p for p in pars if p.endswith("#" + rows[0])]
            wrong = [p for p in pars if re.match(r"^Send \d+#\d+$", p) and (p.split("#")[1] not in now or now.index(p.split("#")[1]) + 1 != int(p.split()[1].split("#")[0]))]
            ck("a deleted send takes its actions along; the others name their send's new slot and keep its id", not gone and not wrong, (rows, now, gone[:3], wrong[:3]))
    finally:
        es.RECENT_FILE = real_recent
print("%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
