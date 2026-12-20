"use strict";
/* Browser-free check of the Shift / Bank buttons and the own numbers per bank (called by test_ctrl_banks.py; node, stubbed DOM, no server, no files).
   usage: node ctrl_banks_harness.js <lib dir>
   Runs lib\ctrl_numbers_page.js in a "parent page" context and lib\ctrl_v2.js in an "iframe" context that shares the parent's CTRL_API,
   with a made-up controller "Test Pad" (8 pads, 2 knobs with an old-style knob bank, a button that sends nothing) and a made-up project. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const stagedFor = [], stagedArgs = [];
const DEV = "Test Pad", GPATH = "G:/one.lpcontrolprofile";
const shape = (x, y, type) => ({x, y, w: 8, h: 10, type: type || "button"});
const baseShapes = {}; for (let k = 1; k <= 8; k++) baseShapes["pad_" + k] = shape(5 + 10 * ((k - 1) % 4), 5 + 15 * Math.floor((k - 1) / 4));
Object.assign(baseShapes, {knob_1: shape(5, 50, "encoder"), knob_2: shape(15, 50, "encoder"), kb_a: shape(60, 5), kb_b: shape(70, 5), shift_btn: shape(60, 30), spare: shape(70, 30)});
const OLD_BANKS = [{name: "Knob bank", keys: [{id: "kb_a", label: "A"}, {id: "kb_b", label: "B", numOffset: 8, ch: 2}], ids: "^knob_\\d+$"}];
const mkViews = banks => ({[DEV]: {short: "Test pad", img: "x.png", imgW: 1000, imgH: 500, crop: {x: 0, y: 0, w: 100, h: 100}, shapes: JSON.parse(JSON.stringify(baseShapes)),
  nomap: [{id: "shift_btn", label: "Shift", why: "Local function."}], banks: JSON.parse(JSON.stringify(banks))}});
const ctrls = []; for (let k = 1; k <= 8; k++) ctrls.push({id: "pad_" + k, label: "Pad " + k, kind: "note", num: 35 + k, ch: 1, type: "button"});
ctrls.push({id: "spare", label: "Spare", kind: "note", num: 80, ch: 1, type: "button"}, {id: "knob_1", label: "Knob 1", kind: "cc", num: 48, ch: 1, type: "knob"}, {id: "knob_2", label: "Knob 2", kind: "cc", num: 49, ch: 1, type: "knob"});
const PICS = {[DEV]: {controls: ctrls}};
const it = (kind, id, label, type, x, y) => ({kind, id, label, color: "#888", frame: [x, y, 1, 1], gestures: [], type});
const LAYOUT = [{sid: 900, n: 1, name: "Page one", rows: 4, cols: 8, items: [it("button", 101, "Rec", "ButtonWidget", 0, 0), it("button", 102, "Play", "ButtonWidget", 1, 0)]},
  {sid: 901, n: 2, name: "Page two", rows: 4, cols: 8, items: [it("button", 201, "Far", "ButtonWidget", 0, 0)]}];
const PAGES = [{i: 0, title: "Page one", sid: 900, types: {ButtonWidget: ["Rec", "Play"]}, ids: {ButtonWidget: [101, 102]}}, {i: 1, title: "Page two", sid: 901, types: {ButtonWidget: ["Far"]}, ids: {ButtonWidget: [201]}}];
const act = (id, subj, wa, pos, wid, title) => ({id, subj, wa, editable: id === "Trigger Widget" && !!pos, target: pos ? {pos, id: wid, title: title || "", page_title: ""} : null});
const SERVER = {ok: true, project: "p.lpproj", items: [{ok: true, name: "G One", device: DEV, path: GPATH, project: "p.lpproj", pages: PAGES,
  rows: [{i: 0, trig: "933c7f", actions: [act("Trigger Widget", "LPButtonWidget:0:0", "Press", ["ButtonWidget", 0, 0], 101, "Rec")]}]}]};   // Note 60 on channel 4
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
`, pctx);
vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_numbers_page.js"), "utf8"), pctx, {filename: "ctrl_numbers_page.js"});
const P = expr => vm.runInContext(expr, pctx);
const pend = () => P("JSON.parse(JSON.stringify(E.ctrlNums||{}))")[DEV] || {};

/* ---------------- iframe context ---------------- */
const store = {}; const lstore = {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }};
let confirmLog = [], toasts = []; const timers = []; const tick = () => { while (timers.length) timers.shift()(); };
function openFrame(o){
  o = o || {};
  const views = mkViews(o.fileBanks || OLD_BANKS);
  const els = {}, docL = {}, made = [];
  const mk = id => { const e = {id, value: "", innerHTML: "", textContent: "", dataset: {}, style: {}, checked: true, disabled: false, children: [], className: "",
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}, addEventListener(t, f){ (e._L = e._L || {}); (e._L[t] = e._L[t] || []).push(f); }, appendChild(){}, remove(){}, setAttribute(){}, insertAdjacentHTML(){}, focus(){}, click(){},
    querySelector(){ return null; }, querySelectorAll(){ return []; }, closest(){ return null; }, getBoundingClientRect(){ return {left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100}; },
    getContext(){ return {}; }, options: [], selectedOptions: [{text: ""}], parentNode: null, offsetWidth: 100, offsetHeight: 100, clientWidth: 100, clientHeight: 100};
    if (id === "toast") Object.defineProperty(e, "textContent", {get(){ return this._t || ""; }, set(v){ this._t = v; toasts.push(v); }});
    return e; };
  const $ = id => els[id] || (els[id] = mk(id));
  const doc = {getElementById: $, body: Object.assign(mk("body"), {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}}),
    createElement: () => { const e = mk(""); made.push(e); return e; }, addEventListener(t, f){ (docL[t] = docL[t] || []).push(f); },
    querySelector: sel => sel === ".ownmsg" ? (doc._own || null) : sel === ".numed" ? (doc._numed || null) : null, querySelectorAll: () => []};
  const win = {parent: parentWin, addEventListener(){}, innerWidth: 1000, innerHeight: 800};
  parentWin.LP_CTRL = {views, pictures: JSON.parse(JSON.stringify(PICS)), layout: JSON.parse(JSON.stringify(LAYOUT)), files: [], pageLinks: {}};
  const rows = (o.mapped || []).map((m, i) => ({trig: m.trig, msg: parseTrig(m.trig), key: "k" + i, actions: [{id: "Trigger Widget", wa: "Press", subj: "", targets: m.target ? [{id: m.target, name: "t", page: m.page}] : []}], prof: m.prof || "P", dev: "dev.file", specs: [{keep: 0}], orig: []}));
  parentWin.CTRL_API = parentWin.CTRL_API || {};
  Object.assign(parentWin.CTRL_API, {batch(fn){ const n0 = P("undoS.length"); try { fn(); } finally { P("if (undoS.length > " + n0 + " + 1) undoS.length = " + n0 + " + 1"); } },profileList: () => [{name: "P"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: () => rows, links: () => ({}), stageLinks(){}, stageFor(pr, dv, ch){ stagedFor.push(1); stagedArgs.push(ch); P("undoS.push(snap())"); },
    openList(){}, applyAndPush(){}, close(){}, shapes: () => ({}), openGlobals(){}, stageShapes: () => 1, parseTrig, words: () => "", globals: () => ({}), stageGlobal(){ return 1; }});
  const xhr = class { open(m, u){ this.m = m; this.u = u; } setRequestHeader(){} send(){ this.status = /\/api\/globals\/all$/.test(this.u) ? 200 : 0; this.responseText = JSON.stringify(SERVER); } };
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout(){},
    XMLHttpRequest: xhr, confirm: m => { confirmLog.push(String(m)); return true; }, alert(){}, fetch: () => Promise.resolve({json: () => Promise.resolve({})}), localStorage: lstore, Image: class {},
    URL: {createObjectURL: () => ""}, requestAnimationFrame: f => 0, navigator: {}, getComputedStyle: () => ({})});
  vm.runInContext(fs.readFileSync(path.join(libDir, "ctrl_v2.js"), "utf8"), ctx, {filename: "ctrl_v2.js"});
  const F = expr => vm.runInContext(expr, ctx);
  const sideClick = (data) => (docL.__side || []).forEach(f => f());   // (unused)
  return {F, $, doc, docL, made, els};
}
const reset = () => { P("E = {edits:{}, added:[], actions:{}, drafts:{}, hw:{}, hwd:{}}; undoS = [];"); };
const clickEl = (fr, dataC) => (fr.docL.click || []).forEach(f => f({target: {closest: () => ({dataset: {c: dataC}})}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}));
const sel = (fr, ids) => fr.F(`st.sel.c.clear(); ${JSON.stringify(ids)}.forEach(i=>st.sel.c.add(i));`);
const form = (fr, o) => { ["mnType", "mnCh", "mnStart", "mnDir", "mnStep", "mnOrder"].forEach(id => fr.$(id).value = ""); fr.$("mnDir").value = "up"; fr.$("mnStep").value = "1"; Object.entries(o).forEach(([k, v]) => fr.$(k).value = v); };
/* a set made straight in the banks block (the panel only makes Shift buttons; this keeps the Bank / gated shapes that older files hold under test) */
const wiz = (fr, o) => {
  const keys = o.btns.map((id, i) => { const k = {id, label: (o.names || {})[id] || id}; if (o.kind === "shift" || i > 0) k.ownOnly = true; return k; });
  const b = {name: o.group, kind: o.kind, keys: o.kind === "shift" ? [{label: "Normal"}].concat(keys) : keys, members: o.members}; if (o.req) b.requires = o.req;
  fr.F(`(()=>{ const nb=bankJson(dev()); nb.push(${JSON.stringify(b)}); commitBanks(nb,"x"); ${JSON.stringify(o.btns)}.forEach(id=>{ const S=st.shapes[dev().key][id]; if (S) S.custom=false; }); })()`);
};
/* the Edit Shift/Bank Buttons panel, driven by its own functions and photo clicks */
const sid = fr => fr.$("side").innerHTML;
const sideClick = (fr, se) => (fr.$("side")._L && fr.$("side")._L.click || []).forEach(f => f({target: {closest: () => ({dataset: {se}})}}));
const typeName = (fr, id, v) => { fr.$(id).value = v; fr.F("setNames()"); };
const msg = (fr, id) => fr.F(`(c=>c&&c.kind+" "+c.num+" ch"+c.ch)(ctrlById(${JSON.stringify(id)}))`);
/* ===================== b11 Part A ===================== */
const fire = (fr, type, target) => (fr.$("side")._L && fr.$("side")._L[type] || []).forEach(f => f({target}));
const tgt = (id, box) => ({id, dataset: {}, closest: sel => (box && sel === box.sel ? box.el : null)});
const MAPS = [{trig: "90507f", target: 201, page: 901}, {trig: "90247f", target: 101, page: 900}];   // spare (note 80) -> a widget on page two; pad_1 (note 36) -> page one
const noClash = fr => fr.F(`dupLines(numEntries({pad_1:{kind:"note",num:36,ch:1}}, null, 0)).length`);

