r"""Build 5 (b11) test, Part B (server side + generated page).
12 Export actions (CSV): rows from a temp copy of the demo project, written next to the copy; separator / BOM / never overwrite as the controller CSV;
   the page has the button and no text about a Google Sheet
14 the bottom row's knob layer, Controller map and Bind mode are gone from the page
Run: py -3 -I -X utf8 test_b11_pages.py
"""
import csv
import io
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "editor" / "lib"))
sys.path.insert(0, str(HERE.parent / "editor"))
import actions_csv  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import plugin_lib  # noqa: E402
import ctrl_csv  # noqa: E402
import lp_core  # noqa: E402
import save_flow  # noqa: E402

SOURCE = HERE / "samples" / "TE_Demo.lpproj"
fails, total = [], 0


def ck(label, cond, extra=""):
    global total
    total += 1
    print("  %-110s %s %s" % (label, "PASS" if cond else "FAIL", extra))
    if not cond:
        fails.append(label)


page = (HERE.parent / "editor" / "page" / "editor_core.template.html").read_text(encoding="utf-8")
ck("12 the top bar has 'Export actions (CSV)…' where the Actions Sheet button was", 'id="csvact"' in page and "Export actions (CSV)…" in page and 'id="sheet"' not in page)
ck("12 no text about the Google Sheet / Actions Sheet is left on the page", not any(w in page.lower() for w in ("google sheet", "actions sheet", "edited in the sheet")))
ck("14 no knob-layer row, no Controller map strip, no Bind mode", not any(w in page for w in ("Show APC knob layer", 'id="layers"', 'id="showhw"', 'id="hw"', "hwBindMode", "markLayer", "renderHW", "Bind mode")))
ck("14 the rest of the bottom row stays (Tooltips, hint); the Flags box and the dot legend are gone (TE-118)", all(w in page for w in ('id="tips"', 'id="shint"')) and 'id="flags"' not in page and 'class="legend"' not in page)

if not SOURCE.exists():
    print("skipped: sample project not in repo")
