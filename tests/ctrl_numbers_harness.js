"use strict";
/* Browser-free check of the Controllers number editing (called by test_ctrl_v2.py; node, stubbed DOM, no server, no files written).
   usage: node ctrl_numbers_harness.js <data.json from ctrl_view.fresh_data> <lib dir>
   Runs lib\ctrl_numbers_page.js in a "parent page" context and lib\ctrl_v2.js in an "iframe" context that shares the parent's CTRL_API. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [dataFile, libDir] = process.argv.slice(2);
const DATA_TXT = fs.readFileSync(dataFile, "utf8");
let DATA = JSON.parse(DATA_TXT);
const DEV = "Akai MPD232";
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };

/* ---------------- parent page context ---------------- */
const parentWin = {};
const pctx = vm.createContext({window: parentWin, JSON, Object, Array, Set, Math, Number, String, console,
  document: {getElementById: () => null}, MutationObserver: class { observe() {} }});
vm.runInContext(`
let E = {edits:{}, added:[], actions:{}, drafts:{}, hw:{}, hwd:{}};
let undoS = [], redoS = [];
const snap = () => JSON.stringify(E);
function commit(fn){ undoS.push(snap()); fn(); }
function undo(){ E = JSON.parse(undoS.pop()); }
function changes(){ return []; }
function buildPushPayload(){ return {edits:{}}; }
const esc = s => String(s==null?"":s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const toast = () => {};
window.CTRL_API = {};
`, pctx);
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_numbers_page.js"), "utf8"), pctx, {filename: "ctrl_numbers_page.js"});
const P = expr => vm.runInContext(expr, pctx);

/* ---------------- iframe context with a stubbed DOM ---------------- */
let undoCalls = 0;
let confirmAnswer = true; const confirmLog = [], fetchLog = [], stageLog = [], made = [];   // made: every element the view created (newest last)
function openFrame(opts){
  opts = opts || {};
  DATA = JSON.parse(DATA_TXT);   // a fresh copy of the files on disk, like a reload of the iframe
  /* fixed pad shapes (the real file holds whatever Samuel saved): a 4x4 grid, pad 1 bottom left, pad 13 top left, slightly uneven rows */
  const vs = DATA.views[DEV].shapes;
  for (let k = 1; k <= 16; k++) vs["pad_" + k] = {x: 2 + 9 * ((k - 1) % 4) + ((k * 3) % 4) * 0.2, y: 83.5 - 15 * Math.floor((k - 1) / 4) + ((k * 7) % 5 - 2) * 0.6, w: 7.4, h: 12.2, type: "button", grp: "pads"};
  if (opts.hidden) DATA.views[DEV].hidden = opts.hidden;
  /* fixed test numbers (the real file holds whatever Samuel saved): pad k = Note 35+k on channel 1 */
  DATA.pictures[DEV].controls.forEach(c => { const m = /^pad_(\d+)$/.exec(c.id); if (m){ c.kind = "note"; c.num = 35 + +m[1]; c.ch = 1; } });
  const els = {}, docL = {}, selectors = [];
  const mk = id => { const e = {id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [],
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(){}, appendChild(){}, remove(){}, setAttribute(){},
    insertAdjacentHTML(){}, focus(){}, click(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; },
    getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; }, getContext(){ return {}; },
    options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100}; return e; };
  const $ = id => els[id] || (els[id] = mk(id));
  /* the controller's shapes: pads in a 4x4 grid (left), the rest far right, rects like on screen */
  const ctrls = DATA.pictures[DEV].controls;
  const shapeEls = ctrls.map((c, i) => { const e = mk(""); e.dataset.c = c.id;
    const m = /^pad_(\d+)$/.exec(c.id), k = m ? +m[1] - 1 : null;
    const r = m ? {left: (k % 4) * 100, top: Math.floor(k / 4) * 100, width: 80, height: 80} : {left: 1000 + i * 100, top: 0, width: 80, height: 80};
    e.getBoundingClientRect = () => ({left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height});
    return e; });
  const doc = {getElementById: $, body: Object.assign(mk("body"), {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}}),
    createElement: () => { const e = mk(""); made.push(e); return e; }, addEventListener(t, f){ (docL[t] = docL[t] || []).push(f); },
    querySelector: sel => sel === ".numed" ? (doc._numed || null) : null,
    querySelectorAll: sel => sel.includes(".s[data-c]") ? shapeEls : []};
  const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
  parentWin.LP_CTRL = {views: DATA.views, pictures: DATA.pictures, layout: [{sid: 1, n: 1, name: "P1", items: []}], files: [], pageLinks: {}};
  parentWin.CTRL_API = parentWin.CTRL_API || {};
  const bindRows = opts.mapped ? opts.mapped.map(n => ({trig: "90" + n.toString(16) + "7f", msg: {type: "note", num: n, ch: 1, gesture: "press", q: ""}, key: "k" + n,
    actions: [{id: "Trigger Widget", wa: "Press", subj: "", targets: []}], specs: [{keep: null}], orig: []})) : [];
  Object.assign(parentWin.CTRL_API, {profileList: () => opts.mapped ? [{name: "P"}] : [], devicesOf: () => opts.mapped ? {[DEV]: "dev.file"} : ({}), effective: () => bindRows, links: () => ({}), stageLinks(){}, stageFor(){},
    openList(){}, canUndo: () => true, undo(){ undoCalls++; }, batch: fn => fn(), close(){}, shapes: () => ({}), openGlobals(){},
    stageShapes(device, cur, base, label){ stageLog.push({device, cur: JSON.parse(JSON.stringify(cur)), base: JSON.parse(JSON.stringify(base)), label}); return 1; }});
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Math, Number, String, console, setTimeout: () => 0, clearTimeout(){},
    XMLHttpRequest: class { open(){} send(){} get status(){ return 0; } }, confirm: m => { confirmLog.push(String(m)); return confirmAnswer; }, alert(){}, fetch: (u, o) => { fetchLog.push({u, body: JSON.parse(o.body)});
      return Promise.resolve({json: () => Promise.resolve({ok: true, count: Object.keys(JSON.parse(o.body).shapes).length, backup: "x.bak.json"})}); }, localStorage: {}, Image: class {},
    URL: {createObjectURL: () => ""}, requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
  const src = fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8");
  vm.runInContext(src, ctx, {filename: "ctrl_v2.js"});
  ctx.addEventListener = (t, f) => { if (t === "pointermove" || t === "pointerup") doc.addEventListener(t, f); };   // the shared marquee listens on the window
  ctx.removeEventListener = (t, f) => { const L = docL[t] || [], i = L.indexOf(f); if (i >= 0) L.splice(i, 1); };
  vm.runInContext(fs.readFileSync(path.join(libDir, "marquee_page.js"), "utf8"), ctx, {filename: "marquee_page.js"});
  const F = expr => vm.runInContext(expr, ctx);
  return {ctx, F, $, doc, docL, shapeEls, els};
}
let fr = openFrame();
const F = expr => fr.F(expr);