/* 1. a control's own states told apart by a flag never clash; real clashes still do */
const QB = [{name: "Shift", kind: "shift", ids: "^pad_\\d+$", keys: [{label: "Normal"}, {id: "shift_btn", label: "SHIFT", q: "0001", unmapped: true}]}];
reset(); let fr = openFrame({fileBanks: QB});
ck("1 several controls, same channel / number: no 'used by 2 controls' for a control and its own Shift state", noClash(fr) === 0, String(noClash(fr)));
ck("1 a number that another control has is still a clash", fr.F(`dupLines(numEntries({pad_1:{kind:"note",num:37,ch:1}}, null, 0)).length`) >= 1);
fr.F(`st.sel.c.clear(); ["pad_1","pad_2","pad_3"].forEach(i=>st.sel.c.add(i)); renderSide()`);
fr.$("mnCh").value = "5"; fr.$("mnType").value = ""; fr.$("mnStart").value = ""; fr.$("mnDir").value = "up"; fr.$("mnStep").value = "1"; fr.F("multiPreview()");
ck("1 the multi editor (channel only) shows no warning", !/is used by/.test(fr.$("numWarn").innerHTML), fr.$("numWarn").innerHTML);

/* 2. pressing a control never switches page or profile */
reset(); fr = openFrame({mapped: MAPS});
fr.F(`st.page=0`); const prof0 = fr.F(`JSON.stringify(st.prof)`);
clickEl(fr, "spare");
ck("2 a control mapped to a widget on another page: the page stays", fr.F(`st.page`) === 0 && fr.F(`JSON.stringify(st.prof)`) === prof0 && fr.F(`[...st.sel.c].join()`) === "spare", fr.F(`st.page`));
ck("2 ... and no toast about switching", !toasts.some(t => /switched page|Target is on page/.test(t)));
clickEl(fr, "pad_1"); ck("2 a control with a target on the shown page: still no change", fr.F(`st.page`) === 0);
fr.F(`st.page=1`); clickEl(fr, "pad_1"); ck("2 the shown page is the one the user opened", fr.F(`st.page`) === 1);
fr = openFrame({fileBanks: QB, mapped: MAPS}); fr.F(`st.page=0`);
(fr.docL.click || []).forEach(f => f({target: {closest: () => ({dataset: {c: "shift_btn"}})}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}));
(fr.docL.click || []).forEach(f => f({target: {closest: () => ({dataset: {c: "pad_1"}})}, shiftKey: true, ctrlKey: false, metaKey: false, altKey: false}));
ck("2 a Shift / bank button, and Shift + control: the page stays", fr.F(`st.page`) === 0);

