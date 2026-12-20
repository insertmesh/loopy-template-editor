"use strict";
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
/* ---- build 7 A: value boxes check only when finished; arrow steps are not cut off ---- */
const fireE = (fr, type, target, extra) => (fr.$("side")._L && fr.$("side")._L[type] || []).forEach(f => f(Object.assign({target}, extra || {})));
const numTgt = (id, box) => Object.assign(tgt(id, box), {type: "number", closest: sel => (sel === box.sel || (box.sel === "#multiEd" && sel === ".numed")) ? box.el : null});
const mbox = () => ({sel: "#multiEd", el: {dataset: {mkey: fr.F("multiKeyOf(multiTargets('pad').list)")}}});
const setMulti = () => { reset(); fr = openFrame(); fr.F(`st.sel.c.clear(); ["pad_1","pad_2"].forEach(i=>st.sel.c.add(i)); renderSide()`); tick(); };
const warnHtml = () => fr.$("numWarn").innerHTML;
let fr;

/* typing "80" (clashes with the spare control, note 80 channel 1) in First value */
setMulti(); form(fr, {mnType: "note", mnCh: "1", mnStart: "80"});
fireE(fr, "input", numTgt("mnStart", mbox()), {inputType: "insertText"});
ck("7a typing in First value: no clash warning yet", warnHtml() === "", warnHtml());
ck("7a typing in First value: the typed values are kept", fr.F("st.multi.start") === "80");
fireE(fr, "change", numTgt("mnStart", mbox()));
ck("7a Enter / leaving the field: the clash warning is checked now", /used by/.test(warnHtml()), warnHtml());

/* the same for the single control editor (Value and Channel) */
reset(); fr = openFrame(); fr.F(`st.sel.c.clear(); st.sel.c.add("pad_2"); renderSide()`); tick();
fr.doc._numed = {dataset: {nid: "pad_2"}, querySelectorAll: () => []};
const nbox = {sel: ".numed", el: fr.doc._numed};
fr.$("numType").value = "note"; fr.$("numNum").value = "80"; fr.$("numCh").value = "1";
fireE(fr, "input", numTgt("numNum", nbox), {inputType: "insertText"});
ck("7a typing in Value: no clash warning yet", fr.$("numWarn").innerHTML === "", fr.$("numWarn").innerHTML);
fireE(fr, "change", numTgt("numNum", nbox));
ck("7a Value finished: the clash warning shows", /used by/.test(fr.$("numWarn").innerHTML), fr.$("numWarn").innerHTML);
fr.$("numWarn").innerHTML = ""; fr.$("numCh").value = "1";
fireE(fr, "input", numTgt("numCh", nbox), {inputType: "insertText"});
ck("7a typing in Channel: no clash warning yet", fr.$("numWarn").innerHTML === "");

/* an arrow step (input + change without inputType) is not finished at once and is not committed under the pressed arrow */
setMulti(); let ms = numTgt("mnStart", mbox()); form(fr, {mnType: "note", mnCh: "1", mnStart: "80"});
const u0 = P("undoS.length");
fireE(fr, "input", ms);
fireE(fr, "change", ms);
ck("7a arrow step: no warning at the step", warnHtml() === "", warnHtml());
timers.shift()();                                                     // whatever the page queued first
ck("7a arrow step: the panel is not committed / rebuilt at once", P("undoS.length") === u0, "undo " + P("undoS.length") + " vs " + u0);
tick();
ck("7a arrow step: it is committed a moment after the last step", P("undoS.length") === u0 + 1 && (pend().c || {}).pad_1 && pend().c.pad_1.number === 80, JSON.stringify(pend().c));

/* holding the arrow: several steps, one commit at the end; leaving the field finishes at once */
setMulti(); ms = numTgt("mnStart", mbox()); form(fr, {mnType: "note", mnCh: "1", mnStart: "80"});
const u1 = P("undoS.length");
for (let k = 0; k < 3; k++) { fireE(fr, "input", ms); fireE(fr, "change", ms); }
fireE(fr, "focusout", ms);
ck("7a leaving the field right after a step finishes it (warning checked)", /used by/.test(warnHtml()), warnHtml());
tick();
ck("7a several steps: one change in the undo list", P("undoS.length") === u1 + 1, "undo " + P("undoS.length") + " vs " + u1);

console.log(fails ? "B7A HARNESS FAILED " + fails : "B7A HARNESS OK");
process.exit(fails ? 1 : 0);