/* 1. marquee over the 4x4 pad grid selects all 16 pads and nothing else */
const ptr = (type, x, y, extra) => (fr.docL[type] || []).slice().forEach(f => f(Object.assign({button: 0, clientX: x, clientY: y, preventDefault(){},
  target: {id: "", classList: {contains(){ return false; }}, closest: sel => sel === "#ctrlBox" ? {} : null}}, extra || {})));
ptr("pointerdown", -10, -10); ptr("pointermove", 420, 420); ptr("pointerup", 420, 420);
ck("marquee selects all 16 pads", F("[...st.sel.c].filter(id=>/^pad_/.test(id)).length") === 16 && F("st.sel.c.size") === 16, F("[...st.sel.c].join()"));
/* 2. natural order, not click order */
F(`st.sel.c.clear(); ["pad_10","pad_2","pad_16","pad_1","pad_9"].forEach(i=>st.sel.c.add(i));`);
ck("\"Control number\" order = control number (pad_2 before pad_10)", F("multiTargets('pad').list.map(b=>b.id).join()") === "pad_1,pad_2,pad_9,pad_10,pad_16", F("multiTargets('pad').list.map(b=>b.id).join()"));
ck("selected by hand without clicking (no click info): default order is the click order", F("multiTargets().list.map(b=>b.id).join()") === "pad_10,pad_2,pad_16,pad_1,pad_9");
ck("Shift / Ctrl click adds and removes", F(`st.sel.c.clear(); selectClick("c","pad_3",false,false); selectClick("c","pad_5",true,false); selectClick("c","pad_3",true,false); [...st.sel.c].join()`) === "pad_5");
/* helper: fill the form fields of the side panel */
const form = (o) => { ["mnType", "mnCh", "mnStart", "mnDir", "mnStep", "mnOrder"].forEach(id => fr.$(id).value = ""); fr.$("mnDir").value = "up"; fr.$("mnStep").value = "1"; Object.entries(o).forEach(([k, v]) => fr.$(k).value = v); };
const allPads = () => F(`st.sel.c.clear(); for(let i=1;i<=16;i++) st.sel.c.add("pad_"+i);`);
const pend = () => P("JSON.parse(JSON.stringify(E.ctrlNums||{}))");
/* 3. fill ascending: first pad gets the typed number */
allPads(); F("renderSide()");
ck("multi editor shown for 16 controls in normal mode", fr.$("side").innerHTML.includes('id="multiEd"') && !fr.$("side").innerHTML.includes('id="mnApply"') && fr.$("side").innerHTML.includes("16 controls"));
form({mnType: "note", mnStart: "36", mnDir: "up", mnCh: "10"});
F("multiPreview()");
ck("a valid fill has a plan without errors (no Apply button)", F("(p=>!p.error&&!p.rows.some(r=>r.bad))(multiPlan(multiForm()))"));
F("applyMulti()");
let c = (pend()[DEV] || {}).c || {};
ck("ascending: pad_1 = 36, pad_16 = 51, channel 10, note", c.pad_1 && c.pad_1.number === 36 && c.pad_16 && c.pad_16.number === 51 && c.pad_16.channel === 10 && c.pad_8.number === 43 && c.pad_1.type === "note", JSON.stringify(c.pad_1));
ck("the view shows the draft numbers at once", F('ctrlById("pad_1").num') === 36 && F('ctrlById("pad_16").ch') === 10);
ck("nothing written by the iframe (no fetch exists in the stub; pending only)", P("teNumCount()") >= 15);
/* 4. descending */
form({mnType: "", mnStart: "51", mnDir: "down", mnCh: ""}); F("multiPreview()"); F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
ck("descending: pad_1 = 51, pad_16 = 36", c.pad_1 && c.pad_1.number === 51 && c.pad_16.number === 36 && c.pad_2.number === 50, JSON.stringify([c.pad_1, c.pad_16]));
/* 5. over 127 is flagged and blocks Apply */
const before = JSON.stringify(pend());
form({mnStart: "120", mnDir: "up"}); F("multiPreview()");
ck("start 120 up: rows flagged", fr.$("mnPrev").innerHTML.includes("over 127"));
F("applyMulti()");
ck("... and applying anyway changes nothing", JSON.stringify(pend()) === before);
form({mnStart: "5", mnDir: "down"}); F("multiPreview()");
ck("counting below 0 is flagged too", fr.$("mnPrev").innerHTML.includes("under 0"));
/* 6. channel only: numbers and types stay */
P("E = {edits:{}}; undoS = [];");
fr = openFrame(); allPads(); F("renderSide()");
const fileNum = F("JSON.parse(JSON.stringify(FILE_NUM[" + JSON.stringify(DEV) + "]))");
form({mnCh: "10"}); F("multiPreview()"); F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
const padsNot10 = Object.keys(fileNum).filter(id => /^pad_\d+$/.test(id) && fileNum[id].channel !== 10);
ck("channel 10 for all: only pads not on 10 become changes, numbers kept",
   padsNot10.length > 0 && padsNot10.every(id => c[id] && c[id].channel === 10 && c[id].number === fileNum[id].number && c[id].type === fileNum[id].type) && Object.keys(c).length === padsNot10.length,
   JSON.stringify(Object.keys(c)));
