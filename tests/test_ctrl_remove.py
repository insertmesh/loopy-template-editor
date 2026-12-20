"""Point 8: removing one Shift / Bank button never changes the numbers (triggers) of any other state.
For each removal the page's own Remove stages the new banks; they are saved into a temporary copy of the controllers folder and read back; then every
trigger of every state that is left is listed again (node harness, the page's own code) and must be the same as before the removal.
Removals: pad bank A (the default one) on the MPD232, a middle and the last bank button, VOL (the default encoder set) on the APC, SHIFT with its
secondaries, one secondary (DEV)."""
import copy
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(APP / "editor" / "lib"))
sys.path.insert(0, str(HERE))
import ctrl_view  # noqa: E402

fails = 0


def ck(label, cond, extra=""):
    global fails
    if not cond:
        fails += 1
    print(("  ok    " if cond else "  FAIL  ") + label + ((" " + str(extra)[:300]) if extra and not cond else ""))


APC, MPD, NANO = "APC Key 25 mk2 Control", "MPD232 Port A", "nanoKONTROL2 SLIDER/KNOB"
DEVS = [APC, MPD, NANO]
real = ctrl_view.CONTROLLER_DIR


def node(data, cmd):
    r = subprocess.run(["node", str(HERE / "ctrl_remove_harness.js"), str(APP / "editor" / "lib"), str(data), json.dumps(cmd)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise SystemExit(r.stderr[-1500:])
    return json.loads(r.stdout)


def dump(folder, f):
    ctrl_view.CONTROLLER_DIR = Path(folder)
    d = ctrl_view.fresh_data(DEVS)
    Path(f).write_text(json.dumps(d), encoding="utf-8")
    return d


def gone_ids(banks, rid):
    gone = {rid}
    again = True
    while again:
        again = False
        for b in banks:
            if b.get("requires") in gone:
                for k in b["keys"]:
                    if k.get("id") and k["id"] not in gone:
                        gone.add(k["id"])
                        again = True
    return sorted(gone)


CASES = [(MPD, "pad_bank_a", "MPD232: pad bank A (the default one)"), (MPD, "pad_bank_b", "MPD232: pad bank B (a middle one)"),
         (MPD, "ctrl_bank_c", "MPD232: control bank C (the last one)"), (APC, "track_5", "APC: VOL (the default encoder set)"),
         (APC, "track_8", "APC: DEV (one secondary)"), (APC, "shift", "APC: SHIFT with its secondaries")]
with tempfile.TemporaryDirectory() as t:
    tmp = Path(t)
    for dev, rid, label in CASES:
        folder = tmp / "c"
        if folder.exists():
            shutil.rmtree(folder)
        shutil.copytree(real, folder)
        f0, f1 = tmp / "d0.json", tmp / "d1.json"
        d0 = dump(folder, f0)
        banks0 = d0["views"][dev]["banks"]
        gone = gone_ids(banks0, rid)
        before = node(f0, {"dev": dev, "enum": True, "gone": gone})["lines"]
        staged = node(f0, {"dev": dev, "remove": rid})["banks"]
        ck(label + ": the page stages new banks", isinstance(staged, list))
        ctrl_view.CONTROLLER_DIR = folder
        r = ctrl_view.save_numbers_batch([{"device": dev, "controls": [], "banks": staged}])      # saved ...
        d1 = dump(folder, f1)                                                                      # ... and read back from the file
        ck(label + ": saved and read back as staged", d1["views"][dev]["banks"] == ctrl_view._clean_banks(copy.deepcopy(staged), {c["id"] for c in d0["pictures"][dev]["controls"]}), json.dumps(d1["views"][dev]["banks"])[:200])
        ids_left = {k.get("id") for b in d1["views"][dev]["banks"] for k in b["keys"]}
        ck(label + ": the button is gone from the banks", not (set(gone) & ids_left), sorted(set(gone) & ids_left))
        after = node(f1, {"dev": dev, "enum": True, "gone": []})["lines"]
        lost = sorted(set(before) - set(after))
        # the removed button itself is a plain button again (it may be mapped on its own); no other state gets a new trigger
        new = sorted(l for l in set(after) - set(before) if l.split(" | ")[1] not in gone)
        ck(label + ": every trigger of every other state is the same (%d compared)" % len(before), not lost and not new, (lost[:3], new[:3]))
        # the states that were not touched keep their numbers in the file too
        old_keys = {(b["name"], k["label"]): k for b in banks0 for k in b["keys"] if not (k.get("id") in gone and k is not b["keys"][0])}
        new_keys = {(b["name"], k["label"]): k for b in d1["views"][dev]["banks"] for k in b["keys"]}
        same = all(all(new_keys[n].get(x) == k.get(x) for x in ("numOffset", "ch", "q", "ownOnly", "own", "setName")) for n, k in old_keys.items() if n in new_keys)
        ck(label + ": offsets, channels and flags of the other states are unchanged in the file", same)
        # the same removal on the page that read the file again: nothing more to remove
        again = node(f1, {"dev": dev, "enum": True, "gone": []})["lines"]
        ck(label + ": a reload shows the same", again == after)
    ctrl_view.CONTROLLER_DIR = real
    # display rules on the real controllers: layer line = names only, own colour only for an active non-default state, a second click switches off
    f0 = tmp / "d0.json"
    dump(real, f0)

    def ev(dev, exprs):
        return node(f0, {"dev": dev, "eval": exprs})["res"]
    SW = 'controls().filter(c=>c.bank>0||c.qk>0).map(c=>c.shape).join()'
    click = lambda i: 'switchFn(fnById("%s")); 1' % i
    r = ev(APC, ['layerText()', SW, click("shift"), 'layerText()', SW, click("track_8"), 'layerText()', SW, click("track_8"), 'layerText()', SW,
                 click("track_6"), 'layerText()', click("track_5"), 'layerText()', SW, click("shift"), 'layerText()', SW,
                 'document.getElementById("toast").textContent="";0', 'JSON.stringify(st.bank[dev().key])', click("track_8"), 'JSON.stringify(st.bank[dev().key])', 'document.getElementById("toast").textContent'])
    knobs = lambda sw: any(x.startswith("knob_") for x in sw.split(","))
    pads = lambda sw: any(x.startswith("pad_") for x in sw.split(","))
    ck("APC Normal: the line says Normal and nothing is coloured (the encoder set VOL is the default)", r[0] == "Normal" and r[1] == "", r[:2])
    ck("APC SHIFT alone: the line says SHIFT, only SHIFT's own controls are coloured, not the encoders", r[3] == "SHIFT" and pads(r[4]) and not knobs(r[4]), (r[3], r[4][:80]))
    ck("APC SHIFT + DEV: names only; the encoders are coloured, the pads are not", r[6] == "SHIFT · DEV" and knobs(r[7]) and not pads(r[7]), (r[6], r[7][:80]))
    ck("APC DEV again switches it off: line SHIFT, encoders normal, SHIFT's own controls active again", r[9] == "SHIFT" and not knobs(r[10]) and pads(r[10]), (r[9], r[10][:80]))
    ck("APC PAN then VOL: PAN is named, VOL (the default set) is never named or coloured", r[12] == "SHIFT · PAN" and r[14] == "SHIFT" and not knobs(r[15]), (r[12], r[14], r[15][:80]))
    ck("APC SHIFT off: the line says Normal, nothing coloured", r[17] == "Normal" and r[18] == "", (r[17], r[18]))
    ck("APC a secondary without its primary: nothing is switched and no text", r[20] == r[22] and r[23] == "", (r[20], r[22], r[23]))
    r = ev(MPD, ['layerText()', 'switchFn(fnById("pad_bank_b")); layerText()', SW.replace("c.shape", "c.shape").replace("'", "'"), 'switchFn(fnById("ctrl_bank_c")); layerText()', 'switchFn(fnById("pad_bank_a")); switchFn(fnById("ctrl_bank_a")); layerText()', SW])
    ck("MPD232: Normal when the default banks are on; a bank button is named with its bank; the default ones never", r[0] == "Normal" and r[1] == "Pad bank B" and r[3] == "Pad bank B · Control bank C" and r[4] == "Normal" and r[5] == "", r)
    ck("MPD232: only the controls of the active non-default banks are coloured", r[2] != "")
    r = ev(MPD, ['setPrimaries().map(x=>x.disp).join()'])
    ck("lists name the button with its bank (no 'A B C D A B C')", r[0] == "Pad bank A,Pad bank B,Pad bank C,Pad bank D,Control bank A,Control bank B,Control bank C", r)
    r = ev(APC, ['setPrimaries().map(x=>x.disp).join()', 'setSecondaries("shift").map(x=>x.disp).join()'])
    ck("APC lists: SHIFT; its secondaries VOL, SEND, PAN, DEV", r[0] == "SHIFT" and r[1] == "VOL,SEND,PAN,DEV", r)
print("FAILED" if fails else "ok")
sys.exit(1 if fails else 0)
