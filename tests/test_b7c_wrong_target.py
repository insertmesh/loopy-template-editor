r"""Build 7 (C): the 'wrong target' flag no longer fires on correct targets (colour groups' own effects etc.).
1 the sample's Pads/Keys/Vox/... colour group clips carry no 'target' flag   2 a really wrong target (one effect copied onto several groups) is still flagged
3 helper: notes without ids stay, notes with an id need the id to be shared by 2+ groups/widgets
Run: py -3 -I -X utf8 test_b7c_wrong_target.py
"""
import copy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-100s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def clips(p):
    return {it["label"]: it for it in lp_core.build_layout(p)["pages"][0]["items"] if it["kind"] == "track"}


h = {"flags": ["target"], "notes": ["opens the EQ (#7) on every column"]}
ck("3 note without id is kept", lp_core._live_hand({"flags": ["target"], "notes": ["Drives the sends."]}, ["x [Effect #1]"], {}) is not None)
ck("3 id used by one group only: dropped", lp_core._live_hand(h, ["Long Press: Open Effect [Effect #7]"], {"7": {("g", 1)}}) is None)
ck("3 id shared by two groups: kept", lp_core._live_hand(h, ["Long Press: Open Effect [Effect #7]"], {"7": {("g", 1), ("g", 2)}}) is h)
ck("3 id no longer reached by the widget: dropped", lp_core._live_hand(h, ["Open Effect [Effect #9]"], {"7": {("g", 1), ("g", 2)}, "9": {("g", 1)}}) is None)

if not SOURCE.exists():
    print("skipped: sample project not in repo")
else:
    p = lp_core.read_project(SOURCE)
    c = clips(p)
    names = ["Pads", "Keys", "Vox", "Guit", "Lead", "Bass", "Drums", "Perc"]
    ck("1 the colour group clips exist", all(n in c for n in names), str(sorted(c)[:12]))
    ck("1 none of them is flagged as a wrong target", all("target" not in c[n]["flags"] for n in names if n in c), str({n: c[n]["flags"] for n in names if n in c}))
    # a really wrong target: Pads and Keys long-press open the same effect as Vox (the old copy leftover)
    q = copy.copy(p)
    q.profile = copy.deepcopy(p.profile)
    ids = {n: c[n]["id"] for n in ("Pads", "Keys", "Vox")}
    shared = str(next(a for b in p.profile["Bindings"] if b.get("Trigger", "").startswith(str(ids["Vox"]) + ":") for a in b["Actions"])["Subject"])
    for b in q.profile["Bindings"]:
        if b.get("Trigger", "").split(":")[0] in (str(ids["Pads"]), str(ids["Keys"])):
            for a in b.get("Actions", []):
                a["Subject"] = shared
    c2 = clips(q)
    ck("2 the same effect on several colour groups is still flagged", all("target" in c2[n]["flags"] for n in ("Pads", "Keys", "Vox")), str({n: c2[n]["flags"] for n in ("Pads", "Keys", "Vox")}))
    ck("2 clips that were not touched stay unflagged", "target" not in c2["Guit"]["flags"])
print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