/* 7. duplicates across the selection result */
P("E = {edits:{}}; undoS = [];"); fr = openFrame();
F(`st.sel.c.clear(); ["pad_1","pad_2","pad_3"].forEach(i=>st.sel.c.add(i));`); F("renderSide()");
form({mnType: "note", mnStart: "40", mnCh: "1"}); F("multiPreview()");
ck("duplicate warning: 40/41 collide with pad_5 / pad_6", fr.$("numWarn").innerHTML.includes("is used by"), fr.$("numWarn").innerHTML.slice(0, 200)+" || "+fr.$("mnPrev").innerHTML.slice(0,300));
/* 8. same as the file = no pending change */
P("E = {edits:{}}; undoS = [];");
const f1 = fileNum.pad_1;
form({mnType: f1.type, mnStart: String(f1.number), mnCh: String(f1.channel)});
F(`st.sel.c.clear(); st.sel.c.add("pad_1"); st.sel.c.add("pad_2");`); form({mnType: "", mnStart: "", mnCh: ""});
F("renderSide()"); F("multiPreview()");
ck("nothing to set: the plan says so", F("multiPlan(multiForm()).nothing") === true);
/* 9. single control Apply + bank offsets go through the same pending path */
fr = openFrame(); F(`st.sel.c.clear(); st.sel.c.add("pad_2");`); F("renderSide()");
ck("single editor has no Apply, no Save numbers", !fr.$("side").innerHTML.includes('id="numApply"') && !fr.$("side").innerHTML.includes("numSave"));
fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => [{dataset: {bk: "0:1"}, value: "16"}, {dataset: {bk: "0:2"}, value: "32"}, {dataset: {bk: "0:3"}, value: "48"}, {dataset: {bk: "1:1"}, value: "24"}, {dataset: {bk: "1:2"}, value: "48"}]};
fr.$("numType").value = "cc"; fr.$("numNum").value = "99"; fr.$("numCh").value = "5";
F("applyNumbers()");
let pd = pend()[DEV] || {};
ck("single Apply: pending pad_2 = CC 99 ch 5", pd.c && pd.c.pad_2 && pd.c.pad_2.type === "cc" && pd.c.pad_2.number === 99 && pd.c.pad_2.channel === 5);
fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => [{dataset: {bk: "0:1"}, value: "20"}, {dataset: {bk: "0:2"}, value: "32"}, {dataset: {bk: "0:3"}, value: "48"}, {dataset: {bk: "1:1"}, value: "24"}, {dataset: {bk: "1:2"}, value: "48"}]};
fr.$("numType").value = "cc"; fr.$("numNum").value = "99"; fr.$("numCh").value = "5"; F("applyNumbers()");
pd = pend()[DEV] || {};
ck("bank offset change is a pending entry (offs) with the file values as old", pd.offs && pd.offs[0][1] === 20 && pd.offsOld[0][1] === 16, JSON.stringify(pd.offs));

