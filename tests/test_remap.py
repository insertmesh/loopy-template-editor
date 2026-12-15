r"""21_controller_remap R3 test: controller remaps through the one Push.

Run:  py -3 -X utf8 test_remap.py [project.lpproj]
Works on a temporary copy; the source file is never written. Everything is checked from the WRITTEN file.
"""
import hashlib
import json
import plistlib
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import lp_core  # noqa: E402
import lp_push05  # noqa: E402

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "samples" / "TE_Demo.lpproj"   # 25_fixes: neutral demo file in the repo
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-76s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def bindings(p, key):
    return plistlib.loads(p.hw[key])["Bindings"]


def by_trigger(p, key, trig):
    return [b for b in bindings(p, key) if b["Trigger"] == trig]


def same(a, b):
    return lp_push05.lp_plist.strict_equal(a, b)


tmp = Path(tempfile.mkdtemp(prefix="te_remap_"))
work = tmp / "remap.lpproj"
source_sha = sha(SOURCE)
shutil.copy2(SOURCE, work)


def refused_if_nothing_written(r):
    """2026-12-14 save overhaul: a bad item is now SKIPPED and listed (ok, file untouched) instead of refusing the whole
    save. These checks assert "that item is not written, the file is unchanged", so a result that wrote nothing but
    skipped something counts as the old refusal (the reasons are the old messages)."""
    if r.get("ok") and r.get("nothing") and r.get("skipped"):
        raise lp_core.PushError("; ".join(s["why"] for s in r["skipped"]))
    return r


def push(hw):
    p = lp_core.read_project(work)
    return refused_if_nothing_written(lp_push05.push(work, dict(p.token), {"hw": hw}, log=lambda *_: None))


