r"""v0.21: volume and gain fields in dB (−60 … +24, silent = −∞), balance as L … C … R. The values are set in a real page, saved,
and looked up in the saved file; every action that was not edited keeps its bytes.
Run: py -3 -I -X utf8 test_v021_db.py [project.lpproj]"""
import json
import math
import plistlib
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import v021_servers  # noqa: E402

sys.path.insert(0, str(v021_servers.APP / "editor" / "lib"))
import lp_core  # noqa: E402


def bindings(project):
    p, out = lp_core.read_project(project), {}
    with zipfile.ZipFile(p.zip) as z:
        for name in z.namelist():
            if name.endswith(".controllerprofile"):
                for i, b in enumerate(plistlib.loads(z.read(name)).get("Bindings", [])):
                    out[(name, i)] = b
    return p, out


def check(tmp, src, saved):
    want = json.loads((tmp / "want.json").read_text(encoding="utf-8"))
    lines = []

    def ck(label, cond, extra=""):
        lines.append(("PASS " if cond else "FAIL ") + label + ("" if cond else "  " + str(extra)[:900]))

    (p0, b0), (p1, b1) = bindings(src), bindings(saved)
    dump = lambda b: plistlib.dumps(b, fmt=plistlib.FMT_BINARY)
    edited = [a for b in b1.values() for a in b.get("Actions", []) if a.get("Parameters", {}).get("Action") is not None]
    for row in want["actions"]:
        level = float("-inf") if row["level"] is None else float(row["level"])
        found = [b for b in b1.values() if str(b.get("Trigger", "")).split(":")[0] == str(row["id"]) and len(b.get("Actions", [])) > row["plan"]]
        have = [a["Parameters"].get("Constant") for b in found for a in b["Actions"]][:row["plan"]]
        ck("file: actions hold %s" % level, have == [level] * row["plan"] and all(isinstance(v, float) for v in have), (have, list(b1.values())[-1]))
        alt = [a["Parameters"]["Constant Alternate"] for b in found for a in b["Actions"] if "Constant Alternate" in a.get("Parameters", {})]
        ck("file: the second value of the toggle holds %s" % level, alt == [level], alt)
    import lp_push05
    made = lp_push05.build_action({"act": "Audio Source Parameter", "p": {"Action": 3, "Constant": 0, "Constant Alternate": None}}, None, [], {})["Parameters"]
    ck("without an example in the project a value is a decimal number", repr(made["Constant"]) == "0.0" and made["Constant Alternate"] == float("-inf"), made)
    ck("file: balance L40 is -0.4", any(a.get("Parameters", {}).get("Constant") == -0.4 for a in edited))
    by = lambda all_: {(name, str(b.get("Trigger"))): dump(b) for (name, _), b in all_.items() if str(b.get("Trigger", "")).split(":")[0] not in ids}
    ids = [str(row["id"]) for row in want["actions"]]
    old, now = by(b0), by(b1)     # (leftover triggers of long-deleted widgets are removed by any save: only what is still there is compared)
    kept = [k for k, v in now.items() if old.get(k) != v]
    ck("actions that were not edited keep their bytes", not kept, kept[:3])
    for oid, values in want["mixer"].items():
        d = p1.objs[int(oid)][1]
        for key, v in values.items():
            got = d.get(key)
            ck("file: #%s %s = %s" % (oid, key, v), isinstance(got, (int, float)) and math.isclose(got, v, abs_tol=1e-6), got)
    changed = {int(k) for k in want["mixer"]}
    other = [i for i in p0.raw if i in p1.raw and p0.raw[i] != p1.raw[i] and i not in changed]
    ck("no other object row changed", all(p0.objs[i][0] in ("Project", "Page", "PageWidgets") for i in other), [(i, p0.objs[i][0]) for i in other])
    return "\n".join(lines) + "\n"


sys.exit(v021_servers.run("v021_db_harness.js", after=check))