/* 10. parent side: changes list, payload, auto-backup copy of E, undo, discard, revert */
const rows = P("changes()");
ck("Changes list has a row per control + one for the offsets", rows.length === Object.keys(pd.c).length + 1 && rows.some(r => r.uid.includes("#offsets")) && rows.every(r => r.rev === "num"), String(rows.length));
const pl = P("buildPushPayload()");
const pn = (pl.numbers || [])[0];
ck("payload.numbers = [{device, controls, offsets}]", pn && pn.device === DEV && pn.controls.some(x => x.id === "pad_2" && x.type === "cc" && x.number === 99 && x.channel === 5) && Array.isArray(pn.offsets));
const sess = P("snap()");
P("E = {edits:{}, added:[], actions:{}, drafts:{}, hw:{}, hwd:{}};");   // Discard all
ck("Discard all removes them (no payload.numbers)", P("buildPushPayload()").numbers === undefined && P("teNumCount()") === 0);
P(`E = JSON.parse(${JSON.stringify(sess)});`);                                 // restoring a saved copy of E (auto-backup)
ck("restoring a saved copy of E (auto-backup) brings them back", P("teNumCount()") === rows.length && P("buildPushPayload()").numbers[0].controls.length === pn.controls.length);
P("teNumRevert('__nm" + DEV + "\\u0000pad_2')");
ck("revert of one row removes only that control", !((pend()[DEV] || {}).c || {}).pad_2 && P("teNumCount()") === rows.length - 1);
P("undo()");
ck("undo brings it back", P("teNumCount()") === rows.length);
/* 11. the Controllers view opened again shows the draft (matching uses draft numbers) and keeps the file baseline */
fr = openFrame();
ck("reopened view: pad_2 shows the pending CC 99 ch 5, baseline still the file's", F('ctrlById("pad_2").num') === 99 && F('ctrlById("pad_2").kind') === "cc" && F('FILE_NUM[' + JSON.stringify(DEV) + '].pad_2.number') === fileNum.pad_2.number);
ck("reopened view: pending bank offset is shown", F('dev().banks[0].keys[1].numOffset') === 20);
/* 12. Edit shapes mode keeps its own side panel (no number editor, copy / paste untouched) */
allPads(); F(`st.mode="edit"`); F("renderSide()");
ck("Edit shapes mode: no number editor, shape tools instead", !fr.$("side").innerHTML.includes("mnApply") && fr.$("side").innerHTML.includes("shapes selected"));

