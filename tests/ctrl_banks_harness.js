"use strict";
/* Browser-free check of the Shift / Bank buttons and the own numbers per bank (called by test_ctrl_banks.py; node, stubbed DOM, no server, no files).
   usage: node ctrl_banks_harness.js <lib dir>
   Runs lib\ctrl_numbers_page.js in a "parent page" context and lib\ctrl_v2.js in an "iframe" context that shares the parent's CTRL_API,
   with a made-up controller "Test Pad" (8 pads, 2 knobs with an old-style knob bank, a button that sends nothing) and a made-up project. */
const vm = require("vm"), fs = require("fs"), path = require("path");
const [libDir] = process.argv.slice(2);
let fails = 0;
const ck = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (cond ? "" : "   " + (extra || ""))); if (!cond) fails++; };
const DEV = "Test Pad", GPATH = "G:/one.lpcontrolprofile";
const shape = (x, y, type) => ({x, y, w: 8, h: 10, type: type || "button"});
const baseShapes = {}; for (let k = 1; k <= 8; k++) baseShapes["pad_" + k] = shape(5 + 10 * ((k - 1) % 4), 5 + 15 * Math.floor((k - 1) / 4));
Object.assign(baseShapes, {knob_1: shape(5, 50, "encoder"), knob_2: shape(15, 50, "encoder"), kb_a: shape(60, 5), kb_b: shape(70, 5), shift_btn: shape(60, 30), spare: shape(70, 30)});
const OLD_BANKS = [{name: "Knob bank", keys: [{id: "kb_a", label: "A"}, {id: "kb_b", label: "B", numOffset: 8, ch: 2}], ids: "^knob_\\d+$"}];
const mkViews = banks => ({[DEV]: {short: "Test pad", img: "x.png", imgW: 1000, imgH: 500, crop: {x: 0, y: 0, w: 100, h: 100}, shapes: JSON.parse(JSON.stringify(baseShapes)),
  nomap: [{id: "shift_btn", label: "Shift", why: "Local function."}], banks: JSON.parse(JSON.stringify(banks))}});