try:
    p0 = lp_core.read_project(work)
    key = next(k for k in sorted(p0.hw) if k[0] == "01-Clips" and "APC" in k[1])
    prof, dev = key
    objs = p0.objs
    buttons = [i for i, (t, _) in sorted(objs.items()) if t == "ButtonWidget"]
    sliders = [i for i, (t, _) in sorted(objs.items()) if t == "SliderWidget"]
    clips = [i for i, (t, _) in sorted(objs.items()) if t == "Track"]
    old = bindings(p0, key)
    trig_btn = next(b["Trigger"] for b in old if b["Actions"][0]["Identifier"] == "Trigger Widget"
                    and str(b["Actions"][0].get("Subject", ""))[1:].isdigit()
                    and objs.get(int(b["Actions"][0]["Subject"][1:]), ("",))[0] == "ButtonWidget")
    trig_rm = next(b["Trigger"] for b in old if b["Trigger"] != trig_btn)
    used = {b["Trigger"] for b in old}
    free = next("90%02x7f" % n for n in range(100, 128) if "90%02x7f" % n not in used)
    num = free[2:4]
    target = next(i for i in buttons if "#%d" % i != by_trigger(p0, key, trig_btn)[0]["Actions"][0]["Subject"])
    before = by_trigger(p0, key, trig_btn)[0]["Actions"]

    print("A) one push: re-point, remove, and a standard clip set on a free pad")
    r = push([
        {"set": True, "prof": prof, "dev": dev, "trig": trig_btn,
         "actions": [{"keep": 0, "subj": "#%d" % target}] + [{"keep": j} for j in range(1, len(before))]},
        {"set": True, "prof": prof, "dev": dev, "trig": trig_rm, "actions": []},
        {"set": True, "prof": prof, "dev": dev, "trig": free,
         "actions": [{"make": "clip_play", "subj": "#%d" % clips[0]}]},
        {"set": True, "prof": prof, "dev": dev, "trig": "h:90" + num,
         "actions": [{"make": "clip_record", "subj": "#%d" % clips[0]}]},
        {"set": True, "prof": prof, "dev": dev, "trig": "d:90" + num,
         "actions": [{"make": "clip_clear", "subj": "#%d" % clips[0]}]},
    ])
    ck("push accepted", r.get("ok"), r.get("error", ""))
    p1 = lp_core.read_project(work)
    got = by_trigger(p1, key, trig_btn)
    ck("re-pointed: exactly one binding, new Subject", len(got) == 1 and got[0]["Actions"][0]["Subject"] == "#%d" % target)
    want = [dict(before[0], Subject="#%d" % target)] + before[1:]
    ck("re-pointed: nothing else in its actions changed (types too)", same(got[0]["Actions"], want))
    ck("removed binding is gone", not by_trigger(p1, key, trig_rm))
    ck("new press binding has the file's own shape", same(by_trigger(p1, key, free)[0]["Actions"], [
        {"Identifier": "Track Play/Stop", "Parameters": {"Type": 0}, "Subject": "#%d" % clips[0], "Timing": "Sequential"}]))
    ck("hold + double-tap added", len(by_trigger(p1, key, "h:90" + num)) == 1 and len(by_trigger(p1, key, "d:90" + num)) == 1)
    untouched = [b for b in old if b["Trigger"] not in (trig_btn, trig_rm)]
    new_others = [b for b in bindings(p1, key) if b["Trigger"] not in (trig_btn, free, "h:90" + num, "d:90" + num)]
    ck("every other binding in that file is equal and in the same order", same(untouched, new_others))
    ck("every other controller file is byte-identical", all(p1.hw[k] == p0.hw[k] for k in p0.hw if k != key))
    ck("on-screen bindings are byte-identical", p1.profile_bytes == p0.profile_bytes)
    ck("project objects unchanged", p1.raw == p0.raw)

    print("B) a second push works, and a knob gets a slider")
    r = push([{"set": True, "prof": prof, "dev": dev, "trig": "b07f",
               "actions": [{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Value"}]}])
    ck("second push accepted (bare knob form)", r.get("ok"), r.get("error", ""))
    ck("knob binding written", len(by_trigger(lp_core.read_project(work), key, "b07f")) == 1)

    print("C) refusals leave the file byte-unchanged")
    frozen = sha(work)
    base = {"set": True, "prof": prof, "dev": dev}
    missing = max(objs) + 5000
    cases = [
        ("target that does not exist", [dict(base, trig=free, actions=[{"keep": 0, "subj": "#%d" % missing}])]),
        ("clip action on a widget", [dict(base, trig=free, actions=[{"make": "clip_play", "subj": "#%d" % buttons[0]}])]),
        ("clip binding moved to a widget", [dict(base, trig=free, actions=[{"keep": 0, "subj": "#%d" % buttons[0]}])]),
        ("widget action a slider does not take", [dict(base, trig=free, actions=[{"make": "trigger", "subj": "#%d" % sliders[0], "wa": "Press"}])]),
        ("button binding moved to a slider keeps no 'Release'", [dict(base, trig=trig_btn, actions=[{"keep": 0, "subj": "#%d" % sliders[0]}])]),
        ("invented trigger form", [dict(base, trig="x:90017f", actions=[{"make": "clip_play", "subj": "#%d" % clips[0]}])]),
        ("action number that does not exist", [dict(base, trig=free, actions=[{"keep": 9}])]),
        ("unknown profile", [dict(base, prof="nope", trig=free, actions=[])]),
        ("old MIDI-tab '+ Add binding'", [{"new": True, "prof": prof, "dev": dev, "trig": "90017f",
                                           "actions": [{"gest": "Press", "subj": "#%d" % buttons[0]}]}]),
        ("old MIDI-tab gesture change", [{"prof": prof, "dev": dev, "i": 0, "j": 0, "gest": "Press"}]),
    ]
    for label, hw in cases:
        try:
            res = push(hw)
            refused = not res.get("ok")
        except lp_core.PushError:
            refused = True
        ck("refused: " + label, refused and sha(work) == frozen, json.dumps(res) if not refused else "")
    # 2026-12-14 save overhaul: the same control changed twice in one save no longer refuses the whole save: the first
    # change is written, the second is skipped and listed (it is the one that conflicts)
    keep = tmp / "before_twice.lpproj"
    shutil.copy2(work, keep)
    res = push([dict(base, trig=free, actions=[]), dict(base, trig=free, actions=[])])
    ck("same control listed twice: the first is written, the second is skipped and listed",
       res.get("ok") and len(res.get("skipped") or []) == 1 and "listed twice" in res["skipped"][0]["why"] and sha(work) != sha(keep),
       json.dumps(res.get("skipped"))[:200])
finally:
    ck("source file unchanged", sha(SOURCE) == source_sha)
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