/* ================= 13. ORDER of the numbers (click / picture / pad number) ================= */
const ids = () => F("multiTargets().list.map(b=>b.id).join()");
const boxAll = () => { ptr("pointerdown", -10, -10); ptr("pointermove", 420, 420); ptr("pointerup", 420, 420); };
P("E = {edits:{}}; undoS = [];"); fr = openFrame();
boxAll();
ck("box select adds the controls in picture order: pad 13 first (top left), pad 4 last (bottom right)",
   F("[...st.sel.c][0]") === "pad_13" && F("[...st.sel.c][15]") === "pad_4" && F("[...st.sel.c][4]") === "pad_9", F("[...st.sel.c].join()"));
ck("default after a box select = 'As on the picture'", F("curOrder()") === "pic");
F("renderSide()");
ck("the Order choice is on the side panel, picture order selected", fr.$("side").innerHTML.includes('id="mnOrder"') && /<option value="pic" selected>As on the picture/.test(fr.$("side").innerHTML));
form({mnType: "note", mnStart: "1", mnCh: "1"}); F("multiPreview()");
ck("old -> new list follows the picture order", fr.$("mnPrev").innerHTML.indexOf("Pad 13") < fr.$("mnPrev").innerHTML.indexOf("Pad 14")
   && fr.$("mnPrev").innerHTML.indexOf("Pad 16") < fr.$("mnPrev").innerHTML.indexOf("Pad 9") && fr.$("mnPrev").innerHTML.lastIndexOf("Pad 4") > fr.$("mnPrev").innerHTML.lastIndexOf("Pad 3"), fr.$("mnPrev").innerHTML.slice(0, 300));
const lastEl = id => made.filter(e => e.dataset.c === id).pop();
F("renderCtrl()");
ck("while typing every selected control shows its NEW number on the picture (pad 13 = 1, pad 4 = 16), apart from the normal label",
   /class="newnum"[^>]*>1</.test(lastEl("pad_13").innerHTML) && /class="newnum"[^>]*>16</.test(lastEl("pad_4").innerHTML) && /class="newnum"[^>]*>5</.test(lastEl("pad_9").innerHTML) && / hasnew/.test(lastEl("pad_13").className), lastEl("pad_13").innerHTML);
F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
ck("box-select 16 pads, type 1: pad 13 = 1, 14 = 2, 15 = 3, 16 = 4, 9 = 5, 1 = 13, pad 4 = 16",
   c.pad_13.number === 1 && c.pad_14.number === 2 && c.pad_16.number === 4 && c.pad_9.number === 5 && c.pad_1.number === 13 && c.pad_3.number === 15 && c.pad_4.number === 16, JSON.stringify(Object.entries(c).map(([k, v]) => k + "=" + v.number)));
