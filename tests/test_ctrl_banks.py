r"""Step 2 (build 2) test: own Shift / Bank buttons and own numbers per control per bank.

Run:  py -3 -X utf8 test_ctrl_banks.py
Works on temporary copies of the controller files (ctrl_view.CONTROLLER_DIR is pointed at the copy); the real files in
app\controllers are hashed before and after and must stay byte-identical. Everything is checked from the WRITTEN files.
A) the banks block of <device>_view.json: validation (refusals say why), writing with a .bak, old blocks unchanged
B) the save path: filter_numbers skips a bad banks entry and keeps the good ones; check_numbers + save_numbers_batch
C) the page side: node harness tests\ctrl_banks_harness.js (stubbed DOM; made-up controller, nothing real)
"""
import copy
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
import ctrl_view  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ctl_testlib as TL  # noqa: E402

fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-96s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


real_dir = ctrl_view.CONTROLLER_DIR
real_hashes = TL.hashes(real_dir)
tmp = Path(tempfile.mkdtemp(prefix="te_banks_"))
cdir = tmp / "controllers"
shutil.copytree(real_dir, cdir)
ctrl_view.CONTROLLER_DIR = cdir


def view(name):
    return TL.view(cdir, name)


def refused(fn, *a, **k):
    try:
        fn(*a, **k)
    except ValueError as ex:
        return str(ex)
    return None


