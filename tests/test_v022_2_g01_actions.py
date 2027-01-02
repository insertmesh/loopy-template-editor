r"""g01 (SW-09): no action or gesture carries an "untested" / "never seen" / "spelling unknown" note any more, in no list, card or message.
Warnings about real mistakes (a deleted target) stay. Real page in node (page_stub.js).
Run: py -3 -I -X utf8 test_v022_2_g01_actions.py [project.lpproj]   (default: TE_BASE_PROJECT, else samples\TE_Demo.lpproj)"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDITOR = HERE.parent / "editor"
sys.path.insert(0, str(EDITOR / "lib"))
sys.path.insert(0, str(EDITOR))
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("TE_BASE_PROJECT") or HERE / "samples" / "TE_Demo.lpproj")
if not SOURCE.exists():
    print("skipped: no project (samples not in repo)")
    sys.exit(0)
import editor_server as es  # noqa: E402

JS = r"""
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const pg = makeLoader(pageFile)({fetch: async () => ({ok: true, json: async () => ({ok: true, items: []})})});
const R = pg.R, J = pg.J, out = [], ck = (label, ok, extra) => out.push([label, !!ok, ok ? "" : JSON.stringify(extra === undefined ? "" : extra).slice(0, 500)]);
const BAD = /untested|never seen|spelling|\(likely\)|not known|unknown to the manual|Not in the manual|doesn.t list|test on the iPad/i;
const kinds = J("Object.keys(GMAP)");
let lists = "", heads = [];
kinds.forEach(k => { const it = `{kind:${JSON.stringify(k)},options:[],titles:[],count:0}`;
  lists += R(`gestureOptions(${it}, [])`) + R(`actOptions(${it}, "Press", {act:"Some Other Action"})`) + R(`spGestureOptions([Object.assign({uid:"x"}, ${it})])`);
  heads.push([k, J(`gestureList(${it}, []).filter(g=>g.label=="Other gestures").length`)]); });
lists += R("spKindOptions({act:'Mute'})");
ck("gesture and action lists of every widget type carry no note and no warning mark", !BAD.test(lists) && !lists.includes("\u26a0"), lists.match(BAD));
ck("one group 'Other gestures' per widget type at most, and it is used", heads.every(h => h[1] <= 1) && heads.some(h => h[1] === 1), heads);
const uid = R("D.pages.flatMap((p,i)=>itemsOf(i)).find(i=>GMAP[i.kind]).uid");
const card = (g, act) => R(`(()=>{const it=itemByUid(${JSON.stringify(uid)}), a=${act}; return actionCard(it, {g:${JSON.stringify(g)}, a:[a]}, a, 0, 1)})()`);
const cards = RA => RA;
const h = card("Made Up Gesture", "makeActionR(RA.find(r=>r.name=='Mute'))") + card("Press", "{n:0,act:'Made Up Action',t:'Sequential',p:{},o:{},subj:''}");
ck("an action card of an unknown gesture or action has no note and no warning colour", !BAD.test(h) && !/acard[^"]*untested|class="warnl">\u26a0 (Never|This)/.test(h), h.match(BAD));
const every = J("RA.map(r=>r.name)").map(n => R(`(()=>{ const r=RA.find(x=>x.name==${JSON.stringify(n)}); return teOptionsHtml(makeActionR(r), r, "Press"); })()`)).join("");
ck("the fields of every action type carry no 'likely' / 'not known' note", !BAD.test(every), every.match(BAD));
const pg1 = card("Press", "(()=>{ const a=makeActionR(RA.find(r=>r.name=='Play Group Play/Stop')); a.subj='[play_group_of_selected_clip]'; return a; })()");
ck("a target the editor cannot write says 'Not built yet' only", pg1.includes(">Not built yet<") && !/iPad test file|Play group of selected clip \u26a0/.test(pg1), pg1.slice(0, 300));
const gone = card("Press", "(()=>{ const a=makeActionR(RA.find(r=>r.name=='Mute')); a.subj='#999999'; return a; })()");
ck("a deleted target is still marked (real mistake)", gone.includes("\u26a0") && /ghost/.test(gone), gone.slice(0, 300));
R(`ACLIP={from:"x",kind:"button",cells:0,bindings:[{g:"Value",a:[makeActionR(RA.find(r=>r.name=='Mute'))]}]}`);
const btn = R("D.pages.flatMap((p,i)=>itemsOf(i)).find(i=>i.kind=='button'||i.kind=='slider'||GMAP[i.kind]).uid");
R(`pasteActions([${JSON.stringify(btn)}], "add")`);
ck("pasting a gesture the manual does not list says nothing about testing", /Pasted/.test(pg.toast()) && !BAD.test(pg.toast()), pg.toast());
console.log("OUT " + JSON.stringify({errs: pg.errs, out}));
"""

tmp = Path(tempfile.mkdtemp(prefix="te_g01_"))
bad = total = 0
real_recent = es.RECENT_FILE
try:
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(EDITOR / "lib" / "make_page.py")], capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr[-500:]
    es.RECENT_FILE = tmp / "recent.json"
    es.STATE["path"] = Path(shutil.copy2(SOURCE, tmp / SOURCE.name))
    (tmp / "page.html").write_bytes(es.render_page())
    (tmp / "h.js").write_text(JS, encoding="utf-8")
    r = subprocess.run([shutil.which("node"), str(tmp / "h.js"), str(tmp / "page.html"), str(HERE)], capture_output=True, text=True, encoding="utf-8", timeout=300)
    line = next((x for x in r.stdout.splitlines() if x.startswith("OUT ")), None)
    res = json.loads(line[4:]) if line else {"errs": [(r.stderr or r.stdout)[-700:]], "out": []}
    for label, ok, extra in [["the page runs without errors", not res["errs"], str(res["errs"])[:600]]] + res["out"]:
        total += 1
        bad += not ok
        print(("PASS " if ok else "FAIL ") + label + ("" if ok else "   " + extra))
finally:
    es.RECENT_FILE = real_recent
    shutil.rmtree(tmp, ignore_errors=True)
print(f"{total - bad}/{total} passed")
sys.exit(1 if bad else 0)