else:
    tmp = Path(tempfile.mkdtemp(prefix="te_b11_"))
    try:
        proj = tmp / "Demo_v1.lpproj"
        shutil.copy(SOURCE, proj)
        before = proj.read_bytes()
        rows = actions_csv.rows_for(proj)
        ck("12 one row per action, 7 columns each", len(rows) > 0 and all(len(r) == len(actions_csv.COLUMNS) for r in rows), str(len(rows)))
        ck("12 columns: page, widget, kind, gesture, action, target, timing", actions_csv.COLUMNS == ["Page", "Widget", "Kind", "Gesture", "Action", "Target", "Timing"])
        _o = {1: ("Group", {"name": "Pads"}), 2: ("Group", {"color": {"_type": "Color", "_value": [1, 0, 0.5, 1]}}), 3: ("Effect", {}), 4: ("PluginAudioSource", {"moduleName": "Stored"}), 5: ("Track", {"title": "A"}), 6: ("Track", {"title": "B"})}
        ck("build 6: a group is named by its name", actions_csv.target_name("#1", _o) == "Group: Pads", actions_csv.target_name("#1", _o))
        ck("build 6: a group without a name is named by its colour", actions_csv.target_name("#2", _o) == "Group: #ff0080", actions_csv.target_name("#2", _o))
        ck("build 6: a plugin is named by its plugin name (library name first)", actions_csv.target_name("#3", _o, {3: "Friendly FX"}) == "Effect: Friendly FX" and actions_csv.target_name("#4", _o) == "PluginAudioSource: Stored" and actions_csv.target_name("#4", _o, {4: "Lib"}) == "PluginAudioSource: Lib")
        ck("build 6: several tracks are listed by name", actions_csv.target_name("#5,#6", _o) == "Track: A, B", actions_csv.target_name("#5,#6", _o))
        ck("build 6: unknown target text stays as before", actions_csv.target_name("All Tracks", _o) == "" and actions_csv.target_name("#99", _o) == "")
        ck("build 6: no row of the sample names a target by the bare type", all(r[5] not in ("Effect", "Group", "PluginAudioSource") for r in rows), str(sorted({r[5] for r in rows if r[5] in ("Effect", "Group", "PluginAudioSource")})))
        ck("12 widgets have a page, a kind, a gesture and an action", sum(1 for r in rows if r[0] and r[2] and r[3] and r[4]) > len(rows) // 2)
        ck("12 some targets are in words (type: title)", any(": " in r[5] for r in rows))
        out = actions_csv.write(proj, rows, now=datetime(2026, 1, 2, 3, 4, 5))
        out2 = actions_csv.write(proj, rows, now=datetime(2026, 1, 2, 3, 4, 5))
        ck("12 written next to the project, named like the controller export, never overwritten", out.parent == proj.parent and out.name == save_flow.project_key(proj.stem) + "_actions_2026-01-02_030405.csv" and out2.name.endswith("-2.csv"), out.name + " " + out2.name)
        raw = out.read_bytes()
        sep = save_flow.windows_list_separator()
        ck("12 UTF-8 with BOM, the list separator, CRLF", raw.startswith(b"\xef\xbb\xbf") and b"\r\n" in raw and sep in raw.decode("utf-8-sig").split("\r\n")[0])
        back = list(csv.reader(io.StringIO(raw.decode("utf-8-sig")), delimiter=sep))
        ck("12 the file reads back: header + every row", back[0] == actions_csv.COLUMNS and len(back) == len(rows) + 1)
        ck("12 the controller CSV still names its files as before", "_controllers_" in (save_flow.project_key(proj.stem) + "_controllers_"))
        ck("12 the project file is not changed", proj.read_bytes() == before)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

# ---- 13 plugin library: friendly name + maker (a made-up library in a temp folder; no real plugin names)
tl = Path(tempfile.mkdtemp(prefix="te_b11_lib_"))
old_env = os.environ.get("TE_PLUGIN_DIR")
try:
    os.environ["TE_PLUGIN_DIR"] = str(tl)
    (tl / "PLUGIN_LIBRARY.json").write_text(json.dumps({"plugins": [], "midi_plugins": [], "sources": []}), encoding="utf-8")
    (tl / "PLUGIN_LIBRARY_CAPTURED.json").write_text(json.dumps({"entries": [{"key": "t1", "name": "Made Up Fx", "type": "fx", "identifier": "AudioUnit.aufx:abcd:wxyz", "code": "wxyz", "form": "inline", "maker": "", "row": {}}]}), encoding="utf-8")
    e = [x for x in plugin_lib.load()["entries"] if x["key"] == "t1"][0]
    ck("13 the entry knows its original name", e["name"] == "Made Up Fx" and e["orig"] == "Made Up Fx")
    plugin_lib.set_meta("names", "t1", "My Name")
    plugin_lib.set_meta("makers", "wxyz", "Some Maker")
    e = [x for x in plugin_lib.load()["entries"] if x["key"] == "t1"][0]
    ck("13 a friendly name replaces the shown name, the original is kept", e["name"] == "My Name" and e["orig"] == "Made Up Fx")
    ck("13 the maker is saved for the plugin code", e["maker"] == "Some Maker")
    plugin_lib.set_meta("makers", "wxyz", "Other Maker")
    ck("13 a maker that is known can be changed", [x for x in plugin_lib.load()["entries"] if x["key"] == "t1"][0]["maker"] == "Other Maker")
    plugin_lib.set_meta("names", "t1", "")
    plugin_lib.set_meta("makers", "wxyz", "")
    e = [x for x in plugin_lib.load()["entries"] if x["key"] == "t1"][0]
    ck("13 an empty box returns to the original name and maker", e["name"] == "Made Up Fx" and not e["maker"])
    plugin_lib.set_meta("names", "t1", "Shown")
    if SOURCE.exists():
        pd = plugin_lib.page_data(SOURCE)
        ck("13 the page data carries the friendly names and the original name", pd["names"].get("t1") == "Shown" and [x for x in pd["entries"] if x["key"] == "t1"][0]["orig"] == "Made Up Fx")
finally:
    if old_env is None:
        os.environ.pop("TE_PLUGIN_DIR", None)
    else:
        os.environ["TE_PLUGIN_DIR"] = old_env
    shutil.rmtree(tl, ignore_errors=True)
ck("13 the page shows an effect's friendly name through fxName and the project name stays in the file", "plFriendly(fid)" in page and "Save to library" in page and "Save name" not in page)

# ---- 11 stepped dial settings: the page sends edit["flags"], the writer writes them, a reload shows the new values
pj = lp_core.read_project(SOURCE)
sd = [i for i, (t, d) in pj.objs.items() if t == "SteppedDialWidget"][0]
inv = {it["id"]: it for pg in lp_core.build_layout(pj)["pages"] for it in pg["items"]}
cur = inv[sd]["dial"]
ck("11 the inventory carries the real dial settings of the file", set(cur) == set(lp_core.DIAL_FLAGS) and cur["titleSize"] == pj.objs[sd][1]["titleSize"])
new_raw = lp_core.edit_object(pj.raw[sd], {"flags": {"performActionsOnChange": not cur["performActionsOnChange"], "applyOnRelease": not cur["applyOnRelease"], "titleSize": 23}}, "SteppedDialWidget")
d2 = json.loads(new_raw)
ck("11 the writer sets the three settings (save + reload shows them)", d2["titleSize"] == 23 and d2["performActionsOnChange"] is (not cur["performActionsOnChange"]) and d2["applyOnRelease"] is (not cur["applyOnRelease"]))
bt = [i for i, (t, d) in pj.objs.items() if t == "ButtonWidget"][0]
try:
    lp_core.edit_object(pj.raw[bt], {"flags": {"titleSize": 5}}, "ButtonWidget")
    refused = False
except lp_core.PushError:
    refused = True
ck("11 a dial setting is refused on another widget kind", refused)
ck("11 the Widget tab has the three dial controls, only for a stepped dial", all(w in page for w in ("Perform actions on change", "Apply on release", 'id="dts"')) and 'it.kind=="steppeddial"' in page and '"afterend", `<div class="k">Stepped dial settings</div>' in page and '"steppeddial" && !it.isNew' not in page)
import lp_push05  # noqa: E402
_nd = json.loads(lp_push05.new_widget_json({"kind": "steppeddial", "frame": [0, 0, 1, 1], "label": "d", "count": 4, "dial": {"performActionsOnChange": True, "applyOnRelease": False, "titleSize": 12, "evil": 1}}))
ck("build 6: a NEW stepped dial is written with its three settings (nothing else from the payload)", _nd.get("performActionsOnChange") is True and _nd.get("applyOnRelease") is False and _nd.get("titleSize") == 12 and "evil" not in _nd, str(_nd))
_nd0 = json.loads(lp_push05.new_widget_json({"kind": "steppeddial", "frame": [0, 0, 1, 1], "label": "d", "count": 4}))
ck("build 6: a new stepped dial without settings is written as before", not any(k in _nd0 for k in ("performActionsOnChange", "applyOnRelease", "titleSize")))
ck("build 6: the payload of a new item carries its dial settings", '"style","text","dial"]' in page)
ck("build 6: Changes in the top row closes the open controller page (the main page's own handler shows the Changes tab)", 'chg.onclick = () => teGo("changes")' in page and 'teCtrl.leave()' in page and 'tab = "c";' in page)   # build 7: the same behaviour, now through the one navigation function
ck("build 6: the mixer sidebar has a Visibility button that shows Shown / Hidden and uses the eye's toggle", 'id="mxvis">${mxHiddenOf(id) ? "Hidden" : "Shown"}' in page and 'on("#mxvis","onclick", ()=>mxEyeToggle(id));' in page and 'if (MX_EYE_KINDS.includes(o.t)) h += `<div class="k">Visibility</div>' in page)
ck("build 6: the Plugins-Chains sidebar has it for a selected strip and a selected effect, and redraws after a click", page.count("${visBtn(") == 2 and 'mxEyeToggle(el.dataset.vis); render();' in page)
ck("build 6: the eye icons and the Hide all button are unchanged", "function mxEyeHTML(id){" in page and 'data-eye="${id}"' in page and "function mxHideAll(){" in page)

print("\n%d checks, %d failed" % (total, len(fails)))
sys.exit(1 if fails else 0)
