"use strict";
/* Page side of test_v022_2_g03_actions.py. usage: node v022_2_g03_harness.js <rendered page.html> <tests dir> */
const path = require("path");
const [pageFile, testsDir] = process.argv.slice(2);
const {makeLoader} = require(path.join(testsDir, "page_stub.js"));
const g = makeLoader(pageFile)({dom: true, fetch: async () => ({json: async () => ({ok: true})})});
const R = g.R, J = g.J, q = JSON.stringify;
function ck(label, cond, extra){ console.log((cond ? "PASS " : "FAIL ") + label); if (!cond && extra !== undefined) console.log("     " + q(extra).slice(0, 900)); }
R("var MENU = null; mxMenu = (e, t, items) => { MENU = items; }; mode = 'setup'");
R(`var CHIPS = []; (function(){ const P = document.getElementById("pbody"), all = P.querySelectorAll;
  P.querySelectorAll = s => { if (s !== ".gchip") return all(s); CHIPS = all("[data-gi]"); return CHIPS; }; })()`);
const P = e => R(`document.getElementById("pbody").querySelector(${q(e)})`);
const html = () => R("document.getElementById('pbody')._h");
const state = () => R("JSON.stringify(E)"), undoN = () => R("undoS.length");
const ev = "({preventDefault(){}, clientX: 5, clientY: 5})";
const uids = J(`Object.keys(BYUID).filter(u => actsOf(u).some(b => b.a.length))`);
const one = uids.find(u => J(`actsOf(${q(u)}).length`) >= 2) || uids[0];
const two = uids.filter(u => u !== one && J(`BYUID[${q(u)}].kind === BYUID[${q(one)}].kind`)).slice(0, 1).concat([one]);
const reset = list => R(`E.drafts = {}; E.actions = {}; undoS = []; redoS = []; ACLIP = null; selG = null; mSelG = null; cur = BYUID[${q(list[0])}].page; sel = new Set(${q(list)}); tab = 'a'; renderPanel()`);
const D = u => J(`draftOf(${q(u)})`), N = u => D(u).reduce((n, b) => n + b.a.length, 0);
const undoBack = (label, before) => { R("undo()"); ck(label + ": one Ctrl+Z brings it back", q(D(one)) === before, D(one)); };

/* one widget */
reset([one]);
const nG = D(one).length;
ck("one widget: Copy all actions with the gesture count, and Remove all actions", html().includes(`id="wcopyall">Copy all actions (${nG} gesture${nG == 1 ? "" : "s"})<`) && html().includes('id="wdelall">Remove all actions<'), html().slice(-600));
P("#wcopyall").onclick();
ck("Copy all actions puts every gesture on the clipboard", J("ACLIP && ACLIP.bindings.length") === nG);
let before = q(D(one)); P("#wdelall").onclick();
ck("Remove all actions empties the widget in one step", N(one) === 0 && undoN() === 1);
undoBack("Remove all actions", before);

const chipMenu = () => { R("renderPanel(); MENU = null"); R(`CHIPS[0].oncontextmenu(${ev})`); return J("MENU.map(x => [x[0], !!x[1]])"); };
const run = label => R(`MENU.find(x => x[0] === ${q(label)})[1]()`);
reset([one]);
let m = chipMenu();
ck("chip menu: the five entries", q(m.map(x => x[0])) === q(["Copy all", "Paste all", "Duplicate all", "Remove all", "Remove gesture"]), m);
ck("chip menu: Paste all greyed with an empty clipboard", m[1][1] === false && m[0][1] && m[2][1] && m[3][1] && m[4][1], m);
const g0 = D(one)[0].g, n0 = D(one)[0].a.length;
run("Copy all"); ck("chip Copy all copies that gesture only", J("ACLIP.bindings.map(b => b.g)").join() === g0 && J("ACLIP.bindings[0].a.length") === n0);
for (const [label, want] of [["Duplicate all", 2 * n0], ["Paste all", 2 * n0], ["Remove all", 0]]){
  R("E.drafts = {}; undoS = []"); before = q(D(one)); chipMenu(); run(label); g.answer();
  const b = D(one).find(x => x.g === g0);
  ck("chip " + label + ": " + want + " action(s), one step", !!b && b.a.length === want && undoN() === 1, {len: b && b.a.length, u: undoN()});
  undoBack("chip " + label, before);
}
R("E.drafts = {}; undoS = []"); before = q(D(one)); chipMenu(); run("Remove gesture");
ck("chip Remove gesture takes the gesture away, one step", !D(one).some(x => x.g === g0) && undoN() === 1);
undoBack("chip Remove gesture", before);