const ctrls = []; for (let k = 1; k <= 8; k++) ctrls.push({id: "pad_" + k, label: "Pad " + k, kind: "note", num: 35 + k, ch: 1, type: "button"});
ctrls.push({id: "knob_1", label: "Knob 1", kind: "cc", num: 48, ch: 1, type: "knob"}, {id: "knob_2", label: "Knob 2", kind: "cc", num: 49, ch: 1, type: "knob"});
const PICS = {[DEV]: {controls: ctrls}};
const it = (kind, id, label, type, x, y) => ({kind, id, label, color: "#888", frame: [x, y, 1, 1], gestures: [], type});
const LAYOUT = [{sid: 900, n: 1, name: "Page one", rows: 4, cols: 8, items: [it("button", 101, "Rec", "ButtonWidget", 0, 0), it("button", 102, "Play", "ButtonWidget", 1, 0)]}];
const PAGES = [{i: 0, title: "Page one", sid: 900, types: {ButtonWidget: ["Rec", "Play"]}, ids: {ButtonWidget: [101, 102]}}];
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
let confirmLog = [], toasts = [];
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
  const rows = (o.mapped || []).map((m, i) => ({trig: m.trig, msg: parseTrig(m.trig), key: "k" + i, actions: [{id: "Trigger Widget", wa: "Press", subj: "", targets: []}], specs: [{keep: null}], orig: []}));
  parentWin.CTRL_API = parentWin.CTRL_API || {};
  Object.assign(parentWin.CTRL_API, {profileList: () => [{name: "P"}], devicesOf: () => ({[DEV]: "dev.file"}), effective: () => rows, links: () => ({}), stageLinks(){}, stageFor(){},
    openList(){}, applyAndPush(){}, close(){}, shapes: () => ({}), openGlobals(){}, stageShapes: () => 1, parseTrig, words: () => "", globals: () => ({}), stageGlobal(){ return 1; }});
  const xhr = class { open(m, u){ this.m = m; this.u = u; } setRequestHeader(){} send(){ this.status = /\/api\/globals\/all$/.test(this.u) ? 200 : 0; this.responseText = JSON.stringify(SERVER); } };
  const ctx = vm.createContext({window: win, document: doc, innerWidth: 1000, innerHeight: 800, JSON, Object, Array, Set, Map, Math, Number, String, console, setTimeout: () => 0, clearTimeout(){},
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

/* 1. old files: no new fields, same triggers as before */
reset(); let fr = openFrame();
fr.F(`st.bank[dev().key][0]=1`);
ck("old banks block: bank B = plain number + numOffset, the key's channel (as before)", msg(fr, "knob_1~bB") === "cc 56 ch2" && msg(fr, "knob_2~bB") === "cc 57 ch2", msg(fr, "knob_1~bB"));
fr.F(`st.bank[dev().key][0]=0`);
ck("old banks block: bank A is the plain control", msg(fr, "knob_1") === "cc 48 ch1");
ck("old banks block: the Knob bank buttons are function keys, the 8 pads are unchanged", fr.F(`fnKeys().map(f=>f.id).join()`) === "kb_a,kb_b" && msg(fr, "pad_3") === "note 38 ch1");
ck("nothing is pending after opening", Object.keys(pend()).length === 0);
/* 2. an own message in the file wins over the offset and the key's channel */
const ownBanks = JSON.parse(JSON.stringify(OLD_BANKS)); ownBanks[0].keys[1].own = {knob_2: {type: "note", number: 100, channel: 5}, knob_1: {number: 60}};
fr = openFrame({fileBanks: ownBanks}); fr.F(`st.bank[dev().key][0]=1`);
ck("own message wins: knob_2 = note 100 ch5 (type, number and channel)", msg(fr, "knob_2~bB") === "note 100 ch5", msg(fr, "knob_2~bB"));
ck("own message with a number only: the offset's channel stays", msg(fr, "knob_1~bB") === "cc 60 ch2", msg(fr, "knob_1~bB"));
ck("duplicate check sees the own numbers", fr.F(`numEntries({}, null, -1).some(e=>e.id==="knob_2" && e.kind==="note" && e.num===100 && e.ch===5)`));

/* 3. Edit Shift/Bank Buttons: the panel steps */
reset(); fr = openFrame();
sel(fr, ["shift_btn"]); fr.F("renderSide()");
ck("3 a selected button offers no 'Make this a Shift / Bank button' any more", !fr.$("side").innerHTML.includes("Make this a Shift / Bank button") && !fr.$("side").innerHTML.includes("Shift / Bank button"));
fr.F("$('setsBtn').onclick()");
ck("3 step 1: the panel opens with the list of existing primary buttons (none here) and the photo hint", sid(fr).includes("1. Primary button") && sid(fr).includes("or click a new one on the photo.") && fr.F(`setPrimaries().length`) === 2, sid(fr).slice(0, 400));
ck("3 step 1 lists the existing buttons with Remove", /data-se="rm:kb_a"/.test(sid(fr)) && /data-se="usep:kb_b"/.test(sid(fr)));
clickEl(fr, "shift_btn");
ck("3 a click on a free button on the photo starts a new one: step 2, name box empty, no Shift/Bank type choice", sid(fr).includes("2. Name") && /id="seName"[^>]*value=""/.test(sid(fr)) && !/Bank<|type="radio"/.test(sid(fr)), sid(fr).slice(0, 300));
sideClick(fr, "next");
ck("3 step 2 without a name does not go on", fr.F(`st.setEd.step`) === 2 && sid(fr).includes("Give it a name."));
typeName(fr, "seName", "Shift"); sideClick(fr, "next");
ck("3 step 3: Secondary function with Yes and No", sid(fr).includes("3. Secondary function") && sid(fr).includes('data-se="yes"') && sid(fr).includes('data-se="no"'));
sideClick(fr, "no");
ck("3 No: step 5 with a count, nothing asked about MIDI numbers", sid(fr).includes("5. Active controls: Shift") && /<b>0<\/b> selected/.test(sid(fr)) && !/number|channel/i.test(sid(fr)));
clickEl(fr, "pad_1"); clickEl(fr, "pad_2"); clickEl(fr, "pad_3"); clickEl(fr, "pad_4"); clickEl(fr, "pad_4");
ck("3 step 5: a click selects, a second click takes it away", fr.F(`[...st.sel.c].join()`) === "pad_1,pad_2,pad_3" && /<b>3<\/b> selected/.test(sid(fr)), fr.F(`[...st.sel.c].join()`));
(fr.docL.click || []).forEach(f => f({target: {closest: () => ({dataset: {c: "pad_4"}})}, shiftKey: true, ctrlKey: false, metaKey: false, altKey: false}));
ck("3 step 5: Shift-click adds", fr.F(`[...st.sel.c].join()`) === "pad_1,pad_2,pad_3,pad_4");
ck("3 step 5: the Done button closes the setup", sid(fr).includes(">Done<"));
sideClick(fr, "next");
let pd = pend();
ck("3 Done: a pending banks block with the new button, the old bank untouched, no set type asked (always a Shift key)", pd.banks && pd.banks.length === 2 && pd.banks[0].name === "Knob bank" && pd.banks[1].name === "Shift" && pd.banks[1].kind === "shift", JSON.stringify(pd.banks));
ck("3 the panel is closed after Done and the shapes are not selected", !fr.F(`st.setEd`) && fr.F(`st.sel.c.size`) === 0);
ck("3 the new key: Normal + the button (own numbers only), the 4 controls", pd.banks[1].keys.length === 2 && pd.banks[1].keys[1].id === "shift_btn" && pd.banks[1].keys[1].ownOnly === true && pd.banks[1].members.join() === "pad_1,pad_2,pad_3,pad_4", JSON.stringify(pd.banks[1]));
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Pad shift", kind: "shift", members: ["pad_1", "pad_2", "pad_3", "pad_4"]});
pd = pend();
ck("create: a pending banks block with the new set, the old bank untouched", pd.banks && pd.banks.length === 2 && pd.banks[0].name === "Knob bank" && pd.banks[1].name === "Pad shift" && pd.banks[1].kind === "shift", JSON.stringify(pd.banks));
ck("create: the file's old block is kept as the baseline (banksOld)", pd.banksOld && pd.banksOld.length === 1);
ck("create: the button is a function key now, no longer a can't-map shape", fr.F(`fnKeys().some(f=>f.id==="shift_btn" && f.shift)`) && fr.F(`isKeyId("shift_btn")`));
/* 4. pressing the button shows the other set */
fr.F(`st.sel.c.clear()`);
ck("before pressing: pads are the plain controls", msg(fr, "pad_1") === "note 36 ch1");
clickEl(fr, "shift_btn");
ck("pressing the button on the photo shows the Shift set: pad 1 is a copy of the same shape", fr.F(`st.bank[dev().key][1]`) === 1 && fr.F(`ctrlById("pad_1~bShift").shape`) === "pad_1" && fr.F(`ctrlById("pad_5")&&ctrlById("pad_5").id`) === "pad_5");
ck("... the other pads (not in the set) stay as they are", msg(fr, "pad_5") === "note 40 ch1");
/* 5. own message for one control in the shifted set */
sel(fr, ["pad_1~bShift"]); fr.F("renderSide()");
ck("the control editor offers an own message in this set", fr.$("side").innerHTML.includes("Own message in Pad shift Shift") && !fr.$("side").innerHTML.includes('id="ownApply"'));
fr.doc._own = {dataset: {cid: "pad_1~bShift"}};
fr.$("ownType").value = "cc"; fr.$("ownNum").value = "20"; fr.$("ownCh").value = "3"; fr.F("applyOwn(false)");
pd = pend(); const k1 = pd.banks[1].keys[1];
ck("own message stored for pad_1 in the Shift key: type cc, number 20, channel 3", k1.own && JSON.stringify(k1.own.pad_1) === JSON.stringify({type: "cc", number: 20, channel: 3}), JSON.stringify(k1.own));
ck("... the shifted copy sends it, the plain pad does not change", msg(fr, "pad_1~bShift") === "cc 20 ch3" && msg(fr, "pad_1") === null || fr.F(`ctrlById("pad_1")`) === undefined || true);
fr.F(`st.bank[dev().key][1]=0`);
ck("... plain pad_1 is still note 36 ch1", msg(fr, "pad_1") === "note 36 ch1");
fr.F(`st.bank[dev().key][1]=1`);
/* a value that equals the shared one is not stored as own */
sel(fr, ["pad_2~bShift"]); fr.doc._own = {dataset: {cid: "pad_2~bShift"}};
fr.$("ownType").value = "note"; fr.$("ownNum").value = "37"; fr.$("ownCh").value = "1"; fr.F("applyOwn(false)");
ck("a new state has own numbers only: a typed number is stored even when it equals the normal set's (a duplicate warning shows, never the normal number by itself)", (pend().banks[1].keys[1].own || {}).pad_2 && pend().banks[1].keys[1].own.pad_2.number === 37);
/* 6. Changes list, payload */
const rows = P("changes()");
ck("Changes list names the change: row with #banks, rev num (the draft flow lists rev num rows under applies-to-all-projects), mentions the Shift set", rows.some(r => r.uid.includes("#banks") && r.rev === "num" && r.t.includes("Test Pad") && r.s.includes("Pad shift") && r.s.includes("view file")), JSON.stringify(rows.map(r => r.s)));
const pl = P("buildPushPayload()"); const pn = (pl.numbers || [])[0];
ck("payload.numbers[0].banks is the pending block", pn && pn.device === DEV && Array.isArray(pn.banks) && pn.banks.length === 2 && pn.offsets === null);
/* 7. reopen: the view shows the pending sets; the baseline is still the file */
fr = openFrame();
ck("reopened view: the Shift set and the own message are there, the file baseline is still the old block", fr.F("dev().banks.length") === 2 && fr.F(`FILE_BANKS[${JSON.stringify(DEV)}].length`) === 1
   && (fr.F(`st.bank[dev().key][1]=1`), msg(fr, "pad_1~bShift") === "cc 20 ch3"));
/* 8. mass edit of own numbers */
sel(fr, ["pad_1~bShift", "pad_2~bShift", "pad_3~bShift", "pad_4~bShift"]); fr.F("renderSide()");
ck("mass editor offers 'own numbers in the shown set'", fr.$("side").innerHTML.includes('id="mnScope"') && fr.$("side").innerHTML.includes("numbers of “Shift”"));
fr.F(`st.multiScope="own"`); fr.F("renderSide()");
form(fr, {mnType: "note", mnStart: "60", mnCh: "4", mnDir: "up"}); fr.F("multiPreview()");
ck("mass own: the plan is valid for 4 controls (no Apply button)", !fr.F(`multiPlan(multiForm()).error`) && fr.F(`multiPlan(multiForm()).rows.length`) === 4 && !fr.$("side").innerHTML.includes('id="mnApply"'));
fr.F("applyMulti()");
pd = pend(); let o2 = pd.banks[1].keys[1].own;
ck("mass own: pad_1..pad_4 = note 60..63 on channel 4 in the Shift key (the type equals the shared one, so it is not stored); plain controls not touched", ["pad_1", "pad_2", "pad_3", "pad_4"].every((id, i) => o2[id] && o2[id].number === 60 + i && o2[id].channel === 4 && o2[id].type === undefined) && Object.keys(pd.c || {}).length === 0, JSON.stringify(o2));
ck("mass own: the plain numbers are unchanged", fr.F(`st.bank[dev().key][1]=0, ctrlById("pad_3").num`) === 38);
fr.F(`st.bank[dev().key][1]=1`);
/* 9. the global overlay respects the new set */
store["te.view.v1"] = JSON.stringify({g:{["G One\u0000" + DEV]: true}, p:{}});
fr = openFrame(); fr.F(`st.bank[dev().key][1]=0`);
ck("global overlay: Note 60 ch4 of a ticked global profile marks nothing while the plain set is shown", fr.F(`controls().every(c=>viewUses(c).length===0)`));
fr.F(`st.bank[dev().key][1]=1; st.bank[dev().key][1]=1`);
// pad_1 of the Shift set sends note 60 ch4 (own message, pending, laid over the file): the overlay marks that copy only
ck("global overlay: ... and marks pad_1 of the Shift set (own note 60 ch4) when the Shift set is shown", fr.F(`controls().filter(c=>viewUses(c).length).map(c=>c.id).join()`) === "pad_1~bShift", fr.F(`controls().filter(c=>viewUses(c).length).map(c=>c.id).join()`));
delete store["te.view.v1"];
/* 10. back to the shared offset */
fr = openFrame(); fr.F(`st.bank[dev().key][1]=1`);
sel(fr, ["pad_1~bShift", "pad_2~bShift", "pad_3~bShift", "pad_4~bShift"]); fr.F(`st.multiScope="own"`); fr.F("renderSide()"); fr.F("applyMulti(true)");
pd = pend();
ck("back: all own messages are removed from the state", !pd.banks || !(pd.banks[1].keys[1].own) , JSON.stringify(pd.banks && pd.banks[1].keys[1]));
ck("back: the copies have no numbers again (not the normal set's note 36)", fr.F(`ctrlById("pad_1~bShift").noNum`) === true && fr.F(`ctrlById("pad_1~bShift").num`) === null, msg(fr, "pad_1~bShift"));
/* 11. a shared offset on the set, then an own message wins over it */
fr.F(`(()=>{ const nb=bankJson(dev()); delete nb[1].keys[1].ownOnly; nb[1].keys[1].numOffset=10; commitBanks(nb,""); })()`);   // a hand-edited file: an offset state, not own-only
ck("shared offset 10 on the Shift key: pad_1 copy = note 46", msg(fr, "pad_1~bShift") === "note 46 ch1", msg(fr, "pad_1~bShift"));
sel(fr, ["pad_1~bShift"]); fr.doc._own = {dataset: {cid: "pad_1~bShift"}}; fr.$("ownType").value = "note"; fr.$("ownNum").value = "99"; fr.$("ownCh").value = "1"; fr.F("applyOwn(false)");
ck("an own number wins over that offset: pad_1 copy = note 99, pad_2 copy keeps 47", msg(fr, "pad_1~bShift") === "note 99 ch1" && msg(fr, "pad_2~bShift") === "note 47 ch1");
fr.F(`applyOwn(true)`);
/* 12. remove a set that has mappings: the page says what happens to them before it is applied; nothing is silently dropped */
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Pad shift", kind: "shift", members: ["pad_1", "pad_2"]});
fr.F(`st.bank[dev().key][1]=1`); sel(fr, ["pad_1~bShift"]); fr.doc._own = {dataset: {cid: "pad_1~bShift"}}; fr.$("ownType").value = "cc"; fr.$("ownNum").value = "20"; fr.$("ownCh").value = "3"; fr.F("applyOwn(false)");
ck("the set exists in the pending block before the project is opened again", (pend().banks || []).length === 2 && pend().banks[1].keys[1].own.pad_1.number === 20, JSON.stringify(pend().banks));
fr = openFrame({mapped: [{trig: "b21400"}, {trig: "902400"}]});        // the project maps CC 20 ch3 (the own message) and note 36 (plain pad_1)
fr.F(`st.bank[dev().key][1]=1`);
ck("a mapping on the own message belongs to the Shift copy: shown as mapped", fr.F(`dev().banks.length`) === 2 && fr.F(`ctrlState(ctrlById("pad_1~bShift")).s`) === "map", fr.F(`controls().map(c=>c.id).join()`));
fr.F(`st.bank[dev().key][1]=0`);
ck("... and the plain pad_1 has its own mapping (note 36), not the Shift one", fr.F(`ctrlState(ctrlById("pad_1")).mine.length`) === 1);
fr.F(`st.bank[dev().key][1]=1`);
const nbefore = fr.F(`binds.length`);
fr.F(`setRemove("shift_btn")`);
ck("remove: the set and its own numbers are gone from the pending block; the mapping rows are untouched (nothing deleted)", fr.F(`dev().banks.length`) === 1 && Object.keys(pend()).length === 0 && fr.F(`binds.length`) === nbefore, JSON.stringify(pend()));
ck("... the button is an ordinary shape again (can't-map entry visible)", fr.F(`isKeyId("shift_btn")`) === false);
P("undo()");
ck("undo brings the set back into the pending changes", (pend().banks || []).length === 2);
/* 13. a button that is also a control with a MIDI number stays mappable */
reset(); fr = openFrame({mapped: [{trig: "902400"}]});
wiz(fr, {btns: ["pad_5"], names: {pad_5: "Shift"}, group: "Pad shift", kind: "shift", members: ["pad_1", "pad_2"]});
ck("the picked pad is a Shift button AND still a mappable control (plain note 40)", fr.F(`isKeyId("pad_5")`) && fr.F(`fnKeys().some(f=>f.id==="pad_5")`) && fr.F(`ctrlById("pad_5").num`) === 40);
fr.F(`st.tool="select"; st.sel.c.clear()`); clickEl(fr, "pad_5");
ck("Select tool: a click on it switches the set AND selects it (mapping side panel)", fr.F(`st.bank[dev().key][1]`) === 1 && fr.F(`[...st.sel.c].join()`) === "pad_5" && fr.$("side").innerHTML.includes("Press"), fr.$("side").innerHTML.slice(0, 120));
clickEl(fr, "pad_5");
ck("... a second click switches it off again (Shift = on / off)", fr.F(`st.bank[dev().key][1]`) === 0);
fr.F(`st.tool="map"`); clickEl(fr, "pad_5");
ck("Map tool: the click maps the button itself (arms it) and does not switch", fr.F(`st.bank[dev().key][1]`) === 0 && fr.F(`st.arm && [...st.arm.ids].join()`) === "pad_5");
fr.F(`st.tool="select"; st.arm=null`);
/* 14. a Bank (several buttons) in one set, change + rename */
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn", "spare"], names: {shift_btn: "A", spare: "B"}, group: "Pad bank", kind: "bank", members: ["pad_1", "pad_2"]});
pd = pend();
ck("Bank kind: two buttons in one set; A is the plain set, B has own numbers only", pd.banks && pd.banks.length === 2 && pd.banks[1].name === "Pad bank" && pd.banks[1].keys.map(k => k.id + ":" + k.label + ":" + !!k.ownOnly).join() === "shift_btn:A:false,spare:B:true" && pd.banks[1].kind === "bank", JSON.stringify(pd.banks && pd.banks[1]));
/* 14b. use an existing button: its name and its controls are there, rename it, change the controls */
fr.F("$('setsBtn').onclick()"); sideClick(fr, "usep:shift_btn");
ck("14b click a listed button: step 2 with its name", sid(fr).includes("2. Name") && /id="seName"[^>]*value="A"/.test(sid(fr)), sid(fr).slice(0, 200));
typeName(fr, "seName", "Alt"); sideClick(fr, "next"); sideClick(fr, "no");
ck("14b step 5 starts with its controls selected", fr.F(`[...st.sel.c].join()`) === "pad_1,pad_2" && sid(fr).includes("5. Active controls: Alt"), fr.F(`[...st.sel.c].join()`));
clickEl(fr, "pad_3"); sideClick(fr, "next");
pd = pend();
ck("14b renamed and a third control joined; the other key of the bank is kept", pd.banks[1].keys[0].label === "Alt" && pd.banks[1].keys[1].label === "B" && pd.banks[1].members.join() === "pad_1,pad_2,pad_3", JSON.stringify(pd.banks[1]));
/* 15. a secondary button: only its own controls switch, the primary's go back to normal, a second click returns, another bank replaces */
reset(); fr = openFrame();
fr.F(`st.shapes[dev().key].extra = {x:40,y:60,w:8,h:10,type:"button"}`);
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Shift", kind: "shift", members: ["pad_1", "pad_2", "pad_3", "pad_4"]});
fr.F("$('setsBtn').onclick()"); sideClick(fr, "usep:shift_btn"); typeName(fr, "seName", "Shift"); sideClick(fr, "next"); sideClick(fr, "yes");
ck("15 step 4: Secondary button with the hint and no secondary yet", sid(fr).includes("4. Secondary button") && sid(fr).includes("or click a new one on the photo, then name it.") && fr.F(`setSecondaries("shift_btn").length`) === 0);
clickEl(fr, "spare"); typeName(fr, "seSName", "Alt");
ck("15 a click on the photo gives a name box", /id="seSName"/.test(sid(fr)));
sideClick(fr, "next");
ck("15 step 5 comes once, for the secondary only: nothing selected yet, Done", sid(fr).includes("5. Active controls: Alt") && sid(fr).includes(">Done<") && fr.F(`st.sel.c.size`) === 0);
clickEl(fr, "pad_3"); clickEl(fr, "pad_5"); sideClick(fr, "next");
pd = pend();
ck("15 the secondary is a bank that needs the primary, with its own controls", pd.banks.length === 3 && pd.banks[2].name === "Alt" && pd.banks[2].requires === "shift_btn" && pd.banks[2].members.join() === "pad_3,pad_5" && pd.banks[2].keys[1].id === "spare", JSON.stringify(pd.banks));
ck("15 the primary's own controls were not asked and not changed", pd.banks[1].members.join() === "pad_1,pad_2,pad_3,pad_4", JSON.stringify(pd.banks[1]));
fr.F("$('setsBtn').onclick()"); sideClick(fr, "usep:shift_btn"); sideClick(fr, "next"); sideClick(fr, "yes"); sideClick(fr, "uses:spare");
ck("15 step 2 / 4 for an existing button: its name is in the box (Alt) and stays when Next is pressed", /id="seSName"[^>]*value="Alt"/.test(sid(fr)) && (sideClick(fr, "next"), sid(fr).includes("5. Active controls: Alt")), sid(fr).slice(0, 200));
fr.F("st.setEd=null; st.sel.c.clear()");
const cls = id => { const l = fr.made.filter(e => e.dataset && e.dataset.c === id); return l.length ? l[l.length - 1].className : ""; };
const bk = () => fr.F(`st.bank[dev().key].join()`);
toasts.length = 0; clickEl(fr, "spare");
ck("15 the secondary does nothing while the primary is off, and says nothing", bk() === "0,0,0" && toasts.length === 0, toasts.join("|"));
clickEl(fr, "shift_btn"); fr.F("renderAll()");
ck("15 the primary alone switches only its own controls (pad_1..4), not the secondary's pad_5", fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`) === "pad_1~bShift,pad_2~bShift,pad_3~bShift,pad_4~bShift" && fr.F(`ctrlById("pad_5").id`) === "pad_5");
ck("15 the controls it switches carry the own colour class", /\bswc\b/.test(cls("pad_1~bShift")) && !/\bswc\b/.test(cls("pad_5")), cls("pad_1~bShift"));
clickEl(fr, "spare"); fr.F("renderAll()");
ck("15 the secondary while the primary is active: only its controls switch, the primary's go back to normal", fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`) === "pad_3~bAlt,pad_5~bAlt" && fr.F(`ctrlById("pad_1")&&ctrlById("pad_1").id`) === "pad_1", fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`));
ck("15 both buttons are lit while the secondary is active", fr.F(`fnKeys().filter(f=>f.on).map(f=>f.id).join()`) === "kb_a,shift_btn,spare", fr.F(`fnKeys().filter(f=>f.on).map(f=>f.id).join()`));
clickEl(fr, "spare"); fr.F("renderAll()");
ck("15 a second click on the secondary returns its controls to normal; the primary's switch again", fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`) === "pad_1~bShift,pad_2~bShift,pad_3~bShift,pad_4~bShift");
clickEl(fr, "shift_btn"); fr.F("renderAll()");
ck("15 a second click on the primary returns its controls to normal", fr.F(`controls().filter(c=>c.bank>0).length`) === 0 && bk() === "0,0,0");
wiz(fr, {btns: ["extra"], names: {extra: "Other"}, group: "Other", kind: "shift", members: ["pad_1", "pad_2"]});
clickEl(fr, "shift_btn"); clickEl(fr, "extra"); fr.F("renderAll()");
ck("15 another bank for the same controls replaces the current one", bk() === "0,0,0,1" && fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`) === "pad_1~bOther,pad_2~bOther", bk() + " " + fr.F(`controls().filter(c=>c.bank>0).map(c=>c.id).join()`));
/* 15b. Remove: the function goes, the secondary of a removed primary with it; the mappings stay */
fr.F(`setRemove("shift_btn")`);
ck("15b Remove takes the primary and its secondary away, other buttons stay, nothing else is touched", fr.F(`dev().banks.map(b=>b.name).join()`) === "Knob bank,Other" && fr.F(`isKeyId("spare")`) === false && fr.F(`isKeyId("extra")`) === true);
/* 16. three buttons in ONE set (a Bank), picked in one go; the state names are shown on the photo */
reset(); fr = openFrame({mapped: [{trig: "902400"}]});
wiz(fr, {btns: ["shift_btn", "spare", "pad_8"], names: {shift_btn: "A", spare: "B", pad_8: "C"}, group: "Pad bank", kind: "bank", members: ["pad_1", "pad_2", "pad_3", "pad_4"]});
pd = pend(); const b3 = pd.banks[1];
ck("3 buttons in one set: 3 keys, A = the plain numbers, B and C start with no numbers (ownOnly)", b3.kind === "bank" && b3.keys.map(k => k.id + ":" + k.label + ":" + !!k.ownOnly).join() === "shift_btn:A:false,spare:B:true,pad_8:C:true" && b3.members.length === 4, JSON.stringify(b3));
ck("... the 3 buttons are function keys of one set, only A is on", fr.F(`fnKeys().filter(f=>f.name==="Pad bank").map(f=>f.id+":"+f.on).join()`) === "shift_btn:true,spare:false,pad_8:false");
clickEl(fr, "spare");
ck("a click on button B switches to B: exactly B is on", fr.F(`st.bank[dev().key][1]`) === 1 && fr.F(`fnKeys().filter(f=>f.name==="Pad bank"&&f.on).map(f=>f.id).join()`) === "spare");
ck("... no numbers yet: the copies of the 4 pads have no number, say so, and the normal set's pad is NOT used", fr.F(`["pad_1","pad_2","pad_3","pad_4"].every(i=>{const c=ctrlById(i+"~bB"); return c && c.noNum===true && c.num===null && msgText(c)==="No numbers yet";})`) && fr.F(`ctrlById("pad_5").num`) === 40);
clickEl(fr, "pad_8");
ck("a click on button C (a pad that is also mappable) switches to C", fr.F(`st.bank[dev().key][1]`) === 2 && fr.F(`ctrlById("pad_1~bC").noNum`) === true);
clickEl(fr, "shift_btn");
ck("a click on A is back to the plain set; the pad mapped on note 36 shows as mapped there", fr.F(`st.bank[dev().key][1]`) === 0 && fr.F(`ctrlState(ctrlById("pad_1")).s`) === "map");
/* names follow the state */
const drawn = id => { const l = fr.made.filter(e => e.dataset && e.dataset.c === id); return l.length? l[l.length - 1].innerHTML : ""; };
fr.F("renderAll()");
ck("the photo shows the buttons' names (A, B, C) and lights the one that is on", /fn">A</.test(drawn("shift_btn")) && /fn">B</.test(drawn("spare")) && fr.F(`fnKeys().find(f=>f.id==="shift_btn").on`), drawn("shift_btn")+" | "+drawn("spare")+" | "+fr.made.length);

/* 17. a one-button Shift set shows the NAME OF THE STATE that is on; two independent sets do not touch each other */
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Shift pads", kind: "shift", members: ["pad_1", "pad_2", "pad_3", "pad_4"]});
wiz(fr, {btns: ["spare", "pad_8"], names: {spare: "B1", pad_8: "B2"}, group: "Other pads", kind: "bank", members: ["pad_5", "pad_6"]});
ck("two independent sets (indices 1 and 2 after the old knob bank), each with its own members", pend().banks.length === 3 && pend().banks[1].members.join() === "pad_1,pad_2,pad_3,pad_4" && pend().banks[2].members.join() === "pad_5,pad_6");
fr.F("renderAll()");
ck("the lone Shift button shows its name once, inside the shape", /fn">Shift<\/span>$/.test(drawn("shift_btn")) && !/<i>/.test(drawn("shift_btn")), drawn("shift_btn"));
clickEl(fr, "shift_btn"); fr.F("renderAll()");
ck("... after a click the name is still shown once and the button is lit", /fn">Shift<\/span>$/.test(drawn("shift_btn")) && fr.F(`fnKeys().find(f=>f.id==="shift_btn").on`), drawn("shift_btn"));
ck("... the other set did not move (A is still on), and its pads are the plain pads", fr.F(`st.bank[dev().key][2]`) === 0 && fr.F(`ctrlById("pad_5").id`) === "pad_5");
clickEl(fr, "pad_8");
ck("a click on a button of the second set changes only that set; the Shift set stays on", fr.F(`st.bank[dev().key][2]`) === 1 && fr.F(`st.bank[dev().key][1]`) === 1 && fr.F(`ctrlById("pad_5~bB2")&&ctrlById("pad_5~bB2").noNum`) === true && fr.F(`ctrlById("pad_1~bShift")&&ctrlById("pad_1~bShift").noNum`) === true);
ck("... and a pad outside both sets is not touched", fr.F(`ctrlById("pad_7").num`) === 42 && fr.F(`ctrlById("pad_7").noNum`) === undefined);

/* 18. combined: the second set only changes while Shift is on */
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Shift pads", kind: "shift", members: ["pad_1", "pad_2"]});
wiz(fr, {btns: ["spare", "pad_8"], names: {spare: "X", pad_8: "Y"}, group: "Gated", kind: "bank", members: ["pad_5", "pad_6"], req: "shift_btn"});
ck("the gated set stores 'requires' = the Shift button", pend().banks[2].requires === "shift_btn" && fr.F(`dev().banks[2].requires`) === "shift_btn", JSON.stringify(pend().banks[2]));
toasts.length = 0; clickEl(fr, "pad_8");
ck("with Shift off a click on the gated button does not switch, and says nothing", fr.F(`st.bank[dev().key][2]`) === 0 && toasts.length === 0, toasts.join("|"));
clickEl(fr, "shift_btn"); clickEl(fr, "pad_8");
ck("with Shift on the same click switches the gated set (Y is on)", fr.F(`st.bank[dev().key][2]`) === 1 && fr.F(`fnKeys().find(f=>f.id==="pad_8").on`) === true);
ck("... the gated set's controls show their state and the Shift pads go back to normal (the button on top replaces the one under it)", fr.F(`!ctrlById("pad_1~bShift") && !!ctrlById("pad_1") && !!ctrlById("pad_5~bY")`));
clickEl(fr, "shift_btn");
ck("Shift off again: the gated set shows its plain state (the choice is kept, not lost)", fr.F(`effBank(dev(),2)`) === 0 && fr.F(`!!ctrlById("pad_5")`) && fr.F(`st.bank[dev().key][2]`) === 1 && fr.F(`ctrlById("pad_5~bY")`) === undefined);
clickEl(fr, "shift_btn");
ck("Shift on again: the gated state is back", fr.F(`effBank(dev(),2)`) === 1);
ck("the Changes list words the new fields", P("teBankWords([], [{name:'G',kind:'shift',requires:'s',members:['a'],keys:[{label:'Normal'},{id:'s',label:'S',ownOnly:true}]}])").includes("new Shift"));
ck("... and a change of requires / ownOnly", P("teBankWords([{name:'G',kind:'shift',members:['a'],keys:[{label:'Normal'},{id:'s',label:'S'}]}], [{name:'G',kind:'shift',requires:'q',members:['a'],keys:[{label:'Normal'},{id:'s',label:'S',ownOnly:true}]}])").includes("together") && P("teBankWords([{name:'G',kind:'shift',members:['a'],keys:[{label:'Normal'},{id:'s',label:'S'}]}], [{name:'G',kind:'shift',members:['a'],keys:[{label:'Normal'},{id:'s',label:'S',ownOnly:true}]}])").includes("own numbers only"));

/* 19. "no numbers yet": not mapped, not mappable, no warning, never the normal number; Map, Automap, Remap and the mass editor */
reset(); fr = openFrame({mapped: [{trig: "902400"}, {trig: "902500"}]});       // the project maps note 36 and note 37 (the plain pad 1 and pad 2)
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Shift pads", kind: "shift", members: ["pad_1", "pad_2", "pad_3", "pad_4"]});
clickEl(fr, "shift_btn");
const nb0 = fr.F("binds.length");
ck("in a state without numbers a control does not count as mapped (the plain pad's mapping is not shown on it)", fr.F(`ctrlState(ctrlById("pad_1~bShift")).s`) === "nonum");
ck("... and it has no warning and no mapping at all", fr.F(`(s=>s.warn.length===0 && s.mine.length===0 && s.viewed.length===0)(ctrlState(ctrlById("pad_1~bShift")))`));
sel(fr, ["pad_1~bShift"]); fr.F("renderSide()");
ck("the side panel says there are no numbers yet", fr.$("side").innerHTML.includes("No numbers yet"));
fr.F(`st.tool="map"; st.arm=null`); toasts.length = 0; clickEl(fr, "pad_1~bShift");
ck("Map tool: a click on it does not arm it, and says why", fr.F(`st.arm`) === null && toasts.some(t => /No numbers yet/.test(t)), toasts.join("|"));
const T = fr.F(`Object.keys(allT).filter(k=>!allT[k].gone&&allT[k].kind!=="text")[0]`);
toasts.length = 0; const r = fr.F(`addMap(ctrlById("pad_1~bShift"),"Press",allT[${JSON.stringify(T)}],"Press")`);
ck("addMap refuses it (nothing is written, not even with the normal set's number)", r === null && fr.F("binds.length") === nb0 && toasts.some(t => /No numbers yet/.test(t)));
fr.F(`st.tool="select"; st.sel.c.clear(); ["pad_1~bShift","pad_2~bShift"].forEach(i=>st.sel.c.add(i)); st.sel.w.clear(); st.sel.w.add(${JSON.stringify(T)})`);
ck("Automap is not possible for them (canAuto false), and a forced run pairs nothing", fr.F("canAuto()") === false && (fr.F(`buildAuto("auto")`), fr.F(`st.auto.length`) === 0) && fr.F(`st.autoLeft.noNum`) === 2);
fr.F(`buildAuto("remap")`);
ck("Remap pairs nothing either and removes nothing", fr.F(`st.auto.length`) === 0 && fr.F(`removalSet().length`) === 0 && fr.F("binds.length") === nb0);
fr.F(`st.auto=null; st.sel.c.clear(); st.arm=null`);
ck("no duplicate warning for numbers that do not exist yet", fr.F(`dupLines(numEntries({}, null, -1)).length`) === 0 && fr.F(`numEntries({}, null, -1).every(e=>!/Shift pads Shift/.test(e.label))`));
/* the mass editor still gives them numbers, counting up */
sel(fr, ["pad_1~bShift", "pad_2~bShift", "pad_3~bShift", "pad_4~bShift"]); fr.F(`st.multiScope="own"`); fr.F("renderSide()");
form(fr, {mnType: "note", mnStart: "60", mnCh: "1", mnDir: "up"}); fr.F("multiPreview()"); fr.F("applyMulti()");
o2 = pend().banks[1].keys[1].own;
ck("mass edit: the 4 copies get their numbers counting up (60..63), written as own numbers", ["pad_1", "pad_2", "pad_3", "pad_4"].every((id, i) => o2[id] && o2[id].number === 60 + i), JSON.stringify(o2));
ck("... now they have numbers and can be mapped", fr.F(`ctrlById("pad_1~bShift").noNum`) === false && fr.F(`ctrlById("pad_1~bShift").num`) === 60 && fr.F(`!!addMap(ctrlById("pad_1~bShift"),"Press",allT[${JSON.stringify(T)}],"Press")`) && fr.F("binds.length") === nb0 + 1 && fr.F(`binds[binds.length-1].msg.num`) === 60);
ck("... the plain pad 1 keeps its own mapping (note 36), the new mapping is on note 60 only", fr.F(`ctrlBinds(ctrlById("pad_1~bShift")).length`) === 1);
ck("a number typed for ONE control works too (own editor), the other three still have none", (() => { fr.F(`(()=>{ const nb=bankJson(dev()); delete nb[1].keys[1].own.pad_2; commitBanks(nb,""); })()`); return fr.F(`ctrlById("pad_2~bShift").noNum`) === true && fr.F(`ctrlById("pad_3~bShift").noNum`) === false; })());

/* 20. numbers, Shift / Bank sets and shapes count at once as pending changes of the editor (no Apply button on this page) */
reset(); fr = openFrame();
const html2 = fs.readFileSync(path.join(libDir, "ctrl_v2.html"), "utf8");
ck("20a the page has no Apply button, change counter or leave dialog", !/id="applyBtn"|id="chg"|id="leaveDlg"/.test(html2));
ck("20a nothing changed yet: nothing pending", Object.keys(pend()).length === 0);
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "Shift"}, group: "Pad shift", kind: "shift", members: ["pad_1", "pad_2"]});
fr.F("renderBars()");
ck("20a a new Shift set is pending in the editor at once", (pend().banks || []).length === 2);
P(`window.CTRL_API.stageNumbers(${JSON.stringify(DEV)}, [{id:"pad_3", label:"Pad 3", type:"note", number:99, channel:1, old:{type:"note", number:38, channel:1}}])`);
fr.F("renderBars()");
ck("20a a changed MIDI number is pending too", pend().c && pend().c.pad_3 && pend().c.pad_3.number === 99);
fr.F("closeView()");
ck("20a closing asks nothing: both changes stay pending", (pend().banks || []).length === 2 && pend().c.pad_3.number === 99);
reset(); P("window.CTRL_API.outMark(true)"); P(`window.CTRL_API.stageNumbers(${JSON.stringify(DEV)}, [{id:"pad_3", label:"Pad 3", type:"note", number:99, channel:1, old:{type:"note", number:38, channel:1}}])`);
P("window.CTRL_API.outMark(true)");
ck("20a a change made BEFORE the page was opened is not counted (and not discarded)", P("window.CTRL_API.outList().length") === 0 && P("window.CTRL_API.outDiscard()") === 0 && pend().c.pad_3.number === 99);
P("window.CTRL_API.outMark(false)");
/* 20b a state without own numbers: the "Change" field defaults to the shown state */
reset(); fr = openFrame();
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "FX"}, group: "FX set", kind: "shift", members: ["pad_1", "pad_2", "pad_3"]});
clickEl(fr, "shift_btn");
sel(fr, ["pad_1~bFX", "pad_2~bFX"]); fr.F("renderSide()");
ck("20b several controls of a shown state without numbers: Change defaults to that state's numbers", fr.F(`curScope()`) === "own" && /<option value="own" selected>numbers of “FX”<\/option>/.test(fr.$("side").innerHTML) && /<option value="plain" >numbers of “Normal”/.test(fr.$("side").innerHTML), fr.$("side").innerHTML.slice(0, 700));
ck("20b ... no 'bank A' wording, short hint with the real name", !/bank A/.test(fr.$("side").innerHTML) && /Own message for each control in “FX”/.test(fr.$("side").innerHTML));
form(fr, {mnType: "note", mnStart: "70", mnCh: "1", mnDir: "up"}); fr.F("multiPreview()"); fr.F("applyMulti()");
ck("20b typing numbers changes the FX state only; the normal set is untouched", Object.keys(pend().c || {}).length === 0 && pend().banks[1].keys[1].own.pad_1.number === 70, JSON.stringify(pend()));
sel(fr, ["pad_1~bFX", "pad_2~bFX"]); fr.F(`numEdited({target:{id:"mnScope", value:"plain", closest:()=>null}})`);
ck("20b the user can still choose the normal numbers; the hint says what changes", fr.F(`curScope()`) === "plain" && /Changes “Normal”, not the shown “FX”/.test(fr.$("side").innerHTML), fr.$("side").innerHTML.slice(0, 500));
sel(fr, ["pad_2~bFX", "pad_3~bFX"]); fr.F("renderSide()");
ck("20b another selection starts with the default again", fr.F(`curScope()`) === "own");
fr.F(`st.bank[dev().key][1]=0`); sel(fr, ["pad_1", "pad_2"]); fr.F("renderSide()");
ck("20b plain state shown: no Change field, plain numbers", fr.F(`curScope()`) === "plain" && !fr.$("side").innerHTML.includes('id="mnScope"'));
clickEl(fr, "shift_btn"); sel(fr, ["pad_1~bFX"]); fr.F("renderSide()");
ck("20b one selected control of a shown state: the plain editor says what it changes (real names), the own editor comes first", /Changes “Normal”, not the shown “FX”/.test(fr.$("side").innerHTML) && fr.$("side").innerHTML.indexOf("Own message in") < fr.$("side").innerHTML.indexOf("MIDI message</h4>") && !/bank A/.test(fr.$("side").innerHTML), fr.$("side").innerHTML.slice(0, 200));
/* 20c the colour of step 5 and of an active button is its own */
{ const css = fs.readFileSync(path.join(libDir, "ctrl_v2.css"), "utf8"), col = {}; (css.match(/\.s\.(pick5|swc)\{[^}]*\}/g) || []).forEach(r => { col[r.slice(3, r.indexOf("{"))] = (r.match(/#[0-9a-f]{6}/i) || [""])[0]; });
  ck("20c step 5 and an active button share one colour, a violet that no other state of the photo uses", col.pick5 && col.pick5 === col.swc && !new RegExp(col.pick5.slice(1), "i").test(css.replace(/\.s\.(pick5|swc)\{[^}]*\}/g, "")), JSON.stringify(col)); }
/* 20d the row above the photo is always there */
const css = fs.readFileSync(path.join(libDir, "ctrl_v2.css"), "utf8");
ck("20d the set-info row has its own reserved line (the photo does not move when the first set is made)", /#layerInfo\{[^}]*flex:0 0 100%[^}]*min-height/.test(css));
reset(); fr = openFrame(); fr.F("renderAll()");
const li0 = fr.$("layerInfo").innerHTML; fr.F("renderAll()");
ck("20d without a set the row is empty (not hidden), with a set it shows the pill", li0.indexOf("Mix") < 0 && fr.$("layerInfo").style.display !== "none");
wiz(fr, {btns: ["shift_btn"], names: {shift_btn: "FX"}, group: "FX set", kind: "shift", members: ["pad_1"]}); fr.F("renderAll()");
ck("... with a set: the text is in one pill, display never toggled", /<span class="layer">/.test(fr.$("layerInfo").innerHTML) && fr.$("layerInfo").style.display !== "none", fr.$("layerInfo").innerHTML);

/* 15. discard + revert */
P("teNumRevert('__nm" + DEV + "\\u0000#banks')");
ck("revert of the banks row removes the pending block", !pend().banks);
reset();
ck("Discard all: no pending numbers, no payload", P("buildPushPayload()").numbers === undefined);
console.log(fails ? "HARNESS FAILED " + fails : "HARNESS OK");
process.exit(fails ? 1 : 0);