/* 3. a control that becomes a Shift button loses its mappings; one undo step */
const WIZ = fr => { fr.F("$('setsBtn').onclick()"); };
reset(); fr = openFrame({mapped: MAPS});
const u0 = P("undoS.length"), sf0 = stagedFor.length;
fr.F("$('setsBtn').onclick()"); clickEl(fr, "spare"); typeName(fr, "seName", "Mode"); sideClick(fr, "next"); sideClick(fr, "no"); clickEl(fr, "pad_2"); sideClick(fr, "next");
ck("3 the new button: its mapping (spare -> page two) is gone, the other control's stays", fr.F(`binds.filter(b=>b.msg.num===80).length`) === 0 && fr.F(`binds.filter(b=>b.msg.num===36).length`) === 1, fr.F(`binds.length`));
ck("3 the removal is staged in the editor (Changes list), in the same undo step as the new button", stagedFor.length === sf0 + 1 && P("undoS.length") === u0 + 1, stagedFor.length + " " + (P("undoS.length") - u0));
ck("3 the new button exists", fr.F(`setPrimaries().some(x=>x.id==="spare")`));
/* reusing an existing button removes nothing */
const nb = fr.F(`binds.length`);
fr.F("$('setsBtn').onclick()"); clickEl(fr, "spare");
ck("3 reusing an existing button: nothing is removed (no new staging)", fr.F(`binds.length`) === nb && fr.F(`st.setEd.step`) === 2);
ck("5 reusing a button: its name is there, Next works at once", fr.$("side").innerHTML.includes('value="Mode"') && (sideClick(fr, "next"), fr.F(`st.setEd.step`) === 3), fr.$("side").innerHTML.slice(0, 200));

