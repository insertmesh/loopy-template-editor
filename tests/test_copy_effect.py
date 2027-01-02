r"""Copy effect / Paste effect: every pasted effect is a new row with the settings and plugin state of the one that was copied, at the end of the row
of the target strip; the strips it came from stay. Run: py -3 -I -X utf8 test_copy_effect.py [project.lpproj]
Page side: copy_effect_harness.js (node, real page, stub DOM) uses the menus and buttons and writes one payload per scenario; here each one is saved
with the real writer on a temp copy and compared with the original. Runs on tests\samples\TE_Demo.lpproj and, when given (argument or
TE_BASE_PROJECT), on a bigger project. Temp copies only."""
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
sys.path.insert(0, str(HERE))
SOURCE = HERE / "samples" / "TE_Demo.lpproj"
BIG = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT", "")
if not SOURCE.exists() or not shutil.which("node"):
    print("skipped: samples not in repo (" + SOURCE.name + "), or no node")
    sys.exit(0)
import editor_server as es  # noqa: E402
import lp_core  # noqa: E402
import lp_push05  # noqa: E402
import structure_check  # noqa: E402
def refs(d, key):
    return [r["_value"] for r in (d.get(key) or []) if isinstance(r, dict)]


class Saved:
    def __init__(self, path):
        self.p = lp_core.read_project(path)
        self.objs = self.p.objs
        self.zip = zipfile.ZipFile(path)

    def state(self, d):
        """What an effect row holds, without what every copy gets anew (instance ids, the name of its state file)."""
        out = {k: v for k, v in d.items() if k not in ("resourcePath", "moduleUID", "audioUnitIdentifier")}
        dr = out.get("dictionaryRepresentation")
        if isinstance(dr, dict):
            out["dictionaryRepresentation"] = lp_push05.RE_INSTANCE.sub(b"#", base64.b64decode(dr["_value"]))
        if d.get("resourcePath"):
            out["state file"] = lp_push05.RE_INSTANCE.sub(b"#", self.zip.read(next(n for n in self.zip.namelist() if n.endswith("Resources/" + d["resourcePath"]))))
        out.setdefault("hidden", False)
        return out


def structure(path):
    return sorted(str(x) for x in structure_check.run(path).get("problems", []))


KEY = {"pre": "preFaderEffects", "post": "postFaderEffects"}
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", "" if cond else str(extra)[:700]))
    if not cond:
        fails.append(label)


def strip_of(b, w):
    if "id" in w:
        return int(w["id"])
    found = [i for i, v in b.objs.items() if v[1].get("title") == w["name"]]
    assert len(found) == 1, (w, found)
    return found[0]


def one(source, tmp, out, name, label):
    E = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
    P = E["payload"]
    for k in ("numbers", "shapes", "globals", "savepoints", "changeLog"):
        P.pop(k, None)
    w = tmp / ("%s_%s.lpproj" % (label, name))
    shutil.copy2(source, w)
    try:
        res = lp_push05.push(w, dict(lp_core.read_project(w).token), P, log=lambda *_: None)
    except lp_core.PushError as ex:
        res = {"ok": False, "error": str(ex)}
    tag = "[%s %s] " % (label, name)
    ck(tag + "saved, nothing left out", res.get("ok") is True and not res.get("nothing") and not res.get("skipped"), res.get("skipped") or res)
    if res.get("ok") is not True:
        return
    a, b = Saved(source), Saved(w)
    was = structure(source)
    ck(tag + "the structure check passes", not [x for x in structure(w) if x not in was], [x for x in structure(w) if x not in was][:4])
    dangling = set(lp_push05._no_dangling(b.objs)) - set(lp_push05._no_dangling(a.objs))
    ck(tag + "every reference points at an existing object", not dangling, sorted(dangling)[:4])
    pasted, targets = [], set()
    for x in E["want"]:
        s, key = strip_of(b, x), KEY[x["row"]]
        targets.add(s)
        have = refs(b.objs[s][1], key)
        old = [i for i in refs(a.objs[s][1], key) if i in b.objs] if s in a.objs else []
        n = len(x["like"])
        where = tag + "%s %s: " % (b.objs[s][1].get("title") or b.objs[s][0], x["row"])
        ck(where + "its effects stay and %d new ones follow" % n, len(have) == len(old) + n and have[:len(old)] == old and not set(have[len(old):]) & set(a.objs), (old, have))
        new = have[len(old):]
        pasted += new
        for i, like in zip(new, x["like"]):
            if "fx" in like:
                want = a.state(a.objs[int(like["fx"])][1])
            else:
                src = refs(b.objs[strip_of(b, like["at"])][1], KEY[like["at"]["row"]])[like["at"]["pos"]]
                want = b.state(b.objs[src][1])
            got = b.state(b.objs[i][1])
            diff = {k for k in set(got) | set(want) if got.get(k) != want.get(k)}
            ck(where + "effect %d has the copied one's settings and plugin state" % (new.index(i) + 1), not diff, {k: (str(got.get(k))[:80], str(want.get(k))[:80]) for k in diff})
    ck(tag + "no pasted effect is shared", len(pasted) == len(set(pasted)))
    if name not in ("deleted", "changed"):
        changed = [i for i, v in a.objs.items() if v[0] == "Effect" and (i not in b.objs or b.p.raw[i] != a.p.raw[i])]
        ck(tag + "the effects of the file are unchanged", not changed, changed[:5])
        others = [i for i, v in a.objs.items() if i not in targets and str(i) not in E["also"] and any(KEY[k] in v[1] for k in KEY)
                  and any(refs(v[1], KEY[k]) != refs(b.objs.get(i, (None, {}))[1], KEY[k]) for k in KEY)]
        ck(tag + "no other strip's effect rows changed", not others, others[:5])


with tempfile.TemporaryDirectory(prefix="te_copyfx_") as t:
    tmp, real_recent = Path(t), es.RECENT_FILE
    try:
        es.RECENT_FILE = tmp / "recent.json"
        for source, label in [(SOURCE, "demo")] + ([(Path(BIG), "big")] if BIG and Path(BIG).exists() else []):
            print("page side (%s)" % label)
            proj, out = tmp / (label + "_page.lpproj"), tmp / label
            out.mkdir()
            shutil.copy2(source, proj)
            es.STATE["path"] = proj
            page = tmp / (label + ".html")
            page.write_bytes(es.render_page())
            r = subprocess.run([shutil.which("node"), str(HERE / "copy_effect_harness.js"), str(page), str(HERE), str(out)],
                               capture_output=True, text=True, encoding="utf-8", timeout=560)
            for line in r.stdout.splitlines():
                if line.startswith(("PASS ", "FAIL ")):
                    ck(line[5:], line.startswith("PASS "))
                else:
                    print(line)
            ck("the page harness ran to its end", r.returncode == 0, r.stderr[-1500:])
            for f in sorted(out.glob("*.json")):
                one(source, tmp, out, f.stem, label)
    finally:
        es.RECENT_FILE = real_recent
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