/* several widgets */
reset(two);
ck("several: no paste or replace buttons with an empty clipboard", !/id="mp(aste|gest|all)"/.test(html()));
R(`copyActions(itemByUid(${q(one)}))`);
ck("several: after copying, the panel shows Paste, Replace the same gestures, Replace all actions", html().includes('id="mpaste"') && html().includes('id="mpgest">Replace the same gestures<') && html().includes('id="mpall">Replace all actions<'), html().slice(0, 900));
for (const [id, mode] of [["#mpgest", "gesture"], ["#mpall", "all"]]){
  R("E.drafts = {}; undoS = []; var MODE = null; var _pa = pasteActions; pasteActions = (u, m) => { MODE = [u.length, m]; _pa(u, m); }; renderPanel()");
  P(id).onclick(); g.answer();
  ck("several: " + id + " pastes with mode " + mode + " on all selected", q(J("MODE")) === q([two.length, mode]), J("MODE"));
  R("pasteActions = _pa");
}

const gest = () => { R("renderPanel(); MENU = null"); const gv = J("mSelG"); R(`document.getElementById("pbody").querySelector("#mgest")`); R(`teMultiGestureMenu(${ev}, [...sel].map(itemByUid), mSelG)`); return gv; };
reset([one, one === two[0] ? two[1] : two[0]]);
const other = two.find(u => u !== one);
R(`E.drafts = {}; E.drafts[${q(other)}] = JSON.parse(JSON.stringify(actsOf(${q(one)}))); undoS = []`);
let gv = gest();
const cnt = u => (D(u).find(x => x.g === gv) || {a: []}).a.length, c0 = cnt(one);
ck("several: gesture list menu has the five entries, Copy all on (same actions), Paste all greyed", q(J("MENU.map(x => x[0])")) === q(["Copy all", "Paste all", "Duplicate all", "Remove all", "Remove gesture"]) && J("MENU.map(x => !!x[1])").join() === "true,false,true,true,true", J("MENU.map(x=>[x[0],!!x[1]])"));
run("Copy all"); ck("several: Copy all copies the gesture", J("ACLIP.bindings.length") === 1 && J("ACLIP.bindings[0].g") === gv);
R("ACLIP && 0");
for (const [label, f] of [["Duplicate all", () => cnt(one) === 2 * c0 && cnt(other) === 2 * c0], ["Paste all", () => cnt(one) === 2 * c0 && cnt(other) === 2 * c0], ["Remove all", () => cnt(one) === 0 && cnt(other) === 0],
    ["Remove gesture", () => !D(one).some(x => x.g === gv) && !D(other).some(x => x.g === gv)]]){
  R("undoS = []; ACLIP.home = null"); const b0 = state(); gest(); run(label); g.answer();
  ck("several: " + label + " works on both widgets in one step", f() && undoN() === 1, {a: cnt(one), b: cnt(other), u: undoN()});
  R("undo()"); ck("several: " + label + ": one Ctrl+Z brings it back", state() === b0);
}
R(`E.drafts[${q(other)}].find(b => b.g === ${q(gv)}).a.push(JSON.parse(JSON.stringify(E.drafts[${q(other)}].find(b => b.g === ${q(gv)}).a[0])))`);
R(`mSelG = ${q(gv)}`); gest(); ck("several: Copy all greyed when the widgets' actions differ", J("!MENU[0][1] && MENU[0][2] === 'off'"), [J("mSelG"), gv, J("MENU.map(x=>[x[0],!!x[1]])"), cnt(one), cnt(other)]);