NANO, MPD = "nanoKONTROL2 SLIDER/KNOB", "Akai MPD232"
try:
    nano_ids = [c["id"] for c in TL.ctl(cdir, "nanokontrol2")["controls"]]
    pads = [i for i in nano_ids if i.startswith("s_")][:3]
    kn = [i for i in nano_ids if i.startswith("knob_")][:3]
    print("A) validation and writing of the banks block")
    old_mpd = view("mpd232")["banks"]
    r = ctrl_view.save_numbers_batch([{"device": MPD, "controls": [], "banks": copy.deepcopy(old_mpd)}])
    ck("the MPD232's existing banks go through unchanged (same data, .bak made)", view("mpd232")["banks"] == old_mpd and "mpd232.bak.tecontroller" in r["backups"])
    ck("an old block without the new fields has none of them after a round trip", all(("own" not in k and "kind" not in b) for b in view("mpd232")["banks"] for k in b["keys"]))
    shift = {"name": "Shift set", "kind": "shift", "members": pads + kn[:1], "keys": [{"label": "Normal"}, {"id": "shift_btn", "label": "Shift", "own": {pads[0]: {"type": "cc", "number": 90, "channel": 3}}}]}
    before = (cdir / "nanokontrol2.tecontroller").read_bytes()
    before_view = TL.view(cdir, "nanokontrol2")
    r = ctrl_view.save_numbers_batch([{"device": NANO, "controls": [], "banks": [shift]}])
    v = view("nanokontrol2")
    ck("a Shift set with an own message is written into the view file", v["banks"] == [shift], json.dumps(v.get("banks"))[:200])
    ck("the old file is kept as .bak.tecontroller (byte-identical to what it was)", (cdir / "nanokontrol2.bak.tecontroller").read_bytes() == before)
    ck("only that controller file was written (the others are untouched)", r["files"] == ["nanokontrol2.tecontroller"] and TL.sha(cdir / "circuit_tracks.tecontroller") == real_hashes["circuit_tracks.tecontroller"])
    ck("shapes and the rest of the view file stay", v["shapes"] == before_view["shapes"] and v["device"] == before_view["device"])
    ok_bank = lambda **kw: dict(shift, **kw)
    cases = [
        ("kind must be shift or bank", ok_bank(kind="toggle"), "kind"),
        ("a Shift set needs Normal and at least one Shift button", ok_bank(keys=[{"label": "Normal"}]), "at least one"),
        ("ownOnly on the first key (the plain set) is refused", ok_bank(keys=[{"label": "Normal", "ownOnly": True}, shift["keys"][1]]), "ownOnly"),
        ("ownOnly that is not true / false is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "ownOnly": "yes"}]), "ownOnly"),
        ("requires: a button that is in no bank is refused", ok_bank(requires="nobody"), "not a button"),
        ("requires: the bank's own button is refused", ok_bank(requires="shift_btn"), "itself"),
        ("requires: a bad id is refused", ok_bank(requires="../x"), "requires"),
        ("ids and members together are refused", ok_bank(ids="^s_"), "either ids"),
        ("neither ids nor members is refused", {k: v for k, v in shift.items() if k != "members"}, "either ids"),
        ("an unknown member is refused", ok_bank(members=["nope_1"]), "unknown control"),
        ("an own message on the first key (the plain set) is refused", ok_bank(keys=[{"label": "Normal", "own": {pads[0]: {"number": 1}}}, shift["keys"][1]]), "plain set"),
        ("an own message for a control that is not in the set is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "own": {kn[2]: {"number": 1}}}]), "not a control of this bank"),
        ("an own number above 127 is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "own": {pads[0]: {"number": 128}}}]), "Number"),
        ("an own channel 17 is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "own": {pads[0]: {"channel": 17}}}]), "Channel"),
        ("an own type other than note / cc is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "own": {pads[0]: {"type": "pc", "number": 1}}}]), "Note or CC"),
        ("an empty own message is refused", ok_bank(keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift", "own": {pads[0]: {}}}]), "empty"),
        ("a key without a button (other than the first, the plain set) is refused", ok_bank(kind="bank", keys=[{"id": "a1", "label": "A"}, {"label": "B"}]), "no button"),
        ("a bad button id is refused", ok_bank(keys=[shift["keys"][0], {"id": "../x", "label": "Shift"}]), "bad button id"),
        ("a name that is empty is refused", ok_bank(name=" "), "name"),
        ("a bad pattern in ids is refused", {"name": "P", "ids": "([", "keys": [{"id": "a", "label": "A"}]}, "pattern"),
    ]
    for label, bank, word in cases:
        msg = refused(ctrl_view._plan_device, NANO, [], None, [bank])
        ck("refused: " + label, msg is not None and word in msg, str(msg))
    ck("an empty member list (a new button without controls yet) and a plain first key without a button are accepted",
       refused(ctrl_view._plan_device, NANO, [], None, [{"name": "Empty", "kind": "shift", "members": [], "keys": [{"label": "Normal"}, {"id": "e1", "label": "E", "ownOnly": True}]}]) is None
       and refused(ctrl_view._plan_device, NANO, [], None, [{"name": "Bk", "kind": "bank", "members": kn[:2], "keys": [{"label": "A"}, {"id": "b2", "label": "B", "ownOnly": True}]}]) is None)
    two = [shift, dict(shift, name="Other set", keys=[{"label": "Normal"}, {"id": "other_btn", "label": "Sh"}])]
    # new optional fields: a Shift set with 3 buttons, own-only states, "only together with" (no loops)
    pads2 = pads[:2]
    s3 = {"name": "Three", "kind": "shift", "members": kn[:2], "keys": [{"label": "Normal"}, {"id": "t1", "label": "One", "ownOnly": True}, {"id": "t2", "label": "Two", "ownOnly": True}, {"id": "t3", "label": "Three", "ownOnly": True}]}
    gated = {"name": "Gated", "kind": "bank", "members": pads2, "requires": "t1", "keys": [{"id": "g1", "label": "A"}, {"id": "g2", "label": "B", "ownOnly": True}]}
    ck("a Shift set with 3 buttons, own-only states and a set that requires a button of another set are accepted unchanged",
       refused(ctrl_view._plan_device, NANO, [], None, [s3, gated]) is None and ctrl_view._clean_banks([s3, gated], set(nano_ids)) == [s3, gated])
    loop1 = dict(s3, requires="g1")
    ck("refused: two sets that require each other", "requires itself" in (refused(ctrl_view._plan_device, NANO, [], None, [loop1, gated]) or ""))
    ck("an old file (no new fields) stays free of them after a round trip", all(("requires" not in b and all("ownOnly" not in k for k in b["keys"])) for b in ctrl_view._clean_banks(copy.deepcopy(old_mpd), set(TL.ctl(cdir, "mpd232") and [c["id"] for c in TL.ctl(cdir, "mpd232")["controls"]]))))
    ck("refused: two sets switching the same control", "switched by two" in (refused(ctrl_view._plan_device, NANO, [], None, two) or ""))
    ck("refused: the same button used by two sets", "used by two keys" in (refused(ctrl_view._plan_device, NANO, [], None, [shift, dict(shift, name="O2", members=kn[1:2])]) or ""))
    ck("refused: two sets with the same name", "Two banks" in (refused(ctrl_view._plan_device, NANO, [], None, [shift, dict(shift, members=kn[1:2], keys=[{"label": "N"}, {"id": "zz", "label": "S"}])]) or ""))
    ck("refused: a bank list that is not a list", refused(ctrl_view._plan_device, NANO, [], None, {"a": 1}) is not None)
    ck("a refused block wrote nothing (the view file is as saved above)", view("nanokontrol2")["banks"] == [shift])
    print("B) the save path")
    bad = ok_bank(members=["nope_1"])
    clean, badl = ctrl_view.filter_numbers([{"device": NANO, "controls": [{"id": pads[1], "type": "note", "number": 50, "channel": 2}], "banks": [bad]}])
    ck("filter_numbers: a bad banks entry is skipped and listed, the good number stays", clean and clean[0]["banks"] is None and len(clean[0]["controls"]) == 1 and any("banks" in w for w, _ in badl), str(badl))
    clean, badl = ctrl_view.filter_numbers([{"device": NANO, "controls": [], "banks": [shift]}])
    ck("filter_numbers: a good banks entry passes (and alone is enough)", clean and clean[0]["banks"] == [shift] and not badl)
    ck("check_numbers accepts it", ctrl_view.check_numbers(clean) is True)
    two_dev = [{"device": NANO, "controls": [{"id": pads[1], "type": "cc", "number": 51, "channel": 4}], "banks": [dict(shift, keys=[shift["keys"][0], {"id": "shift_btn", "label": "Shift"}])]},
               {"device": MPD, "controls": [], "banks": copy.deepcopy(old_mpd)}]
    r = ctrl_view.save_numbers_batch(two_dev)
    ck("both devices written in one batch: one file each, a backup for each", set(r["files"]) == {"nanokontrol2.tecontroller", "mpd232.tecontroller"} and len(r["backups"]) == 2, str(r))
    ck("the number edit and the new block are both on disk", [c for c in TL.ctl(cdir, "nanokontrol2")["controls"] if c["id"] == pads[1]][0]["message"]["number"] == 51
       and "own" not in view("nanokontrol2")["banks"][0]["keys"][1])
    mp = [c for c in TL.ctl(cdir, "nanokontrol2")["controls"] if c["id"] == pads[1]][0]["message"]
    ck("the written number has the right type and channel", mp["type"] == "cc" and mp["channel"] == 4)
    r = ctrl_view.save_numbers_batch([{"device": NANO, "controls": [], "offsets": None, "banks": []}])
    ck("an empty list removes the banks block (a Shift button removed again)", "banks" not in view("nanokontrol2"))
    off = [[0, 4]]
    ctrl_view.save_numbers_batch([{"device": NANO, "controls": [], "banks": [dict(shift, kind="bank", keys=[{"id": "a_btn", "label": "A"}, {"id": "b_btn", "label": "B"}])]}])
    r = ctrl_view.save_numbers_batch([{"device": NANO, "controls": [], "offsets": off, "banks": None}])
    ck("offsets alone still work next to the new block (as before)", view("nanokontrol2")["banks"][0]["keys"][1]["numOffset"] == 4)
    r = ctrl_view.save_numbers_batch([{"device": NANO, "controls": [], "offsets": [[0, 9]], "banks": [dict(shift, kind="bank", keys=[{"id": "a_btn", "label": "A"}, {"id": "b_btn", "label": "B", "numOffset": 2}])]}])
    ck("offsets and a banks block together: the banks block wins", view("nanokontrol2")["banks"][0]["keys"][1]["numOffset"] == 2)
    ck("the old single-control writer still works", ctrl_view.save_numbers(NANO, pads[2], "note", 60, 1)["ok"])
    print("C) the page side (node, stubbed DOM)")
    node = shutil.which("node")
    if node:
        run = subprocess.run([node, str(HERE / "ctrl_banks_harness.js"), str(HERE.parent / "editor" / "lib")], capture_output=True, text=True, encoding="utf-8")
        for line in run.stdout.splitlines():
            if line.startswith(("PASS ", "FAIL ")):
                ck("node: " + line[5:], line.startswith("PASS "), line)
        ck("node harness exit code 0", run.returncode == 0, (run.stderr or "")[-400:])
        for name in ("ctrl_v2.js", "ctrl_numbers_page.js", "draft_flow_page.js"):
            ck("node --check " + name, subprocess.run([node, "--check", str(HERE.parent / "editor" / "lib" / name)], capture_output=True).returncode == 0)
    else:
        ck("node is installed (needed for the stubbed-DOM checks)", False)
    page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
    ck("page: the generated page holds the banks staging (not edited by hand)", "teBankWords" in page and "#banks" in page)
    ck("the draft flow's 'applies to all projects' list covers the banks row (rev num)", 'c.rev == "num"' in (HERE.parent / "editor" / "lib" / "draft_flow_page.js").read_text(encoding="utf-8"))
    g7 = (HERE.parent / "docs" / "guide" / "07-controllers.md").read_text(encoding="utf-8")
    ck("guide 07: Shift / Bank buttons, own numbers, the other-numbers note, the mappings that stay and 'applies to all projects'",
       "Own Shift / Bank buttons and numbers per bank" in g7 and "Loopy can't tell the two sets apart" in g7 and "Back to shared offset" in g7 and "Edit Shift/Bank Buttons" in g7 and "the mappings stay" in g7 and "all projects" in g7)
    pub = [HERE.parent / "editor" / "lib" / "ctrl_v2.js", HERE / "ctrl_banks_harness.js", HERE / "test_ctrl_banks.py", HERE / "test_controller_files.py", HERE / "test_ctrl_triggers.py", HERE / "test_ctrl_remove.py", HERE / "ctrl_remove_harness.js", HERE / "ctrl_triggers_harness.js", HERE / "ctl_testlib.py"]
    bad_bits = ("C:" + "\\Users", "Sam" + "uel", "@" + "gmail", "G:" + "\\My Drive")
    ck("public repo rule: no desktop paths, e-mail addresses or private names in the new code and tests",
       not any(b in "".join(p.read_text(encoding="utf-8") for p in pub) for b in bad_bits))
finally:
    ctrl_view.CONTROLLER_DIR = real_dir
    ck("the real controller files were not touched (hashes before / after)", real_hashes == TL.hashes(real_dir))
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