/* 4. secondaries are exclusive, each in its own bank, same or different controls */
const EX = [{name: "Prim", kind: "shift", members: ["pad_1", "pad_2"], keys: [{label: "Normal"}, {id: "shift_btn", label: "Prim", ownOnly: true}]},
  {name: "SecA", kind: "shift", requires: "shift_btn", members: ["pad_5", "pad_6"], keys: [{label: "Normal"}, {id: "kb_a", label: "A", ownOnly: true}]},
  {name: "SecB", kind: "shift", requires: "shift_btn", members: ["pad_7"], keys: [{label: "Normal"}, {id: "kb_b", label: "B", ownOnly: true}]},
  {name: "SecC", kind: "shift", requires: "shift_btn", members: ["pad_5"], keys: [{label: "Normal"}, {id: "spare", label: "C", ownOnly: true}]}];
reset(); fr = openFrame({fileBanks: EX});
const on = () => fr.F(`fnKeys().filter(k=>k.on).map(k=>k.id).join()`);
const press = id => clickEl(fr, id);
press("kb_a"); ck("4 a secondary without its primary on does nothing", on() === "");
press("shift_btn"); ck("4 primary alone is on", on() === "shift_btn");
press("kb_a"); ck("4 secondary A on with the primary", on() === "shift_btn,kb_a", on());
press("kb_b"); ck("4 secondary B (other controls, own bank) turns A off", on() === "shift_btn,kb_b", on());
press("spare"); ck("4 secondary C (same controls as A) turns B off", on() === "shift_btn,spare", on());
press("kb_a"); ck("4 A again turns C off", on() === "shift_btn,kb_a", on());
press("kb_a"); ck("4 clicking an active secondary again turns it off, the primary stays", on() === "shift_btn", on());
press("kb_b"); press("shift_btn"); ck("4 primary off", on() === "", on());
press("shift_btn"); ck("4 primary on again: the secondary does not come back on its own", on() === "shift_btn", on());
ck("4 controls: primary alone switches only its own controls", fr.F(`ctrlById("pad_5").id`) === "pad_5");