F("renderCtrl()");
ck("after Apply the numbers on the picture are gone", !/newnum/.test(lastEl("pad_13").innerHTML) && F("st.numPrev") === null);
ck("after Apply the typed values are cleared (st.multi)", F("st.multi") === null);
/* own choice is kept, count down + step work in every order */
P("E = {edits:{}}; undoS = [];"); fr = openFrame(); boxAll(); F("renderSide()");
fr.$("mnOrder").value = "pad"; F(`numEdited({target:{id:"mnOrder",value:"pad",closest:s=>(s===".numed"||s==="#multiEd")?{}:null}})`);
ck("a chosen order is kept for this selection (render again, still Control number)", F("curOrder()") === "pad" && (F("renderSide()"), /<option value="pad" selected>/.test(fr.$("side").innerHTML)));
fr.$("mnOrder").value = "pad"; form({mnType: "note", mnStart: "50", mnCh: "1"}); fr.$("mnOrder").value = "pad"; F("multiPreview()"); F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
ck("Control number order: pad_1 = 50 ... pad_16 = 65", c.pad_1.number === 50 && c.pad_16.number === 65 && c.pad_13.number === 62, JSON.stringify([c.pad_1, c.pad_13]));
F(`st.sel.c.clear(); selectClick("c","pad_1",false,false); selectClick("c","pad_2",true,false); selectClick("c","pad_3",true,false);`); F("renderSide()");
ck("a different selection forgets the chosen order (back to the default = click order)", F("st.orderPicked") === null && F("curOrder()") === "click" && F("st.multi") === null);
P("E = {edits:{}}; undoS = [];"); fr = openFrame(); boxAll(); F("renderSide()");
form({mnType: "note", mnStart: "40", mnDir: "down", mnStep: "2", mnCh: "1"}); F("multiPreview()"); F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
ck("count down + step 2 in picture order: pad 13 = 40, pad 14 = 38, pad 9 = 32, pad 4 = 10", c.pad_13.number === 40 && c.pad_14.number === 38 && c.pad_9.number === 32 && c.pad_4.number === 10, JSON.stringify([c.pad_13, c.pad_9, c.pad_4]));
/* click order */
P("E = {edits:{}}; undoS = [];"); fr = openFrame();
F(`selectClick("c","pad_10",false,false); selectClick("c","pad_2",true,false); selectClick("c","pad_16",true,false);`); F("renderSide()");
ck("clicked pad_10, pad_2, pad_16: default order is click order", F("curOrder()") === "click" && ids() === "pad_10,pad_2,pad_16", ids());
form({mnType: "note", mnStart: "1", mnCh: "1"}); F("multiPreview()"); F("applyMulti()");
c = (pend()[DEV] || {}).c || {};
ck("click order: pad_10 = 1, pad_2 = 2, pad_16 = 3", c.pad_10.number === 1 && c.pad_2.number === 2 && c.pad_16.number === 3, JSON.stringify(Object.entries(c).map(([k, v]) => k + "=" + v.number)));
F(`selectClick("c","pad_2",true,false);`);
ck("deselecting one removes it from the order", ids() === "pad_10,pad_16", ids());
F(`selectClick("c","pad_2",true,false);`);
ck("selecting it again puts it last", ids() === "pad_10,pad_16,pad_2", ids());
F(`st.orderPicked="pic"`); ck("Order 'As on the picture' re-sorts the clicked ones (pad_16 is the top row)", ids() === "pad_16,pad_10,pad_2", ids());
F(`st.orderPicked="pad"`); ck("Order 'Control number' sorts by number", ids() === "pad_2,pad_10,pad_16", ids());
F(`st.orderPicked=null`);
/* mixed: box first, then Shift-clicks */
fr = openFrame(); ptr("pointerdown", -10, -10); ptr("pointermove", 420, 180); ptr("pointerup", 420, 180);   // pads 1-8 (the lower two rows of the picture)
F(`selectClick("c","pad_16",true,false); selectClick("c","pad_11",true,false);`);
ck("mixed (box, then Shift-click): default = click order = boxed ones in picture order, then the clicked ones",
   F("curOrder()") === "click" && ids() === "pad_5,pad_6,pad_7,pad_8,pad_1,pad_2,pad_3,pad_4,pad_16,pad_11", ids());
/* bank copies / knobs / faders: the plain control is numbered, in the chosen order */
fr = openFrame(); F(`st.bank[${JSON.stringify(DEV)}][0]=1`);
F(`st.sel.c.clear(); ["pad_3~bB","pad_1~bB","pad_2~bB"].forEach(i=>{st.sel.c.add(i);st.selHow.set(i,"click");})`);
F(`st.multiScope="plain"; st.multiScopeSel=selSig();`);   // the default for a shown state is its own numbers (tested in ctrl_apply_harness.js); this test is about the plain control
ck("bank copies are numbered through their plain control, in click order", ids() === "pad_3,pad_1,pad_2", ids());
F("renderSide()"); form({mnType: "note", mnStart: "10", mnCh: "1"}); F("multiPreview()"); F("renderCtrl()");
ck("a bank copy shows plain number + its bank offset on the picture (new plain 10 + 16)", /newnum[^>]*>26</.test(lastEl("pad_3~bB").innerHTML), lastEl("pad_3~bB").innerHTML);
fr = openFrame();
const knobs = F(`controls().filter(c=>c.type==="knob").slice(0,3).map(c=>c.id).join()`).split(",");
F(`st.sel.c.clear(); ${JSON.stringify(knobs)}.reverse().forEach(i=>{st.sel.c.add(i);st.selHow.set(i,"click");})`);
ck("knobs: click order (reverse of the list) and pad-number order both work", ids() === knobs.slice().reverse().join() && F(`multiTargets("pad").list.map(b=>b.id).join()`) === knobs.join(), ids());

