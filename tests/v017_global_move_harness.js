"use strict";
/* v0.17 TE-86: when a control's channel / value changes, the mappings of the GLOBAL controller profiles move with it (called by test_v017_global_move.py;
   node, stubbed DOM, no server, no files).  usage: node v017_global_move_harness.js <lib dir>
   Runs lib\ctrl_numbers_page.js in a "parent page" context (with the staging of global profiles as lib\draft_flow_page.js does it) and lib\ctrl_v2.js in an
   "iframe" context that shares the parent's CTRL_API. Everything is made up (a controller "Test Pad", two synthetic global profiles, one project profile). */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir] = process.argv.slice(2);
let fails = 0, total = 0;
const ck = (label, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const stagedArgs = [];
const DEV = "Test Pad", G1 = "G:/one.lpcontrolprofile", G2 = "G:/two.lpcontrolprofile.zip", G3 = "G:/other.lpcontrolprofile";
const shape = (x, y, type) => ({x, y, w: 8, h: 10, type: type || "button"});
const baseShapes = {}; for (let k = 1; k <= 8; k++) baseShapes["pad_" + k] = shape(5 + 10 * ((k - 1) % 4), 5 + 15 * Math.floor((k - 1) / 4));
Object.assign(baseShapes, {knob_1: shape(5, 50, "encoder"), shift_btn: shape(60, 30)});
const mkViews = () => ({[DEV]: {short: "Test pad", img: "x.png", imgW: 1000, imgH: 500, crop: {x: 0, y: 0, w: 100, h: 100}, shapes: JSON.parse(JSON.stringify(baseShapes)),
  nomap: [{id: "shift_btn", label: "Shift", why: "Local function."}], banks: []}});
const ctrls = []; for (let k = 1; k <= 8; k++) ctrls.push({id: "pad_" + k, label: "Pad " + k, kind: "note", num: 35 + k, ch: 1, type: "button"});
ctrls.push({id: "knob_1", label: "Knob 1", kind: "cc", num: 48, ch: 1, type: "knob"});
const PICS = {[DEV]: {controls: ctrls}};
const it = (kind, id, label, type, x, y) => ({kind, id, label, color: "#888", frame: [x, y, 1, 1], gestures: [], type});
const LAYOUT = [{sid: 900, n: 1, name: "Page one", rows: 4, cols: 8, items: [it("button", 101, "Rec", "ButtonWidget", 0, 0), it("button", 102, "Play", "ButtonWidget", 1, 0)]}];
const PAGES = [{i: 0, title: "Page one", sid: 900, types: {ButtonWidget: ["Rec", "Play"]}, ids: {ButtonWidget: [101, 102]}}];
const act = (id, subj, wa, pos, wid, title) => ({id, subj, wa, editable: id === "Trigger Widget" && !!pos, target: pos ? {pos, id: wid, title: title || "", page_title: ""} : null});
const REC = act("Trigger Widget", "LPButtonWidget:0:0", "Press", ["ButtonWidget", 0, 0], 101, "Rec"), PLAY = act("Trigger Widget", "LPButtonWidget:0:1", "Press", ["ButtonWidget", 0, 1], 102, "Play");
const item = (name, p, dev, rows, tok) => ({ok: true, name, device: dev, path: p, token: tok || {size: 1, sha256: "t"}, project: "p.lpproj", pages: PAGES, rows: rows.map((r, i) => ({i, trig: r[0], actions: r.slice(1)}))});
const SERVER = () => ({ok: true, project: "p.lpproj", items: [
  item("G One", G1, DEV, [["90247f", REC, act("Undo", "", "", null)], ["90257f", PLAY], ["b030", REC], ["90267f", REC]]),       // pad_1 (two actions), pad_2, knob_1, pad_3
  item("G Two", G2, DEV, [["90247f", PLAY], ["90257f", REC]]),
  item("G Other", G3, "Other Pad", [["90247f", REC]])]});
function parseTrig(t){
  const m = /^(?:([a-z]):)?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?(?:#([0-9a-f]+))?$/i.exec(t);
  if (!m) return null;
  const s = parseInt(m[2], 16), type = (s & 0xF0) === 0xB0 ? "cc" : "note";
  return {type, num: parseInt(m[3], 16), ch: (s & 0x0F) + 1, gesture: type === "cc" && !m[4] ? "turn / range" : "press", q: m[5] || ""};
}

/* ---------------- parent page context ---------------- */
const parentWin = {};
const pctx = vm.createContext({window: parentWin, JSON, Object, Array, Set, Math, Number, String, console, document: {getElementById: () => null}, MutationObserver: class { observe() {} }});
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
function teGlobalStage(path, g){   // as lib\\draft_flow_page.js
  commit(()=>{
    if (!g || !(g.edits || []).length){ if (E.ctrlGlobals){ delete E.ctrlGlobals[path]; if (!Object.keys(E.ctrlGlobals).length) delete E.ctrlGlobals; } }
    else { E.ctrlGlobals = E.ctrlGlobals || {}; E.ctrlGlobals[path] = JSON.parse(JSON.stringify(g)); }
  });
  return g && (g.edits || []).length ? 1 : 0;
}
window.CTRL_API.globals = ()=>JSON.parse(JSON.stringify(E.ctrlGlobals || {}));
window.CTRL_API.stageGlobal = (path, g)=>teGlobalStage(path, g);
`, pctx);
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_numbers_page.js"), "utf8"), pctx, {filename: "ctrl_numbers_page.js"});
const P = expr => vm.runInContext(expr, pctx);
const PJ = expr => JSON.parse(vm.runInContext("JSON.stringify(" + expr + ")", pctx));

/* ---------------- iframe context ---------------- */
const store = {}; const lstore = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }};
const timers = [];
function openFrame(o){
  o = o || {};
  const els = {}, docL = {};
  const mk = id => { const e = {id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [], className: "",
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(t, f){ (e._L = e._L || {}); (e._L[t] = e._L[t] || []).push(f); }, appendChild(){}, remove(){}, setAttribute(){}, insertAdjacentHTML(){}, focus(){}, click(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; },
    getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100};
    return e; };
  const $ = id => els[id] || (els[id] = mk(id));
  const doc = {getElementById: $, body: Object.assign(mk("body"), {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}}),
    createElement: () => mk(""), addEventListener(t, f){ (docL[t] = docL[t] || []).push(f); }, querySelector: () => null, querySelectorAll: () => []};
  const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
  parentWin.LP_CTRL = {views: mkViews(), pictures: JSON.parse(JSON.stringify(PICS)), layout: JSON.parse(JSON.stringify(LAYOUT)), files: [], pageLinks: {}};
  const rows = (o.mapped || []).map((m, i) => ({trig: m.trig, msg: parseTrig(m.trig), key: "k" + i, actions: [{id: "Trigger Widget", wa: "Press", subj: "", targets: []}], prof: "P", dev: "dev.file", specs: [{keep: 0}], orig: []}));
  Object.assign(parentWin.CTRL_API, {batch(fn){ const n0 = P("undoS.length"); try { fn(); } finally { P("if (undoS.length > " + n0 + " + 1) undoS.length = " + n0 + " + 1"); } },
    profileList: () => [{name: "P"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: () => rows, links: () => ({}), stageLinks(){}, stageFor(pr, dv, ch){ stagedArgs.push(ch); P("undoS.push(snap())"); },
    openList(){}, applyAndPush(){}, close(){}, shapes: () => ({}), openGlobals(){}, stageShapes: () => 1, parseTrig, words: () => ""});
  const xhr = class { open(m, u){ this.m = m; this.u = u; } setRequestHeader(){} send(){ this.status = /\/api\/globals\/all$/.test(this.u) ? 200 : 0; this.responseText = JSON.stringify(o.server || SERVER()); } };
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout(){},
    XMLHttpRequest: xhr, confirm: () => true, alert(){}, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: lstore, Image: class {},
    URL: {createObjectURL: () => ""}, requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
  vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
  return {F: expr => vm.runInContext(expr, ctx), $, docL};
}
const reset = () => { P("E = {edits:{}, added:[], actions:{}, drafts:{}, hw:{}, hwd:{}}; undoS = [];"); stagedArgs.length = 0; };
const mv = (fr, list) => fr.F(`stageNums(${JSON.stringify(list)}.map(x=>({b:ctrlById(x.id), kind:x.kind, num:x.num, ch:x.ch})), null)`);
const GL = () => PJ("E.ctrlGlobals || {}");
const ed = (path, trig) => (((GL()[path] || {}).edits) || []).find(e => e.trig === trig);
const J = x => JSON.stringify(x);
const CH = () => PJ("changes().map(c=>({t:c.t,s:c.s,kids:(c.kids||[]).map(k=>k.t)}))");
const MAPS = [{trig: "90247f"}];   // the project profile has pad_1 mapped too

/* 1. a value change moves the mapping of every global profile of this controller */
reset(); let fr = openFrame({mapped: MAPS}); let u0 = P("undoS.length");
ck("1.0 the three synthetic profiles were read (two for this controller)", fr.F(`GP.items.length`) === 3);
mv(fr, [{id: "pad_1", kind: "note", num: 50, ch: 1}]);       // note 36 -> note 50 = 0x32
let g1 = ed(G1, "90327f"), g1old = ed(G1, "90247f"), g2 = ed(G2, "90327f");
ck("1.1 G One: the new trigger takes both actions of the old one (same gesture, flags), as keep + from", g1 && J(g1.actions) === '[{"keep":0,"from":"90247f"},{"keep":1,"from":"90247f"}]', J(g1));
ck("1.2 G One: the old trigger is removed", g1old && g1old.remove === true, J(g1old));
ck("1.3 G Two (a zip) moves the same way", g2 && J(g2.actions) === '[{"keep":0,"from":"90247f"}]' && ed(G2, "90247f").remove === true, J(GL()[G2]));
ck("1.4 a profile of ANOTHER controller is never touched", !GL()[G3]);
ck("1.5 the staging of values + project mappings + both global profiles is ONE undo step", P("undoS.length") === u0 + 1, P("undoS.length") - u0);
ck("1.6 each profile notes the control that moved it (kids, with the line for the Changes list)", GL()[G1].kids["90327f"].ctl.id === "pad_1" && GL()[G1].kids["90327f"].line.startsWith("G One (global) · press: Trigger Widget (Press) → ") && /Undo/.test(GL()[G1].kids["90327f"].line) && GL()[G2].kids["90327f"].line.startsWith("G Two (global) · press: "), J(GL()[G1].kids));
ck("1.7 the global edits carry the token the page read (the save checks it)", GL()[G1].token.sha256 === "t");
let c = CH();
ck("1.8 Changes: ONE line for the control; the two global mappings are counted '2 mappings moved' (the project's own are staged by the page, not by this stub)", c.length === 1 && /2 mappings moved/.test(c[0].s) && !/removed, not moved/.test(c[0].s), J(c));
ck("1.9 Changes: the folded lines read '<profile> (global) · press: <action>'", c[0].kids.some(k => /^G One \(global\) · press: /.test(k)) && c[0].kids.some(k => /^G Two \(global\) · press: /.test(k)), J(c[0].kids));
P("undo()");
ck("1.10 Undo takes the global edits back together with the value", !P("E.ctrlGlobals") && !P("E.ctrlNums"), J(P("E.ctrlGlobals")));

/* 2. channel change, CC (no velocity byte), swap, clash */
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 36, ch: 3}]);
ck("2.1 a channel change moves it too (92...)", ed(G1, "92247f") && ed(G1, "92247f").actions[0].from === "90247f" && ed(G1, "90247f").remove === true);
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "knob_1", kind: "cc", num: 60, ch: 1}]);
ck("2.2 a CC control: b030 -> b03c", ed(G1, "b03c") && J(ed(G1, "b03c").actions) === '[{"keep":0,"from":"b030"}]' && ed(G1, "b030").remove === true, J(GL()[G1]));
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 37, ch: 1}, {id: "pad_2", kind: "note", num: 36, ch: 1}]);
ck("2.3 a swap inside one selection: both triggers take the other's actions (from the file's own state, nothing lost)", J(ed(G1, "90257f").actions) === '[{"keep":0,"from":"90247f"},{"keep":1,"from":"90247f"}]' && J(ed(G1, "90247f").actions) === '[{"keep":0,"from":"90257f"}]' && !ed(G1, "90247f").remove, J(GL()[G1]));
ck("2.4 a swap: the notes name the control that landed on each trigger", GL()[G1].kids["90257f"].ctl.id === "pad_1" && GL()[G1].kids["90247f"].ctl.id === "pad_2", J(GL()[G1].kids));
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 37, ch: 1}]);
ck("2.5 a target already mapped on another control: nothing in any global profile changes, the clash is shown", !P("E.ctrlGlobals") && /already mapped on another control/.test(fr.F(`st.numNote? st.numNote.html : ""`)), J(P("E.ctrlGlobals")));
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 128, ch: 1}]);
ck("2.6 a value out of range changes no global profile", !P("E.ctrlGlobals"));

/* 3. a chain over two stagings (the page is reopened in between: the pending edits are read back) */
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 50, ch: 1}]);
const pend1 = GL();
fr = openFrame({mapped: MAPS});
ck("3.1 after a reopen the page shows G One's moved binding on the NEW trigger", fr.F(`binds.filter(b=>b.glob===${J(G1)} && b.trig==="90327f").length`) === 2 && fr.F(`binds.filter(b=>b.glob===${J(G1)} && b.trig==="90247f").length`) === 0, fr.F(`binds.filter(b=>b.glob).map(b=>b.glob+b.trig).join()`));
ck("3.2 ... with the trigger it came from", fr.F(`binds.filter(b=>b.glob===${J(G1)} && b.trig==="90327f").every(b=>b.actions[0]._from==="90247f")`));
P(`E.ctrlNums = E.ctrlNums`);
mv(fr, [{id: "pad_1", kind: "note", num: 60, ch: 1}]);     // second move: 50 -> 60 (0x3c)
ck("3.3 moved again: only ONE edit at the final trigger, from the ORIGINAL trigger, none left at the middle one", J(ed(G1, "903c7f").actions) === '[{"keep":0,"from":"90247f"},{"keep":1,"from":"90247f"}]' && !ed(G1, "90327f") && ed(G1, "90247f").remove === true, J(GL()[G1]));
ck("3.4 the note sits at the final trigger only", Object.keys(GL()[G1].kids).join() === "903c7f" && GL()[G1].kids["903c7f"].ctl.id === "pad_1", J(GL()[G1].kids));
mv(fr, [{id: "pad_1", kind: "note", num: 36, ch: 1}]);      // back to the start
ck("3.5 typing the old value again: the profile is as in the file (no edit left, no pending global profile)", !P("E.ctrlGlobals"), J(P("E.ctrlGlobals")));

/* 4. removing the control's Changes line takes its global edits with it */
reset(); fr = openFrame({mapped: MAPS}); mv(fr, [{id: "pad_1", kind: "note", num: 50, ch: 1}]); mv(fr, [{id: "knob_1", kind: "cc", num: 60, ch: 1}]);
ck("4.0 two controls moved: G One has 4 edits", GL()[G1].edits.length === 4, J(GL()[G1].edits.map(e => e.trig)));
P(`teNumRevert("__nm${DEV}\\u0000pad_1")`);
ck("4.1 reverting the pad_1 change drops ITS global edits only (knob_1's stay)", GL()[G1].edits.map(e => e.trig).sort().join() === "b030,b03c" && GL()[G1].kids["b03c"] && !GL()[G2], J(GL()));
P(`teNumRevert("__nm${DEV}\\u0000knob_1")`);
ck("4.2 reverting the last one leaves no pending global profile", !P("E.ctrlGlobals"));

/* 5. the project profiles' staging is the same with and without global profiles (the .lpproj part of a save does not change) */
const SCEN = [[{id: "pad_1", kind: "note", num: 50, ch: 1}], [{id: "pad_1", kind: "note", num: 36, ch: 3}], [{id: "pad_1", kind: "note", num: 37, ch: 1}, {id: "pad_2", kind: "note", num: 36, ch: 1}], [{id: "knob_1", kind: "cc", num: 60, ch: 1}]];
const staged = server => { const out = []; SCEN.forEach(l => { reset(); const f = openFrame({mapped: [{trig: "90247f"}, {trig: "90257f"}], server}); mv(f, l); out.push(J(stagedArgs) + J(PJ("E.ctrlNums")) + J(PJ("E.hwd"))); }); return out; };
const none = SERVER(); none.items = [];
ck("5.1 project mappings and MIDI values are staged exactly the same with global profiles present or not", J(staged(SERVER())) === J(staged(none)));
ck("5.2 a profile that moved nothing writes nothing (no global edit when the control has no mapping there)", (() => { reset(); const f = openFrame({mapped: MAPS}); mv(f, [{id: "pad_8", kind: "note", num: 90, ch: 1}]); return !P("E.ctrlGlobals"); })());

console.log(fails ? "GLOBAL MOVE HARNESS FAILED " + fails + " of " + total : "GLOBAL MOVE HARNESS OK " + total);
process.exit(fails ? 1 : 0);