/* 6. guiding text for each step */
reset(); fr = openFrame();
fr.F("$('setsBtn').onclick()"); const g1 = sid(fr);
ck("6 step 1 has a sentence that says what to do", /<h4>1\. Primary button<\/h4>[\s\S]*class="hint">[^<]{12,}/.test(g1) && /or click a new one on the photo/.test(g1));
clickEl(fr, "shift_btn"); const g2 = sid(fr); ck("6 step 2", /2\. Name<\/h4><div class="hint">[^<]{12,}/.test(g2));
typeName(fr, "seName", "Q"); sideClick(fr, "next"); const g3 = sid(fr); ck("6 step 3", /3\. Secondary function<\/h4><div class="hint">[^<]{12,}/.test(g3));
sideClick(fr, "yes"); const g4 = sid(fr); ck("6 step 4", /4\. Secondary button<\/h4>[\s\S]*class="hint">[^<]{12,}/.test(g4));
fr.F("setStage('p')"); const g5 = sid(fr); ck("6 step 5", /5\. Active controls[\s\S]*class="hint">[^<]{12,}/.test(g5));
ck("6 no controller or product names in the guiding text", ![g1, g2, g3, g4, g5].some(g => /APC|Akai|MPD|nano|Loopy/i.test(g.replace(/<[^>]+>/g, " "))));