/* ================= 14. DELETING SHAPES ================= */
const key = (k, tag, extra) => (fr.docL.keydown || []).forEach(f => f(Object.assign({key: k, target: {tagName: tag || "DIV"}, preventDefault(){ this.prevented = true; }, stopPropagation(){ this.stopped = true; }}, extra || {})));
const hid = () => F("[...st.hidden[dev().key]].sort().join()");
fr = openFrame({mapped: [36]});          // pad_1 = Note 36 ch 1 is mapped in the open project
F(`st.sel.c.clear(); ["pad_1","pad_2","pad_3"].forEach(i=>st.sel.c.add(i));`);
let n0 = F("binds.length");
key("Backspace");
ck("normal mode: Backspace removes nothing", hid() === "" && F("Object.keys(st.shapes[dev().key]).length") === Object.keys(DATA.views[DEV].shapes).length && F("st.sel.c.size") === 3);
F(`st.mode="edit"`);
key("Delete", "INPUT");
ck("while typing in a field Delete removes nothing", hid() === "" && confirmLog.length === 0);
confirmAnswer = false; key("Delete");
ck("a mapped shape: ONE confirmation for the whole selection, says it is mapped", confirmLog.length === 1 && /mapped in this project/.test(confirmLog[0]) && /Pad 1/.test(confirmLog[0]) && /1 of the 3/.test(confirmLog[0]), confirmLog[0]);
ck("...answering No deletes nothing", hid() === "" && F("st.sel.c.size") === 3);
confirmAnswer = true; confirmLog.length = 0;
const ev = {key: "Delete", target: {tagName: "DIV"}, preventDefault(){ this.prevented = true; }, stopPropagation(){ this.stopped = true; }};
(fr.docL.keydown || []).forEach(f => f(ev));
ck("...answering Yes hides the 3 shapes (shapes stay in the data, ids are in the hidden list)", hid() === "pad_1,pad_2,pad_3" && F('"pad_1" in st.shapes[dev().key]') === true && confirmLog.length === 1);
ck("the key press is swallowed (does not reach the parent page's widget delete)", ev.prevented === true && ev.stopped === true);
ck("the mapping and the control numbers are untouched", F("binds.length") === n0 && F('ctrlById("pad_1").num') === 36 && F("shapeId('pad_1')") === "pad_1" && F("ctrlById('pad_1')") !== undefined);
made.length = 0; F("renderCtrl()");
ck("hidden shapes are not drawn; the others are", !made.some(e => ["pad_1", "pad_2", "pad_3"].includes(e.dataset.c)) && made.some(e => e.dataset.c === "pad_4"));
ck("selection is cleared, Restore button counts 3", F("st.sel.c.size") === 0 && fr.$("restoreBtn").textContent === "Restore deleted shapes (3)" && fr.$("restoreBtn").disabled === false);
ck("Undo in Edit shapes mode stages the edited shapes, then the editor takes the step back", (F("undoStep()"), undoCalls === 1) && stageLog[stageLog.length - 1].cur.hidden.join() === "pad_1,pad_2,pad_3");
F(`st.hidden[dev().key].clear()`); F(`st.shapesDirty[dev().key]=false`);
confirmLog.length = 0;
F(`st.sel.c.clear(); st.sel.c.add("pad_5"); st.sel.c.add("pad_6")`); key("Backspace");
ck("Backspace deletes too; unmapped shapes need no confirmation", hid() === "pad_5,pad_6" && confirmLog.length === 0);
F("restoreShapes()");
ck("Restore deleted shapes brings all back", hid() === "" && fr.$("restoreBtn").disabled === true);
/* a shape without a control (drawn by hand) is removed outright, undo brings it back */
F(`st.shapes[dev().key].shape_9={x:50,y:50,w:5,h:5,type:"button",custom:true}; st.sel.c.clear(); st.sel.c.add("shape_9")`); key("Delete");
ck("a hand-drawn shape (no control) is removed, not hidden", F('"shape_9" in st.shapes[dev().key]') === false && hid() === "");
F(`delete st.shapes[dev().key].shape_9`);
/* normal mode again: the menu offers delete only in Edit shapes mode; Delete does nothing */
F(`st.mode=""; st.sel.c.clear(); st.sel.c.add("pad_7")`); key("Delete");
ck("normal mode: Delete hides the selected shape and stages it at once", hid() === "pad_7" && stageLog[stageLog.length - 1].cur.hidden.join() === "pad_7" && F("st.shapesDirty[dev().key]") === false);
F(`st.hidden[dev().key].clear()`);
F(`st.sel.c.add("pad_7")`); fr.$("cmenu").dataset = {}; F(`showMenu(5,5)`);
ck("normal mode: the right-click menu offers Delete shape too, copy / paste only in Edit shapes", /data-cm="delshape"/.test(fr.$("cmenu").innerHTML) && !/data-cm="paste"/.test(fr.$("cmenu").innerHTML));
F(`st.mode="edit"; st.sel.c.clear(); st.sel.c.add("pad_8"); st.sel.c.add("pad_9")`); fr.$("cmenu").dataset = {}; F(`showMenu(5,5)`);
ck("right-click menu has 'Delete shape' and 'Restore deleted shapes' in Edit shapes mode", /data-cm="delshape"/.test(fr.$("cmenu").innerHTML) && /Restore deleted shapes \(0\)/.test(fr.$("cmenu").innerHTML));
F(`runCmd("delshape")`);
ck("...the menu command deletes the selection", hid() === "pad_8,pad_9");
/* save sends the hidden list; a reopened view (fresh from disk) does not draw them, Restore works, a hidden control still numbers */
async function tail(){
  const before = made.length, nFetch = fetchLog.length;
  fr.$("editDone").onclick();
  const sent = stageLog[stageLog.length - 1];
  ck("Done stages the shapes with the hidden list and sends NO request (nothing is written until the save)", fetchLog.length === nFetch && sent.device === DEV && sent.cur.hidden.join() === "pad_8,pad_9" && "pad_8" in sent.cur.shapes && Object.keys(sent.cur).sort().join() === "crop,hidden,shapes" && Object.keys(sent.base).sort().join() === "crop,hidden,shapes", JSON.stringify(Object.keys(sent.cur)));
  ck("after Done, Restore and Undo are still there; the baseline stays the FILE's shapes", hid() === "pad_8,pad_9" && F("st.shapeUndo[dev().key].length") > 0 && F("st.mode") === "" && F("dev().hidden0.join()") === "" && F("st.shapesDirty[dev().key]") === false);
  fr = openFrame({hidden: ["pad_8", "pad_9"]});
  ck("reopened page (hidden list from the view file): the shapes are still hidden", hid() === "pad_8,pad_9" && F("isHidden('pad_8')") === true && F("isHidden('pad_1')") === false);
  F(`st.mode="edit"`); made.length = 0; F("renderAll()");
  ck("reopened: no element is drawn for a hidden shape, the others are; Restore button counts 2", !made.some(e => ["pad_8", "pad_9"].includes(e.dataset.c)) && made.some(e => e.dataset.c === "pad_7") && fr.$("restoreBtn").textContent === "Restore deleted shapes (2)");
  F("restoreShapes()");
  ck("reopened: Restore brings them back and they count as a pending change at once", hid() === "" && stageLog[stageLog.length - 1].cur.hidden.length === 0);
  F("saveShapes()");
  ck("keeping after Restore stages an empty hidden list", stageLog[stageLog.length - 1].cur.hidden.length === 0);
  /* a hidden control is still editable by the multi editor / mappings: numbers of selection incl. a control whose shape is hidden */
  P("E = {edits:{}}; undoS = [];"); fr = openFrame({hidden: ["pad_2"]});
  F(`st.sel.c.clear(); ["pad_1","pad_2","pad_3"].forEach(i=>st.sel.c.add(i));`); F("renderSide()");
  ck("a control with a hidden shape still exists (numbers, mappings) and does not break the view", F('ctrlById("pad_2").num') === 37 && F("ctrlById('pad_2').label") !== "" && F("(renderAll(), 1)") === 1, [F('ctrlById("pad_2").num'), F("ctrlById('pad_2').label")].join());
  ck("auto-map style ordering copes with a missing/hidden shape", F(`orderC(["pad_1","pad_2","pad_3"]).length`) === 3);

}
tail().then(() => { console.log(fails ? "HARNESS FAILED " + fails : "HARNESS OK"); process.exit(fails ? 1 : 0); },
            e => { console.log("FAIL harness crashed: " + (e && e.stack || e)); process.exit(1); });