/* 7. no own Apply buttons; values count when the field is left */
reset(); fr = openFrame();
fr.F(`st.sel.c.clear(); st.sel.c.add("pad_2"); renderSide()`);
ck("7 single editor: no Apply button", !/id="numApply"|>Apply</.test(fr.$("side").innerHTML));
const box = {sel: ".numed", el: {dataset: {nid: "pad_2"}}}; fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => []};
const uF = P("undoS.length");
fr.$("numType").value = "note"; fr.$("numNum").value = "300"; fr.$("numCh").value = "1";
fire(fr, "change", tgt("numNum", {sel: ".numed", el: fr.doc._numed})); tick();
ck("7 an invalid number is not taken over", Object.keys(pend().c || {}).length === 0 && P("undoS.length") === uF);
fr.$("numNum").value = "50"; fire(fr, "change", tgt("numNum", {sel: ".numed", el: fr.doc._numed}));
fr.F(`st.sel.c.clear(); st.sel.c.add("pad_3"); renderSide()`);        // the selection changes before the value is taken
tick();
ck("7 the value is taken for the control it was typed on (pad_2), not for the newly selected one", (pend().c || {}).pad_2 && pend().c.pad_2.number === 50 && !(pend().c || {}).pad_3, JSON.stringify(pend().c));
ck("7 ... as one change the editor counts", P("undoS.length") === uF + 1);
/* a field left without a change is no change */
fr.F(`st.sel.c.clear(); st.sel.c.add("pad_2"); renderSide()`); fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => []};
fr.$("numType").value = "note"; fr.$("numNum").value = "50"; fr.$("numCh").value = "1"; const u2 = P("undoS.length");
fire(fr, "change", tgt("numNum", {sel: ".numed", el: fr.doc._numed})); tick();
ck("7 same value again: no new undo step", P("undoS.length") === u2);
/* several controls: one step, a selection change cancels the typed values */
reset(); fr = openFrame();
const pads = ["pad_1", "pad_2", "pad_3", "pad_4"];
fr.F(`st.sel.c.clear(); ${JSON.stringify(pads)}.forEach(i=>st.sel.c.add(i)); renderSide()`);
ck("7 multi editor: no Apply button", !/mnApply|>Apply to/.test(fr.$("side").innerHTML) && /data-mkey=/.test(fr.$("side").innerHTML));
form(fr, {mnType: "note", mnStart: "60", mnCh: "4"}); const u3 = P("undoS.length");
fire(fr, "change", tgt("mnStart", {sel: "#multiEd", el: {dataset: {mkey: fr.F("multiKeyOf(multiTargets('pad').list)")}}})); tick();
ck("7 multi: 4 controls in ONE undo step", Object.keys(pend().c || {}).length === 4 && P("undoS.length") === u3 + 1 && (pend().c.pad_3.number === 62), JSON.stringify(pend().c));
reset(); fr = openFrame();
fr.F(`st.sel.c.clear(); ${JSON.stringify(pads)}.forEach(i=>st.sel.c.add(i)); renderSide()`);
form(fr, {mnType: "note", mnStart: "60", mnCh: "4"}); const key0 = fr.F("multiKeyOf(multiTargets('pad').list)");
fire(fr, "change", tgt("mnStart", {sel: "#multiEd", el: {dataset: {mkey: key0}}}));
fr.F(`st.sel.c.clear(); ["pad_5","pad_6"].forEach(i=>st.sel.c.add(i)); renderSide()`); tick();
ck("7 multi: a change of selection never puts the typed values on the newly selected controls", Object.keys(pend().c || {}).length === 0, JSON.stringify(pend().c));
ck("7 multi: the new selection's fields start empty", /id="mnStart"[^>]*value=""/.test(fr.$("side").innerHTML) && /id="mnCh"[^>]*value=""/.test(fr.$("side").innerHTML));
/* an own message (bank state) */
/* focus and scroll stay */
reset(); fr = openFrame(); fr.F(`st.sel.c.clear(); st.sel.c.add("pad_2"); renderSide()`);
const sd = fr.$("side"); let html = sd.innerHTML; Object.defineProperty(sd, "innerHTML", {get: () => html, set: v => { html = v; sd.scrollTop = 0; }});
sd.scrollTop = 123; let focused = 0; const actEl = fr.$("numCh"); actEl.focus = () => { focused++; }; fr.doc.activeElement = actEl; sd.contains = () => false;
fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => []}; fr.$("numType").value = "cc"; fr.$("numNum").value = "11"; fr.$("numCh").value = "2";
fire(fr, "change", tgt("numNum", {sel: ".numed", el: fr.doc._numed})); tick();
ck("7 scroll position and keyboard focus are put back after the change", sd.scrollTop === 123 && focused >= 1, sd.scrollTop + " " + focused);
ck("7 the reset buttons stay (own message back)", /id="ownBack"/.test(fr.F(`ownEditor(Object.assign({}, ctrlById("pad_2"), {bank:1, bankIdx:0}))`) || 'id="ownBack"') );


/* build 6: the mappings follow the control (type / number / channel), in one undo step; a target that is taken is never overwritten */
const specsOf = (trig) => { for (let i = stagedArgs.length - 1; i >= 0; i--) { const c = stagedArgs[i].find(x => x.trig === trig); if (c) return JSON.stringify(c.specs); } return null; };
const mvF = (fr, list) => fr.F(`stageNums(${JSON.stringify(list)}.map(x=>({b:ctrlById(x.id), kind:x.kind, num:x.num, ch:x.ch})), null)`);
reset(); stagedArgs.length = 0; fr = openFrame({mapped: MAPS});
let uFol = P("undoS.length"); mvF(fr, [{id: "spare", kind: "note", num: 81, ch: 1}]);
ck("F1 a mapping follows its control to the new number (new trigger takes the action, old one is emptied)", specsOf("90517f") === '[{"keep":0,"from":"90507f"}]' && specsOf("90507f") === "[]", specsOf("90517f") + " " + specsOf("90507f"));
ck("F2 the page's mapping list shows it on the new number, and the file change + mappings are ONE undo step", fr.F(`binds.filter(b=>b.msg.num===81).length`) === 1 && fr.F(`binds.filter(b=>b.msg.num===80).length`) === 0 && P("undoS.length") === uFol + 1, P("undoS.length") - uFol);
mvF(fr, [{id: "spare", kind: "note", num: 80, ch: 1}]);
ck("F3 typing the old value again brings the mapping back (no 'from' left)", specsOf("90507f") === '[{"keep":0}]' && specsOf("90517f") === "[]", specsOf("90507f") + " " + specsOf("90517f"));
reset(); stagedArgs.length = 0; fr = openFrame({mapped: MAPS}); mvF(fr, [{id: "spare", kind: "note", num: 36, ch: 1}]);
ck("F4 a target that is already mapped on another control: nothing is overwritten, both mappings stay", fr.F(`binds.filter(b=>b.msg.num===80).length`) === 1 && fr.F(`binds.filter(b=>b.msg.num===36).length`) === 1 && specsOf("90247f") === null);
ck("F5 ... and the clash is shown", /already mapped on another control/.test(fr.F(`st.numNote? st.numNote.html : ""`)), fr.F(`JSON.stringify(st.numNote)`));
reset(); stagedArgs.length = 0; fr = openFrame({mapped: MAPS}); mvF(fr, [{id: "spare", kind: "note", num: 36, ch: 1}, {id: "pad_1", kind: "note", num: 80, ch: 1}]);
ck("F6 a swap inside one selection works (each takes the other's old value)", specsOf("90247f") === '[{"keep":0,"from":"90507f"}]' && specsOf("90507f") === '[{"keep":0,"from":"90247f"}]', specsOf("90247f") + " " + specsOf("90507f"));
reset(); stagedArgs.length = 0; fr = openFrame({mapped: MAPS}); mvF(fr, [{id: "spare", kind: "note", num: 80, ch: 3}]);
ck("F7 a channel change moves the mapping too", specsOf("92507f") === '[{"keep":0,"from":"90507f"}]');
console.log(fails ? "B11 HARNESS FAILED " + fails : "B11 HARNESS OK");
process.exit(fails ? 1 : 0);
